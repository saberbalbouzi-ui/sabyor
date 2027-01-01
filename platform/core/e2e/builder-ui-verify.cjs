#!/usr/bin/env node
/* [دليل D26-V] تحقق من واجهة Builder لقدرات MC-1..MC-5 (قراءة/تحرير/حفظ/إعادة فتح) — لا يعدّل أي كود منتج. هيكله منقول من pb-editor.cjs. */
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
    await p.fill("#web-name", "Pb Demo"); await p.click('[data-create-form] button[type=submit]'); await p.waitForURL(/account\/(editor|website)\/\?id=pb-demo/, { timeout: 30000 });
    if (/website/.test(p.url())) { await idle(p); await p.click("[data-open-builder]"); }
    const openEditor = async () => { await p.waitForSelector("#pb-app", { timeout: 30000 }); await p.waitForSelector("#pbx-frame"); await p.waitForTimeout(2500); };
    await openEditor();
    const site = () => coreGet(A1.tok, "/v1/projects/pb-demo/site");
    const fr = () => p.frameLocator("#pbx-frame");
    var report = { meta: { date: new Date().toISOString(), note: "تحقق واجهة Builder (vendor/pb بلا تعديل). FREE_ONLY=true في المحرّر: الأقسام/الأعمدة تُحرَّر بالزر الأيمن على الخلفية لا بالتحديد." }, tools: {}, edits: {}, roundtrip: {}, checks: [] };
    const chk = (c, name, extra) => { report.checks.push({ ok: !!c, name, extra: extra || "" }); ok(c, name, extra); };
    const tabBtn = (t) => p.locator("#pbx-insp button", { hasText: new RegExp("^\\s*" + t + "\\s*$") }).first();
    const ensureFold = async (name) => { const h = p.locator("#pbx-insp [data-ac]").filter({ hasText: name }).first(); if (await h.count()) { const closed = await h.evaluate((e) => /▾/.test(e.textContent || "")); if (closed) { await h.click().catch(() => {}); await p.waitForTimeout(250); } return true; } return false; };
    const openFolds = async () => { for (const n of ["تنسيق العنصر", "تنسيق القسم", "تنسيق الزر", "الإطار", "تنسيق الخلفية"]) await ensureFold(n); };
    const snapKeys = () => p.evaluate(() => { const n = document.getElementById("pbx-insp"); const m = {}; n.querySelectorAll("[data-k]").forEach((e) => { const k = e.dataset.k; if (!m[k]) m[k] = { type: e.tagName.toLowerCase() + (e.type ? ":" + e.type : ""), value: e.value, opts: e.tagName === "SELECT" ? [...e.options].map((o) => o.value + "=" + o.textContent.trim()) : undefined }; }); return m; });
    const keysOf = async () => { await openFolds(); const m = await snapKeys(); const n = (await p.$$("#pbx-insp [data-ac]")).length; for (let i = 0; i < n; i++) { const h = (await p.$$("#pbx-insp [data-ac]"))[i]; if (!h) break; const txt = await h.evaluate((e) => e.textContent || ""); if (/▾/.test(txt)) { await h.click().catch(() => {}); await p.waitForTimeout(200); const m2 = await snapKeys(); for (const k of Object.keys(m2)) if (!m[k]) m[k] = m2[k]; } } await openFolds(); return m; };
    const pickWidget = async (id) => { const loc = fr().locator('[data-pb="' + id + '"]').first(); await loc.scrollIntoViewIfNeeded().catch(() => {}); await loc.click({ timeout: 6000 }); await p.waitForTimeout(700); };
    const selTab = async (id, tab) => { for (let i = 0; i < 4; i++) { await p.keyboard.press("Escape").catch(() => {}); await p.waitForTimeout(200); try { await pickWidget(id); } catch (e) { /* retry */ } const b = tabBtn(tab); if (await b.count()) { await b.click(); await p.waitForTimeout(400); return true; } await p.waitForTimeout(500); } return false; };
    const els = await fr().locator("[data-pb]").evaluateAll((a) => a.map((e) => ({ id: e.dataset.pb, tag: e.tagName, cls: String(e.className), t: (e.innerText || "").slice(0, 24).replace(/\n/g, " ") })));
    const hd = els.find((e) => /pb demo/i.test(e.t) && e.cls.includes("pb-w")), btn = els.find((e) => e.cls.includes("pb-fit")), sec = els.find((e) => e.tag === "SECTION");

    const ctl = async (sel) => { let l = p.locator(sel).first(); if (await l.count()) return l; const n = (await p.$$("#pbx-insp [data-ac]")).length; for (let i = 0; i < n; i++) { const h = (await p.$$("#pbx-insp [data-ac]"))[i]; if (!h) break; const txt = await h.evaluate((e) => e.textContent || ""); if (/▾/.test(txt)) { await h.click().catch(() => {}); await p.waitForTimeout(250); l = p.locator(sel).first(); if (await l.count()) return l; } } return null; };
    const setNum = async (k, v) => { const i = await ctl('#pbx-insp input[data-k="' + k + '"]'); if (!i) return false; await i.fill(String(v)); await i.dispatchEvent("input"); await i.dispatchEvent("change"); await p.waitForTimeout(250); return true; };
    const setSel = async (k, v) => { const s2 = await ctl('#pbx-insp select[data-k="' + k + '"]'); if (!s2) return false; await s2.selectOption(v); await p.waitForTimeout(250); return true; };
    /* ── 1) المفاتيح المكشوفة في المفتّش لكل نوع عنصر ── */
    const added = await p.evaluate(() => { const all = [...document.querySelectorAll("#pb-app .pb2, #pb-app button, #pb-app [data-add]")]; const t = all.find((e) => (e.textContent || "").trim() === "صورة"); if (t) { t.click(); return "clicked"; } return "NOT-FOUND"; });
    report.tools.addImage = added; await p.waitForTimeout(1300);
    report.tools.imageInspectorTitle = await p.evaluate(() => (document.getElementById("pbx-insp").innerText || "").slice(0, 30).replace(/\n/g, " "));
    await tabBtn("تنسيق").click().catch(() => {}); await p.waitForTimeout(400); report.tools.image = await keysOf();
    report.edits.image = { fit: await setSel("fit", "contain") };
    await tabBtn("محتوى").click().catch(() => {}); await p.waitForTimeout(400); report.tools.imageContent = await keysOf();
    await shot(p, "image-inspector");
    await selTab(hd.id, "تنسيق"); report.tools.heading = await keysOf();
    await selTab(btn.id, "تنسيق"); report.tools.button = await keysOf();
    const sbb = await fr().locator('[data-pb="' + sec.id + '"]').first().boundingBox();
    await p.mouse.click(sbb.x + 8, sbb.y + 8, { button: "right" }); await p.waitForTimeout(600);
    await p.getByText(/إضافة الخلفية/).first().click(); await p.waitForTimeout(1000); report.tools.section = await keysOf();
    const has = (o, k) => !!(o && o[k]);
    chk(has(report.tools.section, "bgImg") && has(report.tools.section, "bgSize") && has(report.tools.section, "bgPos"), "MC-1: القسم يعرض bgImg/bgSize/bgPos في المفتّش");
    chk(has(report.tools.section, "gr") || has(report.tools.section, "grad1"), "MC-1: تدرّج القسم (تراكب) متاح في المفتّش", Object.keys(report.tools.section).join(","));
    chk(["bw", "bs", "bc"].every((k) => has(report.tools.section, k)) || ["bw", "bs", "bc"].every((k) => has(report.tools.heading, k)), "MC-2: الإطار bw/bs/bc في المفتّش (قسم أو عنصر)", JSON.stringify({ section: ["bw", "bs", "bc"].map((k) => has(report.tools.section, k)), heading: ["bw", "bs", "bc"].map((k) => has(report.tools.heading, k)), button: ["bw", "bs", "bc"].map((k) => has(report.tools.button, k)) }));
    chk(has(report.tools.heading, "ls") && has(report.tools.heading, "tt") && has(report.tools.heading, "fst"), "MC-3: ls/tt/fst للعنوان في المفتّش", JSON.stringify(["ls", "tt", "fst"].map((k) => has(report.tools.heading, k))));
    chk(has(report.tools.heading, "ff"), "MC-4: ff (عائلة الخط) للعنوان في المفتّش");
    chk(has(report.tools.image, "fit") || has(report.tools.image, "ratio") || has(report.tools.imageContent, "fit") || has(report.tools.imageContent, "ratio"), "MC-5: fit/ratio للصورة في المفتّش", JSON.stringify({ style: Object.keys(report.tools.image || {}), content: Object.keys(report.tools.imageContent || {}) }));

    /* ── 2) تحرير فعلي + حفظ + قراءة من Core ── */
    await selTab(hd.id, "تنسيق"); await openFolds();
    report.edits.heading = { ls: await setNum("ls", 3), tt: await setSel("tt", "uppercase"), fst: await setSel("fst", "italic"), bw: await setNum("bw", 1) };
    const ffOpts = (report.tools.heading.ff && report.tools.heading.ff.opts) || []; report.tools.ffOptions = ffOpts;
    const serif = ffOpts.find((o) => /Serif/i.test(o)); report.edits.heading.ff = serif ? await setSel("ff", serif.split("=")[0]) : false; report.edits.heading.ffValue = serif || null;
    await selTab(btn.id, "تنسيق"); await openFolds(); report.edits.button = { bw: await setNum("bw", 2), bs: await setSel("bs", "dashed") }; { const c = await ctl('#pbx-insp input[data-k="bc"]'); if (c) { await c.fill("#c8963e"); await c.dispatchEvent("input"); await c.dispatchEvent("change"); report.edits.button.bc = true; } }
    /* القسم: حجم/موضع الخلفية + صورة مرفوعة عبر المسار الرسمي للمحرّر */
    const up = await p.evaluate(async () => { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d"); x.fillStyle = "#3366cc"; x.fillRect(0, 0, 64, 64); const b = await new Promise((r) => c.toBlob(r, "image/png")); const f = new File([b], "bg.png", { type: "image/png" }); return Admin.uploadImageFile(f, "assets/img/pages", "pg-", { max: 100, noVariants: true }); });
    report.edits.uploadedBg = up;
    await p.mouse.click(sbb.x + 8, sbb.y + 8, { button: "right" }); await p.waitForTimeout(500); await p.getByText(/إضافة الخلفية|الخلفية: تعديلها/).first().click(); await p.waitForTimeout(900); await openFolds();
    const bgIn = (await ctl('#pbx-insp [data-k="bgImg"]')) || p.locator("#nope"); let bgSet = false;
    if (await bgIn.count()) { await bgIn.evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, up); bgSet = true; await p.waitForTimeout(500); }
    { const c = await ctl('#pbx-insp input[data-k="ovl"]'); if (c) { await c.fill("#112233"); await c.dispatchEvent("input"); await c.dispatchEvent("change"); } }
    report.edits.sectionOverlay = { ovl: !!(await ctl('#pbx-insp input[data-k="ovl"]')), ovlOp: await setNum("ovlOp", 55) };
    report.edits.section = { bgImg: bgSet, bgSize: await setSel("bgSize", "contain"), bgPos: await setSel("bgPos", "top") };
    await shot(p, "after-edits");
    const saveBtn = p.locator("#pb-app button", { hasText: /^\s*.{0,3}حفظ ونشر/ }).first(); await saveBtn.click(); await p.waitForTimeout(3500);
    const s1 = await site(); const pg = s1.doc.pages[0]; const flat = []; (function walk(o, path) { if (Array.isArray(o)) o.forEach((x, i) => walk(x, path + "[" + i + "]")); else if (o && typeof o === "object") { if (o.set && typeof o.set === "object") flat.push({ path, type: o.type || o.kind, set: o.set }); Object.keys(o).forEach((k) => walk(o[k], path + "." + k)); } })(pg, "page");
    const findSet = (pred) => flat.find(pred);
    const hdSet = (findSet((n) => n.type === "heading" && /./.test("x")) || {}).set || (findSet((n) => n.type === "heading") || {}).set;
    report.roundtrip.savedHeadingSet = hdSet; report.roundtrip.savedSection0Set = (pg.sections && pg.sections[0] && pg.sections[0].set) || null; report.roundtrip.savedButtonSet = (findSet((n) => n.type === "button") || {}).set;
    if (report.edits.heading.ls) chk(hdSet && Number(hdSet.ls && typeof hdSet.ls === "object" ? hdSet.ls.d : hdSet.ls) === 3, "حفظ MC-3: ls=3 وصل مستند Core", JSON.stringify(hdSet && hdSet.ls));
    if (report.edits.heading.tt) chk(hdSet && hdSet.tt === "uppercase", "حفظ MC-3: tt=uppercase وصل Core", JSON.stringify(hdSet && hdSet.tt));
    if (report.edits.heading.fst) chk(hdSet && hdSet.fst === "italic", "حفظ MC-3: fst=italic وصل Core", JSON.stringify(hdSet && hdSet.fst));
    if (report.edits.heading.ff) chk(hdSet && typeof hdSet.ff === "string" && hdSet.ff.length > 0, "حفظ MC-4: ff وصل Core", JSON.stringify(hdSet && hdSet.ff));
    if (report.edits.heading.bw) chk(hdSet && Number(hdSet.bw && typeof hdSet.bw === "object" ? hdSet.bw.d : hdSet.bw) === 1, "حفظ MC-2: bw=1 (عنصر) وصل Core", JSON.stringify(hdSet && hdSet.bw));
    const imgW = findSet((n) => n.type === "image"); report.roundtrip.savedImageSet = imgW && imgW.set;
    if (report.edits.image && report.edits.image.fit) chk(imgW && imgW.set.fit === "contain", "حفظ MC-5: fit=contain للصورة وصل Core", JSON.stringify(imgW && imgW.set && imgW.set.fit));
    const bS = report.roundtrip.savedButtonSet || {}; if (report.edits.button.bs) chk(bS.bs === "dashed", "حفظ MC-2: bs=dashed للزر وصل Core", JSON.stringify(bS.bs)); if (report.edits.button.bc) chk(String(bS.bc).toLowerCase() === "#c8963e", "حفظ MC-2: bc للزر وصل Core", JSON.stringify(bS.bc));
    const s0 = report.roundtrip.savedSection0Set || {};
    if (report.edits.sectionOverlay && report.edits.sectionOverlay.ovlOp) chk(s0.ovl === "#112233" && Math.abs(Number(s0.ovlOp) - 0.55) < 0.001, "حفظ MC-1: طبقة التراكب ovl/ovlOp وصلت Core (ovlOp كسر 0..1)", JSON.stringify({ ovl: s0.ovl, ovlOp: s0.ovlOp }));
    if (report.edits.section.bgImg) chk(s0.bgImg === up, "حفظ MC-1: bgImg وصل Core بالمسار الرسمي", JSON.stringify(s0.bgImg));
    if (report.edits.section.bgSize) chk(s0.bgSize === "contain", "حفظ MC-1: bgSize وصل Core", JSON.stringify(s0.bgSize));
    if (report.edits.section.bgPos) chk(/top/.test(String(s0.bgPos)), "حفظ MC-1: bgPos وصل Core", JSON.stringify(s0.bgPos));

    /* ── 3) إعادة فتح المحرّر: القيم تُقرأ من جديد من المستند ── */
    await p.goto(BASE + "/account/editor/?id=pb-demo&page=index"); await openEditor();
    const els2 = await fr().locator("[data-pb]").evaluateAll((a) => a.map((e) => ({ id: e.dataset.pb, tag: e.tagName, cls: String(e.className), t: (e.innerText || "").slice(0, 24).replace(/\n/g, " ") })));
    const hd2 = els2.find((e) => /pb demo/i.test(e.t) && e.cls.includes("pb-w"));
    await selTab(hd2.id, "تنسيق"); const km = await keysOf();
    const vals = { ls: km.ls && km.ls.value, tt: km.tt && km.tt.value, fst: km.fst && km.fst.value, ff: km.ff && km.ff.value, bw: km.bw && km.bw.value };
    report.roundtrip.reopenedHeadingValues = vals;
    if (report.edits.heading.ls) chk(Number(vals.ls) === 3, "إعادة الفتح MC-3: ls يظهر 3", JSON.stringify(vals));
    if (report.edits.heading.tt) chk(vals.tt === "uppercase", "إعادة الفتح MC-3: tt يظهر uppercase");
    if (report.edits.heading.fst) chk(vals.fst === "italic", "إعادة الفتح MC-3: fst يظهر italic");
    /* ── 4) ما يُصرِّفه Builder للمستند المحفوظ (مرجع التطابق لاحقاً) ── */
    const prev = await fetch(CORE_URL + "/v1/projects/pb-demo/site/preview/index.html", { headers: { Authorization: "Bearer " + A1.tok } }).then((r) => r.json()).catch(() => ({}));
    const htmlOut = String(prev.body || ""); report.roundtrip.builderRendered = { hasLetterSpacing: /letter-spacing:3px/.test(htmlOut), hasUpper: /text-transform:uppercase/.test(htmlOut), hasItalic: /font-style:italic/.test(htmlOut), hasBgContain: /background-size:contain/.test(htmlOut), bgImgUrl: htmlOut.includes(up) };
    chk(report.roundtrip.builderRendered.hasLetterSpacing && report.roundtrip.builderRendered.hasUpper && report.roundtrip.builderRendered.hasItalic, "مصرِّف Builder يعرض ls/tt/fst للمستند المحفوظ", JSON.stringify(report.roundtrip.builderRendered));
    fs.writeFileSync(process.env.OUTJSON, JSON.stringify(report, null, 1));
  } catch (e) { try { fs.writeFileSync(process.env.OUTJSON + ".partial", JSON.stringify(typeof report !== "undefined" ? report : {}, null, 1)); } catch (x) { /* */ } fail++; failures.push("استثناء: " + (e && e.stack || e)); console.log("  ✗ استثناء: " + (e && e.stack || e)); }
  finally { await br.close(); try { core.kill("SIGTERM"); } catch (e) { /* */ } try { srv.close && srv.close(); } catch (e) { /* */ } }
  console.log("\nتحقق Builder: " + pass + "/" + (pass + fail) + " نجحت" + (fail ? " — فشل " + fail : ""));
  process.exit(0);
})();
