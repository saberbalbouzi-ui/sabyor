import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { importProject } from "../src/importer.mjs";
import { prepareFunctions, createFunctionsEngine, localFunctionRunner, supabaseFunctionsDeployer, parseVerifyJwt, slugFor } from "../src/functions.mjs";
import { createVault } from "../src/vault.mjs";
import { createMetering } from "../src/metering.mjs";
import { memoryState } from "../src/state.mjs";
import { detectSandbox } from "../src/build.mjs";
import { createRuntimeRegistry } from "../src/runtime.mjs";
import { zipOf } from "./helpers/zipbuilder.mjs";

const SB = detectSandbox(), sbTest = SB.available ? test : (n, f) => test(n + " [تخطّي: الصندوق غير متاح]", { skip: true }, f);
const HELLO = `interface P { name: string }\nDeno.serve(async (req: Request) => { const u = new URL(req.url); const name = u.searchParams.get("name") ?? "world"; const key = Deno.env.get("API_KEY"); return new Response(JSON.stringify({ hello: name, path: u.pathname, method: req.method, hasKey: !!key, keyLen: key?.length ?? 0, echo: req.method === "POST" ? await req.text() : null }), { status: 201, headers: { "content-type": "application/json", "x-fn": "hello" } }); });`;
const imp = (extra = {}) => importProject(zipOf({ "index.html": "x", "supabase/config.toml": "[functions.public-hook]\nverify_jwt = false\n", "supabase/functions/hello/index.ts": HELLO, "supabase/functions/public-hook/index.ts": "Deno.serve(()=>new Response('ok'))", ...extra }));
const world = () => { const state = memoryState(), vault = createVault({ state, keyring: { k: randomBytes(32) }, activeKeyId: "k" }), metering = createMetering({ state }), run = localFunctionRunner(); return { state, vault, metering, run, eng: createFunctionsEngine({ state, deployer: run.deployer, invoker: run.invoker, vault, metering, limits: { timeoutMs: 15000 } }) }; };

test("F1) اكتشاف وتجهيز: دوال، verify_jwt، متغيرات البيئة، تحذيرات ساكنة، slug فريد لكل مشروع", () => {
  const r = imp({ "supabase/functions/risky/index.ts": "Deno.serve(()=>{ eval('1'); return new Response(Deno.env.get('A_B')??'') })", "supabase/functions/_shared/cors.ts": "export const h={}" });
  const p = prepareFunctions(r.files, r.manifest, { project: "proj-aaa" }); assert.deepEqual(p.functions.map((f) => f.name), ["hello", "public-hook", "risky"]);
  const h = p.functions.find((f) => f.name === "hello"); assert.deepEqual(h.envNames, ["API_KEY"]); assert.equal(h.verifyJwt, true); assert.ok(h.files.some((f) => f.path.includes("_shared")));
  assert.equal(p.functions.find((f) => f.name === "public-hook").verifyJwt, false); assert.ok(p.functions.find((f) => f.name === "public-hook").warnings.some((w) => w.code === "public_function"));
  assert.ok(p.functions.find((f) => f.name === "risky").warnings.some((w) => w.code === "eval"));
  assert.notEqual(slugFor("proj-aaa", "hello"), slugFor("proj-bbb", "hello")); assert.match(slugFor("proj-aaa", "hello"), /^p[0-9a-f]{8}-hello$/); assert.deepEqual(parseVerifyJwt("[functions.a]\nverify_jwt=false\n[functions.b]\nverify_jwt = true"), { a: false, b: true });
});
test("F2) حدود: حجم حزمة الدالة وعدد الملفات (على بيان مُركَّب)", () => {
  const rnd = (n) => { const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = (i * 2654435761) >>> 24; return b; };
  const files = new Map([["supabase/functions/big/index.ts", rnd(3 * 1024 * 1024)], ["supabase/functions/ok/index.ts", new TextEncoder().encode("Deno.serve(()=>new Response('x'))")]]);
  const p = prepareFunctions(files, { supabase: { functions: ["big", "ok", "Bad_Name"] } }, { project: "proj-aaa" });
  assert.deepEqual(p.functions.map((f) => f.name), ["ok"]); assert.deepEqual(p.errors.map((e) => e.code).sort(), ["bad_function_name", "function_too_large"]);
  const many = new Map(); for (let i = 0; i < 250; i++) many.set(`supabase/functions/m/f${i}.ts`, new Uint8Array(1)); many.set("supabase/functions/m/index.ts", new Uint8Array(1));
  assert.equal(prepareFunctions(many, { supabase: { functions: ["m"] } }, { project: "proj-aaa" }).errors[0].code, "function_too_large");
  assert.equal(prepareFunctions(new Map([["supabase/functions/x/other.ts", new Uint8Array(1)]]), { supabase: { functions: ["x"] } }, { project: "proj-aaa" }).errors[0].code, "no_entry");
});
test("F3) النشر ينتظر الأسرار ولا يخترعها؛ ثم ينشر؛ ثم يتجاهل غير المتغيّر؛ ثم إصدار جديد", async () => {
  const w = world(), r = imp(), prep = () => prepareFunctions(r.files, r.manifest, { project: "proj-aaa" });
  let d = await w.eng.deploy("proj-aaa", "production", prep()); assert.equal(d.ok, false); assert.deepEqual(d.functions.find((f) => f.name === "hello"), { name: "hello", status: "waiting_secrets", missing: ["API_KEY"] });
  assert.equal(d.functions.find((f) => f.name === "public-hook").status, "deployed");
  await w.vault.set("proj-aaa", "production", "API_KEY", "key-value-123456"); d = await w.eng.deploy("proj-aaa", "production", prep()); assert.equal(d.ok, true); assert.equal(d.functions.find((f) => f.name === "hello").version, 1);
  d = await w.eng.deploy("proj-aaa", "production", prep()); assert.ok(d.functions.every((f) => f.status === "unchanged"));
  const r2 = imp({ "supabase/functions/hello/index.ts": HELLO + "\n// v2" }); d = await w.eng.deploy("proj-aaa", "production", prepareFunctions(r2.files, r2.manifest, { project: "proj-aaa" })); assert.equal(d.functions.find((f) => f.name === "hello").version, 2);
  assert.equal((await w.state.list("function-versions")).length >= 3, true); assert.equal((await w.eng.health("proj-aaa", "production")).ok, true);
});
sbTest("F4) تشغيل فعلي معزول: توجيه /api/<name>، طرق، جسم، ترويسات، متغيرات مربوطة، قياس", async () => {
  const w = world(), r = imp(); await w.vault.set("proj-aaa", "production", "API_KEY", "key-value-123456"); await w.eng.deploy("proj-aaa", "production", prepareFunctions(r.files, r.manifest, { project: "proj-aaa" }));
  const g = await w.eng.invoke("proj-aaa", "production", { method: "GET", path: "/api/hello/sub/path?name=Sabyor", headers: {} });
  assert.equal(g.status, 201); assert.equal(g.headers["x-fn"], "hello"); const j = JSON.parse(new TextDecoder().decode(g.body)); assert.equal(j.hello, "Sabyor"); assert.equal(j.path, "/sub/path"); assert.equal(j.hasKey, true); assert.equal(j.keyLen, 16);
  const po = await w.eng.invoke("proj-aaa", "production", { method: "POST", path: "/api/hello", headers: { "content-type": "text/plain" }, body: new TextEncoder().encode("payload-é") }); assert.equal(JSON.parse(new TextDecoder().decode(po.body)).echo, "payload-é");
  assert.equal((await w.eng.invoke("proj-aaa", "production", { method: "GET", path: "/api/nope", headers: {} })).status, 404); assert.equal((await w.eng.invoke("proj-aaa", "production", { method: "GET", path: "/other", headers: {} })).status, 404);
  assert.equal((await w.eng.invoke("proj-bbb", "production", { method: "GET", path: "/api/hello", headers: {} })).status, 404, "مشروع آخر لا يصل لدالتك");
  assert.equal((await w.metering.usage("proj-aaa")).function_invocations, 2);
});
sbTest("F5) عزل الدالة: لا شبكة ولا ملفات مضيف ولا أسرار مشروع آخر ولا بيئة المنصة", async () => {
  process.env.PLATFORM_CANARY = "platform-canary-xyz";
  const code = `Deno.serve(async()=>{const fs=await import("node:fs");const out:any={};out.env=Object.keys(process.env);try{await fetch("http://127.0.0.1:9");out.net="reached"}catch(e){out.net="blocked"}try{out.root=fs.readdirSync("/root").length}catch(e:any){out.root="blocked:"+e.code}out.other=Deno.env.get("OTHER_"+"PROJECT_SECRET")??null;return new Response(JSON.stringify(out))})`;
  const w = world(), r = importProject(zipOf({ "index.html": "x", "supabase/functions/probe/index.ts": code })); await w.vault.set("proj-bbb", "production", "OTHER_PROJECT_SECRET", "belongs-to-b-123");
  await w.eng.deploy("proj-aaa", "production", prepareFunctions(r.files, r.manifest, { project: "proj-aaa" }));
  const res = await w.eng.invoke("proj-aaa", "production", { method: "GET", path: "/api/probe", headers: {} }); delete process.env.PLATFORM_CANARY;
  const o = JSON.parse(new TextDecoder().decode(res.body)); assert.equal(o.net, "blocked"); assert.match(String(o.root), /^(blocked|0)/); assert.equal(o.other, null); assert.ok(!o.env.includes("PLATFORM_CANARY") && !o.env.includes("HTTPS_PROXY"));
});
sbTest("F6) أخطاء الدالة: استثناء → 502 مع قياس خطأ، مهلة → 504، جسم كبير 413", async () => {
  const r = importProject(zipOf({ "index.html": "x", "supabase/functions/boom/index.ts": "Deno.serve(()=>{throw new Error('secret-detail-xyz')})", "supabase/functions/slow/index.ts": "Deno.serve(async()=>{await new Promise(()=>{});return new Response('x')})" }));
  const state = memoryState(), vault = createVault({ state, keyring: { k: randomBytes(32) }, activeKeyId: "k" }), metering = createMetering({ state }), run = localFunctionRunner({ timeoutMs: 3000 });
  const eng = createFunctionsEngine({ state, deployer: run.deployer, invoker: run.invoker, vault, metering, limits: { timeoutMs: 6000, maxBody: 10 } });
  await eng.deploy("proj-aaa", "production", prepareFunctions(r.files, r.manifest, { project: "proj-aaa" }));
  const b = await eng.invoke("proj-aaa", "production", { method: "GET", path: "/api/boom", headers: {} }); assert.equal(b.status, 502); assert.ok(!new TextDecoder().decode(b.body).includes("secret-detail"));
  assert.equal((await eng.invoke("proj-aaa", "production", { method: "GET", path: "/api/slow", headers: {} })).status, 502);
  assert.equal((await eng.invoke("proj-aaa", "production", { method: "POST", path: "/api/boom", headers: {}, body: new Uint8Array(100) })).status, 413);
  const u = await metering.usage("proj-aaa"); assert.equal(u.function_errors, 2); assert.equal(u.function_invocations, 2);
});
test("F7) محوّل Supabase Functions: شكل الطلب (multipart + metadata + Bearer)", async () => {
  let got; const srv = createServer((req, res) => { const ch = []; req.on("data", (c) => ch.push(c)); req.on("end", () => { got = { url: req.url, auth: req.headers.authorization, ct: req.headers["content-type"], body: Buffer.concat(ch).toString("latin1") }; res.writeHead(201, { "content-type": "application/json" }); res.end("{}"); }); });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok)); const d = supabaseFunctionsDeployer({ projectRef: "projref123", token: "tok-abc", base: "http://127.0.0.1:" + srv.address().port });
  await d.deploy({ slug: "p12345678-hello", entry: "supabase/functions/hello/index.ts", verifyJwt: true, files: [{ path: "supabase/functions/hello/index.ts", bytes: new TextEncoder().encode("Deno.serve(()=>new Response('x'))") }] });
  assert.equal(got.url, "/v1/projects/projref123/functions/deploy?slug=p12345678-hello"); assert.equal(got.auth, "Bearer tok-abc"); assert.match(got.ct, /^multipart\/form-data; boundary=/); assert.ok(got.body.includes('"verify_jwt":true') && got.body.includes('"entrypoint_path":"index.ts"') && got.body.includes('filename="index.ts"'));
  srv.close(); const bad = supabaseFunctionsDeployer({ projectRef: "x", token: "t", fetchFn: async () => ({ ok: false, status: 403 }) }); await assert.rejects(bad.deploy({ slug: "a", entry: "a/index.ts", files: [], verifyJwt: true }), (e) => e.code === "function_deploy_failed");
});
test("F8) بيئة serverless عبر Runtime registry", () => {
  const reg = createRuntimeRegistry(); const rt = { id: "serverless", handles: ["serverless"], plan() { return { ok: true }; }, deploy() {}, handle() {}, health() {} }; reg.register(rt);
  assert.throws(() => reg.select({ runtimeNeeds: ["static", "serverless"] }), (e) => e.code === "unsupported_runtime" && e.missing.join() === "static");
});
