import test from "node:test"; import assert from "node:assert/strict";
import worker, { lookup, langOf, relPath, siteIdOf, etagMatches } from "../index.js";
const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_KEY: "pk", PLATFORM_DOMAIN: "sabyor.com" };
let routes = {}, calls = [], origin = 0, storage = [], files = {}, storage_fail = 0; const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  if (String(u).includes("/rpc/tenancy_route")) { const h = JSON.parse(o.body).p_host; calls.push(h); const v = routes[h]; if (v === "FAIL") return new Response("x", { status: 500 }); return new Response(JSON.stringify(v || { kind: "unknown" }), { status: 200 }); }
  if (String(u).includes("/storage/v1/object/public/tenants/")) { const k = decodeURIComponent(String(u).split("/storage/v1/object/public/tenants/")[1]); storage.push(k); if (storage_fail) return new Response("e", { status: storage_fail }); const f = files[k];
    if (f === undefined) return new Response('{"error":"not_found"}', { status: 400, headers: { "content-type": "application/json" } });
    return new Response(f, { status: 200, headers: { "content-type": "text/plain", "set-cookie": "sb=1", "x-sb": "1", "content-length": String(f.length) } }); }
  origin++; return new Response("origin-ok", { status: 200 });
};
const get = (u, h = {}) => worker.fetch(new Request(u, { headers: h }), env);
const reset = () => { routes = {}; calls = []; origin = 0; storage = []; files = {}; storage_fail = 0; };
test("الجذر وwww وorigin يمرّون إلى الأصل بلا بحث", async () => { reset();
  for (const u of ["https://sabyor.com/", "https://www.sabyor.com/x", "https://origin.sabyor.com/"]) assert.equal(await (await get(u)).text(), "origin-ok");
  assert.equal(calls.length, 0); assert.equal(origin, 3); });
test("مضيف مجهول: 404 بلا تخزين ولا فهرسة", async () => { reset(); const r = await get("https://nobody1.sabyor.com/");
  assert.equal(r.status, 404); assert.equal(r.headers.get("cache-control"), "no-store"); assert.equal(r.headers.get("x-robots-tag"), "noindex"); assert.match(await r.text(), /غير مسجّل/); });
test("حساب بموقع قيد الطلب: صفحة إعداد 200 ولوحة قيد التجهيز على /dashboard", async () => { reset(); routes["user001.sabyor.com"] = { kind: "account", state: "requested", status: "requested" };
  const a = await get("https://user001.sabyor.com/"); assert.equal(a.status, 200); assert.match(await a.text(), /قيد الإعداد/);
  const b = await get("https://user001.sabyor.com/dashboard"); assert.equal(b.status, 200); assert.match(await b.text(), /لوحة التاجر قيد التجهيز/);
  const c = await get("https://user001.sabyor.com/dashboard/orders"); assert.match(await c.text(), /لوحة التاجر قيد التجهيز/);
  const d = await get("https://user001.sabyor.com/dashboardx"); assert.match(await d.text(), /قيد الإعداد/); });
test("الفرنسية عند Accept-Language: fr", async () => { reset(); routes["user001.sabyor.com"] = { kind: "account", state: "requested" };
  const t = await (await get("https://user001.sabyor.com/dashboard", { "accept-language": "fr-FR,fr;q=0.9" })).text(); assert.match(t, /Tableau de bord en préparation/); assert.match(t, /dir="ltr"/); assert.equal(langOf(new Request("https://a.b/")), "ar"); });
test("إعادة تسمية: 301 إلى العنوان الجديد مع المسار", async () => { reset(); routes["sook.sabyor.com"] = { kind: "redirect", to: "sook2" };
  const r = await get("https://sook.sabyor.com/p/1?a=2"); assert.equal(r.status, 301); assert.equal(r.headers.get("location"), "https://sook2.sabyor.com/p/1?a=2"); });
test("redirect بهدف مشبوه لا يُتّبع", async () => { reset(); routes["a1b.sabyor.com"] = { kind: "redirect", to: "evil.com/x" }; assert.equal((await get("https://a1b.sabyor.com/")).status, 404); });
test("gone وarchived وclosed ⇒ 410", async () => { reset(); routes["g1x.sabyor.com"] = { kind: "gone" }; routes["a1x.sabyor.com"] = { kind: "site", state: "archived" }; routes["c1x.sabyor.com"] = { kind: "site", state: "closed" };
  for (const h of ["g1x", "a1x", "c1x"]) assert.equal((await get(`https://${h}.sabyor.com/`)).status, 410); });
test("فشل البحث ⇒ 503 + retry-after ولا يُخزَّن الفشل", async () => { reset(); routes["fail1.sabyor.com"] = "FAIL";
  const r = await get("https://fail1.sabyor.com/"); assert.equal(r.status, 503); assert.equal(r.headers.get("retry-after"), "30");
  routes["fail1.sabyor.com"] = { kind: "site", state: "requested" }; assert.equal((await get("https://fail1.sabyor.com/")).status, 200); });
test("نطاق خاص معروف يعرض صفحة الإعداد؛ والمجهول 404", async () => { reset(); routes["boutique.com"] = { kind: "site", state: "requested" };
  assert.equal((await get("https://boutique.com/")).status, 200); assert.equal((await get("https://other-shop.com/")).status, 404); });
test("ذاكرة قصيرة: طلبان متتاليان = بحث واحد", async () => { reset(); routes["m1.sabyor.com"] = { kind: "site", state: "requested" }; await get("https://m1.sabyor.com/"); await get("https://m1.sabyor.com/x"); assert.equal(calls.filter(h => h === "m1.sabyor.com").length, 1); });
test("الصفحات لا تعكس اسم المضيف ولا تحوي سكربتاً", async () => { reset(); routes["reflect77.sabyor.com"] = { kind: "site", state: "requested" };
  for (const u of ["https://reflect77.sabyor.com/", "https://reflect77.sabyor.com/dashboard", "https://nobody77.sabyor.com/"]) { const t = await (await get(u)).text(); assert.ok(!/reflect77|nobody77/.test(t)); assert.ok(!/<script/i.test(t)); } });
test("lookup يرفض رداً بشكل غير متوقع", async () => { reset(); const f = globalThis.fetch; globalThis.fetch = async () => new Response("[]", { status: 200 }); await assert.rejects(lookup("zz.sabyor.com", env, 1e12)); globalThis.fetch = f; });

const A = "aaaaaaaa-1111-4222-8333-444444444444", B = "bbbbbbbb-1111-4222-8333-444444444444";
const site = (id, extra = {}) => ({ kind: "site", state: "active", status: "active", source: "sb:" + id, ...extra });
test("موقع منشور: يخدم index بنوع html صحيح (لا text/plain من Storage) ولا يمرّر ترويسات المصدر", async () => { reset(); routes["shop1.sabyor.com"] = site(A); files[A + "/index.html"] = "<h1>hi</h1>";
  const r = await get("https://shop1.sabyor.com/"); assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "text/html; charset=utf-8"); assert.equal(await r.text(), "<h1>hi</h1>");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff"); assert.equal(r.headers.get("set-cookie"), null); assert.equal(r.headers.get("x-sb"), null); assert.deepEqual(storage, [A + "/index.html"]); });
test("أنواع الملفات من الامتداد: css/js/svg/png", async () => { reset(); routes["shop1.sabyor.com"] = site(A); for (const f of ["a.css", "app.js", "i.svg", "p.png"]) files[A + "/assets/" + f] = "x";
  const m = { "a.css": "text/css; charset=utf-8", "app.js": "text/javascript; charset=utf-8", "i.svg": "image/svg+xml", "p.png": "image/png" };
  for (const [f, ct] of Object.entries(m)) assert.equal((await get("https://shop1.sabyor.com/assets/" + f)).headers.get("content-type"), ct); });
test("مسار مجلد أو بلا امتداد ⇒ index.html داخل المجلد", async () => { reset(); routes["shop1.sabyor.com"] = site(A); files[A + "/p/x/index.html"] = "page"; files[A + "/p/index.html"] = "list";
  assert.equal(await (await get("https://shop1.sabyor.com/p/x/")).text(), "page"); assert.equal(await (await get("https://shop1.sabyor.com/p/x")).text(), "page"); assert.equal(await (await get("https://shop1.sabyor.com/p")).text(), "list"); });
test("العزل: معرّف الموقع من tenancy_route فقط؛ محاولات الخروج من المجلد أو بلوغ موقع آخر ⇒ لا طلب إلى مجلد موقع آخر", async () => { reset(); routes["shop1.sabyor.com"] = site(A); files[B + "/index.html"] = "SECRET-B"; files[A + "/index.html"] = "A";
  for (const p of ["/../" + B + "/index.html", "/%2e%2e/" + B + "/index.html", "/..%2f" + B + "/index.html", "/a/..%2f..%2f" + B + "/index.html", "/%2e%2e%2f" + B + "/index.html", "/a%5c..%5c" + B + "/index.html", "/x%00.html", "/.env", "/.git/config", "/a//b.html"]) {
    storage = []; const r = await get("https://shop1.sabyor.com" + p); const t = await r.text(); assert.ok(!t.includes("SECRET-B"), p); assert.ok(!storage.some(k => !k.startsWith(A + "/")), p + " → " + storage.join(",")); }
  assert.equal(await (await get("https://shop1.sabyor.com/")).text(), "A"); });
test("امتدادات غير معروفة أو خطرة (php/sql/bak) ⇒ 404 بلا طلب إلى Storage", async () => { reset(); routes["shop1.sabyor.com"] = site(A);
  for (const p of ["/x.php", "/db.sql", "/a.bak", "/install.php", "/noext.", "/f.PHP"]) { storage = []; assert.equal((await get("https://shop1.sabyor.com" + p)).status, 404, p); assert.equal(storage.length, 0, p); } });
test("ملف مفقود ⇒ 404.html للموقع إن وُجد (حالة 404) وإلا صفحة المنصة 404", async () => { reset(); routes["shop1.sabyor.com"] = site(A); files[A + "/404.html"] = "custom-nf";
  const r = await get("https://shop1.sabyor.com/nope.html"); assert.equal(r.status, 404); assert.equal(await r.text(), "custom-nf"); assert.equal(r.headers.get("cache-control"), "no-store");
  delete files[A + "/404.html"]; const r2 = await get("https://shop1.sabyor.com/nope.html"); assert.equal(r2.status, 404); assert.match(await r2.text(), /العنوان غير مسجّل/); });
test("فشل Storage (5xx) ⇒ 503 + retry-after، لا 404 مضلِّل", async () => { reset(); routes["shop1.sabyor.com"] = site(A); storage_fail = 500; const r = await get("https://shop1.sabyor.com/"); assert.equal(r.status, 503); assert.equal(r.headers.get("retry-after"), "30"); });
test("فقط GET وHEAD؛ HEAD بلا جسم", async () => { reset(); routes["shop1.sabyor.com"] = site(A); files[A + "/index.html"] = "body";
  const p = await worker.fetch(new Request("https://shop1.sabyor.com/", { method: "POST" }), env); assert.equal(p.status, 405); assert.equal(p.headers.get("allow"), "GET, HEAD");
  const h = await worker.fetch(new Request("https://shop1.sabyor.com/", { method: "HEAD" }), env); assert.equal(h.status, 200); assert.equal(await h.text(), ""); });
test("لا تقديم عند: source غير صالح، حالة غير active، موقع مؤرشف، أو /dashboard", async () => { reset(); files[A + "/index.html"] = "A-CONTENT";
  for (const [h, v] of [["b1", site(A, { source: "sb:../x" })], ["b2", site(A, { source: "sb:" + A + "/../" + B })], ["b3", site(A, { source: "gh:" + A })], ["b4", site(A, { status: "suspended" })], ["b5", { kind: "site", state: "requested" }]]) routes[h + "x.sabyor.com"] = v;
  for (const h of ["b1", "b2", "b3", "b4", "b5"]) { const t = await (await get(`https://${h}x.sabyor.com/`)).text(); assert.ok(!t.includes("A-CONTENT"), h); }
  assert.equal(storage.length, 0); routes["arc.sabyor.com"] = site(A, { state: "archived" }); assert.equal((await get("https://arc.sabyor.com/")).status, 410);
  routes["live.sabyor.com"] = site(A); assert.match(await (await get("https://live.sabyor.com/dashboard")).text(), /لوحة التاجر قيد التجهيز/); assert.equal(storage.length, 0); });
test("نطاق خاص مربوط بموقع منشور يخدم محتواه، وموقعان على مضيفين مختلفين لا يتبادلان الملفات", async () => { reset(); routes["mystore.net"] = site(A); routes["other.sabyor.com"] = site(B); files[A + "/index.html"] = "A-site"; files[B + "/index.html"] = "B-site";
  assert.equal(await (await get("https://mystore.net/")).text(), "A-site"); assert.equal(await (await get("https://other.sabyor.com/")).text(), "B-site"); });
test("relPath وsiteIdOf: وحدات", () => { assert.equal(relPath("/"), "index.html"); assert.equal(relPath("/a/b.css"), "a/b.css"); assert.equal(relPath("/a%20b/c.png"), "a b/c.png"); assert.equal(relPath("/%zz"), null); assert.equal(relPath("/../x.css"), null);
  assert.equal(siteIdOf({ status: "active", source: "sb:" + A }), A); assert.equal(siteIdOf({ status: "active", source: "sb:" + A.toUpperCase() }), null); assert.equal(siteIdOf({ status: "suspended", source: "sb:" + A }), null); assert.equal(siteIdOf(null), null); });
test.after(() => { globalThis.fetch = realFetch; });
test("etagMatches: قوي وضعيف وقائمة و* (RFC 9110) بلا إيجابيات كاذبة", () => {
  const e = '"abc123"';
  for (const v of ['"abc123"', 'W/"abc123"', ' W/"abc123" ', '"zzz", W/"abc123"', '*']) assert.equal(etagMatches(v, e), true, v);
  for (const v of [null, "", '"abc124"', 'W/"abc12"', '"abc123x"', 'abc123', 'W/']) assert.equal(etagMatches(v, e), false, String(v));
  assert.equal(etagMatches('W/"abc123"', 'W/"abc123"'), true);
});
