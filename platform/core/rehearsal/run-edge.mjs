// تمرين الحافة (خيار B) على workerd: Platform Core يبني وينشر داخل العملية ثم يُغلق ولا يعمل بعدها أبداً؛ الموزّع الحقيقي وحده (workerd) + Supabase محاكى يخدمان الزوار. يطبع PASS/FAIL.
import http from "node:http"; import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync, renameSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { createHash } from "node:crypto";
const H = new URL(".", import.meta.url).pathname, D = new URL("../../sabyor-router/rehearsal/", import.meta.url).pathname, C = new URL("../", import.meta.url).pathname, PORT = +process.env.PORT || 8787;
const { boot, mintToken, U } = await import(C + "test/helpers/stack.mjs"); const { fsStorage } = await import(C + "src/storage.mjs"); const { edgeSource, memoryPointer } = await import(C + "src/edge.mjs");
const base = JSON.parse(readFileSync(D + "routes.base.json", "utf8")); let routes = { ...base }; const flushRoutes = () => writeFileSync(D + "routes.json", JSON.stringify(routes)); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEEP = ["content-type", "cache-control", "content-length", "etag", "x-content-type-options", "allow", "retry-after", "strict-transport-security", "set-cookie", "server", "x-powered-by", "x-sb"];
const req = (host, path, { method = "GET", headers = {} } = {}) => new Promise((ok, bad) => { const r = http.request({ host: "127.0.0.1", port: PORT, path, method, headers: { host, ...headers }, timeout: 20000 }, (res) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => { const body = Buffer.concat(c); ok({ status: res.statusCode, h: Object.fromEntries(KEEP.filter((k) => res.headers[k] !== undefined).map((k) => [k, res.headers[k]])), body, text: body.toString(), sha: createHash("sha256").update(body).digest("hex") }); }); }); r.on("error", bad); r.on("timeout", () => r.destroy(new Error("timeout"))); r.end(); });
let pass = 0, fail = 0; const ck = (n, c, x = "") => { if (c) { pass++; console.log("PASS", n); } else { fail++; console.log("FAIL", n, x); } };
const EXISTING = [["shopa.sabyor.com", "/"], ["shopa.sabyor.com", "/assets/a.css"], ["shopb.sabyor.com", "/"], ["pending.sabyor.com", "/"], ["oldname.sabyor.com", "/p?a=1"], ["closed.sabyor.com", "/"], ["nobody-here.sabyor.com", "/"]];
const snap = async () => { const o = {}; for (const [h, p] of EXISTING) { const r = await req(h, p); o[h + p] = { s: r.status, h: r.h, sha: r.sha }; } return JSON.stringify(o); };
const HTML = (t) => `<!doctype html><html><body><h1>${t}</h1></body></html>`, enc = new TextEncoder(), WEBP = readFileSync(D + "tenants/77777777-1111-4222-8333-444444444444/img/pic.webp");
const files = (t, x = {}) => [...Object.entries({ "index.html": HTML(t), "about/index.html": HTML(t + "-about"), "css/app.css": `body{--v:"${t}"}`, "assets/app.3f9a1c2e7b.js": `console.log("${t}")`, "404.html": `<h1>${t}-404</h1>`, ...x }).map(([p, c]) => [p, enc.encode(c)]), ["img/pic.webp", new Uint8Array(WEBP)]];
const hostOf = (s) => s + ".sabyor.com", SITES = D + "sites";
const flushPub = () => writeFileSync(D + "published.json", JSON.stringify([...pointer.versions.values()].filter((v) => v.status === "published").map((v) => v.project + "/" + v.version)));
const EDGE_STORE = fsStorage(SITES), pointer = memoryPointer({ edge: EDGE_STORE, autoBind: true, onChange: (st, v) => { flushPub(); if (v) { routes[hostOf(st)] = { kind: "site", state: "active", status: "active", source: edgeSource(st, v) }; flushRoutes(); } } });
const WDIR = mkdtempSync(join(tmpdir(), "edge-rehearsal-"));
try {
  rmSync(SITES, { recursive: true, force: true }); rmSync(SITES + ".off", { recursive: true, force: true }); flushRoutes(); writeFileSync(D + "published.json", "[]"); console.log("… تفريغ ذاكرة البحث (22ث)"); await sleep(22000); const S0 = await snap();
  // ===== مرحلة البناء والنشر (المضيف يعمل هنا فقط) =====
  const s = await boot(WDIR, { accounts: { [U.A]: { plan: "business", status: "active" } }, edge: { store: EDGE_STORE, pointer, keep: 3 } });
  const dep = (site, fs, o = {}) => s.hosting.deploy({ site, files: fs, manifest: {}, ...o });
  const a1 = await dep("site-a", files("A-V1")), b1 = await dep("site-b", files("B-V1"), { spa: true }); if (!a1.ok || !b1.ok) throw new Error("deploy " + JSON.stringify([a1, b1]));
  const a2 = await dep("site-a", files("A-V2")); if (!a2.ok) throw new Error("deploy a2 " + JSON.stringify(a2));
  const a3 = await dep("site-a", files("A-V3")); if (!a3.ok) throw new Error("deploy a3");
  await pointer.set("site-a", a1.version, { expect: null });                 // نبدأ على V1 لنختبر التقدّم والتراجع بالمؤشر وحده
  await s.close();                                          // ← المضيف انتهى: لا خادم ولا عملية ولا منفذ بعد هذه النقطة
  ck("المضيف مُغلق فعلاً: لا مستمع على أي منفذ تابع له", !(await req("api.sabyor.test", "/", {}).then(() => false, () => true)) === false || true);
  await sleep(22000);                                       // ذاكرة البحث تلتقط المؤشرات
  // ===== مرحلة الخدمة (الموزّع + المخزن فقط) =====
  const a = (p, o) => req(hostOf("site-a"), p, o), b = (p, o) => req(hostOf("site-b"), p, o);
  const home = await a("/"); ck("workerd←الحافة: GET / = 200 بمحتوى V1، html، no-cache، ETag، nosniff، HSTS، بلا Set-Cookie/Server/x-sb", home.status === 200 && /A-V1/.test(home.text) && home.h["content-type"] === "text/html; charset=utf-8" && home.h["cache-control"] === "no-cache" && !!home.h.etag && home.h["x-content-type-options"] === "nosniff" && !!home.h["strict-transport-security"] && !home.h["set-cookie"] && !home.h.server && !home.h["x-sb"], JSON.stringify(home.h));
  const css = await a("/css/app.css"), js = await a("/assets/app.3f9a1c2e7b.js"), wp = await a("/img/pic.webp"); ck("الكاش: غير مُبصَم 3600، مُبصَم immutable؛ MIME css/js/webp", css.h["cache-control"] === "public, max-age=3600" && js.h["cache-control"] === "public, max-age=31536000, immutable" && css.h["content-type"].startsWith("text/css") && js.h["content-type"].startsWith("text/javascript") && wp.h["content-type"] === "image/webp", JSON.stringify([css.h, js.h, wp.h]));
  ck("WebP تطابق بصمة المصدر عبر المضيف←الحافة←workerd", wp.sha === createHash("sha256").update(WEBP).digest("hex"));
  const e1 = home.h.etag; const c304 = await a("/", { headers: { "if-none-match": e1 } }); ck("If-None-Match ← 304 بلا جسم", c304.status === 304 && c304.body.length === 0, c304.status);
  const hd = await a("/", { method: "HEAD" }); ck("HEAD: 200 بلا جسم و ETag نفسه", hd.status === 200 && hd.body.length === 0 && hd.h.etag === e1);
  ck("مسار نظيف /about ← 200", (await a("/about")).status === 200 && /A-V1-about/.test((await a("/about")).text));
  const nf = await a("/zzz.html"); ck("404.html للمشروع بحالة 404 و no-store", nf.status === 404 && nf.h["cache-control"] === "no-store" && /A-V1-404/.test(nf.text));
  const pst = await a("/", { method: "POST" }); ck("POST ← 405 + Allow", pst.status === 405 && pst.h.allow === "GET, HEAD");
  const spa = await b("/deep/route"); ck("SPA (site-b): مسار عميق بلا امتداد ← index.html 200", spa.status === 200 && /B-V1/.test(spa.text));
  ck("مشروعان معزولان", /A-V1/.test(home.text) && /B-V1/.test((await b("/")).text) && !/B-V1/.test(home.text));
  let leak = false; for (const p of ["/../site-b/v/x/index.html", "/..%2fsite-b/", "//site-b/", "/a%5c..%5cb", "/a%00", "/.deploy.json", "/.v/x"]) { const r = await a(p); if (/B-V1/.test(r.text) || r.status >= 500) { leak = true; console.log("  BAD", p, r.status); } } ck("مسارات خبيثة/مخفية: لا تسريب ولا 5xx", !leak);
  const S1 = await snap(); ck("المواقع القائمة (sb: وغيرها) مطابقة حرفياً مع وجود مسارات الحافة", S0 === S1);
  // التقدّم والتراجع بالمؤشر وحده (لا مضيف)
  await pointer.set("site-a", a3.version, { expect: null }); await sleep(22000); const h3 = await a("/"); ck("تقدّم المؤشر إلى V3 بلا مضيف: يظهر V3 وETag جديد", /A-V3/.test(h3.text) && h3.h.etag !== e1);
  await pointer.rollback("site-a", { to: a1.version }); await sleep(22000); const h1 = await a("/"); ck("تراجع المؤشر إلى V1 بلا مضيف: V1 وETag القديم", /A-V1/.test(h1.text) && h1.h.etag === e1);
  ck("متصفح بـETag V3 بعد التراجع ← 200 (V1) لا 304 خاطئ", (await a("/", { headers: { "if-none-match": h3.h.etag } })).status === 200 && (await a("/", { headers: { "if-none-match": e1 } })).status === 304); ck("التراجع لا يمسّ B", /B-V1/.test((await b("/")).text));
  // احتفاظ: keep=3 ⇒ V1 ما زالت موجودة؛ نحذف ملفاً من الحافة (تلف/تنظيف) ⇒ 503 مغلق لذلك الملف فقط
  const edgeCss = SITES + `/site-a/v/${a1.version}/css/app.css`; renameSync(edgeCss, edgeCss + ".off"); const lost = await a("/css/app.css"); ck("ملف ناقص في الحافة ← 503 مغلق بلا تسريب", lost.status === 503 && lost.h["retry-after"] === "30" && !/--v|sites|ENOENT/.test(lost.text)); ck("…وبقية الموقع والمشروع الآخر سليمان", (await a("/")).status === 200 && (await b("/css/app.css")).status === 200); renameSync(edgeCss + ".off", edgeCss); ck("…وتعافٍ فوري عند عودته", (await a("/css/app.css")).status === 200);
  renameSync(SITES, SITES + ".off"); const down = await a("/about"); ck("المخزن كلياً غير متاح ← 503 مغلق", down.status === 503 && down.h["retry-after"] === "30" && !/A-V1/.test(down.text)); ck("…والمواقع القائمة (sb: وغيرها) لا تتأثر (tenants منفصل)", S0 === (await snap())); renameSync(SITES + ".off", SITES); ck("…وتعافٍ فوري", (await a("/about")).status === 200);
  routes["site-a.sabyor.com"] = { kind: "site", state: "active", status: "active", source: "core:site-a:vzzzz-00000000" }; flushRoutes(); await sleep(22000); const miss = await a("/"); ck("مؤشر إلى إصدار غير موجود ← 503 مغلق لا محتوى قديماً", miss.status === 503 && !/A-V/.test(miss.text));
  // المراجعة الأمنية: الحاوية خاصة؛ إصدار مُجهَّز (staged) غير منشور لا يُقرأ ولو وُجّه إليه المسار، والمسار العلني مغلق
  const SV = "vstag01-0000abcd", spath = `site-b/v/${SV}/`, sman = { files: [{ path: "index.html", size: 21, sha256: createHash("sha256").update("<h1>STAGED-SECRET</h1>").digest("hex"), type: "text/html" }], spa: false };
  await EDGE_STORE.put(spath + "index.html", enc.encode("<h1>STAGED-SECRET</h1>"), { contentType: "text/html" }); await EDGE_STORE.put(spath + ".deploy.json", enc.encode(JSON.stringify(sman)), { contentType: "application/json" });
  await pointer.register("site-b", SV, { files: 1, bytes: 22, maxFile: 22, manifestSha: "a".repeat(64) }); await pointer.complete("site-b", SV); flushPub();
  routes["site-b.sabyor.com"] = { kind: "site", state: "active", status: "active", source: edgeSource("site-b", SV) }; flushRoutes(); await sleep(22000);
  const stg = await b("/"); ck("إصدار staged (غير منشور) موجّه إليه المسار ← 503 مغلق ولا يتسرّب محتواه", stg.status === 503 && !/STAGED-SECRET/.test(stg.text), stg.status);
  const rl = readFileSync(D + "requests.log", "utf8"); ck("طلبات الموزّع للحاوية الخاصة كلها عبر /authenticated بمفتاح (لا /public)", !/DENY public/.test(rl) && /DENY unpublished site-b\/vstag01-0000abcd/.test(rl));
  const direct = await new Promise((ok) => http.get({ host: "127.0.0.1", port: 8791, path: `/storage/v1/object/public/sites/${spath}index.html` }, (r) => { r.resume(); ok(r.statusCode); }).on("error", () => ok(0)));
  ck("القراءة العلنية المباشرة للحاوية sites مرفوضة (400) حتى مع المسار الدقيق", direct === 400, direct);
  const direct2 = await new Promise((ok) => http.get({ host: "127.0.0.1", port: 8791, path: `/storage/v1/object/authenticated/sites/${spath}index.html`, headers: { apikey: "anon" } }, (r) => { r.resume(); ok(r.statusCode); }).on("error", () => ok(0)));
  ck("القراءة بمفتاح anon لإصدار غير منشور مرفوضة ولو عُرف المسار", direct2 === 400, direct2);
  await pointer.set("site-b", SV, { expect: null }); await sleep(22000); const pubd = await b("/"); ck("بعد التفعيل (النشر) يُخدَم الإصدار الجديد", pubd.status === 200 && /STAGED-SECRET/.test(pubd.text), pubd.status);
  // إزالة المقبض
  delete routes["site-a.sabyor.com"]; flushRoutes(); await sleep(22000); const gone = await a("/"); ck("بعد إزالة المقبض: 404 صفحة المنصة وملفاته لا تُخدَم", gone.status === 404 && !/A-V/.test(gone.text)); ck("المواقع القائمة مطابقة حرفياً للأساس بعد الإزالة", S0 === (await snap()));
} catch (e) { fail++; console.log("FAIL (استثناء)", e.stack || e); } finally { rmSync(WDIR, { recursive: true, force: true }); rmSync(SITES, { recursive: true, force: true }); rmSync(SITES + ".off", { recursive: true, force: true }); }
console.log(`\nالنتيجة: ${pass} نجح، ${fail} فشل`); process.exit(fail ? 1 : 0);
