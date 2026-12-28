/* EG3 — عقد core v1 على جانب الموزّع (بلا شبكة): التوقيع (صحيح/خاطئ/منتهٍ/مُتلاعَب به)، تلاعب الترويسات وانتحال المشروع، العزل،
   مصفوفة فشل البوّابة وتعافيها، عدم وجود بديل صامت، قائمة بيضاء للاستجابة، والتراجع الفوري core→sb. التحقق يتم بمنطق البوّابة نفسه (router-auth.mjs). */
import test, { mock, after } from "node:test";
import assert from "node:assert/strict";
import worker, { signCore } from "../../sabyor-router/index.js";
import { signRouterRequest, verifyRouterRequest, ROUTER_HEADERS } from "../src/router-auth.mjs";

const SECRET = "eg3-router-secret-0123456789abcdef", OLD = "eg3-router-OLD-secret-0123456789ab", GW = "https://gw.test", SB = "https://sb.test", UUID = "aaaaaaaa-1111-4222-8333-444444444444";
const real = globalThis.fetch; after(() => { globalThis.fetch = real; });
let routes = {}, calls = [], gwMode = "ok", gwResp = null, tenants = {};
globalThis.fetch = async (u, o = {}) => {
  const url = String(u), h = Object.fromEntries(new Headers(o.headers || {}));
  if (url.startsWith(SB + "/rest/v1/rpc/tenancy_route")) { calls.push({ t: "rpc" }); return new Response(JSON.stringify(routes[JSON.parse(o.body).p_host] ?? { kind: "unknown" }), { status: 200 }); }
  if (url.startsWith(SB + "/storage/v1/object/public/tenants/")) { const k = decodeURIComponent(url.split("/tenants/")[1]); calls.push({ t: "tenant", k }); return k in tenants ? new Response(tenants[k], { status: 200, headers: { "content-type": "text/plain" } }) : new Response("{}", { status: 400 }); }
  if (url.startsWith(GW)) {
    const c = { t: "gw", url, method: o.method || "GET", h }; calls.push(c);
    if (gwMode === "throw") throw new TypeError("network down");
    if (gwMode === "hang") return new Promise((_, bad) => o.signal?.addEventListener("abort", () => bad(new DOMException("aborted", "AbortError"))));
    if (gwResp) return typeof gwResp === "function" ? gwResp(c) : gwResp.clone();
    return new Response("<h1>ok</h1>", { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache", etag: '"abc"', "set-cookie": "leak=1", "x-powered-by": "node", location: "https://evil.test/", "content-security-policy": "default-src *", "access-control-allow-origin": "*" } });
  }
  calls.push({ t: "other", url }); return new Response("origin", { status: 200 });
};
const route = (p, x = {}) => ({ kind: "site", state: "active", status: "active", source: "core:" + p, ...x });
const E = (x = {}) => ({ SUPABASE_URL: SB, SUPABASE_KEY: "k", PLATFORM_DOMAIN: "sabyor.com", CORE_GATEWAY_URL: GW, CORE_GATEWAY_SECRET: SECRET, ...x });
let n = 0; const H = (p = "proj-a") => { const h = `c${++n}-${p}.sabyor.com`; routes[h] = route(p); return h; };
const get = (host, path = "/", { method = "GET", headers = {}, e = E() } = {}) => worker.fetch(new Request(`https://${host}${path}`, { method, headers }), e);
const reset = () => { routes = {}; calls = []; gwMode = "ok"; gwResp = null; tenants = {}; };
const gw = () => calls.filter((c) => c.t === "gw"), nonGw = () => calls.filter((c) => c.t !== "gw" && c.t !== "rpc");
const verify = (c, secrets = [SECRET], now = Date.now()) => verifyRouterRequest({ secrets, headers: c.h, method: c.method, path: new URL(c.url).pathname + new URL(c.url).search, now });

test("E1) HMAC: ما يوقّعه الموزّع تقبله البوّابة (GET وHEAD) ويربط المشروع والمضيف والمسار والاستعلام", async () => {
  reset(); const h = H("proj-a"); for (const m of ["GET", "HEAD"]) { await get(h, "/a/b.css?v=1&x=%20y", { method: m }); const c = gw().at(-1); const v = verify(c); assert.equal(v.ok, true, m); assert.equal(v.project, "proj-a"); assert.equal(v.host, h); }
  assert.equal(signCore !== undefined, true);
});
test("E2) HMAC خاطئ/منتهٍ/مُتلاعَب به: كلها تُرفض عند التحقق (سرّ خاطئ، طابع قديم/مستقبلي، حدّ 60ث، مضيف/مسار/استعلام/طريقة/مشروع مغيَّر، أجزاء ناقصة)", async () => {
  reset(); const h = H("proj-a"); await get(h, "/p?q=1"); const c = gw()[0], path = "/p?q=1", now = Date.now();
  const mut = (f) => ({ ...c, h: f({ ...c.h }) }), ok = (cc, o = {}) => verifyRouterRequest({ secrets: o.secrets || [SECRET], headers: cc.h, method: o.method || c.method, path: o.path ?? path, now: o.now ?? now }).ok;
  assert.equal(ok(c), true);
  assert.equal(ok(c, { secrets: ["another-secret-0123456789abcdef"] }), false, "سرّ خاطئ");
  assert.equal(ok(c, { now: now + 61_000 }), false, "منتهٍ (+61ث)"); assert.equal(ok(c, { now: now - 61_000 }), false, "مستقبلي (−61ث)"); assert.equal(ok(c, { now: now + 59_000 }), true, "داخل النافذة");
  assert.equal(ok(c, { path: "/other?q=1" }), false, "مسار آخر"); assert.equal(ok(c, { path: "/p?q=2" }), false, "استعلام آخر"); assert.equal(ok(c, { method: "HEAD" }), false, "طريقة أخرى");
  assert.equal(ok(mut((x) => { x["x-sabyor-host"] = "evil.sabyor.com"; return x; })), false, "مضيف مغيَّر");
  assert.equal(ok(mut((x) => { x["x-sabyor-project"] = "proj-b"; return x; })), false, "مشروع مغيَّر ⇒ لا تُستعمل توقيعات مشروع على آخر");
  assert.equal(ok(mut((x) => { x["x-sabyor-ts"] = String(Number(x["x-sabyor-ts"]) + 1); return x; })), false, "طابع مغيَّر");
  assert.equal(ok(mut((x) => { x["x-sabyor-sig"] = x["x-sabyor-sig"].slice(0, -2) + "AA"; return x; })), false, "توقيع معدَّل");
  assert.equal(ok(mut((x) => { x["x-sabyor-sig"] = x["x-sabyor-sig"].slice(0, 10); return x; })), false, "توقيع مبتور");
  assert.equal(ok(mut((x) => { x["x-sabyor-sig"] = "A".repeat(500); return x; })), false, "توقيع ضخم");
  for (const k of ROUTER_HEADERS) assert.equal(ok(mut((x) => { delete x[k]; return x; })), false, "ترويسة ناقصة: " + k);
  assert.equal(ok(mut((x) => x), { secrets: [] }), false); assert.equal(ok(mut((x) => x), { secrets: ["short"] }), false, "سرّ أقصر من 16");
});
test("E3) تدوير السرّ: الموزّع بالسرّ الجديد؛ البوّابة تقبل [جديد، قديم]؛ ولا تقبل السرّ القديم وحده بعد سحبه", async () => {
  reset(); const h = H(); await get(h, "/", { e: E({ CORE_GATEWAY_SECRET: OLD }) }); const o = gw().at(-1); await get(h, "/", { e: E({ CORE_GATEWAY_SECRET: SECRET }) }); const nw = gw().at(-1);
  assert.equal(verify(o, [SECRET, OLD]).ok, true); assert.equal(verify(nw, [SECRET, OLD]).ok, true, "أثناء التدوير كلاهما يُقبل");
  assert.equal(verify(o, [SECRET]).ok, false, "بعد سحب القديم يُرفض"); assert.equal(verify(nw, [SECRET]).ok, true);
});
test("E4) تلاعب الترويسات: ما يرسله العميل (x-sabyor-*، cookie، authorization، x-forwarded-*، host، cf-*) لا يصل البوّابة؛ المشروع من tenancy_route فقط", async () => {
  reset(); const h = H("proj-a"); await get(h, "/", { headers: { "x-sabyor-project": "victim-proj", "x-sabyor-host": "victim.sabyor.com", "x-sabyor-ts": "1", "x-sabyor-sig": "forged", cookie: "s=1", authorization: "Bearer T", "x-forwarded-for": "1.2.3.4", "x-forwarded-host": "evil", "x-real-ip": "9.9.9.9", "cf-access-client-id": "id", "cf-access-client-secret": "sec", "x-api-key": "k", accept: "text/html", "accept-language": "fr", "if-none-match": '"x"' } });
  const c = gw()[0], keys = Object.keys(c.h).sort();
  assert.deepEqual(keys, ["accept", "accept-language", "if-none-match", "x-sabyor-host", "x-sabyor-project", "x-sabyor-sig", "x-sabyor-ts"], "قائمة بيضاء حرفية: " + keys);
  assert.equal(c.h["x-sabyor-project"], "proj-a"); assert.equal(c.h["x-sabyor-host"], h); assert.equal(verify(c).ok, true);
});
test("E5) ترويسات Access تُرسَل فقط عند ضبط الاثنين؛ نصف الإعداد فشل مغلق بلا طلب", async () => {
  reset(); const h = H(); await get(h, "/", { e: E({ CORE_ACCESS_CLIENT_ID: "id", CORE_ACCESS_CLIENT_SECRET: "sec" }) }); assert.equal(gw()[0].h["cf-access-client-id"], "id"); assert.equal(gw()[0].h["cf-access-client-secret"], "sec");
  for (const half of [{ CORE_ACCESS_CLIENT_ID: "id" }, { CORE_ACCESS_CLIENT_SECRET: "sec" }]) { reset(); const h2 = H(); const r = await get(h2, "/", { e: E(half) }); assert.equal(r.status, 503); assert.equal(gw().length, 0, "لا طلب يخرج"); }
});
test("E6) GET وHEAD فقط: غيرهما 405 + Allow بلا اتصال بالبوّابة", async () => {
  reset(); const h = H(); for (const m of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) { const r = await get(h, "/", { method: m }); assert.equal(r.status, 405, m); assert.equal(r.headers.get("allow"), "GET, HEAD"); }
  assert.equal(gw().length, 0);
});
test("E7) مسارات خبيثة: إمّا لا تصل البوّابة أبداً، أو تصلها بعد تطبيع URL بمسار نظيف داخل جذر المشروع (لا .. ولا // ولا \\ ولا %2e/%5c/%00)", async () => {
  reset(); const h = H(); const paths = ["/%2e%2e/secret", "/a/%2e%2e/b", "/a%5cb", "/a%00b", "/a%2f%2fb", "//x", "/a//b", "/%2e/x", "/a/%2E%2e/b", "/%c0%ae%c0%ae/x", "/a/../../b", "/..;/x", "/a/%252e%252e/b", "/%u002e%u002e/x", "/a%0d%0ab"];
  let reached = 0, blocked = 0;
  for (const p of paths) { calls = []; const r = await get(h, p); const g = gw();
    if (!g.length) { blocked++; assert.ok([404, 400].includes(r.status), p + " → " + r.status); continue; }
    reached++; const path = new URL(g[0].url).pathname;                                                    // ما يصل البوّابة فعلاً (مُطبَّع ومُوقَّع)
    assert.ok(!/(^|\/)\.\.?(\/|$)|\/\/|\\|%2e|%2f|%5c|%00|[\u0000-\u001f]/i.test(path.replace(/%252e/gi, "")) || /%25/.test(path), p + " → وصل بمسار مريب: " + path);
    assert.ok(path.startsWith("/") && !path.includes("/../"), p + " → " + path); assert.equal(verify(g[0]).ok, true, "الموقَّع هو المُطبَّع نفسه"); }
  assert.ok(blocked >= 5, "المحظور فعلاً: " + blocked + " (وصل مُطبَّعاً: " + reached + ")"); assert.equal(nonGw().length, 0);
});
test("E8) سلامة المصدر قبل أي توقيع: معرّف المشروع غير الصالح أو الحالة غير active أو الشكل غير الرسمي ⇒ لا اتصال بالبوّابة", async () => {
  reset(); const bad = ["core:Proj-A", "core:a", "core:-ab", "core:ab-", "core:proj_a", "core:proj-a/", "core:proj-a:", "core:proj-a:v1", "core:a:b:c", "core: proj-a", "CORE:proj-a", "ed:proj-a", "sb:" + UUID, "gh:o/r", "core:" + "a".repeat(41)];
  for (const s of bad) { const h = `bad${++n}.sabyor.com`; routes[h] = route("x", { source: s }); const r = await get(h); assert.ok([200, 404].includes(r.status) || r.status === 503, s + " → " + r.status); }
  assert.equal(gw().length, 0, "لا طلب إلى البوّابة لأي شكل غير رسمي: " + gw().map((c) => c.url));
  for (const st of ["suspended", "pending", "deleted", undefined]) { const h = `st${++n}.sabyor.com`; routes[h] = route("proj-a", { status: st }); await get(h); } assert.equal(gw().length, 0, "الحالة غير active");
  for (const state of ["archived", "closed"]) { const h = `sa${++n}.sabyor.com`; routes[h] = route("proj-a", { state }); const r = await get(h); assert.equal(r.status, 410); } assert.equal(gw().length, 0);
});
test("E9) غياب البوّابة أو فشلها ⇒ 503 مغلق دائماً؛ لا بديل صامت (لا tenants ولا الأصل)", async () => {
  reset(); const h = H();
  const noenv = [{ CORE_GATEWAY_URL: "" }, { CORE_GATEWAY_SECRET: "" }, { CORE_GATEWAY_URL: undefined, CORE_GATEWAY_SECRET: undefined }];
  for (const e of noenv) { const r = await get(h, "/", { e: E(e) }); assert.equal(r.status, 503); assert.equal(r.headers.get("retry-after"), "30"); assert.equal(r.headers.get("cache-control"), "no-store"); }
  assert.equal(gw().length, 0);
  const bads = [() => (gwMode = "throw"), () => { gwMode = "ok"; gwResp = new Response("x", { status: 500 }); }, () => { gwResp = new Response("x", { status: 502 }); }, () => { gwResp = new Response("x", { status: 503 }); }, () => { gwResp = new Response("x", { status: 403 }); }, () => { gwResp = new Response("x", { status: 401 }); },
    () => { gwResp = new Response(null, { status: 302, headers: { location: "https://evil.test/" } }); }, () => { gwResp = new Response(null, { status: 204 }); }, () => { gwResp = new Response("x", { status: 301, headers: { location: "/" } }); }, () => { gwResp = new Response("x", { status: 429 }); }];
  for (const set of bads) { gwMode = "ok"; gwResp = null; set(); const r = await get(h); assert.equal(r.status, 503, "status=" + r.status); assert.equal(r.headers.get("retry-after"), "30"); assert.equal(r.headers.get("location"), null); assert.ok(!(await r.text()).includes("evil.test")); }
  assert.equal(nonGw().length, 0, "لا tenants ولا أصل: " + JSON.stringify(nonGw()));
});
test("E10) بوّابة بطيئة: مهلة قابلة للضبط (0.5–30ث) ⇒ 503 دون انتظار طويل؛ ثم تعافٍ تلقائي بلا تدخّل", async () => {
  reset(); const h = H(); gwMode = "hang"; const t0 = Date.now(); const r = await get(h, "/", { e: E({ CORE_TIMEOUT_MS: "500" }) }); assert.equal(r.status, 503); assert.ok(Date.now() - t0 < 3000, "المهلة " + (Date.now() - t0));
  const r2 = await get(h, "/", { e: E({ CORE_TIMEOUT_MS: "1" }) }); assert.equal(r2.status, 503, "الحدّ الأدنى 500ms لا يُعطّل");
  gwMode = "ok"; const r3 = await get(h); assert.equal(r3.status, 200); assert.equal(await r3.text(), "<h1>ok</h1>");
});
test("E11) تعافٍ بلا حالة عالقة: فشل ثم نجاح ثم فشل ثم نجاح — كل طلب مستقل، والفشل لا يُخزَّن", async () => {
  reset(); const h = H(); const seq = []; for (const m of ["throw", "ok", "throw", "ok", "ok"]) { gwMode = m; seq.push((await get(h)).status); } assert.deepEqual(seq, [503, 200, 503, 200, 200]);
});
test("E12) استجابة المنشأ: قائمة بيضاء للترويسات (content-type, cache-control, etag, content-length) فقط؛ لا set-cookie/location/CSP/CORS/x-powered-by", async () => {
  reset(); const h = H(); const r = await get(h); assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "text/html; charset=utf-8"); assert.equal(r.headers.get("etag"), '"abc"'); assert.equal(r.headers.get("cache-control"), "no-cache");
  for (const k of ["set-cookie", "location", "content-security-policy", "access-control-allow-origin", "x-powered-by"]) assert.equal(r.headers.get(k), null, k);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff"); assert.ok(r.headers.get("strict-transport-security"));
});
test("E13) 304 بلا جسم؛ 404 نصّي من المنشأ ⇒ صفحة المنصة no-store؛ 404 HTML من المشروع يُمرَّر كما هو مع no-store؛ HEAD بلا جسم", async () => {
  reset(); const h = H(); gwResp = new Response(null, { status: 304, headers: { etag: '"abc"' } }); const a = await get(h, "/", { headers: { "if-none-match": '"abc"' } }); assert.equal(a.status, 304); assert.equal(await a.text(), "");
  gwResp = new Response("not found", { status: 404, headers: { "content-type": "text/plain" } }); const b = await get(h, "/zz"); assert.equal(b.status, 404); assert.equal(b.headers.get("cache-control"), "no-store"); assert.ok((await b.text()).includes("<html"));
  gwResp = new Response("<h1>proj-404</h1>", { status: 404, headers: { "content-type": "text/html" } }); const c = await get(h, "/zz"); assert.equal(c.status, 404); assert.equal(c.headers.get("cache-control"), "no-store"); assert.equal(await c.text(), "<h1>proj-404</h1>");
  gwResp = null; const d = await get(h, "/", { method: "HEAD" }); assert.equal(d.status, 200); assert.equal(await d.text(), "");
});
test("E14) العزل بين مشروعين: كل مضيف يرسل مشروعه فقط، والتوقيعات غير قابلة للتبادل", async () => {
  reset(); const ha = H("proj-a"), hb = H("proj-b"); await get(ha, "/x"); await get(hb, "/x"); const [ca, cb] = gw();
  assert.equal(ca.h["x-sabyor-project"], "proj-a"); assert.equal(cb.h["x-sabyor-project"], "proj-b"); assert.equal(verify(ca).project, "proj-a"); assert.equal(verify(cb).project, "proj-b");
  const swap = { ...ca, h: { ...ca.h, "x-sabyor-project": "proj-b", "x-sabyor-host": cb.h["x-sabyor-host"] } }; assert.equal(verify(swap).ok, false, "توقيع A لا يصلح لمشروع/مضيف B");
  const crossHost = { ...ca, h: { ...ca.h, "x-sabyor-host": cb.h["x-sabyor-host"] } }; assert.equal(verify(crossHost).ok, false);
});
test("E15) التراجع الفوري core→sb بتغيير بيانات فقط (لا نشر كود): بعد انتهاء ذاكرة البحث (≤20ث) تُخدَم tenants/ ولا تُلمس البوّابة، وبالعكس", async () => {
  reset(); mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 }); try {
    const h = `flip${++n}.sabyor.com`; routes[h] = route("proj-a"); tenants[UUID + "/index.html"] = "<h1>LEGACY</h1>";
    assert.equal((await get(h)).status, 200); assert.equal(gw().length, 1);
    routes[h] = { kind: "site", state: "active", status: "active", source: "sb:" + UUID }; mock.timers.tick(21_000);
    const r = await get(h); assert.equal(r.status, 200); assert.equal(await r.text(), "<h1>LEGACY</h1>"); assert.equal(gw().length, 1, "لم تُلمَس البوّابة بعد التراجع");
    routes[h] = route("proj-a"); mock.timers.tick(21_000); assert.equal((await get(h)).status, 200); assert.equal(gw().length, 2, "العودة إلى core بالبيانات فقط");
  } finally { mock.timers.reset(); }
});
test("E16) الموزّع لا يعرف سرّاً سوى ما في env ولا يسرّب السرّ في أي استجابة أو ترويسة صادرة", async () => {
  reset(); const h = H(); const r = await get(h); const dump = JSON.stringify([...r.headers]) + (await r.text()) + JSON.stringify(gw().map((c) => c.h)); assert.ok(!dump.includes(SECRET), "السرّ ظهر!");
  gwMode = "throw"; const f = await get(h); assert.ok(!(await f.text()).includes(SECRET));
});
test("E17) أي مضيف على مشروع لا يُسمح له بتجاوز لوحة المنصّة: /dashboard لا يصل البوّابة", async () => {
  reset(); const h = H(); for (const p of ["/dashboard", "/dashboard/x"]) { const r = await get(h, p); assert.equal(r.status, 200); assert.ok((await r.text()).includes("<html")); } assert.equal(gw().length, 0);
});
test("E18) توقيع الموزّع مطابق لتوقيع البوّابة لنفس المدخلات (لا انجراف بين تنفيذين: Web Crypto مقابل Node crypto)", async () => {
  const args = { method: "GET", project: "proj-a", host: "h.sabyor.com", path: "/a?b=1&c=%E2%9C%93", ts: "1800000000" };
  assert.equal(await signCore(SECRET, args), signRouterRequest({ secret: SECRET, ...args }));
});
