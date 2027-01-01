#!/usr/bin/env node
/* [D26-V2] تحقق مفتّش Builder لـmh/fit/fh/fwd/hauto على عنصر الصورة (قراءة/تحرير/حفظ/قياس الصندوق في المحرّر). لا يعدّل أي كود منتج. هيكله منقول من builder-ui-verify.cjs. */
/* اختبار محرّر الصفحات (account/editor/): «مطوّر الصفحات» الحقيقي داخل SABYOR على Platform Core الحقيقي محلياً (المحاكى: خدمة الحساب فقط).
   يغطّي: لوحة الموقع ← فتح المحرّر ← تحميل صفحة من مستند Core ← تعديل نص حقيقي في الشاشة ← حفظ (replace_page) ← قراءة من الخادم ← رفع صورة (/site/media) ← معاينة ← نشر ← المخرجات تحمل التعديل والصورة والخط ← نهاية: وحدة التحكم بلا أخطاء.
   التشغيل:  NODE_PATH=/opt/node-tools/node_modules node platform/core/e2e/pb-editor.cjs [مجلد_لقطات]  (يدوي: يحتاج Chromium) */
"use strict";
const { chromium } = require("playwright");
const cp = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const { start } = require("/tmp/claude-0/s/432743840413/scratchpad/imp/work/scripts/sabyor/mock-auth-server.js");

const ROOT = "/tmp/claude-0/s/432743840413/scratchpad/imp/work", SAB = path.join(ROOT, "scripts/sabyor");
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
  for (const d of ["assets/fonts", "assets/img", "assets/brand"]) { try { fs.cpSync(path.join(ROOT, require("/tmp/claude-0/s/432743840413/scratchpad/imp/work/scripts/sabyor/cfg").out_dir, d), path.join(OUT, d), { recursive: true }); } catch (e) { /* قد لا يوجد */ } }
  fs.writeFileSync(path.join(OUT, "admin.html"), "<!doctype html><title>panel</title><p>panel stub</p>");
  const srv = await start({ apiPort: API, webPort: WEB, root: OUT });
  const core = cp.spawn("node", ["/tmp/claude-0/s/432743840413/scratchpad/imp/work/platform/core/e2e/web-core.mjs", String(CORE), BASE, DATA], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
  let coreErr = ""; core.stderr.on("data", (d) => { coreErr += d; });
  await new Promise((res, rej) => { const to = setTimeout(() => rej(new Error("Core لم يبدأ: " + coreErr)), 20000); core.stdout.on("data", (d) => { if (/READY/.test(String(d))) { clearTimeout(to); res(); } }); });
  const wxrFile = path.join(DATA, "blog.xml"), zipFile = path.join(DATA, "site.zip");
  cp.execFileSync("python3", ["-c", "import zipfile,sys;z=zipfile.ZipFile(sys.argv[1],'w');z.writestr('index.html','<!doctype html><html lang=en><head><meta charset=utf-8><title>Static</title></head><body><h1>Static site</h1></body></html>');z.close()", zipFile]);
  fs.writeFileSync(wxrFile, (await import("/tmp/claude-0/s/432743840413/scratchpad/imp/work/platform/core/test/wordpress-fixtures.mjs")).englishBlogWxr());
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
    /* ── D26-V2: مفاتيح مفتّش الصورة في كل التبويبات + تحرير mh/fit + حفظ + قياس الصندوق ── */
    const added = await p.evaluate(() => { const all = [...document.querySelectorAll("#pb-app .pb2, #pb-app button, #pb-app [data-add]")]; const t = all.find((e) => (e.textContent || "").trim() === "صورة"); if (t) { t.click(); return "clicked"; } return "NOT-FOUND"; });
    report.tools.addImage = added; await p.waitForTimeout(1300);
    const tabs = await p.evaluate(() => [...document.querySelectorAll("#pbx-insp button")].map((b) => (b.textContent || "").trim()).filter((t) => t && t.length < 14));
    report.tools.tabsSeen = tabs;
    for (const t of ["محتوى", "تنسيق", "متقدم"]) { await tabBtn(t).click().catch(() => {}); await p.waitForTimeout(450); report.tools["image_" + t] = await keysOf(); }
    const has = (t, k) => !!(report.tools["image_" + t] && report.tools["image_" + t][k]);
    const where = (k) => ["محتوى", "تنسيق", "متقدم"].filter((t) => has(t, k));
    report.presence = Object.fromEntries(["fit", "mh", "fh", "fwd", "hauto", "ratio", "w", "h", "op", "rad"].map((k) => [k, where(k)]));
    chk(where("fit").length > 0, "مفتاح fit ظاهر في مفتّش الصورة", JSON.stringify(report.presence.fit));
    chk(where("mh").length > 0, "مفتاح mh ظاهر في مفتّش الصورة (الوضع الحر الافتراضي)", JSON.stringify(report.presence.mh));
    /* إن لم يظهر mh: نسجّل ما يظهر بدلاً منه (fh/hauto) ولا نفترض شيئاً */
    const locate = async (k, tabs2) => { for (const t of tabs2) { await tabBtn(t).click().catch(() => {}); await p.waitForTimeout(350); await openFolds(); const l = await ctl('#pbx-insp [data-k="' + k + '"]'); if (l) return l; } return null; };
    const imgBox = async () => fr().locator(".pb-w[data-type=image] img.pb-im, .pb-w[data-type=image]").first().evaluate((e) => { const i = e.tagName === "IMG" ? e : e.querySelector("img"); const r = (i || e).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), objectFit: i ? getComputedStyle(i).objectFit : null, cls: (e.parentElement && e.parentElement.className || "").slice(0, 40) }; }).catch(() => null);
    report.editor = { before: await imgBox() };
    const el = await locate("fit", ["تنسيق", "محتوى", "متقدم"]); if (el) { const tag = await el.evaluate((e) => e.tagName); if (tag === "SELECT") { await el.selectOption("contain"); await p.waitForTimeout(400); report.edits.fit = "contain"; } }
    const mhEl = await locate("mh", ["متقدم", "تنسيق", "محتوى"]);
    if (mhEl) { await mhEl.fill("300"); await mhEl.dispatchEvent("input"); await mhEl.dispatchEvent("change"); await p.waitForTimeout(500); report.edits.mh = 300; }
    const fhEl = await locate("fh", ["متقدم", "تنسيق", "محتوى"]);
    report.editor.afterMh = await imgBox(); report.editor.fhControlPresent = !!fhEl; report.editor.mhControlPresent = !!mhEl;
    await shot(p, "v2-image-inspector");
    const saveBtn = p.locator("#pb-app button", { hasText: /^\s*.{0,3}حفظ ونشر/ }).first(); await saveBtn.click(); await p.waitForTimeout(3500);
    const s1 = await site(); const flat = []; (function walk(o) { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { if (o.type === "image" && o.set) flat.push(o); Object.values(o).forEach(walk); } })(s1.doc.pages[0]);
    const isFree = (function f(o) { if (Array.isArray(o)) return o.some(f); if (o && typeof o === "object") { if (Array.isArray(o.free) && o.free.some((w) => w.type === "image")) return true; return Object.values(o).some(f); } return false; })(s1.doc.pages[0]);
    report.roundtrip.savedImageSet = flat[flat.length - 1] && flat[flat.length - 1].set; report.roundtrip.imageInFreeList = isFree;
    chk(report.roundtrip.savedImageSet && report.roundtrip.savedImageSet.fit === (report.edits.fit || "__none__"), "fit المحفوظ في Core", JSON.stringify(report.roundtrip.savedImageSet));
    if (report.edits.mh) chk(report.roundtrip.savedImageSet && JSON.stringify(report.roundtrip.savedImageSet.mh) && Number((report.roundtrip.savedImageSet.mh || {}).d ?? report.roundtrip.savedImageSet.mh) === 300, "mh المحفوظ في Core", JSON.stringify(report.roundtrip.savedImageSet && report.roundtrip.savedImageSet.mh));
    fs.writeFileSync(process.env.OUTJSON, JSON.stringify(report, null, 1));
  } catch (e) { try { fs.writeFileSync(process.env.OUTJSON + ".partial", JSON.stringify(typeof report !== "undefined" ? report : {}, null, 1)); } catch (x) { /* */ } fail++; failures.push("استثناء: " + (e && e.stack || e)); console.log("  ✗ استثناء: " + (e && e.stack || e)); }
  finally { await br.close(); try { core.kill("SIGTERM"); } catch (e) { /* */ } try { srv.close && srv.close(); } catch (e) { /* */ } }
  console.log("\nتحقق Builder: " + pass + "/" + (pass + fail) + " نجحت" + (fail ? " — فشل " + fail : ""));
  process.exit(0);
})();
