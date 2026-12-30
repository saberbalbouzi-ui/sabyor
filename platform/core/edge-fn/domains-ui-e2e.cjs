// اختبار واجهة النطاقات (المرحلة D): حي على Supabase للإضافة/التحقق/الحذف، ومحاكاة لحالات الخادم الأخرى (ssl_pending/verified/failed/active/claim_expired).
// البيئة: SB_URL SB_ANON TEST_EMAIL TEST_PW SITE_ROOT (مجلد lp/saber-digital-pro) PORT SHOTS PROJ
const { chromium } = require("playwright"); const http = require("http"), fs = require("fs"), path = require("path");
const SB = process.env.SB_URL, ANON = process.env.SB_ANON, EM = process.env.TEST_EMAIL, PW = process.env.TEST_PW, ROOT = process.env.SITE_ROOT, PORT = +(process.env.PORT || 8766), SHOTS = process.env.SHOTS || ".", PROJ = process.env.PROJ || "wt-dui";
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end("nf"); } r.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(r); });
let ok = 0, bad = 0; const check = (name, cond, info) => { if (cond) { ok++; console.log("PASS", name); } else { bad++; console.log("FAIL", name, info === undefined ? "" : JSON.stringify(info)); } };
const api = async (tok, m, p, b) => { const r = await fetch(SB + "/functions/v1/web" + p, { method: m, headers: { Authorization: "Bearer " + tok, ...(b ? { "content-type": "application/json" } : {}) }, body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) { } return { s: r.status, j }; };
(async () => {
  await new Promise((ok2) => srv.listen(PORT, "127.0.0.1", ok2));
  const lr = await (await fetch(SB + "/auth/v1/token?grant_type=password", { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: EM, password: PW }) })).json();
  if (!lr.access_token) { console.log("FAIL login", lr.error_description || lr.msg); process.exit(2); }
  const tok = lr.access_token, sess = JSON.stringify({ access_token: tok, refresh_token: lr.refresh_token, expires_at: lr.expires_at, email: lr.user.email, uid: lr.user.id });
  const pr = await api(tok, "POST", "/v1/projects", { name: "Domains UI", id: PROJ }); check("project created", pr.s === 201 || pr.s === 409, pr.j);
  const st = await api(tok, "POST", `/v1/projects/${PROJ}/site`, { source: "template", template: "landing", language: "en", name: "Domains UI" }); check("site created", st.s === 201 || st.s === 200 || (st.j && st.j.error && st.j.error.code === "site_exists"), st.j);
  const b = await chromium.launch(); const errs = [];
  async function openPage(lang, mock) {
    const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } }); await ctx.addInitScript((v) => { try { localStorage.setItem("sabyor_session", v); } catch (e) { } }, sess);
    const pg = await ctx.newPage(); pg.on("pageerror", (e) => errs.push(lang + " PAGEERR " + String(e).slice(0, 160))); pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errs.push(lang + " " + m.text().slice(0, 140)); });
    const posts = []; pg.on("request", (r) => { if (r.method() === "POST" && /\/domains/.test(r.url())) posts.push(r.url().split("/domains")[1] + " " + (r.postData() || "")); });
    if (mock) await pg.route(/\/functions\/v1\/web\/v1\/projects\/[^/]+\/domains(\/[^/?]+)?$/, (route) => mock(route));
    await pg.goto(`http://127.0.0.1:${PORT}${lang === "en" ? "" : "/" + lang}/account/website/?id=${PROJ}#publish`, { waitUntil: "networkidle" }); await pg.waitForSelector("[data-web-publish], .bld-card2", { timeout: 20000 }).catch(() => { });
    return { ctx, pg, posts };
  }
  // 1) حي: إضافة/تحقق/حذف
  { const { ctx, pg, posts } = await openPage("en", null); await pg.waitForTimeout(1500);
    const txt = async () => (await pg.locator("body").innerText()).replace(/\s+/g, " ");
    check("domain card shown", await pg.locator("#dm-host").count() === 1);
    pg.on("dialog", (d) => d.accept());
    await pg.fill("#dm-host", "not a host"); await pg.getByRole("button", { name: "Add domain" }).click(); await pg.waitForTimeout(400);
    check("invalid host: no request, error shown", posts.length === 0 && /domain/i.test(await pg.locator(".bld-flash").innerText()), { posts, flash: await pg.locator(".bld-flash").innerText() });
    await pg.fill("#dm-host", "HTTPS://WWW.Dtest.example.com/path?x=1"); await pg.getByRole("button", { name: "Add domain" }).click(); await pg.waitForSelector("[data-domain]", { timeout: 15000 });
    check("normalized host sent", posts.some((p) => /"host":"www\.dtest\.example\.com"/.test(p)), posts);
    const card = pg.locator('[data-domain="www.dtest.example.com"]'); check("card present", await card.count() === 1);
    check("status pending_dns", (await card.getAttribute("data-status")) === "pending_dns");
    const ct = (await card.innerText()).replace(/\s+/g, " ");
    check("TXT name+value shown", /_sabyor-verify\.www\.dtest\.example\.com/.test(ct) && /sabyor-verify=[0-9a-f]{16,}/.test(ct), ct.slice(0, 300));
    check("CNAME target shown", /origin\.sabyor\.com/.test(ct));
    check("4 copy buttons", await card.locator("button:has-text('Copy')").count() === 4, await card.locator("button:has-text('Copy')").count());
    check("propagation hint", /up to an hour/i.test(ct));
    await pg.screenshot({ path: SHOTS + "/dui-pending-en.png", fullPage: true });
    await card.getByRole("button", { name: "Verify" }).click(); await pg.waitForFunction(() => /still missing|could not query/i.test(document.body.innerText), null, { timeout: 20000 }).catch(() => { });
    check("verify with no DNS: missing message", /still missing|could not query/i.test(await txt()), (await txt()).slice(-300));
    await card.getByRole("button", { name: "Remove" }).click(); await pg.waitForFunction(() => /No custom domain yet/i.test(document.body.innerText), null, { timeout: 15000 }).catch(() => { });
    check("removed → empty state", /No custom domain yet/i.test(await txt()));
    await ctx.close(); }
  // 2) محاكاة حالات الخادم
  const MODE = { cur: "ssl_pending", polls: 0 };
  const view = (host) => { const m = MODE.cur;
    const base = { host, status: m, reason: null, servingEnabled: true };
    if (m === "pending_dns") return { ...base, dns: { txt: { name: "_sabyor-verify." + host, value: "sabyor-verify=abcdef0123456789abcdef0123456789" }, cname: { name: host, target: "origin.sabyor.com" } } };
    if (m === "ssl_pending") return { ...base, dns: { cname: { name: host, target: "origin.sabyor.com" } } };
    if (m === "verified") return { ...base, servingEnabled: false, dns: { cname: { name: host, target: "origin.sabyor.com" } } };
    if (m === "failed") return { ...base, reason: "ssl_expired", dns: { cname: { name: host, target: "origin.sabyor.com" } } };
    if (m === "expired") return { ...base, status: "pending_dns", reason: "claim_expired", dns: { txt: { name: "_sabyor-verify." + host, value: "sabyor-verify=aa" }, cname: { name: host, target: "origin.sabyor.com" } } };
    return { ...base, sslNotAfter: Date.UTC(2027, 2, 30) }; };
  const mock = (route) => { const u = route.request().url(), m = route.request().method(); const mm = /\/domains(?:\/([^/?]+))?$/.exec(u);
    if (m === "GET" && !mm[1]) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ domains: [{ host: "shop.mock-test.com", type: "custom", status: MODE.cur === "expired" ? "pending_dns" : MODE.cur, reason: null }], servingEnabled: MODE.cur !== "verified" }) });
    if (m === "GET") { if (MODE.cur === "ssl_pending") { MODE.polls++; if (MODE.polls >= 3) MODE.cur = "active"; } return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(view(decodeURIComponent(mm[1]))) }); }
    return route.continue(); };
  for (const [mode, expect] of [["verified", /verified|not available yet/i], ["failed", /expired and could not be renewed|Connecting failed/i], ["expired", /request expired/i], ["active", /Your domain is live/i]]) {
    MODE.cur = mode; const { ctx, pg } = await openPage("en", mock); await pg.waitForSelector("[data-domain]", { timeout: 15000 }).catch(() => { });
    const t = (await pg.locator("[data-domain]").first().innerText().catch(() => "")).replace(/\s+/g, " ");
    check("mock " + mode + " text", expect.test(t), t.slice(0, 250));
    if (mode === "verified") check("verified+serving off: no TXT, optional CNAME", !/TXT/.test(t) && /needed once connecting/i.test(t), t.slice(0, 300));
    if (mode === "failed") check("failed: pill + Verify + Remove", /Needs attention/.test(t) && /Verify/.test(t) && /Remove/.test(t));
    if (mode === "active") { check("active: open link + expiry, no DNS block", (await pg.locator('[data-domain] a[href="https://shop.mock-test.com/"]').count()) === 1 && /2027-03-30/.test(t) && (await pg.locator("[data-dns]").count()) === 0, t.slice(0, 250)); check("active: no Verify button", !/Verify/.test(t)); }
    await pg.screenshot({ path: SHOTS + `/dui-${mode}-en.png`, fullPage: true }); await ctx.close(); }
  // ssl_pending → يتحدّث تلقائياً إلى active بلا نقر
  MODE.cur = "ssl_pending"; MODE.polls = 0; { const { ctx, pg } = await openPage("en", mock); await pg.waitForSelector('[data-status="ssl_pending"]', { timeout: 15000 }).catch(() => { });
    check("ssl_pending shown first", await pg.locator('[data-status="ssl_pending"]').count() === 1);
    await pg.waitForSelector('[data-status="active"]', { timeout: 40000 }).catch(() => { });
    check("ssl_pending auto-updates to active (polling)", await pg.locator('[data-status="active"]').count() === 1, { polls: MODE.polls }); await ctx.close(); }
  // 3) اللغات: fr وar (RTL)
  for (const lang of ["fr", "ar"]) { MODE.cur = "pending_dns"; const { ctx, pg } = await openPage(lang, mock); await pg.waitForSelector("[data-domain]", { timeout: 15000 }).catch(() => { });
    const t = (await pg.locator("[data-domain]").first().innerText().catch(() => "")).replace(/\s+/g, " "); const dir = await pg.evaluate(() => document.documentElement.dir || getComputedStyle(document.body).direction);
    check(lang + ": translated", lang === "fr" ? /Étape 1/.test(t) && /Copier/.test(t) && /Vérifier/.test(t) : /الخطوة 1/.test(t) && /انسخ/.test(t) && /تحقق/.test(t), t.slice(0, 200));
    check(lang + ": direction", lang === "ar" ? dir === "rtl" : dir === "ltr", dir);
    check(lang + ": no untranslated key leak", !/dm\.|undefined/.test(t), t.slice(0, 120));
    const over = await pg.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2); check(lang + ": no horizontal overflow", !over);
    await pg.screenshot({ path: SHOTS + `/dui-pending-${lang}.png`, fullPage: true }); await ctx.close(); }
  // جوال
  { MODE.cur = "pending_dns"; const ctx = await b.newContext({ viewport: { width: 390, height: 800 } }); await ctx.addInitScript((v) => { try { localStorage.setItem("sabyor_session", v); } catch (e) { } }, sess); const pg = await ctx.newPage(); await pg.route(/\/domains(\/[^/?]+)?$/, mock);
    await pg.goto(`http://127.0.0.1:${PORT}/account/website/?id=${PROJ}#publish`, { waitUntil: "networkidle" }); await pg.waitForSelector("[data-domain]", { timeout: 15000 }).catch(() => { });
    check("mobile: no horizontal overflow", !(await pg.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2))); await pg.screenshot({ path: SHOTS + "/dui-pending-mobile.png", fullPage: true }); await ctx.close(); }
  await b.close(); srv.close();
  console.log("page errors:", errs.length ? errs.slice(0, 6) : "none"); check("no page errors", errs.length === 0, errs.slice(0, 3));
  console.log(`\nRESULT ${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error("CRASH", e); process.exit(2); });
