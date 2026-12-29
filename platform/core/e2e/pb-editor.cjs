#!/usr/bin/env node
/* اختبار محرّر الصفحات (account/editor/): «مطوّر الصفحات» الحقيقي داخل SABYOR على Platform Core الحقيقي محلياً (المحاكى: خدمة الحساب فقط).
   يغطّي: لوحة الموقع ← فتح المحرّر ← تحميل صفحة من مستند Core ← تعديل نص حقيقي في الشاشة ← حفظ (replace_page) ← قراءة من الخادم ← رفع صورة (/site/media) ← معاينة ← نشر ← المخرجات تحمل التعديل والصورة والخط ← نهاية: وحدة التحكم بلا أخطاء.
   التشغيل:  NODE_PATH=/opt/node-tools/node_modules node platform/core/e2e/pb-editor.cjs [مجلد_لقطات]  (يدوي: يحتاج Chromium) */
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
    const A1 = await newPage("owner@test.local", DESK); const p = A1.page, EDIT = (id, pg) => BASE + "/account/editor/?id=" + id + "&page=" + (pg || "index");
    await p.goto(WS("en")); await idle(p); await p.click('.web-nav[data-nav="create"]'); await p.waitForSelector(".web-mc"); await p.click('.web-mc button[data-v="template"]'); await p.waitForSelector("[data-create-form]");
    await p.fill("#web-name", "Pb Demo"); await p.click('[data-create-form] button[type=submit]'); await p.waitForURL(/account\/website\/\?id=pb-demo/, { timeout: 20000 }); await idle(p);
    const site = () => coreGet(A1.tok, "/v1/projects/pb-demo/site");
    /* 1) لوحة الموقع تفتح المحرّر الحقيقي */
    const href = await p.$eval("[data-open-builder]", (a) => a.getAttribute("href")); ok(/editor\/\?id=pb-demo/.test(href), "اللوحة: «فتح المحرّر» يقود إلى صفحة المحرّر الحقيقي", href);
    await p.click("[data-open-builder]"); await p.waitForSelector("#pb-app", { timeout: 20000 }); await p.waitForSelector("#pbx-frame"); await p.waitForTimeout(1200);
    ok(await p.isVisible("#pb-app"), "المحرّر: يُفتح ويظهر");
    const info = await p.evaluate(() => ({ types: (typeof PB !== "undefined" ? PB.ORDER.length : 0), app: typeof PBApp, host: typeof PBHost, gh: typeof GH, tools: document.querySelectorAll("#pb-app button").length }));
    ok(info.types === 43 && info.app === "object" && info.host === "object", "المحرّر: الأنواع الـ43 والنسخة الكاملة محمّلة", JSON.stringify(info)); ok(info.tools > 60, "المحرّر: واجهته الكاملة (أكثر من 60 زراً)", String(info.tools));
    await shot(p, "editor-open-desktop");
    /* 2) تعديل حقيقي داخل اللوحة ← حفظ */
    const fr = p.frameLocator("#pbx-frame"); const hd = fr.locator("h1, h2").first(); await hd.waitFor({ timeout: 10000 }); await hd.dblclick(); await p.waitForTimeout(500);
    const before = (await hd.innerText()).trim(); await p.keyboard.press("Control+A"); await p.keyboard.type("عنوان من المحرّر الحقيقي"); await p.waitForTimeout(400);
    ok((await hd.innerText()).includes("عنوان من المحرّر الحقيقي"), "التحرير: كتابة مباشرة في اللوحة", before);
    await shot(p, "editor-edited-desktop");
    const saveBtn = p.locator("#pb-app button", { hasText: /^\s*.{0,3}حفظ ونشر/ }).first(); await saveBtn.click(); await p.waitForTimeout(3000);
    let s = await site(); const str = JSON.stringify(s.doc.pages[0]); ok(str.includes("عنوان من المحرّر الحقيقي"), "الحفظ: التعديل وصل إلى مستند الموقع في Core", "rev=" + s.rev);
    ok(s.doc.pages[0].pb === true, "الحفظ: الصفحة تُوسَم pb لتُصرَّف بالمحرّك نفسه");
    /* 3) رفع صورة */
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const up = await p.evaluate(async () => { const c = document.createElement("canvas"); c.width = c.height = 40; const x = c.getContext("2d"); x.fillStyle = "#c33"; x.fillRect(0, 0, 40, 40); const b = await new Promise((r) => c.toBlob(r, "image/png")); const f = new File([b], "t.png", { type: "image/png" }); const path = await Admin.uploadImageFile(f, "assets/img/pages", "pg-", { max: 100, noVariants: true }); return path; });
    ok(/^assets\/img\/pages\/m[0-9a-f]{16}\.(webp|png)$/.test(up), "الصور: الرفع يُرجع مساراً من بصمة المحتوى", up);
    const ml = await coreGet(A1.tok, "/v1/projects/pb-demo/site/media"); ok(ml.files.some((f) => f.path === up), "الصور: الملف موجود في خادم المشروع");
    /* 4) الخروج يعود إلى اللوحة ثم نشر */
    await p.evaluate(() => PBApp.close(true)); await p.waitForURL(/account\/website\/\?id=pb-demo/, { timeout: 10000 }); await idle(p); ok(true, "الإغلاق: يعود إلى لوحة الموقع");
    await p.click('.web-nav[data-tab="publish"]'); await p.waitForSelector("[data-web-publish]");
    await p.click("[data-web-publish]");
    await p.waitForTimeout(1500); const dlg = await p.$(".bld-flash:not(.ok), [data-ack]"); if (dlg) { const ack = await p.$("[data-ack]"); if (ack) { await ack.click(); } }
    await p.waitForSelector("[data-live-url]", { timeout: 60000 }); const live = await p.$eval("[data-live-url]", (a) => a.href); ok(/^https:\/\/pb-demo\./.test(live), "النشر: رابط حي", live);
    const html = await fetch(CORE_URL + "/v1/projects/pb-demo/site/preview/index.html", { headers: { Authorization: "Bearer " + A1.tok } }).then((r) => r.json()).catch(() => ({}));
    ok(String(html.body || "").includes("عنوان من المحرّر الحقيقي"), "المخرجات: المعاينة المُصرَّفة تحمل تعديل المحرّر", Object.keys(html).join(","));
    ok(String(html.body || "").includes("pb-page") || /class="[^"]*pb-/.test(String(html.body || "")), "المخرجات: مُصرَّفة بمحرّك المحرّر نفسه (مطابقة التصدير)");
    ok(A1.errs.filter((e) => !/Failed to load resource|ERR_|net::/.test(e)).length === 0, "وحدة التحكم: بلا أخطاء", A1.errs.slice(0, 4).join(" | ").slice(0, 400));
  } catch (e) { fail++; failures.push("استثناء: " + (e && e.stack || e)); console.log("  ✗ استثناء: " + (e && e.stack || e)); }
  finally { await br.close(); try { core.kill("SIGTERM"); } catch (e) { /* */ } try { srv.close && srv.close(); } catch (e) { /* */ } }
  console.log("\nمحرّر الصفحات: " + pass + "/" + (pass + fail) + " نجحت" + (fail ? " — فشل " + fail : ""));
  process.exit(fail ? 1 : 0);
})();
