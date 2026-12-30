#!/usr/bin/env node
/* اختبار «الرئيسية = مركز التطبيقات الموحد» (بلا Workspace وسيط): مسار الزائر والمسجَّل، returnTo، Google، التلاعب بالروابط، الخروج، الشعار.
   على محاكاة لخدمة الحساب (mock-auth-server.js) لا على الخدمة الحية: لا يثبت سلوك Google الفعلي ولا صلاحيات Core الحقيقية.
   التشغيل: NODE_PATH=/opt/node-tools/node_modules node scripts/sabyor/test-home-hub.js */
"use strict";
const { chromium } = require("playwright");
const cp = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const { start } = require("./mock-auth-server.js");
const ROOT = path.resolve(__dirname, "../..");
const API = 8941, WEB = 8942, BASE = "http://127.0.0.1:" + WEB, MOCK = "http://127.0.0.1:" + API;
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "sabyor-hub-")), PW = "Passw0rd!x";
let pass = 0, fail = 0; const ok = (c, m, x) => { if (c) pass++; else { fail++; console.log("FAIL", m, x === undefined ? "" : x); } };
const mock = async (p) => (await fetch(MOCK + p)).json();
const act = (email) => mock("/__mock/seed?email=" + encodeURIComponent(email));
const P = (u) => BASE + u;
(async () => {
  cp.execFileSync("python3", [path.join(__dirname, "build.py"), "--out", OUT], { cwd: ROOT, env: Object.assign({}, process.env, { SABYOR_ACCOUNT: "1", SABYOR_SOCIAL: "google", SABYOR_SIGNUP_OPEN: "1", SABYOR_API_URL: MOCK, SABYOR_CORE_URL: MOCK + "/core" }), stdio: "pipe" });
  for (const d of ["assets/fonts", "assets/img", "assets/brand"]) { const s = path.join(ROOT, require("./cfg").out_dir, d); if (fs.existsSync(s)) fs.cpSync(s, path.join(OUT, d), { recursive: true }); }
  fs.writeFileSync(path.join(OUT, "admin.html"), "<!doctype html><title>panel</title>");
  const srv = await start({ apiPort: API, webPort: WEB, root: OUT });
  const br = await chromium.launch({ args: ["--no-sandbox"] });
  const fresh = async () => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const page = await ctx.newPage(); const nav = [];
    page.on("framenavigated", (f) => { if (f === page.mainFrame()) nav.push(f.url().replace(BASE, "")); });
    await ctx.route(/^https?:\/\/(evil\.example|evil\.com)(\/|$)/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>EVIL</title>evil" }));
    return { ctx, page, nav };
  };
  const session = async (page, email, name) => {
    const t = await (await fetch(MOCK + "/auth/v1/token?grant_type=password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) })).json();
    await page.goto(P("/account/login/?x=1"), { waitUntil: "domcontentloaded" });
    await page.evaluate((a) => { localStorage.setItem("sabyor_session", JSON.stringify({ access_token: a.t.access_token, refresh_token: a.t.refresh_token, expires_at: a.t.expires_at, email: a.t.user.email, name: a.name })); }, { t, name });
  };
  const login = async (page, email) => { await page.waitForSelector("#app form"); await page.fill("input[name=email]", email); await page.fill("input[name=password]", PW); await page.click("#app button[type=submit]"); };
  const cards = (page) => page.$$eval("#products .dz-c h3", (a) => a.map((x) => x.textContent.trim()));

  /* ───── 0) لا أثر لـWorkspace في الحزمة ───── */
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const bad = walk(OUT).filter((f) => /\.(html|js|json)$/.test(f) && /account\/workspace|sabyor-url-workspace|data-account="[^"]*workspace/.test(fs.readFileSync(f, "utf8")));
  ok(bad.length === 0, "لا روابط/مسارات إلى account/workspace في الحزمة كلها", bad.slice(0, 3).join(","));
  ok(!fs.existsSync(path.join(OUT, "account/workspace")), "صفحة account/workspace/ غير موجودة في المخرج");
  { const r = await fetch(BASE + "/account/workspace/"); ok(r.status === 404, "GET /account/workspace/ ⇒ 404", r.status); }

  /* ───── 1) الزائر: الرئيسية ───── */
  await mock("/__mock/reset"); const em = "u1@test.local"; await act(em);
  let { ctx, page, nav } = await fresh();
  await page.goto(P("/")); await page.waitForSelector("#products");
  ok(await page.isVisible(".dz-login") && await page.isVisible(".dz-start") && !(await page.isVisible(".dz-me")), "[1] الزائر: «دخول» و«إنشاء حساب» ظاهران وعنصر الحساب مخفي");
  const guestCards = await cards(page);
  const hw = await page.$eval('[data-app="web"]', (a) => a.getAttribute("href")), hc = await page.$eval('[data-app="commerce"]', (a) => a.getAttribute("href"));
  ok(/account\/login\/\?returnTo=webspace$/.test(hw) && /account\/login\/\?returnTo=sites$/.test(hc), "[1] بطاقتا Web وCommerce: دخول مع returnTo (بلا JS أيضاً)", hw + " | " + hc);
  /* ───── 2) زائر يختار Web ثم يسجّل الدخول ⇒ Web ───── */
  await page.click('[data-app="web"]'); await page.waitForURL(/account\/login\//);
  ok(/returnTo=webspace/.test(page.url()), "[2] الدخول يحمل الوجهة المطلوبة (Web)", page.url());
  await login(page, em); await page.waitForURL(/account\/webspace\//, { timeout: 10000 });
  ok(nav.every((u) => !/workspace\/|account\/account/.test(u)), "[2] زائر يختار Web ثم يسجّل: يصل إلى Web بلا وسيط", nav.join(" > "));
  await ctx.close();
  /* ───── 3) زائر يختار Commerce ───── */
  ({ ctx, page, nav } = await fresh());
  await page.goto(P("/")); await page.waitForSelector("#products"); await page.click('[data-app="commerce"]'); await page.waitForURL(/account\/login\//);
  await login(page, em); await page.waitForURL(/account\/sites\//, { timeout: 10000 });
  ok(nav.every((u) => !/workspace\//.test(u)), "[3] زائر يختار Commerce ثم يسجّل: يصل إلى Commerce (مواقعي)", nav.join(" > "));
  await ctx.close();

  /* ───── 4) المسجَّل: الرئيسية نفسها + اسمه ───── */
  ({ ctx, page, nav } = await fresh());
  await session(page, em, "Sara Benali"); nav.length = 0;
  await page.goto(P("/")); await page.waitForSelector("#products");
  ok(await page.isVisible(".dz-me") && !(await page.isVisible(".dz-login")) && !(await page.isVisible(".dz-start")), "[4] المسجَّل: عنصر الحساب بدل أزرار الدخول والتسجيل");
  ok(await page.$eval(".dz-nm", (e) => e.textContent.trim()) === "Sara Benali" && await page.$eval(".dz-av", (e) => e.textContent.trim()) === "SB", "[4] اسم المستخدم ومختصره في الشريط العلوي");
  ok(JSON.stringify(await cards(page)) === JSON.stringify(guestCards), "[4] بطاقات التطبيقات والمحتوى نفسه للزائر والمسجَّل", (await cards(page)).join("|"));
  await page.click(".dz-me summary");
  const items = await page.$$eval(".dz-me .dz-pop > *", (a) => a.map((x) => (x.getAttribute("href") || "") + "|" + x.textContent.trim()));
  ok(items.length === 2 && /account\/account\/\|/.test(items[0]) && /Sign out/.test(items[1]), "[4] قائمة الحساب: إعدادات الحساب + خروج", items.join(" ; "));
  await page.click(".dz-me summary");
  /* ───── 5/6) المسجَّل يفتح التطبيق مباشرة ───── */
  nav.length = 0; await page.click('[data-app="web"]'); await page.waitForURL(/account\/webspace\//, { timeout: 10000 });
  ok(nav.length === 1 && /webspace/.test(nav[0]), "[5] مسجَّل يختار Web: انتقال مباشر بلا أي صفحة وسيطة", nav.join(" > "));
  await page.goto(P("/")); await page.waitForSelector("#products"); nav.length = 0;
  await page.click('[data-app="commerce"]'); await page.waitForURL(/account\/sites\//, { timeout: 10000 });
  ok(nav.length === 1 && /sites/.test(nav[0]), "[6] مسجَّل يختار Commerce: انتقال مباشر بلا وسيط", nav.join(" > "));
  /* ───── 9) الشعار يعيد إلى الرئيسية ───── */
  await page.waitForSelector(".ws-top"); await page.click(".ws-brand"); await page.waitForURL((u) => u.pathname === "/", { timeout: 8000 });
  ok(true, "[9] شعار SABYOR في صفحة تطبيق يعيد إلى الرئيسية");
  /* ───── 8) الخروج من الرئيسية ───── */
  await page.waitForSelector("#products"); await page.click(".dz-me summary"); await page.click(".dz-me [data-signout]");
  ok(await page.isVisible(".dz-login") && await page.isVisible(".dz-start") && !(await page.isVisible(".dz-me")), "[8] الخروج يعيد الواجهة إلى وضع الزائر فوراً");
  ok(await page.evaluate(() => !localStorage.getItem("sabyor_session") && !sessionStorage.getItem("sabyor_session")), "[8] الجلسة مُسحت محلياً");
  await page.reload(); await page.waitForSelector("#products"); ok(await page.isVisible(".dz-login"), "[8] بعد إعادة التحميل ما زال زائراً");
  await ctx.close();
  /* الخروج من صفحة تطبيق ⇒ الرئيسية بوضع الزائر */
  ({ ctx, page, nav } = await fresh()); await session(page, em, "Sara Benali");
  await page.goto(P("/account/sites/")); await page.waitForSelector(".ws-top"); await page.click("#ws-me"); await page.click('#ws-menu [data-act="signout"]');
  await page.waitForURL((u) => u.pathname === "/", { timeout: 8000 }); await page.waitForSelector("#products");
  ok(await page.isVisible(".dz-login") && !(await page.isVisible(".dz-me")), "[8] الخروج من صفحة تطبيق ⇒ الرئيسية بوضع الزائر");
  await ctx.close();

  /* ───── 7) دخول مباشر بلا اختيار ⇒ الرئيسية ───── */
  ({ ctx, page, nav } = await fresh());
  await page.goto(P("/account/login/")); await login(page, em); await page.waitForURL((u) => u.pathname === "/", { timeout: 10000 });
  ok(nav.every((u) => !/sites|webspace|workspace/.test(u.replace(/^\/account\/login\/.*/, ""))), "[7] دخول مباشر: يعود إلى الرئيسية لا إلى Commerce ولا غيره", nav.join(" > "));
  await page.waitForSelector(".dz-me"); ok(await page.isVisible(".dz-me"), "[7] الرئيسية تعرض حساب المستخدم بعد الدخول");
  await ctx.close();

  /* ───── Google OAuth يحافظ على التطبيق ───── */
  await mock("/__mock/set?google=1");
  ({ ctx, page, nav } = await fresh());
  await page.goto(P("/")); await page.waitForSelector("#products"); await page.click('[data-app="commerce"]'); await page.waitForURL(/account\/login\//);
  await page.waitForSelector('[data-provider="google"]:not([disabled])'); await page.click('[data-provider="google"]');
  await page.waitForURL(/account\/sites\//, { timeout: 12000 });
  ok(nav.some((u) => /verify/.test(u)) && !nav.some((u) => /workspace/.test(u)), "[10] Google OAuth: العودة من المزوّد تحافظ على التطبيق المطلوب (Commerce)", nav.join(" > "));
  await ctx.close();
  ({ ctx, page, nav } = await fresh());
  await page.goto(P("/account/login/")); await page.waitForSelector('[data-provider="google"]:not([disabled])'); await page.click('[data-provider="google"]');
  await page.waitForURL((u) => u.pathname === "/", { timeout: 12000 });
  ok(true, "[10] Google بلا اختيار تطبيق ⇒ الرئيسية");
  await ctx.close(); await mock("/__mock/set?google=0");

  /* ───── التلاعب بـreturnTo: لا نطاقات خارجية ولا مفاتيح غير مسموحة ───── */
  for (const rt of ["https://evil.example/x", "//evil.com", "javascript:alert(1)", "workspace", "%2e%2e/%2e%2e/admin", "sites%0d%0aX:1", "/account/sites/", "http://127.0.0.1:" + WEB + "/account/sites/"]) {
    ({ ctx, page, nav } = await fresh());
    await page.goto(P("/account/login/?returnTo=" + rt)); await login(page, em);
    await page.waitForURL((u) => u.origin === BASE && u.pathname === "/", { timeout: 10000 }).catch(() => {});
    ok(page.url() === BASE + "/" , `[7/أمان] returnTo=${rt} يُهمَل ⇒ الرئيسية`, page.url());
    await ctx.close();
  }
  /* ───── صفحات التطبيق بلا جلسة أو بجلسة فاسدة ⇒ الدخول مع returnTo ───── */
  for (const [u, k] of [["/account/sites/", "sites"], ["/account/webspace/", "webspace"]]) {
    ({ ctx, page, nav } = await fresh());
    await page.goto(P(u)); await page.waitForURL(/account\/login\//, { timeout: 8000 }).catch(() => {});
    ok(new RegExp("account/login/\\?returnTo=" + k).test(page.url()), `[أمان] ${u} بلا جلسة ⇒ الدخول مع returnTo=${k}`, page.url());
    await ctx.close();
  }
  ({ ctx, page, nav } = await fresh());
  await page.goto(P("/account/login/?x=1"), { waitUntil: "domcontentloaded" });
  await page.evaluate(() => localStorage.setItem("sabyor_session", JSON.stringify({ access_token: "forged.token.value", refresh_token: "", expires_at: Math.floor(Date.now() / 1000) + 3000, email: "x@y.z" })));
  await page.goto(P("/account/sites/")); await page.waitForURL(/account\/login\//, { timeout: 8000 }).catch(() => {});
  ok(/account\/login\//.test(page.url()), "[أمان] رمز مزوَّر: الخادم يرفض ويعود إلى الدخول (لا وصول بتغيير الرابط/التخزين)", page.url());
  await ctx.close();

  /* ───── تسجيل جديد من بطاقة تطبيق ⇒ التطبيق؛ وبلا اختيار ⇒ الرئيسية باسم المستخدم ───── */
  await mock("/__mock/reset");
  ({ ctx, page, nav } = await fresh());
  await page.goto(P("/")); await page.waitForSelector("#products"); await page.click('[data-app="web"]'); await page.waitForURL(/account\/login\//);
  await page.click('a[href*="register"]'); await page.waitForURL(/account\/register\//);
  ok(/returnTo=webspace/.test(page.url()), "[2] صفحة التسجيل تحمل الوجهة المطلوبة", page.url());
  await page.fill("#r-name", "Sara Benali"); await page.fill("#r-email", "newbie@test.local"); await page.fill("#r-password", PW); await page.click("#app button[type=submit]");
  await page.waitForSelector("input[name=code]"); const code = (await mock("/__mock/otp?email=newbie%40test.local")).code;
  await page.fill("input[name=code]", code); await page.click("#app button[type=submit]"); await page.waitForURL(/account\/webspace\//, { timeout: 10000 });
  ok(true, "[2] تسجيل جديد من بطاقة Web ثم تأكيد البريد ⇒ Web مباشرة");
  await page.goto(P("/")); await page.waitForSelector(".dz-nm");
  ok(await page.$eval(".dz-nm", (e) => e.textContent.trim()) === "Sara Benali", "الاسم من بيانات التسجيل يظهر في الشريط العلوي");
  await ctx.close();

  await br.close(); srv.close && srv.close();
  console.log(`PASS=${pass} FAIL=${fail}`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
