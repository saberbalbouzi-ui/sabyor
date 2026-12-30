#!/usr/bin/env node
/* اختبار التسجيل العام لـSabyor (بلا حقول التجارة) + رمز التأكيد (لصق/إرسال تلقائي) + الدخول المباشر إلى «مساحة عملي» ببطاقتي المنتجين.
   على محاكاة لخدمة الحساب (mock-auth-server.js) لا على الخدمة الحية. التشغيل: NODE_PATH=/opt/node-tools/node_modules node scripts/sabyor/test-register-general.js */
"use strict";
const { chromium } = require("playwright");
const cp = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const { start } = require("./mock-auth-server.js");
const ROOT = path.resolve(__dirname, "../..");
const API = 8911, WEB = 8912, BASE = "http://127.0.0.1:" + WEB, MOCK = "http://127.0.0.1:" + API;
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "sabyor-reg-")), PW = "Passw0rd!x";
let pass = 0, fail = 0; const ok = (c, m, x) => { if (c) pass++; else { fail++; console.log("FAIL", m, x || ""); } };
const mock = async (p) => (await fetch(MOCK + p)).json();
(async () => {
  cp.execFileSync("python3", [path.join(__dirname, "build.py"), "--out", OUT], { cwd: ROOT, env: Object.assign({}, process.env, { SABYOR_ACCOUNT: "1", SABYOR_SOCIAL: "google", SABYOR_SIGNUP_OPEN: "1", SABYOR_API_URL: MOCK }), stdio: "pipe" });
  for (const d of ["assets/fonts", "assets/img"]) fs.cpSync(path.join(ROOT, require("./cfg").out_dir, d), path.join(OUT, d), { recursive: true });
  fs.writeFileSync(path.join(OUT, "admin.html"), "<!doctype html><title>panel</title>");
  const srv = await start({ apiPort: API, webPort: WEB, root: OUT });
  const br = await chromium.launch({ args: ["--no-sandbox"] });
  for (const lang of ["en", "fr", "ar"]) {
    await mock("/__mock/reset");
    const pre = lang === "en" ? "" : "/" + lang, email = "gen-" + lang + "@test.local";
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, permissions: ["clipboard-read", "clipboard-write"] }); const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    await page.goto(BASE + pre + "/account/register/"); await page.waitForSelector("#app form");
    const names = await page.$$eval("#app form [name]", (a) => a.map((x) => x.name));
    ok(names.join() === "name,email,password", `[${lang}] التسجيل العام: ثلاثة حقول فقط (الاسم، البريد، كلمة المرور)`, names.join());
    ok(!/COMMERCE/.test(await page.content()), `[${lang}] لا وسم COMMERCE في صفحة التسجيل`);
    ok(await page.evaluate(() => !document.querySelector("#r-wilaya,#r-phone,#r-shop,#r-commune")), `[${lang}] لا حقول هاتف/متجر/ولاية/بلدية`);
    await page.click("#app button[type=submit]");
    ok((await page.$$eval("#app [aria-invalid=true]", (a) => a.map((x) => x.name))).join() === "name,email,password", `[${lang}] نموذج فارغ ⇒ ثلاثة أخطاء فقط`);
    await page.fill("#r-name", "Sara Benali"); await page.fill("#r-email", email); await page.fill("#r-password", PW);
    await page.click("#app button[type=submit]"); await page.waitForSelector("input[name=code]");
    const sg = await mock("/__mock/signups"), sj = sg[0] && sg[0].body;
    ok(sj && JSON.stringify(sj.data) === JSON.stringify({ full_name: "Sara Benali" }) && !("phone" in sj), `[${lang}] signUp: data = الاسم فقط`, JSON.stringify(sj && sj.data));
    ok(await page.isVisible('[data-act="otp-paste"]'), `[${lang}] زر «لصق الرمز» ظاهر`);
    const code = (await mock("/__mock/otp?email=" + encodeURIComponent(email))).code;
    await page.evaluate((c) => navigator.clipboard.writeText("code: " + c), code);
    await Promise.all([page.waitForURL(/account\/workspace\/$/, { timeout: 8000 }), page.click('[data-act="otp-paste"]')]);
    ok(true, `[${lang}] لصق الرمز يُكمل التأكيد تلقائياً وينقل مباشرة إلى مساحة العمل (بلا صفحة دخول ثانية)`);
    ok(await page.evaluate(() => !!localStorage.getItem("sabyor_session")), `[${lang}] الجلسة محفوظة بعد التأكيد`);
    await page.waitForSelector(".ws-top");
    const cards = await page.$$eval(".hub-svc .hub-card h3", (a) => a.map((x) => x.textContent.trim()));
    ok(cards.slice(0, 2).join() === "Sabyor Web,Sabyor Commerce", `[${lang}] بطاقتا المنتجين Web وCommerce`, cards.join());
    ok(!/COMMERCE/.test(await page.$eval(".ws-top", (e) => e.textContent)), `[${lang}] الرأس بلا وسم COMMERCE`);
    ok(await page.$eval("[data-to-web]", (a) => /account\/website\/?$/.test(a.href)) && await page.$eval("[data-to-sites]", (a) => /account\/sites\/?$/.test(a.href)), `[${lang}] البطاقتان تقودان إلى Web ومواقعي`);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `[${lang}] بلا تمرير أفقي`);
    ok(errs.length === 0, `[${lang}] لا أخطاء كونسول`, errs.join("|"));
    await ctx.close();
  }
  /* رمز مكتوب يدوياً: 5 خانات لا ترسل؛ 8 خانات ترسل تلقائياً (رمز خاطئ هنا فتظهر رسالة الخطأ دون ضغط زر) */
  await mock("/__mock/reset");
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), email = "auto@test.local";
  await page.goto(BASE + "/account/register/"); await page.waitForSelector("#app form");
  await page.fill("#r-name", "Auto"); await page.fill("#r-email", email); await page.fill("#r-password", PW); await page.click("#app button[type=submit]"); await page.waitForSelector("input[name=code]");
  await page.fill("input[name=code]", "12345"); await page.waitForTimeout(500); ok(!(await page.$(".msg.bad")), "5 خانات: لا إرسال تلقائي");
  await page.fill("input[name=code]", "12ab34-5678"); await page.waitForSelector(".msg.bad", { timeout: 5000 });
  ok(await page.$eval("input[name=code]", (i) => i.value) === "12345678", "الأحرف غير الرقمية تُحذف من الحقل، و8 خانات ترسل تلقائياً");
  await br.close(); srv.close && srv.close();
  console.log(`PASS=${pass} FAIL=${fail}`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
