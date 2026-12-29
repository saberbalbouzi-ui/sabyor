// اختبار نطاق مخصص حقيقي: مضيف فرعي واحد على alyssumhub.fyi ← sabyor-router ← موقع مؤقت (صف saas_sites بلا عميل). تنظيف كامل في finally.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
const W = "/tmp/claude-0/s/432743840413/scratchpad/imp/work/platform/core";
const { boot, U } = await import(W + "/test/helpers/stack.mjs");
const { supabaseStorage } = await import(W + "/src/storage.mjs");
const { supabasePointer } = await import(W + "/src/edge.mjs");
const URL_ = process.env.EDGE_IT_URL, KEY = process.env.EDGE_IT_KEY, ZONE = "2c1b59d33ef58b35683c06bf4c6da40b", CF = "https://api.cloudflare.com/client/v4";
const rid = randomBytes(3).toString("hex"), HOST = "sabyor-test.alyssumhub.fyi", PROJ = "dom-" + rid, enc = new TextEncoder(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const H = { apikey: KEY, Authorization: "Bearer " + KEY, "content-type": "application/json" };
const rest = (p, o = {}) => fetch(`${URL_}/rest/v1/${p}`, { ...o, headers: { ...H, ...(o.headers || {}) } });
const get = (path = "/", o = {}) => fetch(`https://${HOST}${path}?t=${Date.now()}${Math.random().toString(36).slice(2, 5)}`, { redirect: "manual", ...o });
const results = []; const ck = (n, ok, x = "") => { results.push(!!ok); console.log((ok ? "PASS " : "FAIL ") + n + (x ? " — " + x : "")); };
const waitFor = async (pred, { timeout = 70000, every = 800, consecutive = 4 } = {}) => { const t0 = Date.now(); let first = null, run = 0; while (Date.now() - t0 < timeout) { let ok = false; try { ok = await pred(); } catch { ok = false; } if (ok) { first ??= Date.now() - t0; if (++run >= consecutive) return { first, stable: Date.now() - t0 }; } else run = 0; await sleep(every); } return { first, stable: null }; };
const html = (m) => `<!doctype html><html><head><meta charset="utf-8"><title>${m}</title></head><body><h1>${m}</h1></body></html>`;
const store = supabaseStorage({ url: URL_, key: KEY, bucket: "sites" }), pointer = supabasePointer({ url: URL_, key: KEY });
const dir = mkdtempSync(tmpdir() + "/dom-"); let s = null, siteId = null, routeId = null; const vers = [];
const T = {};
try {
  // قبل أي تغيير: الحالة الأساسية للمضيف ولمضيفات المنطقة الأخرى
  const base = { host: (await get("/")).status, api: (await fetch("https://api.alyssumhub.fyi/health")).status };
  ck("أساس: المضيف التجريبي يرد 404 من موزّع أليسوم (لا موقع)", base.host === 404, "HTTP " + base.host); ck("أساس: api.alyssumhub.fyi/health = 200", base.api === 200);
  const routesBefore = (await (await fetch(`${CF}/zones/${ZONE}/workers/routes`)).json()).result.map((r) => r.pattern + "→" + r.script).sort();
  // 1) مسار Worker واحد لهذا المضيف فقط
  const cr = await fetch(`${CF}/zones/${ZONE}/workers/routes`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pattern: HOST + "/*", script: "sabyor-router" }) }); const crj = await cr.json();
  ck("إنشاء مسار Worker لمضيف واحد", crj.success === true, crj.success ? "" : JSON.stringify(crj.errors).slice(0, 200)); if (!crj.success) throw new Error("route_denied"); routeId = crj.result.id;
  // 2) موقع مؤقت بنطاق مخصص
  const ins = await rest("saas_sites", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ name: "domtest " + rid, domain: HOST, status: "active", lifecycle_managed: true, source: null }) }); const row = (await ins.json())[0]; siteId = row?.id; ck("صف saas_sites بنطاق مخصص", !!siteId, siteId ? "" : JSON.stringify(row).slice(0, 150));
  await pointer.bind(PROJ, { siteId });
  s = await boot(dir, { accounts: { [U.A]: { plan: "business", status: "active" } }, edge: { store, pointer, keep: 3 }, jobOpts: { backoffMs: 5 }, apiLimits: { uploadsPerMinute: 1000 } });
  const dep = (m) => s.hosting.deploy({ site: PROJ, files: [["index.html", enc.encode(html(m))], ["about.html", enc.encode(html("about-" + m))]], manifest: {} });
  // قبل النشر
  const pre = await waitFor(async () => { const r = await get("/"); const b = await r.text(); return r.status === 200 && /Sabyor/.test(b) && !b.includes("DOM-ONE"); }, { timeout: 90000 }); ck("قبل النشر: صفحة «قيد الإعداد» عبر النطاق المخصص (الموزّع يخدمه)", pre.stable != null, JSON.stringify(pre));
  // شهادة SSL
  try { const c = execFileSync("bash", ["-c", `echo | openssl s_client -connect ${HOST}:443 -servername ${HOST} 2>/dev/null | openssl x509 -noout -subject -issuer -dates -ext subjectAltName 2>/dev/null`], { encoding: "utf8", timeout: 30000 }); T.cert = c.replace(/\n+/g, " | ").slice(0, 400); ck("شهادة SSL صالحة تغطي المضيف", /alyssumhub\.fyi/.test(c) && /notAfter/.test(c), T.cert); } catch (e) { ck("شهادة SSL", false, String(e.message).slice(0, 100)); }
  // v1
  const a1 = await dep("DOM-ONE"); vers.push(a1.edge?.version); ck("نشر v1", a1.ok && a1.edge?.ok, JSON.stringify(a1.error || ""));
  const w1 = await waitFor(async () => { const r = await get("/"); return r.status === 200 && (await r.text()).includes("DOM-ONE"); }); T.v1 = w1; ck("v1 يُخدَم عبر النطاق المخصص", w1.stable != null, JSON.stringify(w1));
  const r1 = await get("/about"); ck("مسار نظيف /about", r1.status === 200 && (await r1.text()).includes("about-DOM-ONE")); const hs = await get("/", { method: "HEAD" }); ck("ترويسات أمان", hs.headers.get("x-content-type-options") === "nosniff" && /max-age/.test(hs.headers.get("strict-transport-security") || ""));
  // v2 ثم تراجع
  const a2 = await dep("DOM-TWO"); vers.push(a2.edge?.version); const w2 = await waitFor(async () => (await (await get("/")).text()).includes("DOM-TWO")); T.v2 = w2; ck("v2 (تعديل وإعادة نشر)", a2.ok && w2.stable != null, JSON.stringify(w2));
  const sw = await s.hosting.rollback(PROJ, vers[0]); const rb = await waitFor(async () => (await (await get("/")).text()).includes("DOM-ONE")); T.rollback = rb; ck("تراجع إلى v1", rb.stable != null, JSON.stringify(rb));
  // تعليق/تفعيل
  await rest(`saas_sites?id=eq.${siteId}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "suspended" }) }); const sp = await waitFor(async () => { const b = await (await get("/")).text(); return !b.includes("DOM-ONE"); }, { timeout: 60000 }); ck("التعليق: لا يُعرض محتوى العميل", sp.stable != null, JSON.stringify(sp));
  await rest(`saas_sites?id=eq.${siteId}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "active" }) }); const ra = await waitFor(async () => (await (await get("/")).text()).includes("DOM-ONE"), { timeout: 60000 }); ck("إعادة التفعيل", ra.stable != null, JSON.stringify(ra));
  // عزل: بقية مضيفات المنطقة لم تتأثر
  const apiNow = await fetch("https://api.alyssumhub.fyi/health"); ck("api.alyssumhub.fyi/health ما زال 200", apiNow.status === 200);
  const other = await fetch(`https://other-${rid}.alyssumhub.fyi/`, { redirect: "manual" }); const ob = await other.text(); ck("مضيف آخر في المنطقة لا يخدم محتوى الاختبار (ما زال لموزّع أليسوم)", !ob.includes("DOM-ONE") && other.status === 404, "HTTP " + other.status);
  const routesMid = (await (await fetch(`${CF}/zones/${ZONE}/workers/routes`)).json()).result.map((r) => r.pattern + "→" + r.script).sort(); ck("المسارات الأخرى لم تتغير (فقط الجديد مضاف)", JSON.stringify(routesMid.filter((x) => !x.startsWith(HOST))) === JSON.stringify(routesBefore));
} catch (e) { console.log("خطأ:", String(e.message || e).slice(0, 300)); results.push(false); }
finally {
  console.log("== تنظيف");
  try { await s?.close(); } catch {}
  try { await pointer.unbind(PROJ); } catch {}
  try { const keys = await store.list(PROJ + "/v/"); const vs = [...new Set(keys.map((k) => k.split("/")[2]))]; for (const v of vs) { try { const r = await pointer.purge(PROJ, v); if (r?.objects?.length) await store.delete(r.objects); } catch {} } } catch {}
  try { if (siteId) await rest(`saas_sites?id=eq.${siteId}`, { method: "DELETE" }); } catch {}
  try { if (routeId) { const d = await (await fetch(`${CF}/zones/${ZONE}/workers/routes/${routeId}`, { method: "DELETE" })).json(); ck("حذف مسار Worker", d.success === true, d.success ? "" : JSON.stringify(d.errors).slice(0, 150)); } } catch (e) { ck("حذف المسار", false, String(e.message).slice(0, 100)); }
  try {
    const left = await store.list(PROJ + "/"); ck("لا كائنات تخزين متبقية", left.length === 0, left.join(",")); const g = await pointer.get(PROJ); ck("لا مؤشر/ربط", !g || !g.version, JSON.stringify(g).slice(0, 80));
    const rr = await (await fetch(`${CF}/zones/${ZONE}/workers/routes`)).json(); const after = rr.result.map((r) => r.pattern + "→" + r.script).sort(); ck("مسارات المنطقة عادت كما كانت", after.some((x) => x.startsWith(HOST)) === false);
    const fin = await waitFor(async () => (await get("/")).status === 404, { timeout: 60000, consecutive: 3 }); ck("المضيف يعود 404 كما قبل", fin.stable != null, JSON.stringify(fin));
    const apiEnd = await fetch("https://api.alyssumhub.fyi/health"); ck("api.alyssumhub.fyi/health = 200 بعد التنظيف", apiEnd.status === 200);
  } catch (e) { ck("تحقق ما بعد التنظيف", false, String(e.message).slice(0, 120)); }
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
}
console.log("-- قياسات: " + JSON.stringify(T)); const failed = results.filter((x) => !x).length; console.log(`النتيجة: ${results.length - failed} نجح، ${failed} فشل`); process.exit(failed ? 1 : 0);
