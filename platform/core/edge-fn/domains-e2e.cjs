/* المرحلة B — اختبار حي لمسارات النطاقات على دالة web (حسابان مؤقتان). لا Cloudflare ولا DNS؛ الإثبات الإيجابي للملكية مغطّى بوحدات Core (D3/D6/D7) ويحتاج نطاقاً خارجياً في C. */
const SB = process.env.SB_URL, ANON = process.env.SB_ANON, PW = process.env.TEST_PW, FN = SB + "/functions/v1/web";
let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? "  ✓ " : "  ✗ ") + n + (!c && x !== undefined ? " " + JSON.stringify(x).slice(0, 300) : "")); };
async function login(e) { return (await (await fetch(SB + "/auth/v1/token?grant_type=password", { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: e, password: PW }) })).json()).access_token; }
let addWin = 0, addN = 0;   // الخادم يحدّ 10 إضافات/دقيقة لكل مالك بدلاء دقيقة ثابتة: نبقى تحت 9 ثم ننتظر الدلو التالي
async function throttle(m, p) { if (m !== "POST" || !/\/domains$/.test(p)) return; const w = Math.floor(Date.now() / 60000); if (w !== addWin) { addWin = w; addN = 0; } if (addN >= 8) { const ms = (w + 1) * 60000 - Date.now() + 1500; console.log("   … انتظار " + Math.ceil(ms / 1000) + "ث لدلو الحد التالي"); await new Promise((r) => setTimeout(r, ms)); addWin = Math.floor(Date.now() / 60000); addN = 0; } addN++; }
async function api(tok, m, p, b) { await throttle(m, p); const r = await fetch(FN + p, { method: m, headers: { ...(tok ? { Authorization: "Bearer " + tok } : {}), ...(b !== undefined ? { "content-type": "application/json" } : {}) }, body: b !== undefined ? JSON.stringify(b) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {} return { s: r.status, j }; }
(async () => {
  const A = await login("webtest-a@sabyor-test.invalid"), B = await login("webtest-b@sabyor-test.invalid");
  console.log("1) تجهيز");
  ok((await api(A, "POST", "/v1/projects", { name: "A", id: "wt-dom-a1" })).s === 201, "A: مشروع"); ok((await api(B, "POST", "/v1/projects", { name: "B", id: "wt-dom-b1" })).s === 201, "B: مشروع");
  const l0 = await api(A, "GET", "/v1/projects/wt-dom-a1/domains"); ok(l0.s === 200 && l0.j.domains.length === 1 && l0.j.domains[0].type === "platform" && l0.j.servingEnabled === false, "القائمة: نطاق المنصة فقط، والخدمة غير مفعّلة بصدق", l0.j);
  console.log("2) إضافة نطاق وتعليمات DNS");
  const add = await api(A, "POST", "/v1/projects/wt-dom-a1/domains", { host: "Shop.Example.ORG." }); ok(add.s === 201 && add.j.host === "shop.example.org" && add.j.status === "pending_dns", "إضافة (تُطبَّع الحروف والنقطة)", add.j);
  const tokA = add.j?.dns?.txt?.value; ok(add.j?.dns?.txt?.name === "_sabyor-verify.shop.example.org" && /^sabyor-verify=[0-9a-f]{32}$/.test(tokA || ""), "سجل TXT بصيغة صحيحة", add.j?.dns);
  ok(add.j?.dns?.cname?.target === "origin.sabyor.com" && add.j.servingEnabled === false && /غير متاح بعد|أضف/.test(add.j.next || ""), "تعليمات CNAME والخطوة التالية", add.j);
  const again = await api(A, "POST", "/v1/projects/wt-dom-a1/domains", { host: "shop.example.org" }); ok(again.s === 201 && again.j.dns.txt.value === tokA, "إعادة الإضافة تعيد نفس الرمز (مستقر)");
  console.log("3) رفض مدخلات غير صالحة/محجوزة");
  for (const h of ["1.2.3.4", "localhost", "foo.sabyor.com", "sabyor.com", "evil.workers.dev", "x.pages.dev", "x.supabase.co", "alyssumhub.fyi", "a.b", "x..com", "-x.com", "javascript:alert(1)", "[::1]", "a".repeat(70) + ".com", "x.com/path", "x.com:8080", "عربي"]) { const r = await api(A, "POST", "/v1/projects/wt-dom-a1/domains", { host: h }); ok(r.s >= 400 && r.s < 500 && r.s !== 404, `رفض «${h.slice(0, 24)}» (4xx، لا 500)`, { s: r.s, c: r.j?.error?.code }); }
  for (const body of [{}, { host: 5 }, { host: "" }, null]) { const r = await api(A, "POST", "/v1/projects/wt-dom-a1/domains", body === null ? undefined : body); ok(r.s === 400, `جسم غير صالح ${JSON.stringify(body)} ⇒ 400`, r.s); }
  console.log("4) التحقق بلا سجل TXT");
  const v0 = await api(A, "POST", "/v1/projects/wt-dom-a1/domains/shop.example.org/verify"); ok(v0.s === 200 && v0.j.status === "pending_dns" && v0.j.missing?.[0]?.type === "TXT" && v0.j.missing[0].value === tokA, "يبقى pending_dns ويذكر السجل الناقص", v0.j);
  ok(!v0.j.lookupFailed, "استعلام DNS نجح (DoH يعمل من Edge)", v0.j);
  console.log("5) العزل والمطالبات المتنازعة");
  for (const [w, m, p] of [["قراءة", "GET", "/v1/projects/wt-dom-a1/domains"], ["إضافة", "POST", "/v1/projects/wt-dom-a1/domains"], ["تحقق", "POST", "/v1/projects/wt-dom-a1/domains/shop.example.org/verify"], ["حذف", "DELETE", "/v1/projects/wt-dom-a1/domains/shop.example.org"], ["تشخيص", "GET", "/v1/projects/wt-dom-a1/domains/shop.example.org"]]) { const r = await api(B, m, p, m === "POST" && w === "إضافة" ? { host: "x.example.org" } : undefined); ok(r.s === 404, `B لا يستطيع ${w} على نطاقات A (404)`, r.s); }
  const un = await api(null, "GET", "/v1/projects/wt-dom-a1/domains"); ok(un.s === 401, "بلا رمز ⇒ 401", un.s);
  const bAdd = await api(B, "POST", "/v1/projects/wt-dom-b1/domains", { host: "shop.example.org" }); ok(bAdd.s === 201 && bAdd.j.dns.txt.value !== tokA, "B يطالب بنفس المضيف: مسموح برمز مختلف (لا يستطيع إثباته برمز A)", bAdd.j);
  const aStays = await api(A, "GET", "/v1/projects/wt-dom-a1/domains/shop.example.org"); ok(aStays.s === 200 && aStays.j.status === "pending_dns" && aStays.j.dns?.txt?.value === tokA, "مطالبة A باقية بعد مطالبة B (لا إزاحة) ورمزها ثابت", aStays);
  console.log("   تشويش متكرر: B يعيد المطالبة 14 مرة (+ A يتحقق بينها)");
  let allOk = true, dnsOk = true; for (let i = 0; i < 14; i++) { const r = await api(B, "POST", "/v1/projects/wt-dom-b1/domains", { host: "shop.example.org" }); if (r.s !== 201) allOk = false; if (i % 5 === 4) { const v = await api(A, "POST", "/v1/projects/wt-dom-a1/domains/shop.example.org/verify"); if (!(v.s === 200 && v.j.status === "pending_dns" && v.j.missing?.[0]?.value === tokA)) dnsOk = false; } }
  ok(allOk, "14 مطالبة متكررة من B كلها مقبولة بلا أثر على A"); ok(dnsOk, "A يتحقق بين محاولات B: pending_dns ويطلب رمزه هو دائماً");
  const aAfter = await api(A, "GET", "/v1/projects/wt-dom-a1/domains/shop.example.org"); ok(aAfter.s === 200 && aAfter.j.dns.txt.value === tokA, "بعد التشويش: مطالبة A ورمزها كما هي", aAfter.j);
  const bV = await api(B, "POST", "/v1/projects/wt-dom-b1/domains/shop.example.org/verify"); ok(bV.s === 200 && bV.j.missing?.[0]?.value === bAdd.j.dns.txt.value && bV.j.missing[0].value !== tokA, "B يُطلَب منه رمزه هو، لا رمز A", bV.j);
  const aRe = await api(A, "POST", "/v1/projects/wt-dom-a1/domains", { host: "shop.example.org" }); ok(aRe.s === 201 && aRe.j.dns.txt.value === tokA, "A يعيد المطالبة بنفس رمزه (إعادة مطالبة آمنة)", aRe.j);
  const lstB = await api(B, "GET", "/v1/projects/wt-dom-b1/domains"); ok(lstB.j.domains.every((d) => d.host !== "shop.example.org" || d.status === "pending_dns"), "قائمة B لا تُظهر مطالبة A");
  console.log("6) الحد الأقصى والحذف");
  for (const h of ["two.example.org", "three.example.org"]) ok((await api(A, "POST", "/v1/projects/wt-dom-a1/domains", { host: h })).s === 201, "إضافة " + h);
  const four = await api(A, "POST", "/v1/projects/wt-dom-a1/domains", { host: "four.example.org" }); ok(four.s === 409 && four.j.error.code === "domain_limit", "الرابع مرفوض (domain_limit)", four.j);
  const lst = await api(A, "GET", "/v1/projects/wt-dom-a1/domains"); ok(lst.s === 200 && lst.j.domains.filter((d) => d.type === "custom").length === 3, "القائمة تحوي 3 مخصصة + المنصة", lst.j);
  const del = await api(A, "DELETE", "/v1/projects/wt-dom-a1/domains/two.example.org"); ok(del.s === 200 && del.j.removed === true, "حذف"); const del2 = await api(A, "DELETE", "/v1/projects/wt-dom-a1/domains/two.example.org"); ok(del2.s === 200 && del2.j.removed === false, "حذف ثانٍ: removed=false بلا خطأ");
  ok((await api(A, "GET", "/v1/projects/wt-dom-a1/domains/two.example.org")).s === 404, "بعد الحذف: 404");
  console.log("7) الموزّع لا يخدم نطاقاً غير مفعّل");
  const rr = await fetch(SB + "/rest/v1/rpc/tenancy_route", { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ p_host: "shop.example.org" }) }); const rj = await rr.json(); ok(rj.kind === "unknown", "tenancy_route لنطاق مطالَب به غير مفعّل ⇒ unknown", rj);
  console.log("\nالنتيجة:", pass, "نجح /", fail, "فشل"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("CRASH", e); process.exit(2); });
