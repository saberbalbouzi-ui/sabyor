#!/usr/bin/env node
/* اختبار From Description (معالج الإنشاء من وصف النشاط): متصفح حقيقي + Platform Core حقيقي محلياً + مزوّد Architect محاكى وموسوم (بلا Gemini ولا مفتاح).
   يثبت بنية الرحلة والفشل والإعادة وفتح Builder والعزل؛ لا يثبت جودة نموذج حقيقي. التشغيل: NODE_PATH=/opt/node-tools/node_modules node platform/core/e2e/web-describe.cjs [مجلد_لقطات] */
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
  const core = cp.spawn("node", [path.join(__dirname, "web-core.mjs"), String(CORE), BASE, DATA], { cwd: ROOT, env: Object.assign({}, process.env, { SABYOR_E2E_SIM_ARCHITECT: "1", SABYOR_E2E_SIM_FAIL: "2", SABYOR_E2E_SIM_KINDS: "1" }), stdio: ["ignore", "pipe", "pipe"] });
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

    /** يملأ سؤالاً مطلوباً أو اختيارياً حسب نوعه (حقيقي: يكتب ويضغط) */
  async function answerQuestions(p, maxScreens) {
    let screens = 0;
    while (screens < maxScreens && await p.$("[data-fd-questions]")) {
      screens++;
      const qs = await p.$$("[data-fd-questions] [data-q]");
      for (const q of qs) {
        const id = await q.getAttribute("data-q"), inp = await q.$("input[type=text], textarea"), opt = await q.$(".bld-chip");
        if (id === "goal" && opt) { await opt.click(); continue; }
        if (inp && !id.startsWith("fact_")) await inp.fill(id === "region" ? "Oran" : id === "audience" ? "families" : "Item one\nItem two");
      }
      await p.click("[data-fd-questions] button[type=submit]"); await p.waitForTimeout(500);
      await p.waitForFunction(() => document.querySelector("[data-fd-questions], [data-fd-review]"), null, { timeout: 15000 });
      if (screens >= 2) break;
    }
  }
  async function wizard(p, lang, id, name, shots) {
    await p.goto(WS(lang)); await idle(p); await p.click('.web-nav[data-nav="create"]'); await p.waitForSelector(".web-mc");
    ok((await p.$$(".web-mc")).length === 3, lang + ": ثلاث طرق للإنشاء"); await p.click('.web-mc button[data-v="ai"]'); await p.waitForSelector("[data-fd-basics]", { timeout: 15000 });
    ok(await p.$("[data-simulated]") !== null, lang + ": شارة المحاكاة ظاهرة عندما يكون المزوّد محاكى"); ok(!(await overflow(p)), lang + ": الأساسيات بلا فيض"); await shots("fd-1-basics-" + lang);
    await p.fill("#web-name", name); ok((await p.inputValue("#web-addr")) === id, lang + ": العنوان يُشتقّ من الاسم", await p.inputValue("#web-addr"));
    await p.click('[data-field="restaurants"]'); ok((await p.getAttribute('[data-field="restaurants"]', "aria-pressed")) === "true", lang + ": اختيار المجال");
    await p.click("[data-fd-basics] button[type=submit]"); await p.waitForSelector("[data-fd-describe]", { timeout: 15000 });
    await shots("fd-2-describe-" + lang); ok(!(await overflow(p)), lang + ": الوصف بلا فيض");
    /* مساعد الكتابة: مسودة من إجابات العميل فقط */
    await p.click(".fd-helper > summary"); await p.fill("#fd-h-of", "Couscous\nChorba"); await p.fill("#fd-h-rg", "Oran"); await p.click("[data-fd-assist]"); await p.waitForFunction(() => document.querySelector("[data-fd-summary]").value.length > 10, null, { timeout: 10000 });
    const drafted = await p.inputValue("[data-fd-summary]"); ok(drafted.includes("Couscous") && drafted.includes("Oran") && drafted.includes(name), lang + ": المسودة من إجابات العميل فقط", drafted);
    await p.fill("[data-fd-summary]", drafted + (lang === "ar" ? " اتصل بنا على 0555123456 لحجز طاولة." : " Call 0555123456 to book a table."));
    await p.click("[data-fd-describe] button[type=submit]"); await p.waitForSelector(".fd-sug:not([hidden]) .fd-sg", { timeout: 15000 }); await shots("fd-3-suggestions-" + lang);
    const kinds = await p.$$eval(".fd-sg .fd-sgk", (a) => a.length); ok(kinds >= 1, lang + ": اقتراحات مستخرجة من الوصف (تُضاف بموافقة العميل)", String(kinds));
    ok(await p.$(".fd-sug .bld-flash.warn") !== null, lang + ": تحذير الهاتف داخل النص");
    await p.click("[data-fd-describe] button[type=submit]"); await p.waitForSelector("[data-fd-questions]", { timeout: 15000 }); await shots("fd-4-questions-" + lang); ok(!(await overflow(p)), lang + ": الأسئلة بلا فيض");
    ok(await p.$("[data-fd-questions] [data-q]") !== null && await p.$(".fd-prog") !== null, lang + ": أسئلة تدريجية مع شريط تقدّم");
    await answerQuestions(p, 3);
    if (!(await p.$("[data-fd-review]"))) { const rn = await p.$$("[data-fd-questions] .fd-row .btn"); if (rn.length > 1) await rn[1].click(); }
    await p.waitForSelector("[data-fd-review]", { timeout: 20000 }); await shots("fd-5-review-" + lang); ok(!(await overflow(p)), lang + ": المراجعة بلا فيض");
    const brief = await p.textContent("[data-fd-review] .fd-brief"); ok(brief.includes(name), lang + ": ملخص المراجعة يذكر الاسم"); { const dc = await p.$("[data-fd-design]"); ok(!!dc, lang + ": بطاقة الاتجاه البصري المتوقع ظاهرة"); if (dc) { const dv = await p.evaluate(() => { const c = document.querySelector("[data-fd-design]"); return { dir: c.getAttribute("data-fd-design"), title: (c.querySelector(".fd-dir") || {}).textContent || "", sw: c.querySelectorAll(".fd-sw i").length, secs: document.querySelectorAll("[data-fd-review] ~ * .fd-secs, .fd-pages .fd-secs").length }; }); ok(dv.title.length > 2 && dv.sw === 5, lang + ": اسم الاتجاه ولوحة 5 ألوان", JSON.stringify(dv)); ok(dv.secs >= 1, lang + ": أقسام كل صفحة مقترحة ظاهرة", String(dv.secs)); } } ok(!/<customer_data>|<strategy>|response_schema/.test(await p.content()), lang + ": لا بنية برومبت في DOM"); ok(!/#\s*Project brief|\(core\)/.test(await p.textContent("[data-fd-review]")) && !/:\s*:/.test(brief), lang + ": الملخص منسّق بلا Markdown خام ولا علامات ترقيم زائدة", brief.slice(0, 120));
    return p;
  }
  try {
    const A1 = await newPage("owner@test.local"); const p = A1.page, sh = (n) => shot(p, n);
    /* ───── هاتف (إنجليزي): الرحلة كاملة + فشل أول + إعادة محاولة ───── */
    await wizard(p, "en", "dar-nour", "Dar Nour", sh);
    const pagesBefore = await p.$$eval("[data-page]", (a) => a.map((x) => x.value)); ok(pagesBefore.includes("index"), "المراجعة: الصفحة الرئيسية ضمن الصفحات", pagesBefore.join(","));
    const drop = pagesBefore.find((x) => x !== "index" && x !== "contact");
    if (drop) { await p.uncheck('[data-page="' + drop + '"]'); await p.waitForSelector("[data-fd-review]"); await p.waitForFunction((d) => !document.querySelector('[data-page="' + d + '"]'), drop, { timeout: 10000 }); ok(true, "المراجعة: إلغاء صفحة مقترحة يعيد بناء الملخص (" + drop + ")"); }
    await p.click("[data-fd-generate]"); ok(await p.$eval(".bld-flash", (e) => !e.hidden), "التوليد بلا تأكيد يُرفض برسالة"); await p.check("[data-fd-ok]");
    await p.click("[data-fd-generate]"); await p.waitForSelector("[data-fd-failed]", { timeout: 30000 }); await sh("fd-6-failed-en");
    ok((await p.getAttribute("[data-fd-failed]", "data-fd-failed")) === "architect_failed", "الفشل: رمز architect_failed");
    ok(!/boom|not json|system|<customer_data>/i.test(await p.textContent("[data-fd-failed]")), "الفشل: لا تفاصيل داخلية في الرسالة");
    const st404 = await fetch(CORE_URL + "/v1/projects/dar-nour/site", { headers: { Authorization: "Bearer " + A1.tok } }); ok(st404.status === 404, "الفشل: لا مسودة ولا موقع محفوظ", String(st404.status));
    await p.click("[data-fd-failed] .btn.primary"); await p.waitForURL(/account\/editor\/\?id=dar-nour/, { timeout: 40000 }); ok(true, "إعادة المحاولة تنجح وتفتح SABYOR Builder على الموقع نفسه");
    await p.waitForSelector("#pb-app", { timeout: 25000 }).catch(() => {}); await p.waitForTimeout(1200); await sh("fd-7-builder-en");
    ok(await p.$("#pb-app") !== null || await p.$("#pb-editor-root") !== null, "Builder: يفتح المحرّر الحقيقي");
    /* 8A: الأقسام الجديدة (بطاقات/خطوات/معرض/حجز) تُعرَض في Builder الحقيقي كعناصره الأصلية ولا تُسقَط */
    { const probe = async () => { const all = [p, ...p.frames()]; let r = { gal: 0, icon: 0, btn: 0, txt: "" }; for (const f of all) { try { const x = await f.evaluate(() => ({ gal: document.querySelectorAll(".pb-gal, .pb-ph").length, icon: document.querySelectorAll(".pb-ib, .pb-iconbox, [data-type=iconbox]").length, txt: document.body.innerText })); r = { gal: Math.max(r.gal, x.gal), icon: Math.max(r.icon, x.icon), txt: r.txt.length > x.txt.length ? r.txt : x.txt }; } catch (e) { /* إطار غير متاح */ } } return r; };
      await p.waitForTimeout(1500); const r = await probe();
      ok(/Couscous/.test(r.txt) && /How to order/.test(r.txt) && /Reserve a table/.test(r.txt), "8A Builder: نصوص البطاقات والخطوات والحجز ظاهرة في المحرّر", r.txt.slice(0, 120));
      ok(r.gal >= 1, "8A Builder: عنصر المعرض ظاهر (صور أو خانة رفع قابلة للتحرير)", JSON.stringify({ gal: r.gal })); await sh("fd-7b-builder-8a-en"); }
    const site = await coreGet(A1.tok, "/v1/projects/dar-nour/site"); ok(site.source === "architect" && site.architect && site.architect.simulated === true && site.architect.needsReview === true, "المستند: مصدر architect موسوم محاكاة ويحتاج مراجعة");
    ok(site.doc.site.name === "Dar Nour" && site.doc.site.lang === "en" && site.doc.pages.length >= 2, "المستند: الاسم واللغة من العميل وأكثر من صفحة");
    /* تعديل وحفظ مسودة ثم إعادة الفتح */
    const op = await fetch(CORE_URL + "/v1/projects/dar-nour/site", { method: "PATCH", headers: { Authorization: "Bearer " + A1.tok, "Content-Type": "application/json" }, body: JSON.stringify({ baseRev: site.rev, ops: [{ op: "set_meta", page: "index", title: "Edited after generation" }] }) }); ok(op.status === 200, "المحرّر: تعديل مسودة بعد التوليد يُحفظ", String(op.status));
    const again = await coreGet(A1.tok, "/v1/projects/dar-nour/site"); ok(again.doc.pages[0].title === "Edited after generation" && again.rev > site.rev, "المحرّر: التعديل محفوظ بنسخة جديدة");
    await p.goto(DASH("en", "dar-nour", "overview")); await idle(p); await p.waitForSelector("[data-draft-review]"); await sh("fd-8-dash-en"); ok(await p.$("[data-draft-review] [data-simulated]") !== null, "لوحة الموقع: لافتة مراجعة المسودة + شارة المحاكاة");
    ok(!(await overflow(p)), "لوحة الموقع هاتف: بلا فيض"); ok(A1.errs.length === 0, "وحدة التحكم (هاتف/EN): بلا أخطاء", A1.errs.join(" | ").slice(0, 300));
    /* ───── سطح مكتب (عربي RTL): الرحلة كاملة حتى Builder ───── */
    const D = await newPage("second@test.local", DESK), d = D.page, shd = (n) => shot(d, n);
    await wizard(d, "ar", "dar-alasala", "Dar Alasala", shd);
    ok((await d.$eval("html", (h) => h.dir)) === "rtl", "العربية: اتجاه RTL في المعالج");
    await d.check("[data-fd-ok]"); await d.click("[data-fd-generate]"); await d.waitForURL(/account\/editor\/\?id=dar-alasala/, { timeout: 40000 }); ok(true, "العربية/سطح المكتب: التوليد ثم فتح Builder مباشرة");
    await d.waitForTimeout(1500); await shd("fd-7-builder-ar");
    const s2 = await coreGet(D.tok, "/v1/projects/dar-alasala/site"); ok(s2.doc.site.lang === "ar" && s2.architect.needsReview, "العربية: المستند عربي ويحتاج مراجعة");
    ok(D.errs.length === 0, "وحدة التحكم (سطح المكتب/AR): بلا أخطاء", D.errs.join(" | ").slice(0, 300));
    /* عزل: حساب آخر لا يرى مشروع الأول */
    const x = await fetch(CORE_URL + "/v1/projects/dar-nour/site", { headers: { Authorization: "Bearer " + D.tok } }); ok(x.status === 404, "العزل: حساب آخر لا يصل إلى موقع الأول");
  } catch (e) { fail++; failures.push("استثناء: " + (e && e.stack || e)); console.log("  ✗ استثناء: " + (e && e.stack || e)); }
  finally { await br.close(); try { core.kill("SIGTERM"); } catch (e) { /* */ } try { srv.close && srv.close(); } catch (e) { /* */ } }
  console.log("\nFrom Description (متصفح حقيقي): " + pass + "/" + (pass + fail) + " نجحت" + (fail ? " — فشل " + fail : ""));
  process.exit(fail ? 1 : 0);
})();
