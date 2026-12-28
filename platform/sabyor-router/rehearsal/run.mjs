// تمرين G7 المحلي: يشغَّل ضد wrangler dev --local (workerd حقيقي) للموزّع الفعلي بلا تعديل. يطبع نتيجة كل فحص ويفشل عند أي إخفاق.
import http from "node:http"; import { readFileSync, writeFileSync, statSync } from "node:fs"; import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const D = new URL(".", import.meta.url).pathname, PORT = +process.env.PORT || 8787, T = "77777777-1111-4222-8333-444444444444", A = "aaaaaaaa-1111-4222-8333-444444444444", B = "bbbbbbbb-1111-4222-8333-444444444444";
const base = JSON.parse(readFileSync(D + "routes.base.json", "utf8")); const setRoutes = (o) => writeFileSync(D + "routes.json", JSON.stringify(o));
const logLines = () => (readFileSync(D + "requests.log", "utf8").split("\n").filter(Boolean)); let mark = 0; const since = () => { const l = logLines(); const r = l.slice(mark); mark = l.length; return r; };
const KEEP = ["content-type", "cache-control", "content-length", "x-content-type-options", "location", "allow", "retry-after", "x-robots-tag", "content-security-policy", "strict-transport-security", "referrer-policy", "set-cookie", "x-sb"];
const req = (host, path, { method = "GET", headers = {} } = {}) => new Promise((ok, bad) => { const r = http.request({ host: "127.0.0.1", port: PORT, path, method, headers: { host, ...headers }, timeout: 40000 }, (res) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => { const body = Buffer.concat(c); ok({ status: res.statusCode, h: Object.fromEntries(KEEP.filter((k) => res.headers[k] !== undefined).map((k) => [k, res.headers[k]])), body, sha: createHash("sha256").update(body).digest("hex") }); }); }); r.on("error", bad); r.on("timeout", () => r.destroy(new Error("timeout"))); r.end(); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const ck = (name, cond, extra = "") => { if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, extra); } };

// المواقع القائمة (يجب ألا يتغيّر أي منها بإضافة المسار التجريبي ولا بإزالته)
const EXISTING = [["shopa.sabyor.com", "/"], ["shopa.sabyor.com", "/assets/a.css"], ["shopa.sabyor.com", "/nope.html"], ["shopa.sabyor.com", "/", { method: "HEAD" }], ["shopb.sabyor.com", "/"], ["shopb.sabyor.com", "/secret.html"],
  ["pending.sabyor.com", "/"], ["pending.sabyor.com", "/dashboard/x"], ["oldname.sabyor.com", "/p?a=1"], ["closed.sabyor.com", "/"], ["arch.sabyor.com", "/"], ["nobody-here.sabyor.com", "/"], ["shop.example-private.com", "/"], ["shopa.sabyor.com", "/x.php"], ["shopa.sabyor.com", "/", { method: "POST" }]];
const snap = async () => { const o = {}; for (const [h, p, opt] of EXISTING) { const r = await req(h, p, opt); o[`${opt?.method || "GET"} ${h}${p}`] = { s: r.status, h: r.h, sha: r.sha }; } return o; };
const sameSnap = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- 0) خط الأساس: المواقع القائمة قبل أي مسار تجريبي (ننتظر أولاً تفريغ ذاكرة البحث القصيرة من أي تشغيل سابق للمعزول)
if (!process.env.NO_WARM) { console.log("… تفريغ ذاكرة البحث (22ث)"); await sleep(22000); }
setRoutes(base); since(); const S0 = await snap(); const L0 = since();
ck("قبل: المواقع القائمة تُخدَم (shopa=200 محتواه، shopb=200، pending=200 إعداد، redirect=301، gone/archived=410، مجهول=404)", S0["GET shopa.sabyor.com/"].s === 200 && S0["GET shopb.sabyor.com/"].s === 200 && S0["GET pending.sabyor.com/"].s === 200 && S0["GET oldname.sabyor.com/p?a=1"].s === 301 && S0["GET closed.sabyor.com/"].s === 410 && S0["GET arch.sabyor.com/"].s === 410 && S0["GET nobody-here.sabyor.com/"].s === 404, JSON.stringify(Object.fromEntries(Object.entries(S0).map(([k, v]) => [k, v.s]))));
ck("قبل: طلبات القائمة لا تلمس مجلد المقبض التجريبي", !L0.some((l) => l.includes(T)));

// ---- 1) إضافة المسار التجريبي: مقبض واحد فقط
setRoutes({ ...base, "g7test.sabyor.com": { kind: "site", state: "active", status: "active", source: "sb:" + T } }); since();
const H = "g7test.sabyor.com", g = (p, o) => req(H, p, o);
const home = await g("/"); ck("GET / → 200 text/html + Cache-Control عام 60ث + nosniff + بلا Set-Cookie/ترويسات المصدر", home.status === 200 && home.h["content-type"] === "text/html; charset=utf-8" && home.h["cache-control"] === "public, max-age=60" && home.h["x-content-type-options"] === "nosniff" && !home.h["set-cookie"] && !home.h["x-sb"] && /G7-HOME/.test(home.body.toString()), JSON.stringify(home.h));
const MIME = { "/css/app.css": "text/css; charset=utf-8", "/js/app.js": "text/javascript; charset=utf-8", "/img/logo.svg": "image/svg+xml", "/img/pic.webp": "image/webp", "/fonts/f.woff2": "font/woff2", "/robots.txt": "text/plain; charset=utf-8", "/about/": "text/html; charset=utf-8", "/about": "text/html; charset=utf-8" };
for (const [p, ct] of Object.entries(MIME)) { const r = await g(p); ck(`MIME ${p} → ${ct} (200، كاش ${p.endsWith("/") || p === "/about" ? "60" : "3600"})`, r.status === 200 && r.h["content-type"] === ct && r.h["cache-control"] === (ct.startsWith("text/html") ? "public, max-age=60" : "public, max-age=3600"), JSON.stringify([r.status, r.h])); }
const webp = readFileSync(D + "tenants/" + T + "/img/pic.webp"); const wr = await g("/img/pic.webp"); ck("البايتات الثنائية سليمة (WebP تطابق الملف المصدّر بالبصمة)", wr.sha === createHash("sha256").update(webp).digest("hex") && wr.body.subarray(0, 4).toString("latin1") === "RIFF");
const hd = await g("/", { method: "HEAD" }); ck("HEAD: نفس الحالة والترويسات بلا جسم و content-length مطابق لـGET", hd.status === 200 && hd.body.length === 0 && hd.h["content-length"] === String(home.body.length) && hd.h["content-type"] === home.h["content-type"] && hd.h["cache-control"] === home.h["cache-control"], JSON.stringify(hd.h));
const hdc = await g("/css/app.css", { method: "HEAD" }); ck("HEAD لملف css: 200 بلا جسم", hdc.status === 200 && hdc.body.length === 0 && hdc.h["content-type"] === "text/css; charset=utf-8");
const nf = await g("/nope.html"); ck("ملف مفقود ← 404.html للموقع (404، no-store، المحتوى المخصَّص)", nf.status === 404 && nf.h["cache-control"] === "no-store" && /G7-CUSTOM-404/.test(nf.body.toString()), JSON.stringify([nf.status, nf.h]));
const nf2 = await g("/nope"); ck("مسار بلا امتداد مفقود ← 404 بنفس السلوك", nf2.status === 404 && /G7-CUSTOM-404/.test(nf2.body.toString()));
const nfh = await g("/nope.html", { method: "HEAD" }); ck("HEAD لمفقود: 404 بلا جسم", nfh.status === 404 && nfh.body.length === 0);
const post = await g("/", { method: "POST" }); ck("POST ← 405 + Allow: GET, HEAD + no-store", post.status === 405 && post.h.allow === "GET, HEAD" && post.h["cache-control"] === "no-store");
for (const m of ["PUT", "DELETE", "PATCH"]) ck(`${m} ← 405`, (await g("/", { method: m })).status === 405);
// ملفات ممنوعة موجودة فعلاً في مجلد المقبض: يجب أن لا تُخدَم ولا يُطلب بعضها من Storage أصلاً
since(); const forbid = { "/.env": "SECRET-ENV", "/.git/config": "SECRET-GIT", "/a.php": "SECRET", "/db.sql": "SECRET-SQL", "/backup.bak": "SECRET-BAK", "/%2e%2eenv": "", "/..%2f.env": "SECRET-ENV", "//x": "", "/a%00.html": "", "/css/%2e%2e/.env": "SECRET-ENV", "/x%5c..%5c.env": "SECRET-ENV" };
let leak = false; for (const [p, secret] of Object.entries(forbid)) { const r = await g(p); const t = r.body.toString(); if (r.status === 200 || (secret && t.includes(secret))) { leak = true; console.log("  LEAK", p, r.status); } }
ck("ملفات ممنوعة (.env .git php sql bak وتسلّل ترميزات) ← لا 200 ولا تسريب", !leak); const lf = since(); ck("…ولا طلب إلى Storage للمسارات الممنوعة", !lf.some((l) => /STORAGE .*(\.env|\.git|\.php|\.sql|\.bak)/.test(l)), lf.join(" | "));
// العزل: مقبض تجريبي لا يبلغ موقعين آخرين
since(); let iso = true; for (const p of [`/../${A}/index.html`, `/%2e%2e/${B}/secret.html`, `/..%2f${B}/secret.html`, `/a/..%2f..%2f${B}/secret.html`, `/%2e%2e%2f${A}/index.html`]) { const r = await g(p); const t = r.body.toString(); if (/EXISTING-A|SECRET-B|EXISTING-B/.test(t)) { iso = false; console.log("  CROSS", p); } }
const il = since(); ck("العزل: محاولات بلوغ موقع A/B من المقبض التجريبي لا تُسرّب شيئاً", iso); ck("العزل: كل طلبات Storage الناتجة من المقبض التجريبي داخل مجلده فقط", il.filter((l) => l.startsWith("STORAGE")).every((l) => l.includes(" " + T + "/")), il.join(" | "));
// المواقع القائمة مع وجود المسار التجريبي
since(); const S1 = await snap(); const L1 = since(); ck("مع المسار التجريبي: لقطة المواقع القائمة مطابقة حرفياً (حالة+ترويسات+بصمة الجسم)", sameSnap(S0, S1));
ck("…وطلباتها تلمس مجلداتها فقط (لا مجلد المقبض التجريبي)", !L1.some((l) => l.includes(T)));
// فشل البحث لمضيف جديد لا يؤثر على الباقي
setRoutes({ ...base, "g7test.sabyor.com": { kind: "site", state: "active", status: "active", source: "sb:" + T }, __FAIL__: true }); const fl = await req("fresh-fail.sabyor.com", "/"); ck("فشل البحث ← 503 + Retry-After + no-store", fl.status === 503 && fl.h["retry-after"] === "30" && fl.h["cache-control"] === "no-store");
const cached = await g("/"); ck("مقبض مخزَّن في الذاكرة القصيرة يستمر أثناء عطل البحث (≤20ث)", cached.status === 200);

// ---- 2) إزالة المسار التجريبي
setRoutes(base); console.log("… انتظار انتهاء ذاكرة البحث (21ث) ثم اختبار الإزالة"); await sleep(21000); since();
const gone = await g("/"); ck("بعد الإزالة: المقبض التجريبي ← 404 (صفحة المنصة، no-store، noindex)", gone.status === 404 && gone.h["cache-control"] === "no-store" && gone.h["x-robots-tag"] === "noindex" && !/G7-HOME/.test(gone.body.toString()), JSON.stringify(gone.h));
const gone2 = await g("/css/app.css"); ck("بعد الإزالة: ملفات المقبض لا تُخدَم حتى لو بقيت في Storage", gone2.status === 404 && !/color:#111/.test(gone2.body.toString()));
const gl = since(); ck("بعد الإزالة: لا أي طلب إلى مجلد المقبض في Storage", !gl.some((l) => l.startsWith("STORAGE") && l.includes(T)), gl.join(" | "));
since(); const S2 = await snap(); ck("بعد الإزالة: لقطة المواقع القائمة مطابقة حرفياً للأساس", sameSnap(S0, S2));
// جذر المنصة وwww تمرّ إلى الأصل بلا بحث (قراءة فقط من الأصل الحيّ)
since(); for (const h of ["sabyor.com", "www.sabyor.com"]) { let r; try { r = await req(h, "/robots.txt"); } catch (e) { r = { status: 0, h: {} }; }
  console.log(`  (تمرير ${h} إلى الأصل: حالة ${r.status} ${r.h.location || ""} — النتيجة تعتمد على الشبكة المحلية، لا تُحتسب نجاحاً أو فشلاً)`); }
const pl = since(); ck("الجذر وwww لا يستدعيان tenancy_route", !pl.some((l) => l.startsWith("RPC sabyor.com") || l.startsWith("RPC www.sabyor.com")), pl.join(" | "));
console.log(`\nالنتيجة: ${pass} نجح، ${fail} فشل`); process.exit(fail ? 1 : 0);
