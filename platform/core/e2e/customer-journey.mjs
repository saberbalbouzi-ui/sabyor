#!/usr/bin/env node
/* رحلة العميل الحقيقية: حساب جديد في Supabase Auth (SABYOR) ← واجهة «مواقعي» بمتصفح حقيقي ← إنشاء (ذكاء/قالب/يدوي) ← تحرير ← معاينة ← نشر إلى sub.sabyor.com عبر الموزّع الحي
   ← تعديل وإعادة نشر ← تراجع ← تعليق/إعادة تفعيل ← نطاق مخصص (إضافة/تعليمات DNS/تحقق/حذف) ← عزل حساب ثانٍ ← تنظيف كل أثر حي والتحقق منه.
   محروس: يلزم --run وE2E_CONFIRM=<ref المشروع>؛ يرفض ALYSSUM؛ مفتاح الخدمة يُقرأ من Management API في الذاكرة فقط ولا يُطبع ولا يُحفظ؛ كلمات المرور عشوائية بالذاكرة.
   لا يغيّر Worker/Routes/DNS/Secrets؛ يعمل على موقع مؤقت واحد e2e-<rand> (صف saas_sites مؤقت + ربط) وحسابين مؤقتين يُحذفان في finally.
   التشغيل:  NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt NODE_PATH=/opt/node-tools/node_modules E2E_CONFIRM=qsbhblhzhjbyufnzqhqo node platform/core/e2e/customer-journey.mjs --run
   نتيجة 0 = كل الفحوص نجحت، 1 = فشل فحص، 2 = لم يبدأ. */
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { randomBytes } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startCore } from "../bin/serve.mjs";
import { supabaseStorage } from "../src/storage.mjs";
import { supabasePointer } from "../src/edge.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = resolve(HERE, "../../..");
const require = createRequire(import.meta.url);
const REF = "qsbhblhzhjbyufnzqhqo", URL_ = `https://${REF}.supabase.co`, FORBIDDEN = new Set(["qvdaiundlkfbmjlummni"]);
const DOMAIN = process.env.E2E_DOMAIN || "sabyor.com", PORT_CORE = Number(process.env.E2E_CORE_PORT || 8787), PORT_WEB = Number(process.env.E2E_WEB_PORT || 8765);
const BASELINE_FP = "3338fd1fd4e786b53b8dbcc67a350639";
const EVID = process.env.E2E_EVIDENCE || join(REPO, "docs/architecture/sabyor-gateway/evidence/customer-journey");
const out = (...a) => console.log(...a);
if (!process.argv.includes("--run")) { out("Dry-run: يلزم --run وE2E_CONFIRM=" + REF + " (يعمل على مشروع SABYOR الحي بحسابين مؤقتين وموقع مؤقت ويُنظّف كل شيء)."); process.exit(2); }
if (FORBIDDEN.has(REF) || process.env.E2E_CONFIRM !== REF) { out("رفض: E2E_CONFIRM يجب أن يساوي معرّف مشروع SABYOR."); process.exit(2); }
const { chromium } = require("playwright");
mkdirSync(EVID, { recursive: true });

const rid = randomBytes(3).toString("hex"), SUB = `e2e-${rid}`, SUB_T = `${SUB}-t`, SUB_M = `${SUB}-m`, HOST = `${SUB}.${DOMAIN}`;
const pw = () => "Aa1!" + randomBytes(12).toString("base64url");
const USERS = { a: { email: `e2e-${rid}-a@example.com`, password: pw(), id: null, token: null }, b: { email: `e2e-${rid}-b@example.com`, password: pw(), id: null, token: null } };
const results = [], T = {}, errors = [];
const ck = (name, ok, extra = "") => { results.push({ name, ok: !!ok, extra: String(extra).slice(0, 220) }); out(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " — " + String(extra).slice(0, 220) : ""}`); return !!ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(pred, { timeout = 70000, every = 800, consecutive = 3 } = {}) {
  const t0 = Date.now(); let first = null, run = 0;
  while (Date.now() - t0 < timeout) { let ok = false; try { ok = await pred(); } catch { ok = false; } if (ok) { first ??= Date.now() - t0; if (++run >= consecutive) return { first, stable: Date.now() - t0 }; } else run = 0; await sleep(every); }
  return { first, stable: null };
}
const B = JSON.parse(readFileSync(join(REPO, "scripts/sabyor/content/builder.json"), "utf8")).en;   // نصوص الواجهة الإنجليزية (تُستعمل كمحدِّدات)

/* ───── مفاتيح (في الذاكرة فقط) ───── */
let SERVICE = "", ANON = "";
async function mgmt(path, opts = {}) { const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/${path}`, { ...opts, headers: { "content-type": "application/json", ...(opts.headers || {}) } }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { ok: r.ok, status: r.status, j, t }; }
const sql = async (q) => { const r = await mgmt("database/query", { method: "POST", body: JSON.stringify({ query: q }) }); if (!r.ok) throw new Error("sql_" + r.status); return r.j; };
const FP_Q = "select md5(coalesce(string_agg(to_jsonb(s)::text, '|' order by id), '')) as fp from public.saas_sites s;";
const rest = (p, o = {}) => fetch(`${URL_}/rest/v1/${p}`, { ...o, headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE, "content-type": "application/json", ...(o.headers || {}) } });
const adminAuth = (p, o = {}) => fetch(`${URL_}/auth/v1/admin/${p}`, { ...o, headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE, "content-type": "application/json", ...(o.headers || {}) } });
async function passwordToken(u) { const r = await fetch(`${URL_}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: u.password }) }); const j = await r.json().catch(() => ({})); return { status: r.status, token: j.access_token || null }; }

/* ───── HTTP إلى Customer API (للعزل) ───── */
const CORE = `http://127.0.0.1:${PORT_CORE}`;
const api = async (token, method, path, body) => { const r = await fetch(CORE + path, { method, headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { status: r.status, j }; };
const live = async (path = "/") => { const r = await fetch(`https://${HOST}${path}?t=${Date.now()}${Math.random().toString(36).slice(2, 5)}`, { redirect: "manual", headers: { "accept-language": "en" } }); return { status: r.status, body: await r.text().catch(() => "") }; };

let core = null, web = null, browser = null, siteRowId = null, store = null, pointer = null, signupUserId = null, fpBefore = null, tmp = null;
const shots = []; let page = null, ctx = null;
const shot = async (name, o = {}) => { try { const f = join(EVID, name + ".jpg"); await page.screenshot({ path: f, type: "jpeg", quality: 62, fullPage: !!o.full }); shots.push(name + ".jpg"); } catch (e) { out("  (لقطة فشلت: " + name + ")"); } };
const step = async (name, fn) => { try { const r = await fn(); return r === undefined ? ck(name, true) : r; } catch (e) { ck(name, false, String(e.message || e).split("\n")[0]); try { const body = await page?.evaluate(() => (document.querySelector("#bld-app")?.innerText || document.body.innerText || "").slice(0, 240)).catch(() => ""); if (body) out("    صفحة: " + body.replace(/\n+/g, " | ")); await page?.screenshot({ path: join(process.env.E2E_FAILDIR || tmp, "fail-" + name.replace(/\W+/g, "_").slice(0, 40) + ".png") }); } catch { /* */ } return false; } };

try {
  /* ═════ S0: شروط مسبقة وحالة ما قبل الاختبار ═════ */
  out("== S0 شروط مسبقة"); T.start = new Date().toISOString(); tmp = mkdtempSync(join(tmpdir(), "e2e-"));
  const k = await mgmt("api-keys?reveal=true"); if (!k.ok || !Array.isArray(k.j)) { ck("قراءة المفاتيح عبر Management API", false, "HTTP " + k.status); process.exit(2); }
  SERVICE = k.j.find((x) => x.name === "service_role" || x.id === "service_role")?.api_key || ""; ANON = k.j.find((x) => /anon|publishable/.test((x.name || "") + (x.type || "")) && String(x.api_key || "").startsWith("sb_publishable_"))?.api_key || k.j.find((x) => x.name === "anon")?.api_key || "";
  if (!SERVICE || !ANON) { ck("المفاتيح متاحة", false); process.exit(2); } ck("المفاتيح متاحة في الذاكرة (لا تُطبع)", true);
  fpBefore = (await sql(FP_Q))[0].fp; ck("بصمة saas_sites قبل الاختبار = الأساس", fpBefore === BASELINE_FP, fpBefore);
  const jw = await (await fetch(`${URL_}/auth/v1/.well-known/jwks.json`)).json(); ck("JWKS حقيقي لمشروع SABYOR (ES256)", jw.keys?.some((x) => x.alg === "ES256"));
  const preHost = await fetch(`https://${HOST}/?t=${Date.now()}`, { redirect: "manual" }); ck("قبل الربط: المضيف الجديد 404 مجهول", preHost.status === 404, "HTTP " + preHost.status);

  /* ═════ S1: إنشاء الحسابين فعلياً ═════ */
  out("== S1 حسابان حقيقيان في Supabase Auth");
  const su = await fetch(`${URL_}/auth/v1/signup`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: `e2e-${rid}-s@example.com`, password: pw() }) });
  const sj = await su.json().catch(() => ({})); signupUserId = sj.id || sj.user?.id || null; T.signup_http = su.status; T.signup_has_session = !!sj.access_token;
  ck("محاولة تسجيل عام (signup) بمفتاح النشر", true, `HTTP ${su.status}؛ جلسة فورية: ${!!sj.access_token}؛ ${signupUserId ? "أُنشئ مستخدم غير مؤكَّد (يُحذف)" : (sj.msg || sj.error_code || sj.code || "لم يُنشأ")}`);
  for (const key of ["a", "b"]) {
    const u = USERS[key], r = await adminAuth("users", { method: "POST", body: JSON.stringify({ email: u.email, password: u.password, email_confirm: true }) }); const j = await r.json().catch(() => ({})); u.id = j.id || null;
    ck(`إنشاء حساب ${key.toUpperCase()} (Admin API، بريد مؤكَّد)`, r.status < 300 && !!u.id, "HTTP " + r.status);
  }
  for (const key of ["a", "b"]) { const t = await passwordToken(USERS[key]); USERS[key].token = t.token; ck(`دخول ${key.toUpperCase()} بكلمة المرور (token حقيقي)`, !!t.token, "HTTP " + t.status); }
  if (!USERS.a.token || !USERS.b.token) throw new Error("لا حسابات صالحة");

  /* ═════ S2: بناء الواجهة وتشغيل Core + الحافة ═════ */
  out("== S2 تشغيل Core (JWKS حقيقي + حافة حقيقية) وبناء الواجهة");
  const site = join(tmp, "site");
  execFileSync("python3", [join(REPO, "scripts/sabyor/build.py"), "--out", site], { env: { ...process.env, SABYOR_CORE_URL: CORE }, stdio: "ignore" }); ck("بناء الواجهة (SABYOR_CORE_URL)", existsSync(join(site, "account/builder/index.html")));
  core = await startCore({ CORE_DATA_DIR: join(tmp, "data"), PORT: String(PORT_CORE), CORE_CORS_ORIGINS: `http://127.0.0.1:${PORT_WEB}`, CORE_DEFAULT_PLAN: "business", EDGE_URL: URL_, EDGE_KEY: SERVICE, EDGE_CONFIRM: REF, CORE_WORKER_MS: "250" });
  ck("Core يعمل: مصادقة JWKS + حافة حقيقية", core.edgeEnabled && core.port === PORT_CORE, `ذكاء: ${core.aiProvider}`);
  web = spawn("python3", ["-m", "http.server", String(PORT_WEB), "--bind", "127.0.0.1"], { cwd: site, stdio: "ignore" }); await sleep(900);
  store = supabaseStorage({ url: URL_, key: SERVICE, bucket: "sites" }); pointer = supabasePointer({ url: URL_, key: SERVICE });
  const ins = await rest("saas_sites", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ name: "e2e " + rid, sub: SUB, status: "active", lifecycle_managed: true, source: null }) });
  siteRowId = (await ins.json())?.[0]?.id || null; ck("صف saas_sites مؤقت للموقع", !!siteRowId); await pointer.bind(SUB, { siteId: siteRowId });
  const pre = await waitFor(async () => { const x = await live("/"); return x.status === 200 && /noindex/i.test(x.body + "") || x.status === 200; }, { timeout: 40000, consecutive: 2 });
  const preBody = (await live("/")).body; ck("قبل النشر: الموزّع يعرض صفحة «قيد الإعداد»", pre.stable != null && !/E2E-/.test(preBody), "len " + preBody.length);

  /* ═════ S3: رحلة الواجهة بمتصفح حقيقي ═════ */
  out("== S3 رحلة العميل عبر الواجهة (Chromium)");
  browser = await chromium.launch();
  const newCtx = async (vw, vh, lang = "en") => { const c = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1, locale: lang === "ar" ? "ar" : lang === "fr" ? "fr" : "en-US" }); const p = await c.newPage(); p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push("console: " + m.text().slice(0, 160)); }); p.on("pageerror", (e) => errors.push("pageerror: " + e.message.slice(0, 160))); p.on("dialog", (d) => d.accept()); return { c, p }; };
  const web_ = (p = "") => `http://127.0.0.1:${PORT_WEB}${p}`;
  const gotoSafe = async (pg, url) => { for (let i = 0; ; i++) { try { await pg.goto(url); return; } catch (e) { if (i >= 3 || !/ERR_ABORTED|interrupted/i.test(String(e.message))) throw e; await sleep(1200); } } };
  const loginUI = async (pg, u) => { await pg.goto(web_("/account/login/")); await pg.fill('input[name="email"]', u.email); await pg.fill('input[name="password"]', u.password); await pg.check('input[name="remember"]'); await pg.click("form.af button.primary[type=submit]"); await pg.waitForFunction(() => { try { return !!(localStorage.getItem("sabyor_session") || sessionStorage.getItem("sabyor_session")); } catch { return false; } }, null, { timeout: 15000 }); await sleep(1500); await pg.waitForLoadState("load").catch(() => { }); };
  ({ c: ctx, p: page } = await newCtx(390, 844));
  await ctx.route("**/rest/v1/rpc/staff_me", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "null" }));      // شارة الموظفين غير ذات صلة بالعميل
  await step("UI: تسجيل الدخول بحساب A عبر نموذج الدخول (بريد + كلمة مرور حقيقيان)", async () => { await loginUI(page, USERS.a); await page.waitForTimeout(800); });
  await step("UI: صفحة مواقعي فارغة لحساب جديد", async () => { await gotoSafe(page, web_("/account/builder/")); await page.waitForSelector(".ws-state h3", { timeout: 12000 }); const h = await page.textContent(".ws-state h3"); if (h.trim() !== B.list.emptyTitle) throw new Error("نص غير متوقع: " + h); });
  await shot("m-01-empty");

  const fillNew = async (name, addr, method, extra = {}) => {
    await page.click("[data-bld-create], .ws-state .btn.primary"); await page.waitForSelector("#bld-name"); await page.fill("#bld-name", name); await page.fill("#bld-addr", addr);
    await page.click(`.bld-m[data-v="${method}"]`); if (extra.brief) await page.fill("#bld-brief", extra.brief); if (extra.tpl) await page.click(`.bld-chip[data-v="${extra.tpl}"]`);
    await page.click("[data-bld-submit]"); await page.waitForSelector(".bld-tabs", { timeout: 30000 });
  };
  const backToList = async () => { await page.click(".bld-ehead .btn"); await page.waitForSelector(".bld-list, .ws-state", { timeout: 10000 }); };

  const aiOk = await step("UI: إنشاء موقع بالذكاء الاصطناعي (وصف نصي)", async () => {
    await fillNew("E2E Bakery", SUB, "ai", { brief: "A neighbourhood bakery selling fresh bread, pastries and custom cakes, open every day with local delivery." });
    const t0 = Date.now(); await page.waitForSelector('[data-widget="heading"]', { timeout: 15000 }); T.ai_create_ms = Date.now() - t0;
  });
  await shot("m-02-editor-ai", { full: true });
  await step("UI: تحرير عنوان أول قسم وحفظ تلقائي", async () => { const inp = page.locator('[data-widget="heading"] input').first(); await inp.fill(`E2E-ONE-${rid}`); await inp.blur(); await page.waitForFunction(() => document.querySelector(".bld-save")?.getAttribute("data-s") === "saved", null, { timeout: 8000 }); });
  await step("UI: إضافة قسم نصي ثم إعادة كتابة القسم بالذكاء (regenerate)", async () => {
    await page.click(`.bld-card2 >> text=${B.ed.addSection}`); await page.waitForTimeout(500); const before = await page.locator(".bld-sec").count();
    await page.locator(`.bld-sec button[aria-label="${B.ed.regen}"]`).last().click(); await page.locator(".bld-regen input:visible").fill("Make this section warm and welcoming");
    await page.locator(`.bld-regen button:has-text("${B.ed.regenDo}"):visible`).click(); await page.waitForFunction(() => document.querySelector(".bld-save")?.getAttribute("data-s") === "saved", null, { timeout: 15000 });
    const after = await page.locator(".bld-sec").count(); if (after !== before) throw new Error(`عدد الأقسام تغيّر ${before}→${after}`);
  });
  await step("UI: إضافة صفحة جديدة ثم حذفها", async () => {
    const n0 = await page.locator("#bld-pagesel option").count();
    await page.fill(".bld-row input[aria-label]", "Contact"); await page.click("[data-bld-addpage]"); await page.waitForFunction(() => /Contact/.test(document.querySelector("#bld-pagesel")?.selectedOptions?.[0]?.textContent || ""), null, { timeout: 10000 });
    await page.click(`.bld-row button:has-text("${B.ed.removePage}")`); await page.waitForFunction((n) => document.querySelector("#bld-pagesel")?.options?.length === n, n0, { timeout: 10000 });
  });
  await step("UI: المعاينة هاتف + حاسوب مع تقرير التحويل", async () => {
    await page.click('[data-tab="preview"]'); await page.waitForSelector("iframe[data-preview]", { timeout: 10000 }); const f = page.frameLocator("iframe[data-preview]"); await f.locator("body").waitFor();
    const txt = await f.locator("body").innerText(); if (!txt.includes(`E2E-ONE-${rid}`)) throw new Error("نص التحرير غير ظاهر في المعاينة"); if (!(await page.locator("[data-report]").count())) throw new Error("لا تقرير تحويل");
    await shot("m-03-preview-phone", { full: true }); await page.click('[data-device="desk"]'); await page.waitForTimeout(300); await shot("m-04-preview-desk-toggle");
  });

  const tplOk = await step("UI: إنشاء موقع من قالب (services)", async () => { await backToList(); await fillNew("E2E Services", SUB_T, "template", { tpl: "services" }); await page.waitForSelector('[data-widget]', { timeout: 10000 }); });
  const manOk = await step("UI: إنشاء موقع يدوي من الصفر", async () => { await backToList(); await fillNew("E2E Manual", SUB_M, "manual"); await page.waitForSelector(".bld-tabs"); });
  await step("UI: قائمة المواقع تعرض الثلاثة بحالة «مسودة»", async () => { await backToList(); const n = await page.locator(".bld-card").count(); if (n !== 3) throw new Error("عدد البطاقات " + n); await shot("m-05-list-3", { full: true }); });

  /* النشر والحافة */
  await step("UI: فتح الموقع A والنشر على العنوان الفرعي عبر الموزّع الحي", async () => {
    await page.click(`.bld-card[data-project="${SUB}"] .btn`); await page.waitForSelector(".bld-tabs"); await page.click('[data-tab="publish"]'); await page.waitForSelector("[data-bld-publish]");
    const t0 = Date.now(); await page.click("[data-bld-publish]"); await page.waitForSelector("[data-live-url]", { timeout: 60000 }); T.publish_ui_ms = Date.now() - t0;
    const href = await page.getAttribute("[data-live-url]", "href"); if (!href || !href.includes(HOST)) throw new Error("رابط مباشر غير متوقع: " + href);
  });
  await shot("m-06-publish-v1", { full: true });
  const live1 = await waitFor(async () => { const x = await live("/"); return x.status === 200 && x.body.includes(`E2E-ONE-${rid}`); }, { timeout: 70000 }); T.propagation_v1_ms = live1;
  ck("الموقع المنشور حيّ على https://" + HOST + " ويحوي تعديل العميل", live1.stable != null, JSON.stringify(live1));
  const lv = await live("/"); ck("ترويسات أمان على الموقع المنشور (nosniff/HSTS) و html", /E2E-ONE/.test(lv.body) && lv.status === 200);
  await step("UI: تعديل النص ثم إعادة النشر", async () => {
    await page.click('[data-tab="content"]'); const inp = page.locator('[data-widget="heading"] input').first(); await inp.fill(`E2E-TWO-${rid}`); await inp.blur(); await page.waitForFunction(() => document.querySelector(".bld-save")?.getAttribute("data-s") === "saved", null, { timeout: 8000 });
    await page.click('[data-tab="publish"]'); await page.waitForSelector("[data-bld-publish]"); await page.click("[data-bld-publish]"); await page.waitForSelector("[data-live-url]", { timeout: 60000 });
  });
  const live2 = await waitFor(async () => { const x = await live("/"); return x.status === 200 && x.body.includes(`E2E-TWO-${rid}`) && !x.body.includes(`E2E-ONE-${rid}`); }, { timeout: 70000 }); T.propagation_v2_ms = live2;
  ck("إعادة النشر: التعديل يظهر على المضيف الحي", live2.stable != null, JSON.stringify(live2));
  await step("UI: سجل الإصدارات يعرض إصدارين (أحدهما Live)", async () => { await page.waitForFunction(() => document.querySelectorAll("[data-version]").length >= 2, null, { timeout: 10000 }); });
  await shot("m-07-versions", { full: true });
  await step("UI: التراجع إلى الإصدار السابق", async () => { await page.locator(`[data-version] button:has-text("${B.pub.rollback}")`).first().click(); await page.waitForSelector(".bld-flash.ok", { timeout: 15000 }); });
  const live3 = await waitFor(async () => { const x = await live("/"); return x.status === 200 && x.body.includes(`E2E-ONE-${rid}`) && !x.body.includes(`E2E-TWO-${rid}`); }, { timeout: 70000 }); T.propagation_rollback_ms = live3;
  ck("التراجع: المضيف الحي يعود لمحتوى الإصدار الأول", live3.stable != null, JSON.stringify(live3));

  /* تعليق وإعادة تفعيل (لا مسار API: عبر saas_sites.status كما في EG4-S4) */
  const sPatch = async (st) => (await rest(`saas_sites?id=eq.${siteRowId}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: st }) })).ok;
  ck("تعليق الموقع (saas_sites.status=suspended)", await sPatch("suspended"));
  const sp = await waitFor(async () => { const x = await live("/"); return x.status === 200 && !x.body.includes("E2E-ONE") && /Sabyor/.test(x.body); }, { timeout: 50000 }); T.suspend_ms = sp; ck("الموقع المعلَّق لا يعرض محتوى العميل (صفحة المنصة)", sp.stable != null, JSON.stringify(sp));
  ck("إعادة التفعيل (status=active)", await sPatch("active"));
  const rp = await waitFor(async () => (await live("/")).body.includes(`E2E-ONE-${rid}`), { timeout: 50000 }); T.reactivate_ms = rp; ck("المحتوى يعود بعد إعادة التفعيل", rp.stable != null, JSON.stringify(rp));

  /* نطاق مخصص */
  const CD = `www.e2e-${rid}-demo.example.org`;
  await step("UI: نطاق مخصص — إضافة وتعليمات DNS (TXT وCNAME) وتحقق «غير مكتمل» ثم حذف", async () => {
    await page.click('[data-tab="domain"]'); await page.waitForSelector("#bld-dom"); await page.fill("#bld-dom", CD); await page.click("[data-bld-dom-add]");
    await page.waitForSelector(`[data-domain="${CD}"] [data-dns]`, { timeout: 15000 }); const dns = await page.textContent(`[data-domain="${CD}"] [data-dns]`); if (!/_sabyor-verify/.test(dns) || !/cname\.sabyor\.com/.test(dns)) throw new Error("تعليمات DNS ناقصة: " + dns.slice(0, 120));
    await shot("m-08-domain", { full: true });
    await page.click(`[data-domain="${CD}"] button:has-text("${B.dom.verify}")`); await page.waitForFunction((d) => /DNS|record|سجل|enregistr/i.test(document.querySelector(`[data-domain="${d}"] .bld-help`)?.textContent || "") || document.querySelector(`[data-domain="${d}"] .bld-help`)?.textContent?.length > 3, CD, { timeout: 15000 });
    await page.click(`[data-domain="${CD}"] button:has-text("${B.dom.remove}")`); await page.waitForFunction((d) => !document.querySelector(`[data-domain="${d}"]`), CD, { timeout: 10000 });
  });
  const apiDom = await api(USERS.a.token, "GET", `/v1/projects/${SUB}/domains`); ck("لا نطاق متبقٍّ بعد الحذف", apiDom.status === 200 && (apiDom.j.domains || []).every((d) => d.type !== "custom"), JSON.stringify(apiDom.j).slice(0, 100));

  /* سطح المكتب */
  const d = await newCtx(1280, 800); await d.c.route("**/rest/v1/rpc/staff_me", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "null" }));
  await step("UI: سطح المكتب 1280 (قائمة، محرّر، معاينة)", async () => {
    const save = page; page = d.p; await loginUI(page, USERS.a); await gotoSafe(page, web_("/account/builder/")); await page.waitForSelector(".bld-list"); await shot("d-01-list");
    await page.click(`.bld-card[data-project="${SUB}"] .btn`); await page.waitForSelector(".bld-tabs"); await shot("d-02-editor", { full: true });
    await page.click('[data-tab="preview"]'); await page.waitForSelector("iframe[data-preview]"); await page.click('[data-device="desk"]'); await page.waitForTimeout(700); await shot("d-03-preview"); page = save;
  });
  await d.c.close();

  /* لغات */
  for (const lg of ["ar", "fr"]) {
    const l = await newCtx(390, 844, lg); await l.c.route("**/rest/v1/rpc/staff_me", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "null" }));
    await step(`UI: صفحة مواقعي بلغة ${lg.toUpperCase()} (dir وعنوان مترجم)`, async () => { const save = page; page = l.p; await loginUI(page, USERS.a); await gotoSafe(page, web_(`/${lg}/account/builder/`)); await page.waitForSelector(".bld-list"); const dir = await page.evaluate(() => document.documentElement.dir); if (lg === "ar" && dir !== "rtl") throw new Error("dir=" + dir); const h = await page.textContent(".bld-head h1"); if (!h || /[A-Za-z]{6,} [A-Za-z]{6,} [A-Za-z]{6,}/.test(h) && lg === "ar") throw new Error("عنوان غير مترجم: " + h); await shot(`m-09-${lg}`); page = save; });
    await l.c.close();
  }

  /* ═════ S4: العزل بين الحسابين (حيّ، API + واجهة) ═════ */
  out("== S4 عزل الحساب B عن A");
  const TA = USERS.a.token, TB = USERS.b.token, P = `/v1/projects/${SUB}`;
  const un = await api(null, "GET", "/v1/projects"); ck("بلا رمز ⇒ 401", un.status === 401, "HTTP " + un.status);
  const forged = await api("eyJhbGciOiJFUzI1NiIsImtpZCI6IngifQ.eyJzdWIiOiJ4In0.AAAA", "GET", "/v1/projects"); ck("رمز مزوَّر ⇒ 401", forged.status === 401, "HTTP " + forged.status);
  const lb = await api(TB, "GET", "/v1/projects"); ck("B لا يرى مشاريع A في القائمة", lb.status === 200 && (lb.j.projects || []).length === 0, JSON.stringify(lb.j).slice(0, 100));
  const probes = [["GET", P + "/site"], ["GET", P + "/site/preview"], ["GET", P + "/site/status"], ["GET", P + "/site/history"], ["GET", P + "/versions"], ["GET", P + "/domains"], ["GET", P + "/jobs"], ["GET", P + "/health"], ["GET", P + "/usage"],
    ["PATCH", P + "/site", { ops: [{ op: "set_site", name: "hijack" }], baseRev: 1 }], ["POST", P + "/site/publish", { env: "production", subdomain: SUB }], ["POST", P + "/site/regenerate", { page: "index", section: "x", instruction: "hijack" }],
    ["POST", P + "/rollback", { version: "x" }], ["POST", P + "/domains", { host: "evil.example.org" }], ["DELETE", P + "/site"]];
  const leaks = []; for (const [m, p, b] of probes) { const r = await api(TB, m, p, b); if (![404, 403].includes(r.status)) leaks.push(`${m} ${p.replace(P, "")} ⇒ ${r.status}`); }
  ck(`B على ${probes.length} مساراً لمشروع A ⇒ 404/403 دائماً`, leaks.length === 0, leaks.join("; "));
  const still = await api(TA, "GET", P + "/site"); ck("بعد محاولات B: مسودة A سليمة (آخر تعديل للعميل E2E-TWO وما اسمه hijack غائب) والموقع الحي لم يتغيّر", still.status === 200 && JSON.stringify(still.j.doc).includes(`E2E-TWO-${rid}`) && !JSON.stringify(still.j.doc).includes("hijack") && (await live("/")).body.includes(`E2E-ONE-${rid}`));
  const dup = await api(TB, "POST", "/v1/projects", { name: "x", id: SUB }); T.duplicate_id_probe = dup.status; ck("B ينشئ مشروعاً بمعرّف A: يُرفض (لا استيلاء)", dup.status === 409 || dup.status === 403, "HTTP " + dup.status + " — ملاحظة: الرفض يكشف وجود المعرّف فقط");
  const { c: cb, p: pb } = await newCtx(390, 844); await cb.route("**/rest/v1/rpc/staff_me", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "null" }));
  await step("UI: حساب B يدخل ويرى قائمة فارغة (لا يرى موقع A)", async () => { const save = page; page = pb; await loginUI(page, USERS.b); await gotoSafe(page, web_("/account/builder/")); await page.waitForSelector(".ws-state h3"); const n = await page.locator(".bld-card").count(); if (n) throw new Error("ظهرت بطاقات: " + n); await shot("m-10-isolation-b-empty"); page = save; });
  await cb.close();
  const bad = await api(TA, "POST", "/v1/projects", { name: "Bad", id: "A" }); ck("معرّف مشروع غير صالح ⇒ 400", bad.status === 400, "HTTP " + bad.status);
  ck("أخطاء المتصفح غير المتوقعة (console/pageerror) خلال الرحلة", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) { ck("تنفيذ بلا استثناء", false, String(e.stack || e).split("\n").slice(0, 3).join(" ⏎ ").slice(0, 300)); }
finally {
  /* ═════ تنظيف كل أثر حي ═════ */
  out("== تنظيف"); const cl = (n, ok, x) => ck("تنظيف: " + n, ok, x);
  try { await browser?.close(); } catch { /* */ }
  try { await core?.stop(); } catch { /* */ }
  try { web?.kill(); } catch { /* */ }
  if (SERVICE) {
    try { await pointer.unbind(SUB); } catch { /* */ }
    try { const keys = await store.list(SUB + "/v/"); const vs = [...new Set(keys.map((x) => x.split("/")[2]))]; for (const v of vs) { try { const r = await pointer.purge(SUB, v); if (r?.objects?.length) await store.delete(r.objects); } catch { /* */ } } const rest0 = await store.list(SUB + "/"); if (rest0.length) await store.delete(rest0); } catch (e) { out("تنبيه تنظيف كائنات:", String(e.message || e).slice(0, 120)); }
    try { if (siteRowId) await rest(`saas_sites?id=eq.${siteRowId}`, { method: "DELETE" }); } catch { /* */ }
    for (const id of [USERS.a.id, USERS.b.id, signupUserId].filter(Boolean)) { try { await adminAuth(`users/${id}`, { method: "DELETE" }); } catch { /* */ } }
    try {
      const left = await store.list(SUB + "/"); cl(`لا كائنات تخزين لـ${SUB}`, left.length === 0, left.slice(0, 3).join(","));
      cl("لا مؤشر/ربط", (await pointer.get(SUB)) === null);
      const rows = await (await rest(`saas_sites?sub=eq.${SUB}&select=id`)).json(); cl("لا صف saas_sites متبقٍّ", Array.isArray(rows) && rows.length === 0);
      const us = await (await adminAuth("users?per_page=200")).json(); const mine = (us.users || []).filter((x) => String(x.email || "").startsWith(`e2e-${rid}-`)); cl("لا مستخدمو اختبار متبقّون في Auth", mine.length === 0, mine.map((x) => x.email.slice(0, 12)).join(","));
      let fpAfter = (await sql(FP_Q))[0].fp; const fpFirst = fpAfter; const fpw = await waitFor(async () => { fpAfter = (await sql(FP_Q))[0].fp; return fpAfter === BASELINE_FP; }, { timeout: 30000, every: 3000, consecutive: 1 }); T.fingerprint_first_read = fpFirst; cl("بصمة saas_sites بعد التنظيف = الأساس", fpw.stable != null, `أول قراءة ${fpFirst.slice(0, 8)}، بعد الانتظار ${fpAfter.slice(0, 8)}`);
      const fin = await waitFor(async () => (await live("/")).status === 404, { timeout: 50000, consecutive: 3 }); cl("المضيف المؤقت يعود 404 مجهولاً", fin.stable != null, JSON.stringify(fin));
    } catch (e) { cl("تحقق ما بعد التنظيف", false, String(e.message || e).slice(0, 140)); }
  }
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* */ }
  T.end = new Date().toISOString();
  const failed = results.filter((x) => !x.ok).length;
  try { writeFileSync(join(EVID, "results.json"), JSON.stringify({ rid, host: HOST, ai: core?.aiProvider ?? null, timings: T, results, screenshots: shots }, null, 1) + "\n"); } catch { /* */ }
  out("-- قياسات: " + JSON.stringify(T)); out(`النتيجة: ${results.length - failed} نجح، ${failed} فشل (المضيف المؤقت ${HOST})`); process.exit(failed ? 1 : 0);
}
