/* اختبارات التكامل الـ18 لمحرّك المنصة: كل سيناريو يمرّ عبر المُنسِّق الحقيقي (استيراد ← فحص ← بناء معزول ← نشر ← نطاق ← صحة) أو الوحدات الحقيقية.
   لا اتصال بأي خدمة حيّة: تخزين ذاكرة/ملفات، Postgres محلي مؤقت، DNS/SSL محاكيان، مُنفِّذ دوال محلي معزول. */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHosting } from "../src/hosting.mjs";
import { createRuntimeRegistry } from "../src/runtime.mjs";
import { staticRuntime } from "../src/runtimes/static.mjs";
import { serverlessRuntime } from "../src/runtimes/serverless.mjs";
import { databaseRuntime } from "../src/runtimes/database.mjs";
import { createVault } from "../src/vault.mjs";
import { createMetering } from "../src/metering.mjs";
import { createDomains } from "../src/domains.mjs";
import { createFunctionsEngine, localFunctionRunner } from "../src/functions.mjs";
import { createDatabaseEngine, schemaFor } from "../src/database.mjs";
import { createBackendServices } from "../src/services.mjs";
import { createPipeline } from "../src/pipeline.mjs";
import { createGateway } from "../src/gateway.mjs";
import { detectSandbox } from "../src/build.mjs";
import { memoryState } from "../src/state.mjs";
import { memoryStorage } from "../src/storage.mjs";
import { zipOf, makeZip } from "./helpers/zipbuilder.mjs";
import { startPg } from "./helpers/pgserver.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = resolve(HERE, "../../..");
const SB = detectSandbox(), sbTest = SB.available ? test : (n, f) => test(n + " [تخطّي: الصندوق غير متاح]", { skip: true }, f);
const pgs = startPg({ dir: "/tmp/core-int-pg", port: 55761, dbs: ["customers"] }); after(() => pgs?.stop());
const pgTest = pgs && SB.available ? test : (n, f) => test(n + " [تخطّي: Postgres/الصندوق غير متاح]", { skip: true }, f);
const dec = new TextDecoder(), enc = new TextEncoder();
const HTML = (t) => `<!doctype html><html><head><meta charset="utf-8"><title>${t}</title></head><body><h1>${t}</h1></body></html>`;

function world({ storage = memoryStorage(), withDb = false, media = null, buildOpts = {} } = {}) {
  const state = memoryState(), hosting = createHosting({ storage }), vault = createVault({ state, keyring: { k: randomBytes(32) }, activeKeyId: "k" }), metering = createMetering({ state });
  const dns = { txt: new Map(), cname: new Map() }, ssl = { st: new Map(), async issue(h) { this.st.set(h, "pending"); return { ref: "r-" + h }; }, async status(h) { return { state: this.st.get(h) }; } };
  const domains = createDomains({ state, secret: "integration-domain-secret-123456", sslProvider: ssl, resolver: { async resolveTxt(n) { if (!dns.txt.has(n)) throw new Error("ENOTFOUND"); return [dns.txt.get(n)]; }, async resolveCname(n) { if (!dns.cname.has(n)) throw new Error("ENODATA"); return [dns.cname.get(n)]; } } });
  const run = localFunctionRunner(), functions = createFunctionsEngine({ state, deployer: run.deployer, invoker: run.invoker, vault, metering, limits: { timeoutMs: 15000 } });
  const registry = createRuntimeRegistry(); registry.register(staticRuntime({ hosting })); registry.register(serverlessRuntime({ functions }));
  let database = null; if (withDb) { const admin = pgs.admin("customers"); admin.run(`do $$ declare r record; begin for r in select nspname from pg_namespace where nspname ~ '^p_[0-9a-f]{12}$' or nspname in ('platform_core_db','platform_core_db_ext') loop execute format('drop schema %I cascade', r.nspname); end loop; for r in select rolname from pg_roles where rolname ~ '^p_[0-9a-f]{12}_app$' loop execute format('drop owned by %I', r.rolname); execute format('drop role %I', r.rolname); end loop; end $$;`); database = createDatabaseEngine({ admin, state, vault, storage: memoryStorage(), conn: { host: "db.internal", port: 5432, db: "customers" } }); }
  const services = createBackendServices({ database, mediaUrl: "https://media.example/functions/v1/media-engine" });
  if (database) registry.register(databaseRuntime({ services, database }));
  const pipeline = createPipeline({ state, registry, vault, metering, domains, services, hosting, functions, media, buildOpts });
  const gateway = createGateway({ domains, functions, hosting });
  return { state, storage, hosting, vault, metering, domains, dns, ssl, functions, registry, database, services, pipeline, gateway, run: (o) => pipeline.run({ env: "production", plan: "free", ...o }) };
}
const body = (r) => dec.decode(r.body);
const get = (w, host, path, extra = {}) => w.gateway.handle(host, { method: "GET", path, headers: {}, ...extra });
const stageOf = (r, n) => r.stages.find((s) => s.name === n);
const asRole = (project, sql) => spawnSync(pgs.runAs ? "runuser" : `${pgs.bin}/psql`, [...(pgs.runAs ? ["-u", pgs.runAs, "--", `${pgs.bin}/psql`] : []), "-h", pgs.dir, "-p", "55761", "-U", `${schemaFor(project)}_app`, "-d", "customers", "-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });

test("I1) ZIP ثابت → حي: كل المراحل بالترتيب، نطاق فرعي، قياس", async () => {
  const w = world(), r = await w.run({ project: "static-demo", subdomain: "static-demo", zip: zipOf({ "index.html": HTML("Hello"), "css/style.css": "body{color:red}", "img/logo.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>" }) });
  assert.equal(r.ok, true, JSON.stringify(r.error || r.stages.filter((s) => s.status === "failed"))); assert.equal(r.status, "live"); assert.equal(r.url, "https://static-demo.sabyor.com");
  assert.deepEqual(r.stages.map((s) => s.name), ["import", "scan", "limits", "runtime_select", "secrets", "build", "plan", "deploy:static", "domain", "health"]);
  assert.equal(stageOf(r, "build").detail.executed, false); assert.match(r.version, /^v/);
  const u = await w.metering.usage("static-demo"); assert.equal(u.deployments, 1); assert.ok(u.storage_bytes > 0);
  assert.equal((await get(w, "static-demo.sabyor.com", "/")).status, 200); assert.match(body(await get(w, "static-demo.sabyor.com", "/")), /Hello/); assert.equal((await get(w, "static-demo.sabyor.com", "/css/style.css")).headers["Content-Type"].split(";")[0], "text/css");
});
test("I2) React/Vite حقيقي عبر المُنسِّق (تثبيت npm + بناء معزول بلا شبكة + SPA)", { timeout: 300000 }, async (t) => {
  const reg = spawnSync("npm", ["view", "vite", "version"], { timeout: 40000, encoding: "utf8" }); if (!SB.available || reg.status !== 0) return t.skip(SB.available ? "سجل npm غير متاح" : "الصندوق غير متاح");
  const pass = Object.fromEntries(["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy"].filter((k) => process.env[k]).map((k) => [k, process.env[k]])), ca = [process.env.NODE_EXTRA_CA_CERTS, "/root/.ccr/ca-bundle.crt"].find((p) => p && existsSync(p)) || null;
  const w = world({ buildOpts: { passInstallEnv: pass, caFile: ca, limits: { installTimeoutMs: 240000, buildTimeoutMs: 120000 } } });
  const z = zipOf({ "package.json": JSON.stringify({ name: "demo-react", private: true, scripts: { build: "vite build" }, dependencies: { react: "18.3.1", "react-dom": "18.3.1" }, devDependencies: { vite: "5.4.10", "@vitejs/plugin-react": "4.3.3" } }), "index.html": '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>', "src/main.jsx": "import React from 'react';import {createRoot} from 'react-dom/client';createRoot(document.getElementById('root')).render(<h1>Sabyor React</h1>)", "vite.config.js": "import {defineConfig} from 'vite';import react from '@vitejs/plugin-react';export default defineConfig({plugins:[react()]})" });
  const r = await w.run({ project: "react-demo", subdomain: "react-demo", zip: z }); assert.equal(r.ok, true, JSON.stringify(r.error || r.stages.filter((s) => s.status === "failed")).slice(0, 800));
  assert.equal(stageOf(r, "import").detail.framework, "vite-react"); assert.equal(stageOf(r, "build").detail.executed, true);
  assert.equal((await get(w, "react-demo.sabyor.com", "/some/client/route")).status, 200); assert.ok((await w.metering.usage("react-demo")).build_minutes > 0);
});
test("I3) مشاريع غير مدعومة: تُرفض بشرح واضح وبلا أي أثر", async () => {
  const w = world();
  for (const [name, files, reason] of [["next-server", { "package.json": JSON.stringify({ name: "n", scripts: { build: "next build", start: "next start" }, dependencies: { next: "14.2.0", react: "18", "react-dom": "18" } }), "next.config.js": "module.exports={}", "app/page.tsx": "export default ()=>null" }, "needs_container_runtime"], ["express", { "package.json": JSON.stringify({ name: "e", scripts: { start: "node server.js" }, dependencies: { express: "4.19.0" } }), "server.js": "require('express')().listen(3000)" }, "needs_container_runtime"], ["empty", { "README.md": "no project" }, null]]) {
    const r = await w.run({ project: "unsup-" + name, zip: zipOf(files) }); assert.equal(r.ok, false, name); assert.ok(["unsupported", "failed"].includes(r.status), name + ":" + r.status);
    if (reason) { assert.equal(r.status, "unsupported"); assert.ok(r.error.reasons.includes(reason) || /Container|خادم/.test(r.error.message), name + JSON.stringify(r.error)); }
    assert.equal((await w.storage.list("unsup-" + name + "/")).length, 0, "لا ملفات منشورة");
  }
  assert.equal((await w.state.list("domains")).length, 0);
});
test("I4) ZIP خبيث: قنبلة، تنفيذي، رابط رمزي، CRC، تشفير — تُحجب كلها بلا أثر", async () => {
  const w = world(), bad = {
    bomb: makeZip([{ name: "index.html", data: "x".repeat(100), usize: 3_000_000_000, csize: 20 }]),
    exe: zipOf({ "index.html": "x", "tool.exe": "MZ\x90\x00" + "A".repeat(80), "bin/run": "\x7fELF" + "B".repeat(80) }),
    symlink: makeZip([{ name: "index.html", data: "x" }, { name: "evil", data: "/etc/passwd", mode: 0o120777 }]),
    crc: makeZip([{ name: "index.html", data: "hello", crc: 12345 }]),
    encrypted: makeZip([{ name: "index.html", data: "x", flags: 1 }]),
    garbage: new Uint8Array(randomBytes(500)),
  };
  for (const [k, z] of Object.entries(bad)) { const r = await w.run({ project: "evil-" + k, zip: z }); assert.equal(r.ok, false, k); assert.equal(r.status, "failed", k); assert.equal(stageOf(r, "import").status, "failed", k); assert.equal((await w.storage.list("evil-" + k + "/")).length, 0, k + ": لا أثر"); }
  assert.equal((await w.state.list("domains")).length + (await w.state.list("db")).length, 0);
});
test("I5) تسلّل المسارات: داخل الأرشيف ووقت التقديم", async () => {
  const w = world();
  for (const name of ["../escape.html", "a/../../b.html", "/abs.html", "C:\\win.html", "a/..\\b.html", "ok/./x.html\0.png"]) { const r = await w.run({ project: "trav", zip: makeZip([{ name: "index.html", data: HTML("t") }, { name, data: "pwn" }]) }); assert.equal(r.ok, false, JSON.stringify(name)); }
  assert.equal((await w.storage.list("trav/")).length, 0);
  await w.run({ project: "trav-ok", subdomain: "trav-ok", zip: zipOf({ "index.html": HTML("ok"), "secret-neighbor.txt": "N" }) }); await w.run({ project: "trav-nb", subdomain: "trav-nb", zip: zipOf({ "index.html": HTML("nb"), "private.txt": "NEIGHBOR-ONLY" }) });
  for (const p of ["/../trav-nb/private.txt", "/%2e%2e/trav-nb/private.txt", "/..%2f..%2ftrav-nb/private.txt", "/.live.json", "/.v/", "/.deploy.json", "/a/../../trav-nb/private.txt", "/%00", "//trav-nb/private.txt"]) { const r = await get(w, "trav-ok.sabyor.com", p); assert.ok(!body(r).includes("NEIGHBOR-ONLY") && !/"version"/.test(body(r)), p); assert.ok([200, 400, 403, 404].includes(r.status), p + r.status); }
});
test("I6) تسرّب .env: لا يُستورد ولا يُنشر ولا يظهر في التقرير أو الحالة", async () => {
  const SEC = "sk_live_" + "A1b2C3d4E5f6G7h8I9j0K1l2", w = world();
  const r = await w.run({ project: "envleak", subdomain: "envleak", zip: zipOf({ "index.html": HTML("e"), ".env": `STRIPE_KEY=${SEC}\nDB_PASS=hunter2-hunter2`, ".env.production": "TOKEN=zzz-zzz-zzz-zzz", "app.js": `const k="${SEC}"; console.log(k)` }) });
  assert.equal(r.ok, true, JSON.stringify(r.error || r.needs || r.stages.filter((s) => s.status !== "ok"))); assert.equal(stageOf(r, "scan").status, "warning");
  const keys = await w.storage.list("envleak/"); assert.ok(!keys.some((k) => /(^|\/)\.env($|\.)/.test(k) && !k.endsWith(".env.example")), "لا ملفات .env منشورة"); assert.ok(!keys.some((k) => k.endsWith("app.js")), "المصدر الحاوي لسرّ استُبعد من النشر");
  for (const k of keys.filter((k) => !k.includes(".deploy.json"))) assert.ok(!dec.decode((await w.storage.get(k)).bytes).includes(SEC), k);
  const dump = JSON.stringify(r) + JSON.stringify(await w.state.list("deployments")); assert.ok(!dump.includes(SEC) && !dump.includes("hunter2"), "لا قيمة سرّية في التقرير/الحالة"); assert.equal((await get(w, "envleak.sabyor.com", "/.env")).status, 404); assert.equal((await get(w, "envleak.sabyor.com", "/app.js")).status, 404);
  assert.deepEqual((await w.vault.names("envleak", "production")).map((n) => n.name), [], "قيم .env لم تدخل الخزنة تلقائياً");
});
sbTest("I7) البناء معزول فعلاً: بلا شبكة، بيئة نظيفة، لا ملفات مضيف، ولا سكربت تثبيت", async () => {
  process.env.HOST_CANARY = "host-canary-zzz"; const w = world();
  const build = `import fs from "node:fs";const o={env:Object.keys(process.env),postinstall:fs.existsSync("POSTINSTALL_RAN")};try{await fetch("http://127.0.0.1:9");o.net="reached"}catch{o.net="blocked"}try{o.root=fs.readdirSync("/root").length}catch{o.root="blocked"}try{o.passwd=fs.readFileSync("/etc/shadow","utf8").length}catch{o.passwd="blocked"}const pids=fs.readdirSync("/proc").filter(x=>/^\\d+$/.test(x));o.procs=pids.length;o.environ=false;for(const p of pids){try{if(fs.readFileSync("/proc/"+p+"/environ","utf8").includes("host-canary-zzz"))o.environ=true}catch{}}fs.mkdirSync("dist",{recursive:true});fs.writeFileSync("dist/index.html","<html>built</html>");fs.writeFileSync("dist/probe.json",JSON.stringify(o))`;
  const r = await w.run({ project: "isolated", subdomain: "isolated", zip: zipOf({ "package.json": JSON.stringify({ name: "iso", private: true, scripts: { build: "node build.mjs", postinstall: "touch POSTINSTALL_RAN" } }), "build.mjs": build }) }); delete process.env.HOST_CANARY;
  assert.equal(r.ok, true, JSON.stringify(r.error || r.stages.filter((s) => s.status === "failed")) + JSON.stringify(r.error?.logTail || "").slice(0, 600)); assert.equal(stageOf(r, "build").detail.executed, true);
  const o = JSON.parse(body(await get(w, "isolated.sabyor.com", "/probe.json"))); assert.equal(o.net, "blocked"); assert.match(String(o.root), /^(blocked|0)/); assert.match(String(o.passwd), /^(blocked|0)$/, "/etc/shadow غير مقروء"); assert.equal(o.environ, false, "بيئات عمليات المضيف غير مقروءة"); assert.ok(o.procs < 20, "عمليات المضيف غير مرئية: " + o.procs); assert.equal(o.postinstall, false); assert.ok(!o.env.includes("HOST_CANARY") && !o.env.some((k) => /^(https?_proxy|all_proxy|npm_token|.*(token|secret|password|api_?key))$/i.test(k)), JSON.stringify(o.env));
  const bad = await w.run({ project: "build-fail", zip: zipOf({ "package.json": JSON.stringify({ name: "x", scripts: { build: "node -e \"process.exit(3)\"" } }) }) }); assert.equal(bad.status, "failed"); assert.equal(stageOf(bad, "build").status, "failed"); assert.equal((await w.storage.list("build-fail/")).length, 0, "بناء فاشل لا يمسّ البنية");
});
test("I8) النشر الثابت: إصدارات غير قابلة للتغيير + مؤشر live + ترويسات التخزين المؤقت", async () => {
  const w = world(), r = await w.run({ project: "st8", subdomain: "st8", zip: zipOf({ "index.html": HTML("v1"), "app.123.js": "console.log(1)" }) });
  const keys = await w.storage.list("st8/"); assert.ok(keys.includes("st8/.live.json") && keys.some((k) => k.startsWith(`st8/.v/${r.version}/index.html`)) && keys.some((k) => k.includes(`.v/${r.version}/.deploy.json`)));
  const live = JSON.parse(dec.decode((await w.storage.get("st8/.live.json")).bytes)); assert.equal(live.version, r.version);
  const idx = await get(w, "st8.sabyor.com", "/"), js = await get(w, "st8.sabyor.com", "/app.123.js"); assert.ok(idx.headers.ETag && /no-cache|max-age=0|must-revalidate/.test(idx.headers["Cache-Control"] || "")); assert.equal((await get(w, "st8.sabyor.com", "/", { headers: { "if-none-match": idx.headers.ETag } })).status, 304); assert.ok(js.status === 200);
  const same = await w.run({ project: "st8", zip: zipOf({ "index.html": HTML("v1"), "app.123.js": "console.log(1)" }) }); assert.equal(same.version, r.version, "نفس المحتوى = لا إصدار جديد (dedupe)");
});
test("I9) التوجيه: مضيف → مشروع، عزل بين مشروعين، مضيف مجهول، /api للدوال فقط", async () => {
  const w = world(); for (const n of ["site-a", "site-b"]) await w.run({ project: n, subdomain: n, zip: zipOf({ "index.html": HTML(n), [n + "-only.txt"]: n.toUpperCase() }) });
  assert.match(body(await get(w, "site-a.sabyor.com", "/")), /site-a/); assert.match(body(await get(w, "site-b.sabyor.com", "/")), /site-b/);
  assert.equal(body(await get(w, "site-a.sabyor.com", "/site-a-only.txt")), "SITE-A"); assert.equal((await get(w, "site-a.sabyor.com", "/site-b-only.txt")).status, 404);
  assert.equal((await get(w, "nobody.sabyor.com", "/")).status, 404); assert.equal((await get(w, "SITE-A.SABYOR.COM:443", "/")).status, 200); assert.equal((await get(w, "site-a.sabyor.com", "/api/anything")).status, 404);
  assert.equal((await w.gateway.handle("site-a.sabyor.com", { method: "POST", path: "/", headers: {} })).status, 405);
});
test("I10) إصدار جديد ثم تراجع: المحتوى يعود، والإصدار الأقدم يبقى", async () => {
  const w = world(), a = await w.run({ project: "ver", subdomain: "ver", zip: zipOf({ "index.html": HTML("one") }) }); await new Promise((ok) => setTimeout(ok, 5));
  const b = await w.run({ project: "ver", zip: zipOf({ "index.html": HTML("two") }) }); assert.notEqual(a.version, b.version); assert.match(body(await get(w, "ver.sabyor.com", "/")), /two/);
  const rb = await w.hosting.rollback("ver", a.version); assert.equal(rb.ok, true); assert.match(body(await get(w, "ver.sabyor.com", "/")), /one/);
  await assert.rejects(w.hosting.rollback("ver", "v-nonexistent"), (e) => e.code === "version_missing"); assert.match(body(await get(w, "ver.sabyor.com", "/")), /one/, "تراجع فاشل لا يغيّر الحالة"); assert.equal((await w.metering.usage("ver")).deployments, 2);
});
sbTest("I11) دالة serverless: تنتظر السرّ ولا تخترعه، ثم تعمل عبر /api/ مع المتغيّر المربوط", async () => {
  const w = world(), z = zipOf({ "index.html": HTML("fn"), "supabase/functions/hello/index.ts": 'Deno.serve((req)=>{const k=Deno.env.get("STRIPE_API_KEY");return new Response(JSON.stringify({hello:new URL(req.url).searchParams.get("n"),hasKey:!!k,len:k?.length??0}),{headers:{"content-type":"application/json"}})})', ".env.example": "STRIPE_API_KEY=" });
  const r1 = await w.run({ project: "fn-app", subdomain: "fn-app", zip: z }); assert.equal(r1.status, "needs_secrets"); assert.deepEqual(r1.needs.customerMustProvide.map((x) => x.name), ["STRIPE_API_KEY"]); assert.equal((await w.storage.list("fn-app/")).length, 0, "لم يُفعَّل شيء");
  await w.vault.set("fn-app", "production", "STRIPE_API_KEY", "sk_test_value_0123456789"); const r2 = await w.run({ project: "fn-app", subdomain: "fn-app", zip: z });
  assert.equal(r2.ok, true, JSON.stringify(r2.error || r2.needs || r2.stages.filter((s) => s.status !== "ok"))); assert.deepEqual(r2.stages.map((s) => s.name).filter((n) => n.startsWith("deploy")), ["deploy:serverless", "deploy:static"]);
  const j = JSON.parse(body(await get(w, "fn-app.sabyor.com", "/api/hello?n=Sabyor"))); assert.deepEqual(j, { hello: "Sabyor", hasKey: true, len: 24 }); assert.equal((await get(w, "fn-app.sabyor.com", "/api/missing")).status, 404);
  assert.equal(JSON.stringify(r2).includes("sk_test_value"), false); assert.ok((await w.metering.usage("fn-app")).function_invocations >= 1);
});
pgTest("I12) هجرة قاعدة على بيئة اختبار: مخطّط ودور ودفتر وURL مولَّد، وإعادة التشغيل لا تعيد التطبيق", async () => {
  const w = world({ withDb: true }), z = zipOf({ "index.html": HTML("db"), "supabase/migrations/001_init.sql": "create table public.notes(id serial primary key, body text not null); insert into public.notes(body) values ('hello');", "supabase/migrations/002_more.sql": "alter table public.notes add column done boolean default false;" });
  const r = await w.run({ project: "db-app", subdomain: "db-app", zip: z }); assert.equal(r.ok, true, JSON.stringify(r.error || r.stages.filter((s) => s.status === "failed"))); assert.equal(stageOf(r, "deploy:database").detail.applied, 2);
  const S = schemaFor("db-app"), a = pgs.admin("customers"); assert.equal(a.query(`select count(*)::int c from ${S}.notes`)[0].c, 1); assert.equal(a.query(`select count(*)::int c from information_schema.columns where table_schema='${S}' and table_name='notes' and column_name='done'`)[0].c, 1);
  assert.equal(a.query("select count(*)::int c from information_schema.tables where table_schema='public' and table_name='notes'")[0].c, 0); assert.equal((await w.vault.names("db-app", "production")).filter((n) => n.name === "DATABASE_URL" && n.generated).length, 1);
  const again = await w.run({ project: "db-app", zip: z }); assert.equal(stageOf(again, "deploy:database").detail.applied, 0);
  const bad = await w.run({ project: "db-bad", zip: zipOf({ "index.html": HTML("x"), "supabase/migrations/001.sql": "create role hacker superuser;" }) }); assert.equal(bad.status, "failed"); assert.equal(bad.error.code, "migration_blocked"); assert.equal((await w.storage.list("db-bad/")).length, 0, "هجرة محظورة لا تُفعِّل موقعاً");
  const destructive = await w.run({ project: "db-app", zip: zipOf({ "index.html": HTML("x2"), "supabase/migrations/001_init.sql": "create table public.notes(id serial primary key, body text not null); insert into public.notes(body) values ('hello');", "supabase/migrations/002_more.sql": "alter table public.notes add column done boolean default false;", "supabase/migrations/003_drop.sql": "drop table public.notes;" }) }); assert.equal(destructive.error.code, "migration_destructive"); assert.equal(a.query(`select count(*)::int c from ${S}.notes`)[0].c, 1, "البيانات سليمة");
});
pgTest("I13) عزل المستأجرين: قاعدة وملفات ودوال وأسرار مشروعين", async () => {
  const w = world({ withDb: true }), us = (n) => n.replace("-", "_");
  const mk = (n, dynamic) => zipOf({ "index.html": HTML(n), [n + ".txt"]: n, [`supabase/migrations/001.sql`]: `create table public.t_${us(n)}(v text); insert into public.t_${us(n)} values ('${n}-data');`, "supabase/functions/who/index.ts": `Deno.serve(()=>new Response(JSON.stringify({me:"${n}",other:Deno.env.get(${dynamic ? '"ONLY_B_"+"SECRET"' : '"ONLY_B_SECRET"'})??null})))` });
  await w.vault.set("tenant-b", "production", "ONLY_B_SECRET", "b-secret-value-123");                                   // سرّ B فقط؛ A يحاول قراءته باسم ديناميكي
  for (const [n, dyn] of [["tenant-a", true], ["tenant-b", false]]) { const r = await w.run({ project: n, subdomain: n, zip: mk(n, dyn) }); assert.equal(r.ok, true, n + JSON.stringify(r.error || r.needs || "")); }
  assert.equal(asRole("tenant-a", "select v from t_tenant_a").stdout.trim(), "tenant-a-data"); const cross = asRole("tenant-a", `select v from ${schemaFor("tenant-b")}.t_tenant_b`); assert.notEqual(cross.status, 0); assert.match(cross.stderr, /permission denied/);
  assert.notEqual(asRole("tenant-b", "select * from platform_core_db.migrations").status, 0);
  assert.equal((await get(w, "tenant-a.sabyor.com", "/tenant-b.txt")).status, 404); assert.equal(JSON.parse(body(await get(w, "tenant-a.sabyor.com", "/api/who"))).other, null, "A لا يرى سرّ B"); assert.equal(JSON.parse(body(await get(w, "tenant-b.sabyor.com", "/api/who"))).other, "b-secret-value-123");
  assert.deepEqual((await w.vault.names("tenant-a", "production")).map((n) => n.name).sort(), ["DATABASE_URL"]); assert.notEqual(schemaFor("tenant-a"), schemaFor("tenant-b"));
});
sbTest("I14) عزل الأسرار: لا تظهر في البناء ولا التقارير ولا الحالة ولا التخزين، ولا تُقرأ عبر مشروع آخر", async () => {
  const SEC = "super-secret-value-9f8e7d6c5b", w = world();
  await w.vault.set("sec-app", "production", "VITE_PUBLIC_NAME", "PublicName"); await w.vault.set("sec-app", "production", "DB_PASSWORD", SEC); await w.vault.set("other-app", "production", "VITE_PUBLIC_NAME", "OtherName");
  const buildJs = `import fs from"node:fs";fs.mkdirSync("dist",{recursive:true});fs.writeFileSync("dist/index.html","<html>"+(process.env.VITE_PUBLIC_NAME||"none")+"|"+Object.keys(process.env).filter(k=>/SECRET|PASSWORD|DB_/.test(k)).join(",")+"</html>")`;
  const z = zipOf({ "package.json": JSON.stringify({ name: "s", scripts: { build: "node build.mjs" } }), "build.mjs": buildJs, ".env.example": "VITE_PUBLIC_NAME=\nDB_PASSWORD=\n" });
  const r = await w.run({ project: "sec-app", subdomain: "sec-app", zip: z }); assert.equal(r.status, "live", JSON.stringify(r.error || r.needs || "")); const page = body(await get(w, "sec-app.sabyor.com", "/")); assert.ok(page.includes("PublicName|") && !page.includes("DB_PASSWORD") && !page.includes(SEC), page);
  const everything = JSON.stringify(r) + JSON.stringify(await w.state.list("deployments")) + JSON.stringify(await w.state.list("functions")); assert.ok(!everything.includes(SEC)); for (const k of await w.storage.list("sec-app/")) assert.ok(!dec.decode((await w.storage.get(k)).bytes).includes(SEC), k);
  const raw = JSON.stringify(await w.state.list("secrets:sec-app:production").catch(() => [])) + JSON.stringify([...(await w.state.list("vault:sec-app:production").catch(() => []))]); assert.ok(!raw.includes(SEC), "مخزَّن مشفّراً فقط");
  assert.equal((await w.vault.names("other-app", "production")).some((n) => n.name === "DB_PASSWORD"), false); assert.equal((await w.vault.resolveForRuntime("other-app", "production", ["DB_PASSWORD"])).missing.length, 1);
});
test("I15) ربط نطاق تجريبي: نطاق فرعي فوري، ومخصّص بتحقق DNS ثم SSL ثم يخدم", async () => {
  const w = world(), r = await w.run({ project: "dom-app", subdomain: "dom-app", customDomain: "www.shop-test.example", zip: zipOf({ "index.html": HTML("dom") }) }); assert.equal(r.ok, true); const rec = r.domains.custom.dns;
  assert.equal((await get(w, "www.shop-test.example", "/")).status, 404, "قبل التحقق لا يخدم"); assert.equal((await w.domains.verify("dom-app", "www.shop-test.example")).status, "pending_dns");
  w.dns.txt.set(rec.txt.name, rec.txt.value); w.dns.cname.set("www.shop-test.example", "cname.sabyor.com"); assert.equal((await w.domains.verify("dom-app", "www.shop-test.example")).status, "ssl_pending"); assert.equal((await get(w, "www.shop-test.example", "/")).status, 404, "قبل SSL لا يخدم");
  w.ssl.st.set("www.shop-test.example", "active"); assert.equal((await w.domains.refreshSsl("dom-app", "www.shop-test.example")).status, "active"); assert.match(body(await get(w, "www.shop-test.example", "/")), /dom/);
  assert.ok((await w.domains.exportRoutes()).some((x) => x.host === "www.shop-test.example" && x.project === "dom-app")); const hijack = await w.run({ project: "other-app", customDomain: "www.shop-test.example", zip: zipOf({ "index.html": HTML("x") }) }); assert.equal(hijack.status, "failed"); assert.equal(hijack.error.code, "domain_conflict");
});
test("I16) فحص الصحة بعد النشر: نشر معطوب لا يُفعَّل ويبقى الإصدار السليم", async () => {
  const flaky = memoryStorage(), real = flaky.put.bind(flaky); let drop = false; flaky.put = async (k, v, o) => { if (drop && /\/\.v\/[^/]+\/style\.css$/.test(k)) return; return real(k, v, o); };
  const w = world({ storage: flaky }), good = await w.run({ project: "health", subdomain: "health", zip: zipOf({ "index.html": HTML("good"), "style.css": "a{}" }) }); assert.equal(good.ok, true); assert.ok(stageOf(good, "health").detail.checks.every((c) => c.ok));
  drop = true; const bad = await w.run({ project: "health", zip: zipOf({ "index.html": HTML("BAD"), "style.css": "b{}" }) }); assert.equal(bad.ok, false); assert.equal(bad.error.code, "unhealthy"); drop = false;
  assert.match(body(await get(w, "health.sabyor.com", "/")), /good/, "الإصدار السليم ما زال حيّاً"); assert.equal(JSON.parse(dec.decode((await w.storage.get("health/.live.json")).bytes)).version, good.version);
  assert.equal((await w.metering.usage("health")).deployments, 1, "الفاشل لا يُحتسب نشراً");
});
test("I17) التطبيقات القائمة لا تتأثر: لا استيراد منها ولا إليها، وحزمها تعمل", { timeout: 200000 }, async () => {
  const src = (d) => readdirSync(d, { recursive: true }).filter((f) => /\.(m?js|ts)$/.test(f) && !f.includes("node_modules")).map((f) => [f, readFileSync(join(d, f), "utf8")]);
  for (const [f, t] of src(join(REPO, "platform/core/src"))) for (const m of t.matchAll(/from\s+["'](\.\.?\/[^"']+)["']/g)) { const rel = m[1]; if (rel.startsWith("../..")) assert.ok(/^\.\.\/\.\.\/tenancy\/src\/address\.mjs$/.test(rel), `${f} يستورد خارج النواة: ${rel}`); }
  for (const dir of ["platform/tenancy", "platform/sabyor-router", "platform/supabase/functions", "platform/tools", "platform/gateway", "scripts", "lp"]) { const abs = join(REPO, dir); if (!existsSync(abs)) continue; for (const [f, t] of src(abs)) assert.ok(!/platform\/core|\.\.\/core\//.test(t), `${dir}/${f} يستورد من platform/core`); }
  for (const [cwd, args] of [["platform/tenancy", ["--test", "test/"]], ["platform/sabyor-router", ["--test", "test/"]]]) { if (!existsSync(join(REPO, cwd, "test"))) continue; const r = spawnSync("node", args, { cwd: join(REPO, cwd), encoding: "utf8", timeout: 150000 }); assert.equal(r.status, 0, `${cwd}: ${(r.stdout + r.stderr).slice(-600)}`); }
});
test("I18) Media Engine: لا تكرار للتخزين، تمرير env، حلّ مراجع asset:// عبره فقط، وفشل صريح بدونه", async () => {
  const coreSrc = src => src; const files = readdirSync(join(REPO, "platform/core/src"), { recursive: true }).filter((f) => f.endsWith(".mjs")).map((f) => readFileSync(join(REPO, "platform/core/src", f), "utf8")).join("\n");
  assert.ok(!/media_assets|media_variants|media_links|sabyor-media|media_claim/.test(files), "النواة لا تحمل منطق/جداول وسائط"); const w0 = world(); assert.equal(w0.services.platformEnv("p1").SABYOR_MEDIA_URL, "https://media.example/functions/v1/media-engine");
  const page = '<!doctype html><html><body><img src="asset://11111111-2222-3333-4444-555555555555/w640"></body></html>';
  const no = await w0.run({ project: "media-no", zip: zipOf({ "index.html": page }) }); assert.equal(no.status, "failed"); assert.equal(no.error.code, "media_unresolved"); assert.equal((await w0.storage.list("media-no/")).length, 0);
  const calls = []; const media = { async materialize(outputFiles, { project }) { calls.push(project); const out = new Map(); let refs = 0; for (const [p, u] of outputFiles) out.set(p, p === "index.html" ? enc.encode(dec.decode(u).replace(/asset:\/\/[0-9a-f-]+\/w640/g, () => (refs++, "https://media.example/sign/w640.webp?t=1"))) : u); return { files: out, refs }; } };
  const w = world({ media }), ok = await w.run({ project: "media-yes", subdomain: "media-yes", zip: zipOf({ "index.html": page }) }); assert.equal(ok.ok, true, JSON.stringify(ok.error)); assert.deepEqual(calls, ["media-yes"]); assert.ok(!body(await get(w, "media-yes.sabyor.com", "/")).includes("asset://")); assert.equal(stageOf(ok, "media").detail.refs, 1);
  const g = spawnSync("python3", [join(REPO, "platform/tools/media_site.py"), "guard", "/nonexistent-dir"], { encoding: "utf8" }); assert.ok(g.status !== null, "أداة النشر الحالية قابلة للتشغيل (لا نسخة ثانية منها في النواة)");
});
