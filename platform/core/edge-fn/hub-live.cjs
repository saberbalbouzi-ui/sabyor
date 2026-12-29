/* ربط نطاق خارجي حقيقي (hub.alyssumhub.fyi) بموقع نُشر عبر دالة web؛ مسار Worker لمضيف واحد يُحذف في النهاية. */
const SB = process.env.SB_URL, ANON = process.env.SB_ANON, PW = process.env.TEST_PW, FN = SB + "/functions/v1/web";
const ZONE = "2c1b59d33ef58b35683c06bf4c6da40b", CF = "https://api.cloudflare.com/client/v4", HOST = "hub.alyssumhub.fyi", PROJ = "wt-hub-1";
let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? "  ✓ " : "  ✗ ") + n + (!c && x !== undefined ? " " + JSON.stringify(x).slice(0, 300) : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const routes = async () => ((await (await fetch(`${CF}/zones/${ZONE}/workers/routes`)).json()).result || []).map((r) => r.pattern + "→" + r.script).sort();
async function api(tok, m, p, b) { const r = await fetch(FN + p, { method: m, headers: { Authorization: "Bearer " + tok, ...(b ? { "content-type": "application/json" } : {}) }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {} return { s: r.status, j }; }
const get = (p = "/", o = {}) => fetch(`https://${HOST}${p}?t=${Date.now()}`, { redirect: "manual", ...o });
async function waitFor(pred, ms = 70000) { const t0 = Date.now(); let run = 0; while (Date.now() - t0 < ms) { let g = false; try { g = await pred(); } catch (_) {} run = g ? run + 1 : 0; if (run >= 3) return Date.now() - t0; await sleep(1500); } return null; }
let routeId = null;
(async () => {
  const before = await routes(); const apiB = (await fetch("https://api.alyssumhub.fyi/health")).status; const hostB = (await get()).status;
  console.log("قبل:", { routes: before.length, api: apiB, host: hostB }); ok(apiB === 200 && hostB === 404, "أساس: api=200 والمضيف 404 (موزّع أليسوم)");
  const tok = (await (await fetch(SB + "/auth/v1/token?grant_type=password", { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: "webtest-c@sabyor-test.invalid", password: PW }) })).json()).access_token;
  const pr = await api(tok, "POST", "/v1/projects", { name: "Hub pilot", id: PROJ }); ok(pr.s === 201, "إنشاء مشروع عبر دالة web", pr.j);
  const st = await api(tok, "POST", `/v1/projects/${PROJ}/site`, { source: "template", template: "landing", language: "ar", name: "HUB-MARK-ONE" }); ok(st.s === 201, "موقع من قالب", st.j);
  const pub = await api(tok, "POST", `/v1/projects/${PROJ}/site/publish`, { acknowledgeDropped: true }); ok(pub.s === 202 && pub.j?.job?.status === "succeeded", "نشر الإصدار الأول", pub.j);
  const live = pub.j?.job?.result?.url || (await api(tok, "GET", `/v1/projects/${PROJ}/jobs`)).j?.jobs?.[0]?.result?.url; console.log("    رابط المنصة:", live);
  ok(/^https:\/\/wt-hub\.sabyor\.com/.test(live || ""), "رابط المنصة الافتراضي wt-hub.sabyor.com", live);
  const w0 = await waitFor(async () => { const r = await fetch(live + "?t=" + Date.now()); return r.status === 200; }); ok(w0 !== null, "الموقع يُخدم على نطاق المنصة", w0);
  // مسار Worker لمضيف واحد
  const cr = await (await fetch(`${CF}/zones/${ZONE}/workers/routes`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pattern: HOST + "/*", script: "sabyor-router" }) })).json(); ok(cr.success === true, "مسار Worker لمضيف واحد", cr.errors); if (!cr.success) throw new Error("route_denied"); routeId = cr.result.id;
  const w1 = await waitFor(async () => { const r = await get(); const t = await r.text(); return r.status === 200 && /HUB-MARK-ONE/.test(t); }); ok(w1 !== null, "الموقع يُخدم عبر hub.alyssumhub.fyi بمحتواه (HUB-MARK-ONE)", w1); console.log("    زمن الاستقرار ms:", w1);
  const a = await (await fetch(live + "?t=" + Date.now())).text(), b = await (await get()).text(); ok(a === b, "نفس المحتوى حرفياً على النطاقين");
  const hd = await get("/", { method: "HEAD" }); ok(hd.headers.get("x-content-type-options") === "nosniff", "ترويسات الأمان على النطاق الخارجي", [...hd.headers.keys()].join(","));
  const p404 = await get("/no-such-page"); ok(p404.status === 404, "مسار غير موجود ⇒ 404", p404.status);
  // إصدار ثانٍ
  const e = await api(tok, "PATCH", `/v1/projects/${PROJ}/site`, { baseRev: (await api(tok, "GET", `/v1/projects/${PROJ}/site`)).j.rev, ops: [{ op: "set_site", name: "HUB-MARK-TWO" }] }); ok(e.s === 200, "تعديل الموقع", e.j);
  const pub2 = await api(tok, "POST", `/v1/projects/${PROJ}/site/publish`, { acknowledgeDropped: true }); ok(pub2.s === 202, "نشر الإصدار الثاني", pub2.j);
  const w2 = await waitFor(async () => /HUB-MARK-TWO/.test(await (await get()).text())); ok(w2 !== null, "الإصدار الثاني على النطاق الخارجي", w2); console.log("    زمن الاستقرار ms:", w2);
  const vs = (await api(tok, "GET", `/v1/projects/${PROJ}/versions`)).j?.versions || []; const first = vs.find((v) => !v.live); const rb = await api(tok, "POST", `/v1/projects/${PROJ}/rollback`, { version: first?.version || first?.id }); ok(rb.s === 200 || rb.s === 202, "تراجع", rb.j);
  const w3 = await waitFor(async () => /HUB-MARK-ONE/.test(await (await get()).text())); ok(w3 !== null, "التراجع ظاهر على النطاق الخارجي", w3);
  // عزل المنطقة
  ok((await fetch("https://api.alyssumhub.fyi/health")).status === 200, "api.alyssumhub.fyi/health ما زال 200");
  const other = await fetch(`https://other-${Date.now()}.alyssumhub.fyi/`, { redirect: "manual" }); ok(!/HUB-MARK/.test(await other.text()), "مضيف آخر في المنطقة لا يخدم الموقع");
  console.log("\nالنتيجة:", pass, "نجح /", fail, "فشل");
})().catch((e) => { console.log("خطأ:", String(e.message || e).slice(0, 300)); fail++; }).finally(async () => {
  console.log("== تنظيف المسار");
  if (routeId) { const d = await (await fetch(`${CF}/zones/${ZONE}/workers/routes/${routeId}`, { method: "DELETE" })).json(); console.log("  حذف المسار:", d.success); }
  const after = await routes(); console.log("  المسارات بعد:", after.join(" | ")); console.log("  api بعد:", (await fetch("https://api.alyssumhub.fyi/health")).status, " المضيف بعد:", (await get()).status);
  process.exit(fail ? 1 : 0);
});
