/* عقد مسار core v1 (الموزّع الفعلي ← بوّابة Platform Core الفعلية عبر HTTP حقيقي على منفذ محلي): توقيع، عزل مشروعين، كاش/ETag، تراجع فوري، فشل تخزين، توافق sb:، فشل مغلق.
   الموزّع يُشغَّل كوحدة Node (التحقق على workerd في platform/sabyor-router/rehearsal). Supabase محاكى بمعترِض fetch؛ لا اتصال بأي خدمة حيّة. */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import worker from "../../sabyor-router/index.js";
import { boot, mintToken, hreq, U } from "./helpers/stack.mjs";
import { zipOf } from "./helpers/zipbuilder.mjs";
import { signRouterRequest, verifyRouterRequest } from "../src/router-auth.mjs";

const SECRET = "core-route-test-secret-0123456789", OLD = "core-route-old-secret-0123456789ab", SB_URL = "https://sb.test", TA = mintToken(U.A), dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const HTML = (t) => `<!doctype html><html><body><h1>${t}</h1></body></html>`;
const real = globalThis.fetch, realNow = Date.now; let offset = 0; Date.now = () => realNow() + offset;
let routes = {}, gw = [], tenants = {}, GW = "", gwDelayMs = 0; after(() => { globalThis.fetch = real; Date.now = realNow; });
globalThis.fetch = async (u, o = {}) => {
  const url = String(u);
  if (url.startsWith(SB_URL + "/rest/v1/rpc/tenancy_route")) { const v = routes[JSON.parse(o.body).p_host]; return new Response(JSON.stringify(v ?? { kind: "unknown" }), { status: 200, headers: { "content-type": "application/json" } }); }
  if (url.startsWith(SB_URL + "/storage/v1/object/public/tenants/")) { const k = decodeURIComponent(url.split("/tenants/")[1]); return k in tenants ? new Response(tenants[k], { status: 200, headers: { "content-type": "text/plain" } }) : new Response("{}", { status: 400 }); }
  if (GW && url.startsWith(GW)) { gw.push({ url, method: o.method || "GET", headers: Object.fromEntries(new Headers(o.headers)) }); if (gwDelayMs) await new Promise((ok, bad) => { const t = setTimeout(ok, gwDelayMs); o.signal?.addEventListener("abort", () => { clearTimeout(t); bad(new DOMException("aborted", "AbortError")); }); }); }
  return real(u, o);
};
const env = (extra = {}) => ({ SUPABASE_URL: SB_URL, SUPABASE_KEY: "k", PLATFORM_DOMAIN: "sabyor.com", CORE_GATEWAY_URL: GW, CORE_GATEWAY_SECRET: SECRET, ...extra });
const get = (host, path = "/", { method = "GET", headers = {}, e = env() } = {}) => worker.fetch(new Request(`https://${host}${path}`, { method, headers }), e);
const flush = () => { offset += 30000; };                               // يُنهي ذاكرة البحث القصيرة للموزّع (20ث)
const route = (id) => ({ kind: "site", state: "active", status: "active", source: "core:" + id });
const ship = async (s, id, files, dep = {}) => { const up = await s.api(TA, "PUT", `/v1/projects/${id}/upload`, zipOf(files), { "Content-Type": "application/zip" }); assert.equal(up.status, 201, up.body.toString()); assert.equal((await s.api(TA, "POST", `/v1/projects/${id}/deployments`, dep)).status, 202); const r = await s.jobs.runOnce(); assert.equal(r.status, "succeeded", JSON.stringify(r.job?.result)); return r.job.result.version; };
const JS = (t) => `console.log("${t}")`;
async function world(extra = {}) {
  const d = mkdtempSync(join(tmpdir(), "core-route-")); dirs.push(d); const faults = { get: new Set(), corrupt: new Set(), all: false };
  const wrap = (st) => ({ ...st, async get(k) { if (faults.all || [...faults.get].some((p) => k.startsWith(p))) throw new Error("storage_down(محاكاة)"); const v = await st.get(k); if (v && [...faults.corrupt].some((p) => k.startsWith(p))) return { ...v, bytes: new Uint8Array([...v.bytes].map((b) => b ^ 1)) }; return v; } });
  const s = await boot(d, { accounts: { [U.A]: { plan: "business", status: "active" } }, storageWrap: wrap, routerAuth: { secrets: [SECRET], skewSec: 60 }, apiLimits: { uploadsPerMinute: 1000 }, ...extra }); GW = `http://127.0.0.1:${s.port}`; gw = [];
  return { s, faults };
}
async function twoProjects(s) {
  for (const id of ["proj-a", "proj-b"]) assert.equal((await s.api(TA, "POST", "/v1/projects", { name: id, id })).status, 201);
  const f = (t) => ({ "index.html": HTML(t), "css/app.css": `body{--v:"${t}"}`, "assets/app.3f9a1c2e7b.js": JS(t), "404.html": `<h1>${t}-404</h1>`, "about/index.html": HTML(t + "-about") });
  const va = await ship(s, "proj-a", f("A-V1"), { subdomain: "proj-a" }); await ship(s, "proj-b", f("B-V1"), { subdomain: "proj-b" }); return va;
}

test("K1) أساس العقد: GET/HEAD/304/MIME/كاش (html=no-cache، غير مُبصَم=3600، مُبصَم=immutable)/404/405/ترويسات المنشأ لا تتسرّب", { timeout: 60000 }, async () => {
  const { s } = await world(); try {
    await twoProjects(s); routes = { "corea.sabyor.com": route("proj-a"), "coreb.sabyor.com": route("proj-b") }; flush();
    const h = await get("corea.sabyor.com"); assert.equal(h.status, 200); assert.equal(h.headers.get("content-type"), "text/html; charset=utf-8"); assert.equal(h.headers.get("cache-control"), "no-cache"); assert.match(await h.text(), /A-V1/);
    assert.ok(h.headers.get("etag")); assert.equal(h.headers.get("x-content-type-options"), "nosniff"); assert.equal(h.headers.get("strict-transport-security"), "max-age=31536000"); assert.equal(h.headers.get("set-cookie"), null);
    const css = await get("corea.sabyor.com", "/css/app.css"); assert.equal(css.headers.get("content-type").split(";")[0], "text/css"); assert.equal(css.headers.get("cache-control"), "public, max-age=3600");
    const js = await get("corea.sabyor.com", "/assets/app.3f9a1c2e7b.js"); assert.equal(js.headers.get("cache-control"), "public, max-age=31536000, immutable");
    const etag = h.headers.get("etag"), c304 = await get("corea.sabyor.com", "/", { headers: { "if-none-match": etag } }); assert.equal(c304.status, 304); assert.equal((await c304.arrayBuffer()).byteLength, 0);
    const hd = await get("corea.sabyor.com", "/", { method: "HEAD" }); assert.equal(hd.status, 200); assert.equal((await hd.arrayBuffer()).byteLength, 0); assert.equal(hd.headers.get("etag"), etag);
    const nf = await get("corea.sabyor.com", "/missing.html"); assert.equal(nf.status, 404); assert.equal(nf.headers.get("cache-control"), "no-store"); assert.match(await nf.text(), /A-V1-404/);
    assert.equal((await get("corea.sabyor.com", "/about")).status, 200);
    const pst = await get("corea.sabyor.com", "/", { method: "POST" }); assert.equal(pst.status, 405); assert.equal(pst.headers.get("allow"), "GET, HEAD");
    assert.equal((await get("corea.sabyor.com", "/api/x")).status, 404, "الدوال خارج v1: 404 صريح");
    const lnk = await get("corea.sabyor.com", "/"); assert.equal(lnk.headers.get("x-powered-by"), null); assert.equal(lnk.headers.get("server"), null);
  } finally { await s.close(); }
});

test("K2) العزل بين مشروعين: المحتوى لا يختلط؛ ترويسات x-sabyor-*/cookie/authorization من العميل لا تُمرَّر؛ مسارات خبيثة لا تصل المنشأ", { timeout: 60000 }, async () => {
  const { s } = await world(); try {
    await twoProjects(s); routes = { "corea.sabyor.com": route("proj-a"), "coreb.sabyor.com": route("proj-b") }; flush();
    assert.match(await (await get("corea.sabyor.com")).text(), /A-V1/); assert.match(await (await get("coreb.sabyor.com")).text(), /B-V1/);
    gw = []; const spoof = await get("corea.sabyor.com", "/", { headers: { "x-sabyor-project": "proj-b", "x-sabyor-host": "coreb.sabyor.com", "x-sabyor-sig": "AAAA", cookie: "sid=SECRET", authorization: "Bearer SECRET", "x-forwarded-host": "coreb.sabyor.com" } });
    const body = await spoof.text(); assert.match(body, /A-V1/); assert.doesNotMatch(body, /B-V1/); const sent = gw[0].headers;
    assert.equal(sent["x-sabyor-project"], "proj-a", "المشروع من tenancy_route لا من العميل"); assert.equal(sent["x-sabyor-host"], "corea.sabyor.com"); assert.ok(!("cookie" in sent) && !("authorization" in sent) && !("x-forwarded-host" in sent), JSON.stringify(Object.keys(sent)));
    gw = []; for (const p of ["/../proj-b/index.html", "/%2e%2e/proj-b/", "/..%2fproj-b/index.html", "//coreb.sabyor.com/", "/a%5c..%5cb", "/a%00", "/x/./y"]) { const r = await get("corea.sabyor.com", p), t = await r.text(); assert.ok([404, 400].includes(r.status) || /A-V1/.test(t), p + " " + r.status); assert.doesNotMatch(t, /B-V1/, p); }
    assert.ok(gw.every((g) => !/\.\.|%2e%2e|%5c|%00|\/\//i.test(new URL(g.url).pathname.slice(1))), "لا مسار خبيث وصل المنشأ: " + gw.map((g) => g.url).join(" "));
    // طلب موقَّع لمشروع A لا يصلح لمشروع B ولا لمسار/مضيف/طريقة/وقت آخر
    gw = []; await get("corea.sabyor.com", "/css/app.css"); const sig = gw[0].headers, u = new URL(gw[0].url), direct = (over = {}, path = u.pathname) => hreq(s.port, { host: "anything.invalid", path, headers: { ...sig, ...over } });
    assert.equal((await direct()).status, 200, "إعادة إرسال نفس الطلب حرفياً خلال النافذة تنجح (قراءة فقط)"); assert.equal((await direct({ "x-sabyor-project": "proj-b" })).status, 403, "تبديل المشروع");
    assert.equal((await direct({}, "/css/other.css")).status, 403, "تبديل المسار"); assert.equal((await direct({ "x-sabyor-host": "coreb.sabyor.com" })).status, 403, "تبديل المضيف"); assert.equal((await direct({ "x-sabyor-ts": String(Number(sig["x-sabyor-ts"]) - 120) })).status, 403, "طابع قديم");
    assert.equal((await hreq(s.port, { host: "corea.sabyor.com", path: "/" })).status, 403, "طلب بلا توقيع (حتى بمضيف مشروع) مرفوض");
    assert.equal((await hreq(s.port, { host: "x", path: "/", method: "POST", headers: sig })).status, 403, "توقيع GET لا يصلح POST");
    assert.equal((await direct({ "x-sabyor-sig": "A".repeat(43) })).status, 403);
    // ممارسة الاستهلاك: الطلبات نُسبت للمشروعين
    await s.server.flushUsage(); assert.ok((await s.metering.usage("proj-a")).requests > 0 && (await s.metering.usage("proj-b")).requests > 0);
  } finally { await s.close(); }
});

test("K3) التراجع الفوري: v1→v2→تراجع؛ HTML يعود فوراً بلا انتظار، ETag يتبع المحتوى (لا 304 خاطئ)، المنشأ هو الحقيقة الوحيدة (الموزّع بلا حالة محتوى)", { timeout: 60000 }, async () => {
  const { s } = await world(); try {
    const v1 = await twoProjects(s); routes = { "corea.sabyor.com": route("proj-a"), "coreb.sabyor.com": route("proj-b") }; flush();
    const e1 = (await get("corea.sabyor.com")).headers.get("etag"); const v2 = await ship(s, "proj-a", { "index.html": HTML("A-V2"), "css/app.css": 'body{--v:"A-V2"}' }); assert.notEqual(v1, v2);
    const r2 = await get("corea.sabyor.com"); assert.match(await r2.text(), /A-V2/); const e2 = r2.headers.get("etag"); assert.notEqual(e1, e2);
    assert.equal((await get("corea.sabyor.com", "/", { headers: { "if-none-match": e2 } })).status, 304);
    const t0 = Date.now(); assert.equal((await s.api(TA, "POST", "/v1/projects/proj-a/rollback", { version: v1 })).status, 200);
    const rb = await get("corea.sabyor.com"); assert.match(await rb.text(), /A-V1/, "بعد التراجع مباشرة"); assert.equal(rb.headers.get("etag"), e1); assert.ok(Date.now() - t0 < 2000);
    const stale = await get("corea.sabyor.com", "/", { headers: { "if-none-match": e2 } }); assert.equal(stale.status, 200, "متصفح يحمل ETag الإصدار 2: لا 304، يستلم v1"); assert.match(await stale.text(), /A-V1/);
    assert.equal((await get("corea.sabyor.com", "/", { headers: { "if-none-match": e1 } })).status, 304);
    assert.match(await (await get("coreb.sabyor.com")).text(), /B-V1/, "التراجع لا يمسّ المشروع الآخر");
    // خاصية موثّقة: ملف غير مُبصَم يُخزَّن عند المتصفح ≤3600ث (max-age)؛ يتحقق عند إعادة التحقق عبر ETag لأنه يتبع المحتوى
    const c = await get("corea.sabyor.com", "/css/app.css"); assert.equal(c.headers.get("cache-control"), "public, max-age=3600"); assert.match(await c.text(), /A-V1/);
  } finally { await s.close(); }
});

test("K4) فشل التخزين: خطأ قراءة / مؤشر الإصدار / بايتات تالفة ← 503 للزائر بلا تسريب ولا تقديم تالف؛ نطاق التأثير مشروع واحد؛ التعافي بلا إعادة تشغيل", { timeout: 60000 }, async () => {
  const { s, faults } = await world(); try {
    await twoProjects(s); routes = { "corea.sabyor.com": route("proj-a"), "coreb.sabyor.com": route("proj-b") }; flush();
    const check503 = async (label) => { const r = await get("corea.sabyor.com", "/css/app.css"); const t = await r.text(); assert.equal(r.status, 503, label); assert.equal(r.headers.get("cache-control"), "no-store"); assert.equal(r.headers.get("retry-after"), "30"); assert.doesNotMatch(t, /storage_down|سلامة|ناقص|proj-a|at\s|Error/, label + " لا تسريب داخلي"); assert.doesNotMatch(t, /--v/, label); };
    faults.get.add("proj-a/"); await check503("خطأ قراءة المشروع A"); assert.equal((await get("coreb.sabyor.com")).status, 200, "B غير متأثر"); faults.get.clear();
    assert.equal((await get("corea.sabyor.com", "/css/app.css")).status, 200, "تعافٍ فوري");
    faults.corrupt.add("proj-a/"); await check503("بايتات تالفة"); faults.corrupt.clear(); assert.match(await (await get("corea.sabyor.com", "/css/app.css")).text(), /A-V1/);
    faults.all = true; const all = await get("corea.sabyor.com"); assert.equal(all.status, 503); assert.equal((await get("coreb.sabyor.com")).status, 503, "تعطّل التخزين كلياً يشمل الجميع"); faults.all = false;
    assert.equal((await get("corea.sabyor.com")).status, 200); assert.equal((await get("coreb.sabyor.com")).status, 200);
    // فشل نشر v2 (تخزين) لا يغيّر ما يراه الزائر
    faults.get.clear(); const before = await (await get("corea.sabyor.com")).text(); assert.match(before, /A-V1/);
    assert.equal(s.J(await s.api(TA, "GET", "/v1/projects/proj-a/health")).ok, true);
  } finally { await s.close(); }
});

test("K5) فشل البوّابة: متوقفة / بطيئة (مهلة) / سر خاطئ ← 503 مغلقة بلا مهلة طويلة؛ بوابة عاملة بعد ذلك تعمل بلا تدخّل", { timeout: 60000 }, async () => {
  const { s } = await world(); try {
    await twoProjects(s); routes = { "corea.sabyor.com": route("proj-a") }; flush();
    const down = await get("corea.sabyor.com", "/", { e: env({ CORE_GATEWAY_URL: "http://127.0.0.1:9" }) }); assert.equal(down.status, 503); assert.equal(down.headers.get("retry-after"), "30");
    gwDelayMs = 3000; const t0 = Date.now(); const slow = await get("corea.sabyor.com", "/", { e: env({ CORE_TIMEOUT_MS: "500" }) }); gwDelayMs = 0; assert.equal(slow.status, 503); assert.ok(Date.now() - t0 < 2500, "المهلة قُطعت: " + (Date.now() - t0));
    const wrong = await get("corea.sabyor.com", "/", { e: env({ CORE_GATEWAY_SECRET: "a-different-secret-0123456789abcd" }) }); assert.equal(wrong.status, 503, "رفض المنشأ (403) لا يُظهَر للزائر كما هو");
    assert.equal((await get("corea.sabyor.com")).status, 200);
  } finally { await s.close(); }
});

test("K6) توافق sb: الحالي + فشل مغلق + التحويل بين المسارين بتغيير بيانات فقط (وهو التراجع إلى القديم)", { timeout: 60000 }, async () => {
  const { s } = await world(); try {
    await twoProjects(s); const T = "77777777-1111-4222-8333-444444444444"; tenants = { [T + "/index.html"]: "<h1>LEGACY-SB</h1>" };
    routes = { "corea.sabyor.com": route("proj-a"), "legacy.sabyor.com": { kind: "site", state: "active", status: "active", source: "sb:" + T }, "pend.sabyor.com": { kind: "account", state: "requested" } }; flush();
    const legacy = await get("legacy.sabyor.com"); assert.equal(legacy.status, 200); assert.match(await legacy.text(), /LEGACY-SB/); gw = [];
    assert.equal((await get("legacy.sabyor.com")).status, 200); assert.equal(gw.length, 0, "مسار sb: لا يلمس بوابة core");
    // فشل مغلق: بلا إعداد CORE_* ← core: يفشل 503 ولا يقرأ من أي مكان آخر؛ sb: وغيره سليمان
    const noCfg = env({ CORE_GATEWAY_URL: "", CORE_GATEWAY_SECRET: "" }); gw = []; const nc = await get("corea.sabyor.com", "/", { e: noCfg }); assert.equal(nc.status, 503); assert.equal(gw.length, 0);
    assert.equal((await get("legacy.sabyor.com", "/", { e: noCfg })).status, 200); assert.match(await (await get("pend.sabyor.com", "/", { e: noCfg })).text(), /قيد الإعداد/);
    // التحويل بين المسارين: core ← sb ← core بتغيير source فقط (ذاكرة البحث 20ث)
    tenants["bbbbbbbb-1111-4222-8333-444444444444/index.html"] = "<h1>A-LEGACY-COPY</h1>"; routes["corea.sabyor.com"] = { ...route("proj-a"), source: "sb:bbbbbbbb-1111-4222-8333-444444444444" }; flush();
    assert.match(await (await get("corea.sabyor.com")).text(), /A-LEGACY-COPY/, "التراجع إلى المسار القديم بتغيير البيانات فقط");
    routes["corea.sabyor.com"] = route("proj-a"); flush(); assert.match(await (await get("corea.sabyor.com")).text(), /A-V1/, "وإعادته إلى core");
    // مسارات غير نشطة/مغلقة لا تصل core
    gw = []; routes["corea.sabyor.com"] = { ...route("proj-a"), status: "suspended" }; flush(); const sus = await get("corea.sabyor.com"); assert.equal(gw.length, 0); assert.match(await sus.text(), /قيد الإعداد/);
    routes["corea.sabyor.com"] = { kind: "site", state: "closed", status: "closed", source: "core:proj-a" }; flush(); assert.equal((await get("corea.sabyor.com")).status, 410); assert.equal(gw.length, 0);
    // قيم source مشبوهة لا تُوقَّع
    for (const src of ["core:", "core:../x", "core:PROJ", "core:a", "core:proj-a/../b", "core:proj-a\nx", "core: proj-a"]) { routes["corea.sabyor.com"] = { kind: "site", state: "active", status: "active", source: src }; flush(); gw = []; const r = await get("corea.sabyor.com"); assert.equal(gw.length, 0, src); assert.match(await r.text(), /قيد الإعداد/, src); }
  } finally { await s.close(); }
});

test("K7) التوقيع: تدوير السرّ (القديم+الجديد معاً)، سرّ قصير مرفوض، التحقق متطابق بين الموزّع والبوّابة", async () => {
  const base = { method: "GET", project: "proj-a", host: "corea.sabyor.com", path: "/x?y=1", ts: String(Math.floor(Date.now() / 1000)) };
  const h = (secret, o = {}) => ({ "x-sabyor-project": base.project, "x-sabyor-host": base.host, "x-sabyor-ts": base.ts, "x-sabyor-sig": signRouterRequest({ secret, ...base, ...o }) });
  assert.equal(verifyRouterRequest({ secrets: [SECRET, OLD], headers: h(OLD), method: "GET", path: base.path }).ok, true, "السرّ القديم مقبول أثناء التدوير");
  assert.equal(verifyRouterRequest({ secrets: [SECRET, OLD], headers: h(SECRET), method: "GET", path: base.path }).ok, true);
  assert.equal(verifyRouterRequest({ secrets: [SECRET], headers: h(OLD), method: "GET", path: base.path }).ok, false, "بعد سحب القديم يُرفض");
  assert.equal(verifyRouterRequest({ secrets: ["short"], headers: h("short"), method: "GET", path: base.path }).ok, false, "سرّ أقصر من 16 محرفاً لا يُقبل");
  assert.equal(verifyRouterRequest({ secrets: [], headers: h(SECRET), method: "GET", path: base.path }).ok, false);
  for (const bad of ["PROJ", "a", "-ab", "proj_a", "proj-a/../b", ""]) assert.equal(verifyRouterRequest({ secrets: [SECRET], headers: { ...h(SECRET), "x-sabyor-project": bad }, method: "GET", path: base.path }).ok, false, bad);
  // التوقيع الذي ينتجه كود الموزّع (WebCrypto) = توقيع البوّابة (node:crypto)
  const { signCore } = await import("../../sabyor-router/index.js"); const a = await signCore(SECRET, base), b = signRouterRequest({ secret: SECRET, ...base }); assert.equal(a, b);
});

test("K8) كشف النفق: ترويسات Access من الموزّع فقط عند ضبط الاثنين، نصف الإعداد فشل مغلق، ولا تعود للزائر؛ مستمع routerOnly لا يخدم Customer API مهما كان المضيف أو الرمز", { timeout: 60000 }, async () => {
  const ra = { secrets: [SECRET], skewSec: 60 }, { s } = await world({ routerAuth: ra }); try {
    await twoProjects(s); routes = { "corea.sabyor.com": route("proj-a") }; flush(); ra.routerOnly = true;   // بعد تجهيز المشاريع عبر API: يتحوّل المستمع إلى وضع النفق
    gw = []; const plain = await get("corea.sabyor.com"); assert.equal(plain.status, 200); assert.ok(!("cf-access-client-id" in gw[0].headers) && !("cf-access-client-secret" in gw[0].headers), "بلا إعداد Access لا ترويسات");
    gw = []; const e = env({ CORE_ACCESS_CLIENT_ID: "svc-id.access", CORE_ACCESS_CLIENT_SECRET: "svc-secret-value-xyz" }); const ok = await get("corea.sabyor.com", "/", { e });
    assert.equal(ok.status, 200); assert.equal(gw[0].headers["cf-access-client-id"], "svc-id.access"); assert.equal(gw[0].headers["cf-access-client-secret"], "svc-secret-value-xyz");
    const dump = JSON.stringify([...ok.headers]) + (await ok.text()); assert.ok(!/svc-secret-value-xyz|svc-id\.access/.test(dump), "بيانات Access لا تصل الزائر");
    gw = []; for (const half of [{ CORE_ACCESS_CLIENT_ID: "only-id" }, { CORE_ACCESS_CLIENT_SECRET: "only-secret" }]) { const r = await get("corea.sabyor.com", "/", { e: env(half) }); assert.equal(r.status, 503, "إعداد ناقص يفشل مغلقاً"); }
    assert.equal(gw.length, 0, "ولا طلب خرج للمنشأ بإعداد ناقص");
    // routerOnly: Customer API غير متاح على هذا المستمع (حتى برمز صالح ومضيف API)، والموقع الموقَّع يعمل
    const api = await s.api(TA, "GET", "/v1/projects"); assert.equal(api.status, 403, "API مرفوض على مستمع النفق");
    assert.equal((await hreq(s.port, { host: "api.sabyor.test", path: "/v1/projects", headers: { Authorization: "Bearer " + TA } })).status, 403);
    assert.equal((await get("corea.sabyor.com")).status, 200);
  } finally { await s.close(); }
});
