import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importProject } from "../src/importer.mjs";
import { buildProject, detectSandbox, BUILD_LIMITS } from "../src/build.mjs";
import { createHosting, normalizeRequestPath } from "../src/hosting.mjs";
import { memoryStorage, supabaseStorage } from "../src/storage.mjs";
import { staticRuntime } from "../src/runtimes/static.mjs";
import { createRuntimeRegistry } from "../src/runtime.mjs";
import { zipOf } from "./helpers/zipbuilder.mjs";

const SB = detectSandbox();
const sbTest = SB.available ? test : (n, f) => test(n + " [تخطّي: الصندوق غير متاح هنا — " + SB.reason + "]", { skip: true }, f);
const proj = (extra = {}, script = "node build.js", pkg = {}) => importProject(zipOf({ "package.json": JSON.stringify({ name: "t", scripts: { build: script }, ...pkg }), "index.html": "<html></html>", ...extra }));
const wr = mkdtempSync(join(tmpdir(), "core-test-"));

test("B1) مشروع ثابت: لا تنفيذ ولا صندوق", async () => {
  const r = importProject(zipOf({ "index.html": "<h1>x</h1>", "a.css": "a{}" }));
  const b = await buildProject({ files: r.files, manifest: r.manifest, workRoot: wr, sandbox: { available: false } });
  assert.equal(b.ok, true); assert.equal(b.executed, false); assert.equal(b.outputFiles.size, 2);
});
test("B2) مشروع يحتاج بناءً بلا صندوق متاح ← رفض صريح بلا تشغيل", async () => {
  const r = proj({ "build.js": "require('fs').writeFileSync('/tmp/SHOULD_NOT_EXIST_" + process.pid + "','x')" });
  const b = await buildProject({ files: r.files, manifest: r.manifest, workRoot: wr, sandbox: { available: false } });
  assert.equal(b.ok, false); assert.equal(b.error.code, "sandbox_unavailable"); assert.equal(b.executed, false); assert.equal(existsSync("/tmp/SHOULD_NOT_EXIST_" + process.pid), false);
});
sbTest("B3) بناء حقيقي داخل الصندوق ينتج مخرجات", async () => {
  const r = proj({ "build.js": "const fs=require('fs');fs.mkdirSync('dist/assets',{recursive:true});fs.writeFileSync('dist/index.html','<html>'+process.env.VITE_PUB+'</html>');fs.writeFileSync('dist/assets/app-abcdef12.js','1')" });
  assert.equal(r.manifest.build.outputDir, "dist");
  const b = await buildProject({ files: r.files, manifest: r.manifest, workRoot: wr, env: { VITE_PUB: "pub-value" } });
  assert.equal(b.ok, true, JSON.stringify(b.error) + JSON.stringify(b.logs)); assert.equal(b.executed, true);
  assert.equal(new TextDecoder().decode(b.outputFiles.get("index.html")), "<html>pub-value</html>"); assert.ok(b.outputFiles.has("assets/app-abcdef12.js"));
  assert.deepEqual(readdirSync(wr).filter((n) => n.startsWith("sbx-build-")), [], "تنظيف مجلد العمل");
});
sbTest("B4) العزل: لا شبكة، لا أسرار بيئة، لا ملفات المضيف أو بناء آخر، لا كتابة تدوم", async () => {
  process.env.PLATFORM_SECRET_CANARY = "canary-secret-value-12345";
  const hostCanary = join(tmpdir(), "host-canary-" + process.pid + ".txt"); writeFileSync(hostCanary, "HOST-FILE");
  const sibling = mkdtempSync(join(tmpdir(), "sbx-build-other-")); writeFileSync(join(sibling, "secret.txt"), "OTHER-TENANT");
  const srv = createServer((_, res) => res.end("reachable")); await new Promise((ok) => srv.listen(0, "127.0.0.1", ok)); const port = srv.address().port;
  const probe = `const fs=require('fs'),net=require('net');const out={};
out.envKeys=Object.keys(process.env);out.canaryEnv=!!process.env.PLATFORM_SECRET_CANARY;
for(const [k,p] of Object.entries({host:${JSON.stringify(hostCanary)},sibling:${JSON.stringify(join(sibling, "secret.txt"))},root:'/root/.claude',home:'/home'})){try{out[k]=fs.readdirSync(p).length>0||fs.statSync(p).isFile()?'READABLE':'empty'}catch(e){out[k]='blocked:'+e.code}}
try{out.hostRead=fs.readFileSync(${JSON.stringify(hostCanary)},'utf8')}catch(e){out.hostRead='blocked:'+e.code}
fs.mkdirSync('dist',{recursive:true});
const s=net.connect(${port},'127.0.0.1');const done=(v)=>{out.net=v;fs.writeFileSync('dist/index.html','<p>'+JSON.stringify(out)+'</p>');process.exit(0)};
s.on('connect',()=>done('CONNECTED'));s.on('error',e=>done('blocked:'+e.code));setTimeout(()=>done('timeout'),3000);`;
  const r = proj({ "build.js": probe });
  const b = await buildProject({ files: r.files, manifest: r.manifest, workRoot: wr });
  srv.close();
  assert.equal(b.ok, true, JSON.stringify(b.error) + JSON.stringify(b.logs));
  const rep = JSON.parse(new TextDecoder().decode(b.outputFiles.get("index.html")).replace(/^<p>|<\/p>$/g, ""));
  assert.equal(rep.canaryEnv, false, "أسرار المنصة لا تصل للبناء"); assert.ok(!rep.envKeys.includes("PLATFORM_SECRET_CANARY"));
  assert.match(rep.net, /^blocked:/, "الشبكة معزولة: " + rep.net);
  assert.match(rep.hostRead, /^blocked:/); assert.equal(rep.sibling === "READABLE", false, "ملفات بناء آخر محجوبة"); assert.equal(rep.host === "READABLE", false);
  delete process.env.PLATFORM_SECRET_CANARY;
});
sbTest("B5) المهلة تقتل العملية وتُعيد build_timeout", async () => {
  const r = proj({ "build.js": "setInterval(()=>{},1000);while(true){}" });
  const t0 = Date.now(); const b = await buildProject({ files: r.files, manifest: r.manifest, workRoot: wr, limits: { buildTimeoutMs: 1500 } });
  assert.equal(b.ok, false); assert.equal(b.error.code, "build_timeout"); assert.ok(Date.now() - t0 < 8000);
});
sbTest("B6) فشل البناء: سجلّ مقتطع ومُنقّح من القيم السرية", async () => {
  const r = proj({ "build.js": "console.log('token is ' + process.env.VITE_KEY + ' and AKIAABCDEFGHIJKLMNOP');process.exit(2)" });
  const b = await buildProject({ files: r.files, manifest: r.manifest, workRoot: wr, env: { VITE_KEY: "my-very-secret-build-value" } });
  assert.equal(b.ok, false); assert.equal(b.error.code, "build_failed");
  const log = JSON.stringify(b.logs); assert.ok(!log.includes("my-very-secret-build-value") && !log.includes("AKIAABCDEFGHIJKLMNOP")); assert.match(log, /\*\*\*/);
});
sbTest("B7) مخرجات مرفوضة: لا مجلد، فارغ، رابط رمزي، ملف أكبر من الحد", async () => {
  const run = async (code, limits) => { const r = proj({ "build.js": code }); return buildProject({ files: r.files, manifest: r.manifest, workRoot: wr, limits }); };
  assert.equal((await run("1")).error.code, "no_output");
  assert.equal((await run("require('fs').mkdirSync('dist')")).error.code, "no_output");
  assert.equal((await run("const fs=require('fs');fs.mkdirSync('dist');fs.symlinkSync('/etc/passwd','dist/index.html')")).error.code, "output_symlink");
  assert.ok(["build_failed", "output_too_large"].includes((await run("const fs=require('fs');fs.mkdirSync('dist');fs.writeFileSync('dist/big.bin',Buffer.alloc(3*1024*1024,1))", { fileMb: 1 })).error.code));
  assert.equal((await run("const fs=require('fs');fs.mkdirSync('dist');fs.writeFileSync('dist/index.html','x');fs.writeFileSync('dist/b.bin',Buffer.alloc(2048))", { outputFileMaxBytes: 1024 })).error.code, "output_too_large");
});
sbTest("B8) سكربت دورة حياة postinstall لا يُنفَّذ (تثبيت --ignore-scripts) ولا تُفتح الشبكة في البناء", async () => {
  const r = proj({ "build.js": "const fs=require('fs');fs.mkdirSync('dist');fs.writeFileSync('dist/index.html',String(fs.existsSync('POSTINSTALL_RAN')))", "post.js": "require('fs').writeFileSync('POSTINSTALL_RAN','1')" }, "node build.js", { scripts: { build: "node build.js", postinstall: "node post.js" } });
  const b = await buildProject({ files: r.files, manifest: r.manifest, workRoot: wr });
  assert.equal(b.ok, true, JSON.stringify(b)); assert.equal(new TextDecoder().decode(b.outputFiles.get("index.html")), "false");
});

/* ───── الاستضافة ───── */
const F = (o) => new Map(Object.entries(o).map(([k, v]) => [k, new TextEncoder().encode(v)]));
const body = (r) => new TextDecoder().decode(r.body);
const get = (h, s, path, headers) => h.serve(s, { method: "GET", path, headers });

test("H1) تقديم: MIME وكاش وnosniff وETag/304 وHEAD وطرق غير مسموحة", async () => {
  const h = createHosting({ storage: memoryStorage() });
  const d = await h.deploy({ site: "site-a", files: F({ "index.html": "<h1>A</h1>", "about.html": "<p>about</p>", "docs/index.html": "docs", "assets/app-1a2b3c4d5e.js": "x", "style.css": "a{}", "logo.png": "png" }) });
  assert.equal(d.ok, true);
  let r = await get(h, "site-a", "/"); assert.equal(r.status, 200); assert.equal(r.headers["Content-Type"], "text/html; charset=utf-8"); assert.equal(r.headers["Cache-Control"], "no-cache"); assert.equal(r.headers["X-Content-Type-Options"], "nosniff");
  assert.equal((await get(h, "site-a", "/about")).status, 200); assert.equal(body(await get(h, "site-a", "/docs/")), "docs"); assert.equal(body(await get(h, "site-a", "/docs")), "docs");
  r = await get(h, "site-a", "/assets/app-1a2b3c4d5e.js"); assert.equal(r.headers["Content-Type"], "text/javascript; charset=utf-8"); assert.match(r.headers["Cache-Control"], /immutable/);
  assert.equal((await get(h, "site-a", "/style.css")).headers["Cache-Control"], "public, max-age=3600");
  const et = (await get(h, "site-a", "/style.css")).headers.ETag; assert.equal((await get(h, "site-a", "/style.css", { "if-none-match": et })).status, 304);
  const hd = await h.serve("site-a", { method: "HEAD", path: "/" }); assert.equal(hd.status, 200); assert.equal(hd.body.length, 0);
  assert.equal((await h.serve("site-a", { method: "POST", path: "/" })).status, 405);
  assert.equal((await get(h, "site-a", "/nope")).status, 404); assert.equal((await get(h, "site-a", "/nope.js")).status, 404);
});
test("H2) 404 مخصّص وSPA fallback (لإطارات الصفحة الواحدة فقط)", async () => {
  const h = createHosting({ storage: memoryStorage() });
  await h.deploy({ site: "with-404", files: F({ "index.html": "i", "404.html": "custom-404" }), manifest: { framework: "static" } });
  const r = await get(h, "with-404", "/missing"); assert.equal(r.status, 404); assert.equal(body(r), "custom-404");
  await h.deploy({ site: "spa-site", files: F({ "index.html": "<div id=root>", "assets/a-12345678.js": "x" }), manifest: { framework: "vite-react" } });
  assert.equal(body(await get(h, "spa-site", "/dashboard/settings")), "<div id=root>"); assert.equal((await get(h, "spa-site", "/assets/missing-12345678.js")).status, 404);
  await h.deploy({ site: "plain-site", files: F({ "index.html": "i" }), manifest: { framework: "static" } });
  assert.equal((await get(h, "plain-site", "/dashboard")).status, 404);
});
test("H3) تجاوز المسار والمسارات الداخلية: لا تسريب أبداً", async () => {
  const st = memoryStorage(), h = createHosting({ storage: st });
  await h.deploy({ site: "victim-site", files: F({ "index.html": "V", "private-ish.txt": "ok" }) }); await h.deploy({ site: "other-site", files: F({ "index.html": "OTHER" }) });
  const bad = ["/../other-site/index.html", "/%2e%2e/other-site/index.html", "/..%2fother-site/index.html", "/a/../../x", "/.live.json", "/.v/x/index.html", "/.v/", "//index.html", "/%00", "/a\\..\\b", "/%252e%252e/", "/index.html/../.live.json", "/.deploy.json", "/.git/config", "/%2e/%2e%2e/"];
  for (const p of bad) { const r = await get(h, "victim-site", p); assert.ok([400, 404].includes(r.status), p + " → " + r.status); assert.ok(!/other|OTHER|"version"|treeHash/i.test(body(r)), "تسريب في " + p); }
  assert.equal(normalizeRequestPath("/a/./b//c") , null); assert.equal(normalizeRequestPath("/a/b/../c"), null); assert.equal(normalizeRequestPath("/a/./b"), "/a/b");
  for (const s of ["../other-site", "a/b", "AB", "x", "", null, "site-a/../other-site"]) assert.equal((await get(h, s, "/")).status, 404, String(s));
  await assert.rejects(h.deploy({ site: "../evil", files: F({ "index.html": "x" }) }), (e) => e.code === "bad_site");
});
test("H4) ما لا يُنشر: أسرار، مخفي، سكربتات، supabase، ملفات المشروع، publishExclude", async () => {
  const st = memoryStorage(), h = createHosting({ storage: st });
  const d = await h.deploy({ site: "clean-site", files: F({ "index.html": "x", "ok.js": "1", ".env": "S=1", ".env.local": "S=1", "id_rsa": "k", "server.pem": "k", "a.php": "<?php", "run.sh": "#!", "deploy.sql": "x", "backup.zip": "x", ".git/config": "x", ".hidden/a.txt": "x", "supabase/migrations/1.sql": "x", "package.json": "{}", "src/leak.js": "AKIA…", "pub.js": "ok", ".well-known/security.txt": "contact" }), manifest: { publishExclude: ["src/leak.js"] } });
  const keys = (await st.list("clean-site/.v/")).map((k) => k.replace(/^clean-site\/\.v\/[^/]+\//, ""));
  for (const bad of [".env", ".env.local", "id_rsa", "server.pem", "a.php", "run.sh", "deploy.sql", "backup.zip", ".git/config", ".hidden/a.txt", "supabase/migrations/1.sql", "package.json", "src/leak.js"]) assert.ok(!keys.includes(bad), bad + " نُشر!");
  assert.ok(keys.includes("ok.js") && keys.includes(".well-known/security.txt") && keys.includes("pub.js")); assert.ok(d.excluded.includes(".env") && d.excluded.includes("src/leak.js"));
  assert.equal((await get(h, "clean-site", "/.env")).status, 404); assert.equal((await get(h, "clean-site", "/.well-known/security.txt")).status, 200);
});
test("H5) إصدارات وتراجع وتكرار وتقليم", async () => {
  let t = 1000; const st = memoryStorage(), h = createHosting({ storage: st, now: () => (t += 1000) });
  const d1 = await h.deploy({ site: "ver-site", files: F({ "index.html": "v1" }) }); assert.equal(body(await get(h, "ver-site", "/")), "v1");
  const d2 = await h.deploy({ site: "ver-site", files: F({ "index.html": "v2", "new.html": "n" }) }); assert.equal(body(await get(h, "ver-site", "/")), "v2"); assert.equal(d2.previous, d1.version);
  const dup = await h.deploy({ site: "ver-site", files: F({ "index.html": "v2", "new.html": "n" }) }); assert.equal(dup.deduped, true); assert.equal(dup.version, d2.version);
  const rb = await h.rollback("ver-site"); assert.equal(rb.version, d1.version); assert.equal(body(await get(h, "ver-site", "/")), "v1"); assert.equal((await get(h, "ver-site", "/new")).status, 404);
  assert.equal((await h.rollback("ver-site", d2.version)).version, d2.version); assert.equal(body(await get(h, "ver-site", "/")), "v2");
  await assert.rejects(h.rollback("ver-site", "v-missing"), (e) => e.code === "version_missing");
  for (let i = 0; i < 8; i++) await h.deploy({ site: "ver-site", files: F({ "index.html": "n" + i }) });
  const vs = await h.versions("ver-site"); assert.ok(vs.length <= 6 && vs.some((v) => v.live), JSON.stringify(vs));
  await assert.rejects(createHosting({ storage: memoryStorage() }).rollback("none-site"), (e) => e.code === "no_live");
  const h2 = createHosting({ storage: memoryStorage() }); await h2.deploy({ site: "solo-site", files: F({ "index.html": "1" }) }); await assert.rejects(h2.rollback("solo-site"), (e) => e.code === "no_previous");
});
test("H6) سلامة: ملف تالف في التخزين لا يُقدَّم، وإصدار ناقص يرفض التراجع إليه", async () => {
  const st = memoryStorage(); let t = 0; const h = createHosting({ storage: st, now: () => (t += 1000) });
  const a = await h.deploy({ site: "int-site", files: F({ "index.html": "ok1", "a.css": "a" }) }); const b = await h.deploy({ site: "int-site", files: F({ "index.html": "ok2" }) });
  st._m.get(`int-site/.v/${b.version}/index.html`).bytes = new TextEncoder().encode("TAMPERED"); const r = await get(h, "int-site", "/"); assert.equal(r.status, 500); assert.ok(!body(r).includes("TAMPERED"));
  await st.delete(`int-site/.v/${a.version}/a.css`); await assert.rejects(h.rollback("int-site", a.version), (e) => e.code === "version_corrupt");
});
test("H7) فحص الصحة قبل التفعيل: نشر ناقص لا يُفعَّل ولا يمسّ الحيّ", async () => {
  const inner = memoryStorage(), h0 = createHosting({ storage: inner }); await h0.deploy({ site: "hl-site", files: F({ "index.html": "GOOD" }) });
  const flaky = { ...inner, async put(k, b, o) { if (k.endsWith("/a.js")) return; return inner.put(k, b, o); } };
  const h = createHosting({ storage: flaky }); const r = await h.deploy({ site: "hl-site", files: F({ "index.html": "NEW", "a.js": "x" }) });
  assert.equal(r.ok, false); assert.equal(r.error.code, "unhealthy"); assert.equal(body(await get(h, "hl-site", "/")), "GOOD"); assert.equal((await inner.list("hl-site/.v/")).length, 2);
});
test("H8) عزل المستأجرين: نفس المسارات بمحتوى مختلف، وحدود النشر", async () => {
  const h = createHosting({ storage: memoryStorage(), limits: { maxFiles: 3, maxFileBytes: 10 } });
  await h.deploy({ site: "tenant-a", files: F({ "index.html": "A-HOME", "x.txt": "A-X" }) }); await h.deploy({ site: "tenant-b", files: F({ "index.html": "B-HOME", "x.txt": "B-X" }) });
  assert.equal(body(await get(h, "tenant-a", "/x.txt")), "A-X"); assert.equal(body(await get(h, "tenant-b", "/x.txt")), "B-X"); assert.equal(body(await get(h, "tenant-b", "/")), "B-HOME");
  await assert.rejects(h.deploy({ site: "big-site", files: F({ "index.html": "0123456789ABC" }) }), (e) => e.code === "deploy_file_too_large");
  await assert.rejects(h.deploy({ site: "many-site", files: F({ "index.html": "1", "a": "1", "b": "1", "c": "1" }) }), (e) => e.code === "deploy_too_large");
  await assert.rejects(h.deploy({ site: "noidx-site", files: F({ "a.txt": "1" }) }), (e) => e.code === "no_index");
});
test("H9) وضع التوافق mirrorToRoot يطابق تخطيط publish-site الحالي ويحذف الزائد", async () => {
  const st = memoryStorage(), h = createHosting({ storage: st });
  await h.deploy({ site: "mir-site", files: F({ "index.html": "1", "old.html": "o", "a/b.css": "c" }), mirrorToRoot: true });
  assert.deepEqual((await st.list("mir-site/")).filter((k) => !k.startsWith("mir-site/.")).sort(), ["mir-site/a/b.css", "mir-site/index.html", "mir-site/old.html"]);
  await h.deploy({ site: "mir-site", files: F({ "index.html": "2" }), mirrorToRoot: true });
  assert.deepEqual((await st.list("mir-site/")).filter((k) => !k.startsWith("mir-site/.")), ["mir-site/index.html"]); assert.ok((await st.list("mir-site/.v/")).length > 0);
});
test("H10) محوّل Supabase Storage أمام خادم محاكٍ بنفس شكل الطلبات (غير مجرَّب حيّاً)", async () => {
  const store = new Map(), seen = []; 
  const srv = createServer((req, res) => { const chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => {
    const b = Buffer.concat(chunks); seen.push({ m: req.method, u: req.url, auth: req.headers.authorization, up: req.headers["x-upsert"] });
    const send = (c, j) => { res.writeHead(c, { "content-type": "application/json" }); res.end(typeof j === "string" ? j : JSON.stringify(j)); };
    let m;
    if ((m = req.url.match(/^\/storage\/v1\/object\/list\/bkt$/)) && req.method === "POST") { const { prefix, limit, offset } = JSON.parse(b); const kids = new Map();
      for (const k of store.keys()) { if (!k.startsWith(prefix ? prefix + "/" : "")) continue; const rest = k.slice(prefix ? prefix.length + 1 : 0); const nm = rest.split("/")[0]; kids.set(nm, rest.includes("/") ? { name: nm, id: null, metadata: null } : { name: nm, id: "x", metadata: { size: 1 } }); }
      return send(200, [...kids.values()].slice(offset, offset + limit)); }
    if ((m = req.url.match(/^\/storage\/v1\/object\/bkt\/(.+)$/)) && req.method === "POST") { store.set(decodeURIComponent(m[1]), new Uint8Array(b)); return send(200, { Key: m[1] }); }
    if ((m = req.url.match(/^\/storage\/v1\/object\/authenticated\/bkt\/(.+)$/))) { const v = store.get(decodeURIComponent(m[1])); return v ? (res.writeHead(200, { "content-type": "text/plain" }), res.end(Buffer.from(v))) : send(404, { error: "nf" }); }
    if (req.url === "/storage/v1/object/bkt" && req.method === "DELETE") { for (const p of JSON.parse(b).prefixes) store.delete(p); return send(200, []); }
    send(400, { error: "unexpected " + req.method + " " + req.url }); }); });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const st = supabaseStorage({ url: "http://127.0.0.1:" + srv.address().port, key: "svc-key-xyz", bucket: "bkt" }), h = createHosting({ storage: st });
  const d = await h.deploy({ site: "sb-site", files: F({ "index.html": "FROM-SUPABASE", "dir/p.css": "c" }), mirrorToRoot: true }); assert.equal(d.ok, true, JSON.stringify(d));
  assert.equal(body(await get(h, "sb-site", "/")), "FROM-SUPABASE");
  assert.ok(seen.every((s) => s.auth === "Bearer svc-key-xyz")); assert.ok(seen.filter((s) => s.m === "POST" && !s.u.includes("/list/")).every((s) => s.up === "true"));
  assert.ok(store.has("sb-site/index.html") && store.has("sb-site/dir/p.css") && [...store.keys()].some((k) => k.startsWith("sb-site/.v/")));
  assert.deepEqual((await st.list("sb-site/dir/")).sort(), ["sb-site/dir/p.css"]); await st.delete(["sb-site/index.html"]); assert.equal(await st.get("sb-site/index.html"), null);
  await assert.rejects(st.put("../x", new Uint8Array(1)), (e) => e.code === "bad_key"); srv.close();
});
test("H11) بيئة static عبر عقد Runtime", async () => {
  const hosting = createHosting({ storage: memoryStorage() }), rt = staticRuntime({ hosting }), reg = createRuntimeRegistry().register(rt);
  const m = { runtimeNeeds: ["static"], framework: "static" };
  const [sel] = reg.select(m); const build = { outputFiles: F({ "index.html": "<b>rt</b>" }) }; const ctx = { siteId: "rt-site", manifest: m, build };
  assert.equal(sel.plan(m, build).ok, true); const dep = await sel.deploy(ctx, {}); assert.equal(dep.ok, true);
  assert.equal(body(await sel.handle(ctx, dep, { method: "GET", path: "/" })), "<b>rt</b>"); assert.equal((await sel.health(ctx, dep)).ok, true);
});
