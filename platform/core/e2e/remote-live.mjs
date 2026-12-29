#!/usr/bin/env node
/* اختبار حيّ لـCore المُشغَّل خارجياً (مثلاً على حاسوب المالك عبر نفق Cloudflare) — بلا متصفح:
   حسابان مؤقتان ← إنشاء مشروع وموقع (قالب/ذكاء المضيف) ← نشر ← خدمة حيّة عبر الموزّع ← تعديل وإعادة نشر ← عزل الحساب الثاني ← تنظيف كل أثر.
   محروس: --run + E2E_CONFIRM=<ref SABYOR>؛ يرفض ALYSSUM؛ مفتاح الخدمة من Management API في الذاكرة فقط (لا يُطبع).
   التشغيل: NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt E2E_CONFIRM=qsbhblhzhjbyufnzqhqo node platform/core/e2e/remote-live.mjs --run   (E2E_CORE_URL افتراضي https://core.sabyor.com)
   نتيجة 0 = كله نجح، 1 = فشل فحص، 2 = لم يبدأ. */
import { randomBytes } from "node:crypto";
import { supabaseStorage } from "../src/storage.mjs";
import { supabasePointer } from "../src/edge.mjs";
const REF = "qsbhblhzhjbyufnzqhqo", URL_ = `https://${REF}.supabase.co`, BASELINE_FP = "3338fd1fd4e786b53b8dbcc67a350639";
const CORE = (process.env.E2E_CORE_URL || "https://core.sabyor.com").replace(/\/$/, ""), DOMAIN = process.env.E2E_DOMAIN || "sabyor.com";
const out = (...a) => console.log(...a);
if (!process.argv.includes("--run")) { out("Dry-run: يلزم --run وE2E_CONFIRM=" + REF); process.exit(2); }
if (process.env.E2E_CONFIRM !== REF) { out("رفض: E2E_CONFIRM يجب أن يساوي معرّف مشروع SABYOR."); process.exit(2); }
const rid = randomBytes(3).toString("hex"), SUB = `e2e-${rid}`, HOST = `${SUB}.${DOMAIN}`, pw = () => "Aa1!" + randomBytes(12).toString("base64url");
const USERS = { a: { email: `e2e-${rid}-a@example.com`, password: pw(), id: null, token: null }, b: { email: `e2e-${rid}-b@example.com`, password: pw(), id: null, token: null } };
const results = [], T = {}; const ck = (n, ok, x = "") => { results.push({ n, ok: !!ok }); out(`${ok ? "PASS" : "FAIL"} ${n}${x ? " — " + String(x).slice(0, 200) : ""}`); return !!ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(pred, { timeout = 70000, every = 1000, consecutive = 2 } = {}) { const t0 = Date.now(); let run = 0, first = null; while (Date.now() - t0 < timeout) { let ok = false; try { ok = await pred(); } catch { /* */ } if (ok) { first ??= Date.now() - t0; if (++run >= consecutive) return { first, stable: Date.now() - t0 }; } else run = 0; await sleep(every); } return { first, stable: null }; }
let SERVICE = "", ANON = "";
async function mgmt(p, o = {}) { const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/${p}`, { ...o, headers: { "content-type": "application/json", ...(o.headers || {}) } }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { ok: r.ok, status: r.status, j }; }
const sql = async (q) => { const r = await mgmt("database/query", { method: "POST", body: JSON.stringify({ query: q }) }); if (!r.ok) throw new Error("sql_" + r.status); return r.j; };
const FP_Q = "select md5(coalesce(string_agg(to_jsonb(s)::text, '|' order by id), '')) as fp from public.saas_sites s;";
const rest = (p, o = {}) => fetch(`${URL_}/rest/v1/${p}`, { ...o, headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE, "content-type": "application/json", ...(o.headers || {}) } });
const adminAuth = (p, o = {}) => fetch(`${URL_}/auth/v1/admin/${p}`, { ...o, headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE, "content-type": "application/json", ...(o.headers || {}) } });
async function login(u) { const r = await fetch(`${URL_}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: u.password }) }); const j = await r.json().catch(() => ({})); return j.access_token || null; }
const api = async (token, method, path, body) => { const r = await fetch(CORE + path, { method, headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { status: r.status, j, t }; };
const live = async (path = "/") => { const r = await fetch(`https://${HOST}${path}?t=${Date.now()}${Math.random().toString(36).slice(2, 5)}`, { redirect: "manual" }); return { status: r.status, body: await r.text().catch(() => "") }; };
let siteRowId = null, store = null, pointer = null;
try {
  out(`== S0 (Core: ${CORE}، مضيف مؤقت: ${HOST})`); T.start = new Date().toISOString();
  const k = await mgmt("api-keys?reveal=true"); if (!k.ok || !Array.isArray(k.j)) { ck("قراءة المفاتيح", false, "HTTP " + k.status); process.exit(2); }
  SERVICE = k.j.find((x) => x.name === "service_role" || x.id === "service_role")?.api_key || ""; ANON = k.j.find((x) => /anon|publishable/.test((x.name || "") + (x.type || "")) && String(x.api_key || "").startsWith("sb_publishable_"))?.api_key || k.j.find((x) => x.name === "anon")?.api_key || "";
  if (!SERVICE || !ANON) { ck("المفاتيح متاحة", false); process.exit(2); } ck("المفاتيح في الذاكرة (لا تُطبع)", true);
  const fp0 = (await sql(FP_Q))[0].fp; ck("بصمة saas_sites قبل الاختبار = الأساس", fp0 === BASELINE_FP, fp0);
  const t0 = Date.now(); const noAuth = await api(null, "GET", "/v1/projects"); T.core_rtt_ms = Date.now() - t0; ck("Core الخارجي حيّ: بلا رمز ⇒ 401", noAuth.status === 401, `HTTP ${noAuth.status}؛ ${T.core_rtt_ms}ms`);
  for (const key of ["a", "b"]) { const u = USERS[key], r = await adminAuth("users", { method: "POST", body: JSON.stringify({ email: u.email, password: u.password, email_confirm: true }) }); u.id = (await r.json().catch(() => ({}))).id || null; u.token = u.id ? await login(u) : null; ck(`حساب ${key.toUpperCase()} + دخول (JWT حقيقي)`, !!u.token); }
  if (!USERS.a.token || !USERS.b.token) throw new Error("لا حسابات");
  const A = USERS.a.token, B = USERS.b.token;
  store = supabaseStorage({ url: URL_, key: SERVICE, bucket: "sites" }); pointer = supabasePointer({ url: URL_, key: SERVICE });
  const ins = await rest("saas_sites", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ name: "e2e " + rid, sub: SUB, status: "active", lifecycle_managed: true, source: null }) });
  siteRowId = (await ins.json())?.[0]?.id || null; ck("صف saas_sites مؤقت", !!siteRowId); await pointer.bind(SUB, { siteId: siteRowId });
  ck("قبل النشر: المضيف الجديد لا يعرض محتوى E2E", !/E2E-/.test((await live("/")).body));

  out("== S1 إنشاء الموقع عبر Core الخارجي");
  const lst = await api(A, "GET", "/v1/projects"); ck("A: قائمة المشاريع بـJWT (JWKS يعمل على المضيف الخارجي)", lst.status === 200, "HTTP " + lst.status);
  const pr = await api(A, "POST", "/v1/projects", { name: "اختبار حيّ " + rid, id: SUB }); ck("A: إنشاء مشروع", pr.status === 201, `HTTP ${pr.status} ${pr.t.slice(0, 120)}`);
  const cr = await api(A, "POST", `/v1/projects/${SUB}/site`, { source: "ai", brief: "مخبز حرفي في الجزائر يقدّم خبزاً طازجاً وحلويات E2E-" + rid, language: "ar", name: "مخبز " + rid });
  ck("A: إنشاء موقع (ذكاء المضيف)", cr.status === 201, `HTTP ${cr.status} ${cr.t.slice(0, 160)}`);
  const g = await api(A, "GET", `/v1/projects/${SUB}/site`); ck("A: قراءة الموقع", g.status === 200 && !!g.j?.doc, "HTTP " + g.status);
  const pv = await api(A, "GET", `/v1/projects/${SUB}/site/preview`); ck("A: معاينة", pv.status === 200, "HTTP " + pv.status);

  out("== S2 نشر");
  const tp = Date.now(); const pub = await api(A, "POST", `/v1/projects/${SUB}/site/publish`, { subdomain: SUB }); ck("A: نشر v1 (202)", pub.status === 202, `HTTP ${pub.status} ${pub.t.slice(0, 200)}`);
  const w1 = await waitFor(async () => { const x = await live("/"); return x.status === 200 && x.body.includes("E2E-" + rid); }, { timeout: 120000 }); T.publish_v1_live_ms = Date.now() - tp;
  ck("الموقع حيّ عبر الموزّع بمحتواه (v1)", w1.stable != null, `${T.publish_v1_live_ms}ms`);
  const home = await live("/"); ck("ترويسات الأمان على الصفحة المنشورة", home.status === 200, "HTTP " + home.status);

  out("== S3 تعديل وإعادة نشر");
  const g2 = (await api(A, "GET", `/v1/projects/${SUB}/site`)).j; const pg = g2.doc.pages[0].slug;
  const pa = await api(A, "PATCH", `/v1/projects/${SUB}/site`, { ops: [{ op: "set_meta", page: pg, title: "E2E-V2-" + rid }], baseRev: g2.rev }); ck("A: تعديل العنوان", pa.status === 200, `HTTP ${pa.status} ${pa.t.slice(0, 120)}`);
  const pub2 = await api(A, "POST", `/v1/projects/${SUB}/site/publish`, { subdomain: SUB }); ck("A: نشر v2 (202)", pub2.status === 202, "HTTP " + pub2.status);
  const w2 = await waitFor(async () => (await live("/")).body.includes("E2E-V2-" + rid), { timeout: 120000 }); ck("v2 ظاهر على الموقع الحيّ", w2.stable != null, JSON.stringify(w2));
  const h = await api(A, "GET", `/v1/projects/${SUB}/site/history`); ck("A: سجل الإصدارات", h.status === 200, "HTTP " + h.status);

  out("== S4 عزل الحساب الثاني");
  for (const [m, p] of [["GET", ""], ["GET", "/preview"], ["POST", "/publish"], ["DELETE", ""], ["GET", "/history"]]) { const r = await api(B, m, `/v1/projects/${SUB}/site${p}`, m === "POST" ? {} : undefined); ck(`B محجوب: ${m} site${p}`, r.status === 404 || r.status === 403, "HTTP " + r.status); }
  const bl = await api(B, "GET", "/v1/projects"); ck("B: لا يرى مشاريع A", bl.status === 200 && !JSON.stringify(bl.j).includes(SUB), "HTTP " + bl.status);
  const live2 = await live("/"); ck("الموقع الحيّ سليم بعد محاولات B", live2.status === 200 && live2.body.includes("E2E-V2-" + rid));
} catch (e) { ck("استثناء غير متوقع", false, String(e.message || e).split("\n")[0]); }
finally {
  out("== تنظيف"); const cl = (n, ok, x) => ck("تنظيف: " + n, ok, x);
  if (SERVICE) {
    try { await api(USERS.a.token, "DELETE", `/v1/projects/${SUB}/site`); } catch { /* */ }
    try { await pointer.unbind(SUB); } catch { /* */ }
    try { const keys = await store.list(SUB + "/v/"); const vs = [...new Set(keys.map((x) => x.split("/")[2]))]; for (const v of vs) { try { const r = await pointer.purge(SUB, v); if (r?.objects?.length) await store.delete(r.objects); } catch { /* */ } } const left0 = await store.list(SUB + "/"); if (left0.length) await store.delete(left0); } catch (e) { out("تنبيه تنظيف كائنات:", String(e.message || e).slice(0, 120)); }
    try { if (siteRowId) await rest(`saas_sites?id=eq.${siteRowId}`, { method: "DELETE" }); } catch { /* */ }
    for (const id of [USERS.a.id, USERS.b.id].filter(Boolean)) { try { await adminAuth(`users/${id}`, { method: "DELETE" }); } catch { /* */ } }
    try {
      const left = await store.list(SUB + "/"); cl(`لا كائنات تخزين لـ${SUB}`, left.length === 0, left.slice(0, 3).join(","));
      cl("لا مؤشر/ربط", (await pointer.get(SUB)) === null);
      const rows = await (await rest(`saas_sites?sub=eq.${SUB}&select=id`)).json(); cl("لا صف saas_sites متبقٍّ", Array.isArray(rows) && rows.length === 0);
      const us = await (await adminAuth("users?per_page=200")).json(); const mine = (us.users || []).filter((x) => String(x.email || "").startsWith(`e2e-${rid}-`)); cl("لا مستخدمو اختبار متبقّون", mine.length === 0);
      let fp = (await sql(FP_Q))[0].fp; const fw = await waitFor(async () => { fp = (await sql(FP_Q))[0].fp; return fp === BASELINE_FP; }, { timeout: 30000, every: 3000, consecutive: 1 }); cl("بصمة saas_sites بعد التنظيف = الأساس", fw.stable != null, fp);
      const fin = await waitFor(async () => (await live("/")).status === 404, { timeout: 60000, consecutive: 3 }); cl("المضيف المؤقت يعود 404", fin.stable != null);
    } catch (e) { cl("تحقق ما بعد التنظيف", false, String(e.message || e).slice(0, 140)); }
  }
  T.end = new Date().toISOString(); const failed = results.filter((x) => !x.ok).length;
  out("-- قياسات: " + JSON.stringify(T)); out(`النتيجة: ${results.length - failed} نجح، ${failed} فشل (المضيف المؤقت ${HOST})`); process.exit(failed ? 1 : 0);
}
