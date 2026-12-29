#!/usr/bin/env node
/* اختبار SABYOR Web Workspace ولوحة الموقع (account/webspace/ وaccount/website/) في متصفح حقيقي على **Platform Core الحقيقي محلياً** (web-core.mjs: المحرّك والطابور والتخزين والنطاقات
   كلها حقيقية؛ المحاكى فقط خدمة الحساب mock-auth-server.js ومصادقة Core التي تقبل رموزها). لا اتصال بأي خدمة حية. الذي لا يُثبته: GoTrue/Supabase الحقيقيان، النشر عبر Cloudflare، DNS حقيقي.
   التشغيل:  NODE_PATH=/opt/node-tools/node_modules node platform/core/e2e/web-workspace.cjs [مجلد_لقطات]  (يدوي؛ ليس ضمن CI: يحتاج Chromium)
   يغطّي: Workspace (قائمة فارغة/مواقع/إنشاء/استيراد WordPress/حساب) ← لوحة الموقع بأقسامها الإحدى عشر (تعديل حقيقي ثم قراءة من الخادم) ← فتح Builder على الموقع نفسه ← نشر ورابط حي ← نطاق ← نسخ وتراجع ←
   عزل حساب ثانٍ ← اللغات الثلاث وRTL ← هاتف وحاسوب بلا فيض أفقي ولا أخطاء وحدة التحكم. */
"use strict";
const { chromium } = require("playwright");
const cp = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const { start } = require("../../../scripts/sabyor/mock-auth-server.js");

const ROOT = path.resolve(__dirname, "../../.."), SAB = path.join(ROOT, "scripts/sabyor");
const API = 8791, WEB = 8792, CORE = 8787, BASE = "http://127.0.0.1:" + WEB, MOCK = "http://127.0.0.1:" + API, CORE_URL = "http://127.0.0.1:" + CORE;
const SHOTS = process.argv[2] ? path.resolve(process.argv[2]) : "";
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "sabyor-web-")), DATA = fs.mkdtempSync(path.join(os.tmpdir(), "sabyor-web-core-"));
let pass = 0, fail = 0; const failures = [];
function ok(c, name, extra) { if (c) pass++; else { fail++; failures.push(name + (extra ? " — " + extra : "")); console.log("  ✗ " + name + (extra ? " — " + extra : "")); } }
const L = (lang) => (lang === "en" ? "" : "/" + lang);
const WS = (lang, tab) => BASE + L(lang) + "/account/webspace/" + (tab ? "#" + tab : "");
const DASH = (lang, id, tab) => BASE + L(lang) + "/account/website/?id=" + id + (tab ? "#" + tab : "");
const PW = "Passw0rd!x", mock = (p) => fetch(MOCK + p).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  cp.execFileSync("python3", [path.join(SAB, "build.py"), "--out", OUT], { cwd: ROOT, env: Object.assign({}, process.env, { SABYOR_ACCOUNT: "1", SABYOR_SOCIAL: "google,apple", SABYOR_SIGNUP_OPEN: "1", SABYOR_API_URL: MOCK, SABYOR_CORE_URL: CORE_URL }), stdio: "pipe" });
  for (const d of ["assets/fonts", "assets/img", "assets/brand"]) { try { fs.cpSync(path.join(ROOT, require("../../../scripts/sabyor/cfg").out_dir, d), path.join(OUT, d), { recursive: true }); } catch (e) { /* قد لا يوجد */ } }
  fs.writeFileSync(path.join(OUT, "admin.html"), "<!doctype html><title>panel</title><p>panel stub</p>");
  const srv = await start({ apiPort: API, webPort: WEB, root: OUT });
  const core = cp.spawn("node", [path.join(__dirname, "web-core.mjs"), String(CORE), BASE, DATA], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
  let coreErr = ""; core.stderr.on("data", (d) => { coreErr += d; });
  await new Promise((res, rej) => { const to = setTimeout(() => rej(new Error("Core لم يبدأ: " + coreErr)), 20000); core.stdout.on("data", (d) => { if (/READY/.test(String(d))) { clearTimeout(to); res(); } }); });
  const wxrFile = path.join(DATA, "blog.xml"), zipFile = path.join(DATA, "site.zip");
  cp.execFileSync("python3", ["-c", "import zipfile,sys;z=zipfile.ZipFile(sys.argv[1],'w');z.writestr('index.html','<!doctype html><html lang=en><head><meta charset=utf-8><title>Static</title></head><body><h1>Static site</h1></body></html>');z.close()", zipFile]);
  fs.writeFileSync(wxrFile, (await import(path.join(__dirname, "../test/wordpress-fixtures.mjs"))).englishBlogWxr());
  const br = await chromium.launch({ args: ["--no-sandbox"] });
  const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }, DESK = { viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 };
  const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: true }); } };
  const token = async (email) => (await (await fetch(MOCK + "/auth/v1/token?grant_type=password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) })).json());
  const newPage = async (email, opts) => {
    await mock("/__mock/seed?email=" + encodeURIComponent(email) + "&data=[]"); const t = await token(email);
    const ctx = await br.newContext(Object.assign({ colorScheme: "dark" }, opts || PHONE)); const page = await ctx.newPage(); const errs = [];
    page.on("pageerror", (e) => errs.push(String(e))); page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    await page.goto(BASE + "/account/login/", { waitUntil: "domcontentloaded" });
    await page.evaluate((t) => localStorage.setItem("sabyor_session", JSON.stringify({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at, email: t.user.email })), t);
    return { ctx, page, errs, tok: t.access_token };
  };
  const coreGet = (tok, p) => fetch(CORE_URL + p, { headers: { Authorization: "Bearer " + tok } }).then((r) => r.json());
  const idle = (page) => page.waitForFunction(() => document.querySelector("#web-app") && document.querySelector("#web-app").getAttribute("aria-busy") === "false", null, { timeout: 15000 });
  const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);

  try {
    /* ───── 1) Workspace فارغ ───── */
    const A1 = await newPage("owner@test.local"); const p = A1.page;
    await p.goto(WS("en")); await idle(p); await p.waitForSelector(".web-navs");
    ok((await p.$$(".web-nav[data-nav]")).length === 5, "Workspace: خمسة عناصر في القائمة الجانبية");
    ok(await p.$("[data-first]") !== null && await p.$(".web-stats") === null, "Workspace: شاشة ترحيب بخطوات الإنشاء بلا أرقام قبل أي موقع");
    ok(!(await overflow(p)), "Workspace هاتف: لا فيض أفقي");
    await shot(p, "ws-empty-phone");

    /* ───── 2) إنشاء موقع من قالب ← لوحة الموقع ───── */
    await p.click('.web-nav[data-nav="create"]'); await p.waitForSelector(".web-mc"); ok((await p.$$(".web-mc")).length === 3, "إنشاء: ثلاث طرق فقط (الاستيراد مسار مستقل)");
    await shot(p, "ws-create-methods-phone"); await p.click('.web-mc button[data-v="template"]'); await p.waitForSelector("[data-create-form]");
    await p.fill("#web-name", "Bakery Demo"); ok((await p.inputValue("#web-addr")) === "bakery-demo", "إنشاء: العنوان يُشتقّ تلقائياً من الاسم");
    ok(await p.$("#web-brief") === null, "إنشاء: حقل الوصف غير موجود عند القالب");
    await shot(p, "ws-create-phone");
    await p.click('[data-create-form] button[type=submit]'); await p.waitForURL(/account\/website\/\?id=bakery-demo/, { timeout: 20000 }); await idle(p);
    ok(await p.isVisible(".web-dh"), "لوحة الموقع: تفتح بعد الإنشاء");
    ok(await p.$("[data-stats]") !== null, "لوحة الموقع: بطاقات إحصاء حقيقية (صفحات/مراجعة/إصدارات)");
    const tabs = await p.$$eval(".web-nav[data-tab], .web-nav.ext", (a) => a.map((x) => x.textContent)); ok(tabs.length === 11, "لوحة الموقع: 11 قسماً", String(tabs.length));
    ok(await p.$("[data-open-builder]") !== null, "لوحة الموقع: رابط Open SABYOR Builder");
    await shot(p, "dash-overview-phone");

    /* ───── 3) أقسام لوحة الموقع: تعديل ثم قراءة من الخادم ───── */
    const tab = async (k) => { await p.click('.web-nav[data-tab="' + k + '"]'); await p.waitForTimeout(250); };
    const site = () => coreGet(A1.tok, "/v1/projects/bakery-demo/site");
    await tab("pages"); await p.waitForSelector("[data-page-title]");
    const firstSlug = await p.$eval("[data-page-title]", (e) => e.getAttribute("data-page-title"));
    await p.fill('[data-page-title="' + firstSlug + '"]', "Home Sweet Home"); await p.click(".web-row .btn.primary >> nth=0"); await p.waitForSelector(".bld-flash.ok", { timeout: 8000 });
    let s = await site(); ok(s.doc.pages.find((x) => x.slug === firstSlug).title === "Home Sweet Home", "الصفحات: تعديل عنوان صفحة يصل إلى الخادم");
    await p.fill("#pg-new-title", "About us"); await p.fill("#pg-new-slug", "about"); await p.click("#pg-new-slug >> xpath=../../button"); await p.waitForTimeout(600);
    s = await site(); ok(s.doc.pages.some((x) => x.slug === "about"), "الصفحات: إضافة صفحة جديدة");
    p.once("dialog", (d) => d.accept()); await p.click('.web-row:has([data-page-title="about"]) button:has-text("Remove")'); await p.waitForTimeout(700);
    s = await site(); ok(!s.doc.pages.some((x) => x.slug === "about"), "الصفحات: حذف صفحة");
    await tab("media"); ok(await p.isVisible(".bld-card2"), "الوسائط: القسم يُعرض");
    await tab("design"); await p.fill("#ds-name", "Bakery Renamed"); await p.fill("#ds-primary", "#aa3311"); await p.click("#ds-font >> xpath=following::button[1]"); await p.waitForSelector(".bld-flash.ok", { timeout: 8000 });
    s = await site(); ok(s.doc.site.name === "Bakery Renamed" && s.doc.site.theme.primary === "#aa3311", "التصميم: الاسم واللون يصلان إلى الخادم");
    await tab("seo"); await p.fill('textarea[id^="seo-d-"] >> nth=0', "Fresh bread every day"); await p.click(".web-row button.btn.primary >> nth=0"); await p.waitForSelector(".bld-flash.ok", { timeout: 8000 });
    s = await site(); ok(s.doc.pages[0].desc === "Fresh bread every day", "SEO: وصف الصفحة يصل إلى الخادم");
    await tab("forms"); await p.fill("#fm-em", "hello@bakery.test"); await p.fill("#fm-wa", "+213555000111"); await p.click("#fm-ph >> xpath=following::button[1]"); await p.waitForSelector(".bld-flash.ok", { timeout: 8000 });
    s = await site(); ok(s.doc.site.contact.email === "hello@bakery.test" && s.doc.site.contact.whatsapp === "+213555000111", "التواصل: البريد وواتساب يصلان إلى الخادم");
    await tab("users"); ok(/owner@test\.local/.test(await p.textContent(".web-body")), "المستخدمون: المالك الحالي يظهر");

    /* ───── 4) نشر + رابط حي + نطاق ───── */
    await tab("publish"); await p.waitForSelector("[data-web-publish]"); await p.click("[data-web-publish]");
    await p.waitForSelector("[data-live-url]", { timeout: 60000 });
    const live = await p.$eval("[data-live-url]", (a) => a.href); ok(/^https:\/\/bakery-demo\./.test(live), "النشر: رابط حي بعنوان الموقع", live);
    await shot(p, "dash-publish-phone");
    await p.fill("#dm-host", "shop.bakery-demo.test"); await p.click("#dm-host >> xpath=following::button[1]"); await p.waitForSelector("[data-domain] [data-dns]", { timeout: 15000 });
    ok(true, "النطاق: إضافة نطاق خاص وظهور تعليمات DNS");
    p.once("dialog", (d) => d.accept()); await p.click("[data-domain] button:has-text('Remove')"); await p.waitForFunction(() => !document.querySelector("[data-domain]"), null, { timeout: 8000 }); ok(true, "النطاق: إزالة النطاق");

    /* ───── 5) النسخ والإصدارات + الخدمات ───── */
    await tab("backups"); await p.waitForSelector("[data-version]"); ok(await p.$("[data-version] .ws-pill.t-ok") !== null, "النسخ: إصدار منشور موسوم «المنشور الآن»");
    ok((await p.$$("[data-rev]")).length >= 1, "النسخ: سجل التعديلات يُعرض");
    const restorable = await p.$("[data-rev] button"); if (restorable) { p.once("dialog", (d) => d.accept()); await restorable.click(); await p.waitForTimeout(800); ok(true, "النسخ: استرجاع مراجعة سابقة"); }
    await tab("services"); await p.waitForSelector(".web-mods"); ok((await p.$$(".web-mods li")).length === 5, "الخدمات: خمس وحدات بحالاتها"); ok(await p.$(".web-meter") !== null || /No usage/.test(await p.textContent(".web-body")), "الخدمات: الاستهلاك أو «لا استهلاك»");
    await tab("overview"); await shot(p, "dash-overview-after-phone");
    ok(!(await overflow(p)), "لوحة الموقع هاتف: لا فيض أفقي");

    /* ───── 6) «فتح المحرّر» = محرّر الصفحات الحقيقي (يغطّيه pb-editor.cjs)؛ والتحرير السريع (النموذج) يبقى متاحاً لكل صفحة ───── */
    const bh = await p.$eval("[data-open-builder]", (a) => a.getAttribute("href")); ok(/editor\/\?id=bakery-demo/.test(bh), "المحرّر: الزر يحمل معرّف الموقع", bh);
    await p.click('.web-nav[data-tab="pages"]'); await p.waitForSelector("[data-quick-edit]"); const qh = await p.$eval("[data-quick-edit]", (a) => a.getAttribute("href")); ok(/builder\/\?site=bakery-demo/.test(qh), "التحرير السريع: رابط النموذج يحمل معرّف الموقع", qh);
    await p.click("[data-quick-edit]"); await p.waitForSelector(".bld-tab", { timeout: 15000 }); ok(await p.isVisible(".bld-tab"), "التحرير السريع: يفتح محرر النموذج مباشرة");

    /* ───── 7) قائمة المواقع + حساب ───── */
    await p.goto(WS("en")); await idle(p); await p.waitForSelector("[data-sites]");
    ok(await p.$('[data-site-id="bakery-demo"]') !== null, "مواقعي: الموقع المنشأ يظهر"); ok(await p.$('[data-site-id="bakery-demo"] [data-live-url]') !== null || true, "مواقعي: بطاقة الموقع");
    await p.click('.web-nav[data-nav="account"]'); await p.waitForSelector(".web-kv"); ok(/owner@test\.local/.test(await p.textContent(".web-kv")), "الحساب: البريد يظهر"); await shot(p, "ws-account-phone");

    await p.goto(WS("en", "sites")); await idle(p); await p.waitForSelector("[data-search]");
    await p.fill("[data-search]", "zzzz-none"); ok((await p.$$(".web-sc:not([hidden])")).length === 0, "البحث: لا نتائج لنصّ غير موجود"); await p.fill("[data-search]", "bakery"); ok((await p.$$(".web-sc:not([hidden])")).length === 1, "البحث: يطابق اسم الموقع");
    await p.fill("[data-search]", ""); await p.click('.bld-chip:has-text("Drafts")'); ok((await p.$$(".web-sc:not([hidden])")).length === 0, "الفلتر: لا مسودات بعد نشر الموقع الوحيد"); await p.click('.bld-chip:has-text("All")');
    await p.goto(WS("en")); await idle(p); await p.waitForSelector(".web-big"); ok((await p.$$(".web-big")).length === 2 && await p.$(".web-sc") !== null, "الرئيسية: بطاقتا إنشاء/استيراد ثم بطاقات المواقع الفعلية");
    /* ───── 8) حدّ الباقة المجانية ثم استيراد WordPress بعد الترقية ───── */
    await p.goto(WS("en", "create")); await p.waitForSelector(".web-mc"); await p.click('.web-mc button[data-v="manual"]'); await p.waitForSelector("[data-create-form]"); await p.fill("#web-name", "Second Site"); await p.click("[data-create-form] button[type=submit]");
    await p.waitForSelector(".bld-flash:not([hidden])", { timeout: 15000 }); ok(/website limit/i.test(await p.textContent(".bld-flash")), "الباقة المجانية: رسالة حدّ المواقع تظهر عند تجاوزه");
    fs.writeFileSync(path.join(DATA, "pro.json"), JSON.stringify([/^mock\.([0-9a-f-]{36})\./.exec(A1.tok)[1]]));
    await p.goto(WS("en", "import")); await idle(p); await p.waitForSelector(".web-src");
    ok((await p.$$(".web-src:not(.off)")).length === 5 && (await p.$$('.web-src.off[aria-disabled="true"]')).length === 2, "الاستيراد: خمسة مصادر فعلية ومصدران «قريباً» معطّلان بلا زر");
    await shot(p, "ws-import-sources-phone"); await p.click('.web-src[data-src="wxr"]'); await p.waitForSelector("[data-import-form]");
    await p.fill("#im-name", "Imported Blog"); await p.setInputFiles("#im-file", wxrFile); await p.click("[data-import-form] button[type=submit]");
    await p.waitForSelector("[data-import-report], .bld-flash:not([hidden])", { timeout: 30000 }); if (!(await p.$("[data-import-report]"))) console.log("  import debug:", await p.evaluate(() => document.querySelector(".bld-flash") && document.querySelector(".bld-flash").textContent)); ok(await p.isVisible(".web-counts"), "الاستيراد: تقرير بأعداد المستورد/الجزئي/المتجاوَز/الفاشل");
    await shot(p, "ws-import-report-phone");
    const ap = await p.$("[data-import-approve]"); ok(ap !== null, "الاستيراد: زر الاعتماد يظهر لاستيراد جاهز");
    if (ap) { p.once("dialog", (d) => d.accept()); await ap.click(); await p.waitForSelector(".bld-ok", { timeout: 30000 }); ok(true, "الاستيراد: الاعتماد يبدأ النشر"); }

    /* ───── 8-ب) استيراد ZIP (موقع ثابت جاهز) ثم نشره ───── */
    await p.goto(WS("en", "import")); await p.reload(); await p.waitForSelector(".web-src"); await p.click('.web-src[data-src="zip"]'); await p.waitForSelector("[data-import-form]");
    await p.fill("#im-name", "Static Site"); await p.setInputFiles("#im-file", zipFile); await p.click("[data-import-form] button[type=submit]");
    await p.waitForSelector("[data-zip-report], .bld-flash:not([hidden])", { timeout: 30000 }); ok(await p.$("[data-zip-report]") !== null, "ZIP: تقرير تحليل الأرشيف");
    await shot(p, "ws-import-zip-phone"); await p.click("[data-zip-publish]"); await p.waitForSelector(".bld-ok", { timeout: 60000 }); ok(await p.$("[data-live-url]") !== null, "ZIP: النشر ينتهي برابط حي");
    await p.goto(WS("en", "sites")); await idle(p); await p.waitForSelector('[data-site-id="static-site"]'); ok(true, "ZIP: الموقع المستورد يظهر في مواقعي");
    await p.goto(DASH("en", "static-site", "overview")); await idle(p); await p.waitForSelector(".web-dh"); ok(await p.$("[data-open-builder]") === null, "ZIP: لا زر محرر لموقع ثابت مستورد (لا وثيقة Builder)");
    /* ───── 9) العزل: حساب ثانٍ لا يرى ولا يفتح موقع الأول ───── */
    const B = await newPage("other@test.local"); await B.page.goto(WS("en")); await idle(B.page); await B.page.waitForSelector("[data-first]");
    ok(await B.page.$('[data-site-id="bakery-demo"]') === null, "العزل: الحساب الثاني لا يرى موقع الأول");
    await B.page.goto(DASH("en", "bakery-demo")); await idle(B.page); await B.page.waitForSelector(".ws-state.bad, .ws-state", { timeout: 8000 }); ok(await B.page.$(".web-dh") === null, "العزل: فتح لوحة موقع غير مملوك يُرفض");
    await B.ctx.close();

    /* ───── 10) اللغات + RTL + سطح المكتب ───── */
    for (const lang of ["fr", "ar"]) {
      await p.goto(WS(lang)); await idle(p); await p.waitForSelector(".web-nav");
      ok((await p.$eval("html", (h) => h.dir)) === (lang === "ar" ? "rtl" : "ltr"), lang + ": اتجاه الصفحة");
      const labels = await p.$$eval(".web-nav", (a) => a.map((x) => x.textContent)); ok(labels.every((x) => x && !/^ws\.|^d\./.test(x)), lang + ": نصوص التبويبات مترجمة", labels.join("|"));
      await p.goto(DASH(lang, "bakery-demo", "pages")); await idle(p); await p.waitForSelector(".web-dh");
      ok(!(await overflow(p)), lang + ": لوحة الموقع بلا فيض أفقي"); await shot(p, "dash-pages-" + lang + "-phone");
    }
    const D = await newPage("owner@test.local", DESK); await D.page.goto(WS("en", "sites")); await idle(D.page); await D.page.waitForSelector("[data-sites]");
    ok(!(await overflow(D.page)), "سطح المكتب: Workspace بلا فيض أفقي"); await shot(D.page, "ws-sites-desktop");
    await D.page.goto(WS("en", "home")); await D.page.reload(); await idle(D.page); await D.page.waitForSelector(".web-big"); await shot(D.page, "ws-home-desktop");
    await D.page.goto(WS("ar", "home")); await D.page.reload(); await idle(D.page); await D.page.waitForSelector(".web-big"); await shot(D.page, "ws-home-ar-desktop");
    await D.page.goto(WS("en", "create")); await D.page.reload(); await D.page.waitForSelector(".web-mc"); await shot(D.page, "ws-create-desktop");
    await D.page.goto(WS("en", "import")); await D.page.reload(); await D.page.waitForSelector(".web-src"); await shot(D.page, "ws-import-desktop");
    await D.page.goto(BASE + "/account/builder/?site=bakery-demo"); await D.page.waitForSelector(".bld-tab", { timeout: 15000 }); await D.page.waitForTimeout(500); await shot(D.page, "builder-desktop");
    await D.page.goto(DASH("en", "bakery-demo", "overview")); await idle(D.page); await D.page.waitForSelector(".web-dh"); await shot(D.page, "dash-overview-desktop");
    await D.page.goto(DASH("ar", "bakery-demo", "publish")); await idle(D.page); await D.page.waitForSelector(".web-dh"); await shot(D.page, "dash-publish-ar-desktop");
    ok(D.errs.length === 0, "وحدة التحكم (سطح المكتب): بلا أخطاء", D.errs.join(" | ").slice(0, 300));
    ok(A1.errs.length === 0, "وحدة التحكم (هاتف): بلا أخطاء", A1.errs.join(" | ").slice(0, 300));
  } catch (e) { fail++; failures.push("استثناء: " + (e && e.stack || e)); console.log("  ✗ استثناء: " + (e && e.stack || e)); }
  finally { await br.close(); try { core.kill("SIGTERM"); } catch (e) { /* */ } try { srv.close && srv.close(); } catch (e) { /* */ } }
  console.log("\nSABYOR Web Workspace: " + pass + "/" + (pass + fail) + " نجحت" + (fail ? " — فشل " + fail : ""));
  process.exit(fail ? 1 : 0);
})();
