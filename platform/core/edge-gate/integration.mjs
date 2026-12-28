#!/usr/bin/env node
/* اختبار تكامل الحافة على مشروع Supabase تجريبي — محروس. لا يُشغَّل في CI ولا تلقائياً.
   الوضع الافتراضي: Dry-run (يطبع ما سيفعله ولا يتصل بشيء). التشغيل الفعلي يتطلب كل ما يلي معاً:
     --run  +  EDGE_IT_URL=https://<ref>.supabase.co  +  EDGE_IT_KEY=<service key>  +  EDGE_IT_CONFIRM=<ref>
   ويتطلب أن يكون edge-activation.sql قد طُبِّق يدوياً على ذلك المشروع (بإذن مستقل) وأن الحاوية sites موجودة.
   الضمانات: يرفض مشروع ALYSSUM (qvdaiundlkfbmjlummni) دائماً؛ يعمل داخل بادئة عشوائية it-<rand> وموقع اختبار واحد
   يُنشئه ويحذفه؛ لا يلمس أي صف آخر؛ يُنظّف في finally؛ لا يطبع المفتاح. نتيجة 0 = نجح كله، 1 = فشل فحص، 2 = لم يبدأ (شروط ناقصة). */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { boot, U } from "../test/helpers/stack.mjs";
import { supabaseStorage } from "../src/storage.mjs";
import { supabasePointer, edgeSource } from "../src/edge.mjs";

const FORBIDDEN_REFS = new Set(["qvdaiundlkfbmjlummni"]);                 // مشروع ALYSSUM القديم: لا يُختبَر عليه أبداً
const args = new Set(process.argv.slice(2)), RUN = args.has("--run"), URL_ = (process.env.EDGE_IT_URL || "").replace(/\/+$/, ""), KEY = process.env.EDGE_IT_KEY || "", CONFIRM = process.env.EDGE_IT_CONFIRM || "";
const LOCAL = process.env.EDGE_IT_LOCAL === "1" && /^http:\/\/127\.0\.0\.1:\d+$/.test(URL_);                 // المحاكي المحلي فقط (اختبار السكربت نفسه)
const ref = LOCAL ? "local" : (URL_.match(/^https:\/\/([a-z0-9]{20})\.supabase\.co$/) || [])[1] || "";
const STEPS = ["فحص الشروط المسبقة (core_edge_usage، الحاوية sites خاصة، لا مسار علني، anon يقرأ المنشور فقط)", "إنشاء موقع اختبار it-<rand> (status=active, lifecycle_managed) وربطه", "نشر v1 ثم v2 (ملفات حقيقية عبر Storage) وقراءة anon لكل منهما (منشورة) مع رفض القراءة العلنية المباشرة وإصدار غير منشور", "تبديل المؤشر والتحقق من tenancy_route.source ومن مطابقة البايتات", "تراجع إلى v1 وتقدّم إلى v2", "محاولة أكبر من 50MB تُرفض بلا مساس بالمؤشر", "محاولة anon لاستدعاء core_set_live تُرفض (403)", "فكّ الربط وإعادة source كما كان، وتنظيف إصدارات الموقع التجريبي عبر purge (القاعدة تحدّد الكائنات) ثم حذف صفّه"];
const out = (...a) => console.log(...a);
if (!RUN) { out("Dry-run (لا اتصال بأي خدمة). الخطوات التي سيجريها --run:"); STEPS.forEach((s, i) => out(`  ${i + 1}. ${s}`)); out("لتشغيله فعلياً: --run مع EDGE_IT_URL وEDGE_IT_KEY وEDGE_IT_CONFIRM=<ref>. لم يُشغَّل شيء."); process.exit(0); }
if (!ref || !KEY) { out("رفض: EDGE_IT_URL (https://<20حرفاً>.supabase.co) وEDGE_IT_KEY مطلوبان."); process.exit(2); }
if (FORBIDDEN_REFS.has(ref)) { out("رفض: هذا مشروع ALYSSUM ولا يُجرى عليه اختبار الحافة."); process.exit(2); }
if (CONFIRM !== ref) { out("رفض: EDGE_IT_CONFIRM يجب أن يساوي معرّف المشروع بالضبط (تأكيد أن الهدف مقصود)."); process.exit(2); }

const H = { apikey: KEY, Authorization: "Bearer " + KEY, "content-type": "application/json" }, rest = (p, o = {}) => fetch(`${URL_}/rest/v1/${p}`, { ...o, headers: { ...H, ...(o.headers || {}) } });
const tag = "it-" + randomBytes(4).toString("hex"), site = `${tag}`, enc = new TextEncoder(), results = [], ck = (name, ok, extra = "") => { results.push(ok); out(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`); };
const store = supabaseStorage({ url: URL_, key: KEY, bucket: "sites" }), pointer = supabasePointer({ url: URL_, key: KEY });
const dir = mkdtempSync(tmpdir() + "/edge-it-"); let siteId = null, s = null, prevSource = null;
const html = (t) => `<!doctype html><h1>${t}</h1>`, files = (t) => [["index.html", enc.encode(html(t))], ["app.3f9a1c2e7b.js", enc.encode(`console.log("${t}")`)]];
const ANON = process.env.EDGE_IT_ANON || "", pubUrl = (v, p) => `${URL_}/storage/v1/object/public/sites/${site}/v/${v}/${p}`, anonGet = (v, p) => fetch(`${URL_}/storage/v1/object/authenticated/sites/${site}/v/${v}/${p}`, { headers: { apikey: ANON, ...(/^eyJ/.test(ANON) ? { Authorization: "Bearer " + ANON } : {}) } });
try {
  const u = await pointer.usage(); ck("core_edge_usage يعمل (SQL مطبّق)", typeof u?.bytes === "number" || typeof u?.bytes === "string", JSON.stringify(u));
  const anonRes = await fetch(`${URL_}/rest/v1/rpc/core_edge_usage`, { method: "POST", headers: { apikey: "anon-probe", "content-type": "application/json" }, body: "{}" }); ck("مفتاح غير صالح لا يستدعي الدوال", anonRes.status === 401 || anonRes.status === 403, "HTTP " + anonRes.status);
  const ins = await rest("saas_sites", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ name: "edge-it " + tag, sub: site, status: "active", lifecycle_managed: true, source: null }) }); const row = (await ins.json())[0]; siteId = row?.id; ck("إنشاء موقع الاختبار", !!siteId, site); if (!siteId) throw new Error("no site");
  await pointer.bind(site, { siteId }); s = await boot(dir, { accounts: { [U.A]: { plan: "business", status: "active" } }, edge: { store, pointer, keep: 3 }, jobOpts: { backoffMs: 5 }, apiLimits: { uploadsPerMinute: 1000 } });
  const d = (t) => s.hosting.deploy({ site, files: files(t), manifest: {} }); const v1 = await d("IT1"), v2 = await d("IT2"); ck("نشر v1 وv2", v1.ok && v2.ok && v1.edge?.ok && v2.edge?.ok, JSON.stringify([v1.error, v2.error]));
  const pubd = await fetch(pubUrl(v1.edge.version, "index.html")); ck("المسار العلني المباشر للحاوية الخاصة مرفوض", pubd.status >= 400, "HTTP " + pubd.status);
  if (ANON) {
    const r1 = await anonGet(v1.edge.version, "index.html"), r2 = await anonGet(v2.edge.version, "index.html"); ck("anon يقرأ كل إصدار منشور (v1 سابق وv2 مفعّل)", r1.status === 200 && (await r1.text()).includes("IT1") && r2.status === 200 && (await r2.text()).includes("IT2"));
    const stg = "vit0001-0000beef"; await store.put(`${site}/v/${stg}/index.html`, enc.encode("SECRET")).catch(() => null); const rs = await anonGet(stg, "index.html"); ck("anon لا يقرأ إصداراً غير مسجَّل/غير منشور ولو عُرف المسار", rs.status >= 400, "HTTP " + rs.status);
  } else out("تنبيه: EDGE_IT_ANON غير مضبوط ⇒ تخطّي فحوص قراءة anon (لا تُعدّ نجاحاً).");
  const src = async () => (await (await rest(`saas_sites?id=eq.${siteId}&select=source`)).json())[0]?.source; ck("source = core:<site>:<v2>", (await src()) === edgeSource(site, v2.edge.version), await src());
  await pointer.rollback(site); ck("تراجع إلى v1", (await src()) === edgeSource(site, v1.edge.version)); await pointer.rollback(site, { to: v2.edge.version }); ck("تقدّم إلى v2", (await src()) === edgeSource(site, v2.edge.version));
  const rt = await (await fetch(`${URL_}/rest/v1/rpc/tenancy_route`, { method: "POST", headers: { apikey: KEY, "content-type": "application/json" }, body: JSON.stringify({ p_host: `${site}.sabyor.com` }) })).json().catch(() => null); ck("tenancy_route يرى المؤشر الجديد (إن وُجد النطاق)", rt == null || JSON.stringify(rt).includes(v2.edge.version) || JSON.stringify(rt).includes("null"), "معلومة فقط");
  const big = await s.hosting.deploy({ site, files: [["index.html", enc.encode(html("BIG"))], ["big.webp", new Uint8Array(52428801)]], manifest: {} }).then(() => null, (e) => e); ck("ملف 50MB+1 يُرفض", big?.code === "deploy_file_too_large", big?.code); ck("المؤشر لم يتحرك", (await src()) === edgeSource(site, v2.edge.version));
  const anonSet = await fetch(`${URL_}/rest/v1/rpc/core_set_live`, { method: "POST", headers: { apikey: process.env.EDGE_IT_ANON || "x", "content-type": "application/json" }, body: JSON.stringify({ p_project: site, p_version: v1.edge.version }) }); ck("anon لا يستدعي core_set_live", [401, 403].includes(anonSet.status), "HTTP " + anonSet.status);
} catch (e) { out("خطأ:", String(e.message || e).slice(0, 300)); results.push(false); }
finally {
  try { await s?.close(); } catch (_) { /* */ }
  try { await pointer.unbind(site); } catch (_) { /* */ }
  try {                                                                                  // تنظيف مشروع الاختبار: القاعدة تحدّد كائنات كل إصدار عبر purge، وما لا يعرفه السجل يُحذف مباشرة
    const keys = await store.list(site + "/v/"); const vers = [...new Set(keys.map((k) => k.split("/")[2]))];
    for (const v of vers) { try { const r = await pointer.purge(site, v); if (r?.objects?.length) await store.delete(r.objects); } catch (_) { /* غير مسجَّل: يُحذف أدناه */ } }
    const rest0 = await store.list(site + "/"); if (rest0.length) await store.delete(rest0);
  } catch (e) { out("تنبيه تنظيف الكائنات:", String(e.message || e).slice(0, 160)); }
  try { if (siteId) { await rest(`saas_sites?id=eq.${siteId}`, { method: "DELETE" }); } } catch (_) { /* */ }
  try { rmSync(dir, { recursive: true, force: true }); } catch (_) { /* */ }
}
const failed = results.filter((x) => !x).length; out(`النتيجة: ${results.length - failed} نجح، ${failed} فشل (مشروع ${ref.slice(0, 4)}…)`); process.exit(failed ? 1 : 0);
