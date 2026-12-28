/* EG3 — عدم التراجع: الموزّع الجديد مقابل النسخة المنشورة حيّاً (Worker 69996a87، مجمَّدة في test/baseline). لا شبكة ولا Supabase حقيقي.
   نشغّل كلا الموزّعين على مصفوفة طلبات واحدة بنفس محاكي fetch ونقارن الحالة والترويسات (كلها) والجسم حرفياً.
   الفروق المقصودة الوحيدة: مصادر core:* (لا يملكها أي صف اليوم) — موثّقة في آخر الملف. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import neu from "../index.js";
import old from "./baseline/router-live-69996a87.mjs";

const here = dirname(fileURLToPath(import.meta.url)), B = JSON.parse(readFileSync(join(here, "baseline/BASELINE.json"), "utf8"));
const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_KEY: "pk", PLATFORM_DOMAIN: "sabyor.com" };
const A = "aaaaaaaa-1111-4222-8333-444444444444", C = "cccccccc-1111-4222-8333-444444444444";
let routes = {}, files = {}, storageFail = 0, log = [];
const real = globalThis.fetch; process.on("exit", () => { globalThis.fetch = real; });
globalThis.fetch = async (u, o = {}) => {
  const s = String(u);
  if (s.includes("/rpc/tenancy_route")) { const h = JSON.parse(o.body).p_host; log.push("rpc:" + h); const v = routes[h]; if (v === "FAIL") return new Response("x", { status: 500 }); return new Response(JSON.stringify(v ?? { kind: "unknown" }), { status: 200 }); }
  if (s.includes("/storage/v1/object/public/tenants/")) { const k = decodeURIComponent(s.split("/tenants/")[1]); log.push("tenant:" + k); if (storageFail) return new Response("e", { status: storageFail });
    const f = files[k]; if (f === undefined) return new Response('{"error":"not_found"}', { status: 400, headers: { "content-type": "application/json" } });
    return new Response(f, { status: 200, headers: { "content-type": "text/plain", "set-cookie": "sb=1", "x-sb": "1", "content-length": String(f.length) } }); }
  log.push("other:" + s); return new Response("origin-ok", { status: 200, headers: { "x-origin": "1" } });
};
const snap = async (r) => ({ status: r.status, headers: [...r.headers].sort(([a], [b]) => a.localeCompare(b)), body: await r.text() });
async function both(url, { method = "GET", headers = {} } = {}) {
  const run = async (w) => { log = []; const r = await w.fetch(new Request(url, { method, headers }), env); const s = await snap(r); return { s, log: [...log] }; };
  const o = await run(old), n = await run(neu); return { o, n };
}
const site = (id, x = {}) => ({ kind: "site", state: "active", status: "active", source: "sb:" + id, ...x });
let seq = 0; const host = (pre = "t") => `${pre}${++seq}x.sabyor.com`;

test("BD0: المرجع المجمَّد هو الموزّع المنشور (بصمة ثابتة، لا تُعدَّل بالخطأ)", () => {
  const h = createHash("sha256").update(readFileSync(join(here, "baseline/router-live-69996a87.mjs"))).digest("hex");
  assert.equal(h, B.sha256); assert.equal(B.worker_version, "69996a87");
});

const CASES = [
  ["الجذر", () => ["https://sabyor.com/", {}, null]], ["www", () => ["https://www.sabyor.com/x?y=1", {}, null]], ["origin", () => ["https://origin.sabyor.com/", {}, null]],
  ["مجهول", () => [`https://${host("nob")}/`, {}, null]],
  ["حساب قيد الطلب ع", () => { const h = host("acc"); return [`https://${h}/`, {}, [h, { kind: "account", state: "requested" }]]; }],
  ["حساب قيد الطلب fr", () => { const h = host("acc"); return [`https://${h}/`, { headers: { "accept-language": "fr-FR,fr;q=0.9" } }, [h, { kind: "account", state: "requested" }]]; }],
  ["لوحة قيد التجهيز", () => { const h = host("acc"); return [`https://${h}/dashboard/x`, {}, [h, { kind: "account", state: "requested" }]]; }],
  ["موقع قيد الطلب", () => { const h = host("st"); return [`https://${h}/`, {}, [h, { kind: "site", state: "requested" }]]; }],
  ["إعادة تسمية", () => { const h = host("rd"); return [`https://${h}/p?q=2`, {}, [h, { kind: "redirect", to: "newname" }]]; }],
  ["redirect مشبوه", () => { const h = host("rd"); return [`https://${h}/`, {}, [h, { kind: "redirect", to: "evil.com/x" }]]; }],
  ["gone", () => { const h = host("g"); return [`https://${h}/`, {}, [h, { kind: "gone" }]]; }],
  ["archived", () => { const h = host("g"); return [`https://${h}/`, {}, [h, { kind: "site", state: "archived" }]]; }],
  ["closed", () => { const h = host("g"); return [`https://${h}/`, {}, [h, { kind: "site", state: "closed" }]]; }],
  ["فشل البحث", () => { const h = host("f"); return [`https://${h}/`, {}, [h, "FAIL"]]; }],
  ["نطاق خاص معروف", () => ["https://boutique-eg3.com/", {}, ["boutique-eg3.com", { kind: "site", state: "requested" }]]],
  ["نطاق خاص مجهول", () => ["https://unknown-eg3.com/", {}, null]],
  ["sb: index", () => { const h = host("sb"); files[A + "/index.html"] = "<h1>hi</h1>"; return [`https://${h}/`, {}, [h, site(A)]]; }],
  ["sb: HEAD", () => { const h = host("sb"); files[A + "/index.html"] = "<h1>hi</h1>"; return [`https://${h}/`, { method: "HEAD" }, [h, site(A)]]; }],
  ["sb: css/js/svg/png/woff2", () => { const h = host("sb"); for (const f of ["a.css", "app.js", "i.svg", "p.png", "f.woff2"]) files[A + "/" + f] = "x"; return [`https://${h}/f.woff2`, {}, [h, site(A)]]; }],
  ["sb: css", () => { const h = host("sb"); files[A + "/a.css"] = "a{}"; return [`https://${h}/a.css`, {}, [h, site(A)]]; }],
  ["sb: مجلد", () => { const h = host("sb"); files[A + "/p/x/index.html"] = "page"; return [`https://${h}/p/x`, {}, [h, site(A)]]; }],
  ["sb: مجلد بشرطة", () => { const h = host("sb"); files[A + "/p/x/index.html"] = "page"; return [`https://${h}/p/x/`, {}, [h, site(A)]]; }],
  ["sb: مفقود مع 404.html", () => { const h = host("sb"); files[A + "/404.html"] = "<h1>nf</h1>"; return [`https://${h}/zzz.html`, {}, [h, site(A)]]; }],
  ["sb: مفقود بلا 404.html", () => { const h = host("sb"); return [`https://${h}/zzz.html`, {}, [h, site(A)]]; }],
  ["sb: فشل Storage 500", () => { const h = host("sb"); storageFail = 500; return [`https://${h}/`, {}, [h, site(A)]]; }],
  ["sb: فشل Storage 503", () => { const h = host("sb"); storageFail = 503; return [`https://${h}/`, {}, [h, site(A)]]; }],
  ["sb: POST", () => { const h = host("sb"); return [`https://${h}/`, { method: "POST" }, [h, site(A)]]; }],
  ["sb: PUT/DELETE", () => { const h = host("sb"); return [`https://${h}/`, { method: "DELETE" }, [h, site(A)]]; }],
  ["sb: dashboard", () => { const h = host("sb"); return [`https://${h}/dashboard/`, {}, [h, site(A)]]; }],
  ["sb: php/sql/env/bak", () => { const h = host("sb"); return [`https://${h}/wp-config.php`, {}, [h, site(A)]]; }],
  ["sb: dotfile", () => { const h = host("sb"); return [`https://${h}/.env`, {}, [h, site(A)]]; }],
  ["sb: traversal %2e%2e", () => { const h = host("sb"); return [`https://${h}/%2e%2e/${C}/index.html`, {}, [h, site(A)]]; }],
  ["sb: traversal مفكوك", () => { const h = host("sb"); return [`https://${h}/a/%2e%2e/%2e%2e/${C}/index.html`, {}, [h, site(A)]]; }],
  ["sb: باك سلاش", () => { const h = host("sb"); return [`https://${h}/a%5cb.css`, {}, [h, site(A)]]; }],
  ["sb: NUL", () => { const h = host("sb"); return [`https://${h}/a%00.css`, {}, [h, site(A)]]; }],
  ["sb: // مزدوجة", () => { const h = host("sb"); return [`https://${h}/a%2f%2fb.css`, {}, [h, site(A)]]; }],
  ["sb: UTF-8 مفكوك", () => { const h = host("sb"); files[A + "/ملف.css"] = "a{}"; return [`https://${h}/%D9%85%D9%84%D9%81.css`, {}, [h, site(A)]]; }],
  ["sb: UUID بحروف كبيرة", () => { const h = host("sb"); files[A.toUpperCase() + "/index.html"] = "no"; return [`https://${h}/`, {}, [h, site(A.toUpperCase())]]; }],
  ["sb: status غير active", () => { const h = host("sb"); files[A + "/index.html"] = "no"; return [`https://${h}/`, {}, [h, site(A, { status: "suspended" })]]; }],
  ["sb: مصدر مشوّه", () => { const h = host("sb"); return [`https://${h}/`, {}, [h, site(A, { source: "sb:../" + A })]]; }],
  ["gh: مصدر", () => { const h = host("gh"); return [`https://${h}/`, {}, [h, site(A, { source: "gh:owner/repo" })]]; }],
  ["ed: مصدر قديم", () => { const h = host("ed"); return [`https://${h}/`, {}, [h, site(A, { source: "ed:proj-a:vaaaa1-0000000a" })]]; }],
  ["بلا source", () => { const h = host("ns"); return [`https://${h}/`, {}, [h, { kind: "site", state: "active", status: "active" }]]; }],
  ["نطاق خاص مربوط بـsb:", () => { files[A + "/index.html"] = "custom"; return ["https://shop-eg3.com/", {}, ["shop-eg3.com", site(A)]]; }],
  ["كوكيز/Authorization من العميل لا تغيّر شيئاً", () => { const h = host("sb"); files[A + "/index.html"] = "ck"; return [`https://${h}/`, { headers: { cookie: "a=b", authorization: "Bearer x" } }, [h, site(A)]]; }],
];

for (const [name, mk] of CASES) test(`BD: ${name} — مطابق للنسخة المنشورة حرفياً`, async () => {
  routes = {}; files = {}; storageFail = 0; const [url, opts, rt] = mk(); if (rt) routes[rt[0]] = rt[1];
  const { o, n } = await both(url, opts);
  assert.deepEqual(n.s, o.s, "الاستجابة (الحالة+الترويسات+الجسم) تختلف عن المنشور");
  assert.deepEqual(n.log, o.log, "تسلسل الطلبات الخارجية (البحث/التخزين/الأصل) يختلف عن المنشور");
});

// ===== الفروق المقصودة الوحيدة (لا صف يملك هذه المصادر اليوم؛ سلوك الموزّع القديم: «قيد الإعداد» 200 لأنه لا يعرفها) =====
test("BD-INTENT: core:<p> بلا CORE_GATEWAY_* ⇒ 503 مغلق في الجديد (القديم: قيد الإعداد 200) — لا قراءة من أي مكان آخر", async () => {
  routes = {}; files = { [A + "/index.html"]: "must-not-serve" }; storageFail = 0; const h = host("co"); routes[h] = { kind: "site", state: "active", status: "active", source: "core:proj-a" };
  const { o, n } = await both(`https://${h}/`);
  assert.equal(o.s.status, 200); assert.equal(n.s.status, 503); assert.equal(n.s.headers.find(([k]) => k === "retry-after")[1], "30");
  assert.ok(!n.log.some((l) => l.startsWith("tenant:") || l.startsWith("other:")), "لا بديل: " + n.log.join(","));
});
test("BD-INTENT: core:<p>:<v> (الحافة) — الجديد يقرأ من الحاوية الخاصة بمفتاح anon فقط؛ القديم لا يعرفه (قيد الإعداد)", async () => {
  routes = {}; files = {}; storageFail = 0; const h = host("ed"); routes[h] = { kind: "site", state: "active", status: "active", source: "core:proj-a:vaaaa1-0000000a" };
  const { o, n } = await both(`https://${h}/`);
  assert.equal(o.s.status, 200); assert.ok([404, 503].includes(n.s.status), String(n.s.status));         // الحافة هنا بلا بيان (محاكي fetch يرجع origin-ok) ⇒ فشل مغلق، لا 200 مضلِّل
  assert.ok(!n.log.some((l) => l.startsWith("tenant:")), "الحافة لا تلمس tenants/");
});
