// تمرين مسار core على workerd: الموزّع الفعلي (wrangler dev --local) ← بوّابة Platform Core الفعلية (عملية Node منفصلة) عبر HTTP حقيقي. يطبع PASS/FAIL ويفشل عند أي إخفاق.
import http from "node:http"; import { spawn } from "node:child_process"; import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { createHash } from "node:crypto";
const H = new URL(".", import.meta.url).pathname, D = new URL("../../sabyor-router/rehearsal/", import.meta.url).pathname, C = new URL("../", import.meta.url).pathname, PORT = +process.env.PORT || 8787, CP = 8792, SECRET = "local-rehearsal-secret-0123456789abcdef";
const { mintToken, U, hreq } = await import(C + "test/helpers/stack.mjs"); const { zipOf } = await import(C + "test/helpers/zipbuilder.mjs"); const { signRouterRequest } = await import(C + "src/router-auth.mjs");
const base = JSON.parse(readFileSync(D + "routes.base.json", "utf8")); const setRoutes = (o) => writeFileSync(D + "routes.json", JSON.stringify(o)); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEEP = ["content-type", "cache-control", "content-length", "etag", "x-content-type-options", "location", "allow", "retry-after", "x-robots-tag", "strict-transport-security", "set-cookie", "server", "x-powered-by"];
const req = (host, path, { method = "GET", headers = {}, port = PORT } = {}) => new Promise((ok, bad) => { const r = http.request({ host: "127.0.0.1", port, path, method, headers: { host, ...headers }, timeout: 20000 }, (res) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => { const body = Buffer.concat(c); ok({ status: res.statusCode, h: Object.fromEntries(KEEP.filter((k) => res.headers[k] !== undefined).map((k) => [k, res.headers[k]])), body, text: body.toString(), sha: createHash("sha256").update(body).digest("hex") }); }); }); r.on("error", bad); r.on("timeout", () => r.destroy(new Error("timeout"))); r.end(); });
let pass = 0, fail = 0; const ck = (n, c, x = "") => { if (c) { pass++; console.log("PASS", n); } else { fail++; console.log("FAIL", n, x); } };
const FAULTS = D + "faults.json", setFaults = (o) => writeFileSync(FAULTS, JSON.stringify(o)); setFaults({});
// ---- عملية Platform Core (نملكها ونوقفها بأنفسنا)
const CORE_DIR = mkdtempSync(join(tmpdir(), "core-rehearsal-")); let child = null;
const startCore = () => new Promise((ok, bad) => { child = spawn(process.execPath, [H + "core-server.mjs", String(CP)], { env: { ...process.env, CORE_GATEWAY_SECRET: SECRET, CORE_DIR }, stdio: ["ignore", "pipe", "inherit"] }); let t = setTimeout(() => bad(new Error("core start timeout")), 60000); child.stdout.on("data", (d) => { if (String(d).includes("CORE READY")) { clearTimeout(t); ok(); } }); child.on("exit", () => {}); });
const stopCore = () => new Promise((ok) => { if (!child) return ok(); child.once("exit", ok); child.kill("SIGTERM"); setTimeout(ok, 5000); });
const TOKEN = mintToken(U.A), API = "api.sabyor.test";
const api = (method, path, body, extra = {}) => hreq(CP, { host: API, method, path, headers: { Authorization: "Bearer " + TOKEN, ...(body && !Buffer.isBuffer(body) ? { "Content-Type": "application/json" } : {}), ...extra }, body });
const J = (r) => JSON.parse(r.body.toString());
const HTML = (t) => `<!doctype html><html><body><h1>${t}</h1></body></html>`;
async function deploy(id, files, dep = {}) { const up = await api("PUT", `/v1/projects/${id}/upload`, zipOf(files), { "Content-Type": "application/zip" }); if (up.status !== 201) throw new Error("upload " + up.status + up.body); const d = await api("POST", `/v1/projects/${id}/deployments`, dep); if (d.status !== 202) throw new Error("deploy " + d.status + d.body); const jid = J(d).job.id;
  for (let i = 0; i < 120; i++) { const j = J(await api("GET", `/v1/projects/${id}/jobs/${jid}`)).job; if (["succeeded", "failed", "cancelled"].includes(j.status)) { if (j.status !== "succeeded") throw new Error("job " + j.status + JSON.stringify(j.result)); return j.result.version; } await sleep(250); } throw new Error("job timeout"); }
const files = (t) => ({ "index.html": HTML(t), "css/app.css": `body{--v:"${t}"}`, "assets/app.3f9a1c2e7b.js": `console.log("${t}")`, "404.html": `<h1>${t}-404</h1>`, "about/index.html": HTML(t + "-about"), "img/pic.webp": readFileSync(D + "tenants/77777777-1111-4222-8333-444444444444/img/pic.webp") });

// المواقع القائمة (sb: وغيرها) — لقطة قبل/مع/بعد
const EXISTING = [["shopa.sabyor.com", "/"], ["shopa.sabyor.com", "/assets/a.css"], ["shopb.sabyor.com", "/"], ["pending.sabyor.com", "/"], ["oldname.sabyor.com", "/p?a=1"], ["closed.sabyor.com", "/"], ["nobody-here.sabyor.com", "/"], ["g7test.sabyor.com", "/"]];
const snap = async () => { const o = {}; for (const [h, p] of EXISTING) { const r = await req(h, p); o[h + p] = { s: r.status, h: r.h, sha: r.sha }; } return JSON.stringify(o); };
try {
  console.log("… تفريغ ذاكرة البحث (22ث)"); await sleep(22000);
  await startCore(); for (const id of ["proj-a", "proj-b"]) { const r = await api("POST", "/v1/projects", { name: id, id }); if (r.status !== 201) throw new Error("create " + r.status + r.body); }
  setRoutes(base); const S0 = await snap();
  const va1 = await deploy("proj-a", files("A-V1"), { subdomain: "proj-a" }); await deploy("proj-b", files("B-V1"), { subdomain: "proj-b" });
  setRoutes({ ...base, "corea.sabyor.com": { kind: "site", state: "active", status: "active", source: "core:proj-a" }, "coreb.sabyor.com": { kind: "site", state: "active", status: "active", source: "core:proj-b" } });
  // 1) الأساس (يثبت أيضاً أن توقيع HMAC من workerd = تحقق Node)
  const a = (p, o) => req("corea.sabyor.com", p, o), b = (p, o) => req("coreb.sabyor.com", p, o);
  const home = await a("/"); ck("workerd→Core: GET / = 200 (توقيع workerd يُقبل في Node) html، no-cache، ETag، nosniff، HSTS، بلا Set-Cookie/Server", home.status === 200 && /A-V1/.test(home.text) && home.h["content-type"] === "text/html; charset=utf-8" && home.h["cache-control"] === "no-cache" && !!home.h.etag && home.h["x-content-type-options"] === "nosniff" && !!home.h["strict-transport-security"] && !home.h["set-cookie"] && !home.h.server && !home.h["x-powered-by"], JSON.stringify(home.h));
  const css = await a("/css/app.css"), js = await a("/assets/app.3f9a1c2e7b.js"), wp = await a("/img/pic.webp"); ck("كاش: غير مُبصَم 3600، مُبصَم immutable؛ MIME css/js/webp صحيحة", css.h["cache-control"] === "public, max-age=3600" && js.h["cache-control"] === "public, max-age=31536000, immutable" && css.h["content-type"].startsWith("text/css") && js.h["content-type"].startsWith("text/javascript") && wp.h["content-type"] === "image/webp", JSON.stringify([css.h, js.h, wp.h]));
  ck("WebP تطابق بصمة المصدر (سلامة البايتات عبر workerd)", wp.sha === createHash("sha256").update(readFileSync(D + "tenants/77777777-1111-4222-8333-444444444444/img/pic.webp")).digest("hex"));
  const e1 = home.h.etag, c304 = await a("/", { headers: { "if-none-match": e1 } }); ck("If-None-Match يصل المنشأ ← 304 بلا جسم", c304.status === 304 && c304.body.length === 0, c304.status);
  const hd = await a("/", { method: "HEAD" }); ck("HEAD: 200 بلا جسم و ETag نفسه", hd.status === 200 && hd.body.length === 0 && hd.h.etag === e1);
  const nf = await a("/zzz.html"); ck("404.html للمشروع بحالة 404 و no-store", nf.status === 404 && nf.h["cache-control"] === "no-store" && /A-V1-404/.test(nf.text));
  const pst = await a("/", { method: "POST" }); ck("POST ← 405 + Allow", pst.status === 405 && pst.h.allow === "GET, HEAD"); ck("/api/* ← 404 صريح (الدوال خارج v1)", (await a("/api/x")).status === 404);
  // 2) العزل
  ck("مشروعان: كل مقبض يعرض محتواه فقط", /A-V1/.test(home.text) && /B-V1/.test((await b("/")).text) && !/B-V1/.test(home.text));
  const sp = await a("/", { headers: { "x-sabyor-project": "proj-b", "x-sabyor-host": "coreb.sabyor.com", "x-sabyor-sig": "AAAA", cookie: "sid=S", authorization: "Bearer S" } }); ck("انتحال ترويسات x-sabyor-* من العميل لا يغيّر المشروع", /A-V1/.test(sp.text) && !/B-V1/.test(sp.text));
  let leak = false; for (const p of ["/../proj-b/index.html", "/%2e%2e/proj-b/", "/..%2fproj-b/index.html", "//coreb.sabyor.com/", "/a%5c..%5cb", "/a%00"]) { const r = await a(p); if (/B-V1/.test(r.text) || r.status >= 500) { leak = true; console.log("  BAD", p, r.status); } } ck("مسارات خبيثة: لا تسريب ولا 5xx", !leak);
  const direct = (host, path, h = {}) => req(host, path, { port: CP, headers: h }); ck("المنشأ يرفض طلباً بلا توقيع (حتى بمضيف مشروع صحيح) = 403", (await direct("corea.sabyor.com", "/")).status === 403);
  const ts = String(Math.floor(Date.now() / 1000)), sg = (project, host, path) => ({ "x-sabyor-project": project, "x-sabyor-host": host, "x-sabyor-ts": ts, "x-sabyor-sig": signRouterRequest({ secret: SECRET, method: "GET", project, host, path, ts }) });
  ck("طلب موقَّع صحيح مباشرة للمنشأ = 200", (await direct("x", "/", sg("proj-a", "corea.sabyor.com", "/"))).status === 200);
  ck("توقيع A لا يصلح لـB (تبديل الترويسة فقط) = 403", (await direct("x", "/", { ...sg("proj-a", "corea.sabyor.com", "/"), "x-sabyor-project": "proj-b" })).status === 403);
  ck("توقيع بسرّ خاطئ = 403", (await direct("x", "/", { ...sg("proj-a", "corea.sabyor.com", "/"), "x-sabyor-sig": signRouterRequest({ secret: "another-secret-0123456789abcdefgh", method: "GET", project: "proj-a", host: "corea.sabyor.com", path: "/", ts }) })).status === 403);
  // 3) المواقع القائمة مع مسارات core
  const S1 = await snap(); ck("المواقع القائمة (sb: وغيرها) مطابقة حرفياً مع وجود مسارات core", S0 === S1);
  // 4) التراجع الفوري
  const va2 = await deploy("proj-a", { "index.html": HTML("A-V2"), "css/app.css": 'body{--v:"A-V2"}' }); const h2 = await a("/"); ck("بعد نشر v2: يظهر v2 مباشرة وETag جديد", /A-V2/.test(h2.text) && h2.h.etag !== e1);
  const t0 = Date.now(), rb = await api("POST", "/v1/projects/proj-a/rollback", { version: va1 }); const h3 = await a("/"); ck("بعد التراجع: v1 فوراً (بلا انتظار انتهاء كاش) وETag القديم", rb.status === 200 && /A-V1/.test(h3.text) && h3.h.etag === e1 && Date.now() - t0 < 3000, rb.status + " " + h3.text.slice(0, 80));
  ck("متصفح بـETag v2 بعد التراجع ← 200 (v1) لا 304 خاطئ", (await a("/", { headers: { "if-none-match": h2.h.etag } })).status === 200 && (await a("/", { headers: { "if-none-match": e1 } })).status === 304); ck("التراجع لا يمسّ B", /B-V1/.test((await b("/")).text));
  // 5) فشل التخزين
  const s503 = (r) => r.status === 503 && r.h["retry-after"] === "30" && r.h["cache-control"] === "no-store" && !/storage_down|سلامة|ناقص|proj-a|Error/.test(r.text);
  setFaults({ get: ["proj-a/"] }); const f1 = await a("/css/app.css"); ck("خطأ قراءة تخزين A ← 503 مغلقة بلا تسريب", s503(f1), JSON.stringify([f1.status, f1.h, f1.text.slice(0, 80)])); ck("…وB سليم (نطاق التأثير مشروع واحد)", (await b("/")).status === 200);
  setFaults({ corrupt: ["proj-a/"] }); const f2 = await a("/css/app.css"); ck("بايتات تالفة ← 503 ولا تُخدَم", s503(f2) && !/--v/.test(f2.text));
  setFaults({ all: true }); ck("تعطّل التخزين كلياً ← 503 للجميع", s503(await a("/")) && s503(await b("/"))); setFaults({}); ck("التعافي فوري بلا إعادة تشغيل", (await a("/")).status === 200 && (await b("/")).status === 200);
  // 6) تعطّل البوّابة: sb: تستمر، ثم تعافٍ بعد إعادة التشغيل (حالة دائمة)
  await stopCore(); const d1 = await a("/"); ck("البوّابة متوقفة ← 503 مغلقة", d1.status === 503 && d1.h["retry-after"] === "30" && d1.h["cache-control"] === "no-store");
  const during = await snap(); ck("أثناء توقّف البوّابة: المواقع القائمة (sb: وغيرها) مطابقة حرفياً (نطاق الفشل معزول)", during === S0);
  await startCore(); const rec = await a("/"); ck("بعد إعادة تشغيل البوّابة: الموقع يعود 200 بمحتوى v1 (الحالة دائمة) بلا لمس الموزّع", rec.status === 200 && /A-V1/.test(rec.text), rec.status);
  // 7) إزالة مسارات core ← المواقع القائمة كما هي
  setRoutes(base); console.log("… انتظار انتهاء ذاكرة البحث (22ث)"); await sleep(22000); const gone = await a("/"); ck("بعد إزالة مسار core: المقبض 404 (صفحة المنصة) وملفاته لا تُخدَم", gone.status === 404 && gone.h["cache-control"] === "no-store" && !/A-V1/.test(gone.text));
  ck("المنشأ ما زال يحتفظ بالمشروع (الإزالة بيانات توجيه فقط)", (await direct("x", "/", sg("proj-a", "corea.sabyor.com", "/"))).status === 200); const S2 = await snap(); ck("المواقع القائمة مطابقة حرفياً للأساس بعد الإزالة", S0 === S2);
} catch (e) { fail++; console.log("FAIL (استثناء)", e.stack || e); } finally { await stopCore(); rmSync(CORE_DIR, { recursive: true, force: true }); setFaults({}); }
console.log(`\nالنتيجة: ${pass} نجح، ${fail} فشل`); process.exit(fail ? 1 : 0);
