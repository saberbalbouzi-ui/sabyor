/* اختبارات مسارات الاستيراد الثلاثة (نسخة احتياطية / رابط / رفع مباشر) وواجهة المسارات: عزل المالكين، المعاينة، الاعتماد، الخدمة الحقيقية عبر boot().
   لا شبكة حقيقية: الجالب والـDNS مُحقَنان. المسارات غير موصولة في api.mjs (قرار النطاق) فالمُوجِّه هنا يستعمل API الحقيقي للملكية ثم createWordPressRoutes. */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { boot, mintToken, U } from "./helpers/stack.mjs";
import { zipOf } from "./helpers/zipbuilder.mjs";
import { analyzeBackup } from "../src/wordpress/backup.mjs";
import { analyzeWordPress, createSafeFetcher } from "../src/wordpress/index.mjs";
import { validateTarget, importFromUrl } from "../src/wordpress/url.mjs";
import { createWordPressRoutes } from "../src/wordpress/routes.mjs";
import { arabicSiteWxr, englishBlogWxr, mysqlDump, PNG, JPG } from "./wordpress-fixtures.mjs";

const dirs = [], stacks = []; const tdir = (p) => { const d = mkdtempSync(join(tmpdir(), p)); dirs.push(d); return d; }; after(async () => { for (const st of stacks) await st.close(); dirs.forEach((d) => rmSync(d, { recursive: true, force: true })); });
const TA = mintToken(U.A), TB = mintToken(U.B), ACC = { [U.A]: { plan: "pro", status: "active" }, [U.B]: { plan: "pro", status: "active" } };
const NOW = Date.UTC(2025, 5, 1), enc = (s) => Buffer.from(s), code = async (fn) => { try { await fn(); } catch (e) { return e.code || e.message; } return null; };

/* ---------- موقع WordPress وهمي: REST أو خرائط موقع/زحف، مع وسائط وتتبّع الطلبات ---------- */
function fakeSite({ rest = true, host = "https://old.example.com", redirectTo = null, big = false } = {}) {
  const calls = [];
  const wpPage = (id, slug, title, body, extra = {}) => ({ id, slug, title: { rendered: title }, content: { rendered: body, protected: false }, excerpt: { rendered: "" }, date: "2024-03-01T10:00:00", modified: "2024-03-02T10:00:00", parent: 0, menu_order: id, link: `${host}/${slug}/`, ...extra });
  const pages = [wpPage(1, "home", "الرئيسية", `<p>مرحباً بكم في موقعنا القديم</p><img src="${host}/wp-content/uploads/2024/03/hero-300x200.jpg" alt="x"><img src="https://cdn.other.example/steal.png"><script>alert(1)</script>`), wpPage(2, "about", "من نحن", "<p>نبذة عن الشركة وفريقها المتميز</p>", { parent: 1 })];
  const posts = [{ ...wpPage(3, "news-1", "خبر أول", "<p>تفاصيل الخبر الأول المهم</p>"), categories: [5], tags: [7], sticky: false, featured_media: 9 }];
  const html = (title, inner, extra = "") => `<!doctype html><html lang="ar"><head><title>${title} - متجر قديم</title><meta name="generator" content="WordPress 6.5">${rest ? `<link rel="https://api.w.org/" href="${host}/wp-json/">` : ""}</head><body class="page"><nav><ul><li><a href="${host}/">الرئيسية</a></li><li><a href="${host}/about/">من نحن</a></li><li><a href="https://facebook.com/x">فيسبوك</a></li></ul></nav><main><article><h1>${title}</h1>${inner}</article></main>${extra}</body></html>`;
  const J = (data, extra = {}) => ({ status: 200, headers: { "content-type": "application/json; charset=UTF-8", ...extra }, bytes: enc(JSON.stringify(data)) });
  const H = (s, status = 200) => ({ status, headers: { "content-type": "text/html; charset=UTF-8" }, bytes: enc(s) });
  const NF = { status: 404, headers: { "content-type": "text/html" }, bytes: enc("nf") };
  const sitemap = `<?xml version="1.0"?><urlset><url><loc>${host}/</loc></url><url><loc>${host}/about/</loc></url><url><loc>${host}/wp-content/uploads/a.jpg</loc></url><url><loc>https://evil.example/x/</loc></url></urlset>`;
  const fetcher = async (raw, opts = {}) => {
    calls.push({ url: raw, opts }); const u = new URL(raw), path = u.pathname + u.search; const mk = (r) => ({ url: raw, ...r });
    if (redirectTo && u.pathname === "/") return mk({ status: 302, headers: { location: redirectTo }, bytes: new Uint8Array() });
    if (u.origin !== host) return mk(NF);
    if (path === "/") return mk(H(html("الرئيسية", pages[0].content.rendered)));
    if (path === "/about/") return mk(H(html("من نحن", pages[1].content.rendered)));
    if (path === "/wp-content/uploads/2024/03/hero.jpg" || path === "/wp-content/uploads/2024/03/hero-300x200.jpg") return mk({ status: 200, headers: { "content-type": "image/jpeg" }, bytes: new Uint8Array(JPG) });
    if (path === "/wp-content/uploads/2024/03/thumb.png") return mk({ status: 200, headers: { "content-type": "image/png" }, bytes: new Uint8Array(PNG) });
    if (rest) {
      if (path === "/wp-json/") return mk(J({ name: "متجر قديم", description: "وصف" }));
      if (/^\/wp-json\/wp\/v2\/pages\?/.test(path)) return mk(J(/page=1/.test(path) ? pages : []));
      if (/^\/wp-json\/wp\/v2\/posts\?/.test(path)) return mk(J(/page=1/.test(path) ? posts : []));
      if (/^\/wp-json\/wp\/v2\/categories\?/.test(path)) return mk(J([{ id: 5, slug: "news", name: "أخبار &amp; مستجدات", parent: 0 }]));
      if (/^\/wp-json\/wp\/v2\/tags\?/.test(path)) return mk(J([{ id: 7, slug: "hot", name: "ساخن" }]));
      if (/^\/wp-json\/wp\/v2\/media\?/.test(path)) return mk(J(/page=1/.test(path) ? [{ id: 9, source_url: `${host}/wp-content/uploads/2024/03/thumb.png`, mime_type: "image/png", title: { rendered: "t" }, alt_text: "ص", caption: { rendered: "" }, post: 3 }] : []));
    } else {
      if (path === "/robots.txt") return mk({ status: 200, headers: { "content-type": "text/plain" }, bytes: enc(`Sitemap: ${host}/wp-sitemap.xml`) });
      if (path === "/wp-sitemap.xml") return mk({ status: 200, headers: { "content-type": "application/xml" }, bytes: enc(sitemap) });
    }
    if (big && path.startsWith("/huge")) return mk({ status: 200, headers: { "content-type": "text/html" }, bytes: new Uint8Array(8 * 1024 * 1024) });
    return mk(NF);
  };
  return { fetcher, calls, host };
}

test("I1) نسخة احتياطية: UpdraftPlus متداخل (uploads/plugins/themes/db.gz) وZIP مسطّح فيه WXR؛ wp-config.php و.htaccess لا يُقرآن ولا تظهر أسرارهما؛ بلا محتوى ⇒ خطأ صريح", async () => {
  const d = mysqlDump({ prefix: "wp_" }), secrets = { "wp-config.php": "<?php define('DB_PASSWORD','p4ss-SECRET-db'); define('AUTH_KEY','k-SECRET');", ".htaccess": "RewriteRule secret" };
  const upd = zipOf({ "backup_2024-12-01-uploads.zip": Buffer.from(zipOf({ "2024/04/pic.png": Buffer.from(PNG) })), "backup_2024-12-01-plugins.zip": Buffer.from(zipOf({ "wordpress-seo/x.php": "<?php /*code*/", "woocommerce/w.php": "<?php" })), "backup_2024-12-01-themes.zip": Buffer.from(zipOf({ "astra/style.css": "/* Theme Name: Astra */" })), "backup_2024-12-01-db.gz": Buffer.from(d.gz), ...secrets });
  const a = analyzeBackup(upd); assert.ok(a.sql && a.nested.length >= 3, JSON.stringify(a.nested)); assert.ok(a.media.has("2024/04/pic.png")); assert.deepEqual(a.plugins, ["woocommerce", "wordpress-seo"]); assert.deepEqual(a.themes, ["astra"]);
  const r = await analyzeWordPress({ kind: "backup", bytes: upd, options: { canonicalBase: "https://n.example.org", now: NOW } }); assert.equal(r.ok, true, JSON.stringify(r.report?.error)); assert.ok(r.files.has("2024/hello-db/index.html")); assert.equal(r.report.backup.mediaFiles, 1, "وسائط النسخة قُرئت"); assert.equal(r.report.backup.plugins, 2); assert.ok(r.report.notes.some((n) => n.code === "config_files_excluded"));
  const flat = zipOf({ "export.xml": arabicSiteWxr(), "wp-content/uploads/2024/03/hero.jpg": Buffer.from(JPG), "wp-content/uploads/2024/03/team.png": Buffer.from(PNG), "wp-content/uploads/cache/x.png": Buffer.from(PNG), ...secrets, "wp-content/plugins/wordpress-seo/x.php": "<?php /*code*/", "wp-content/themes/astra/style.css": "/* Theme Name: Astra */" });
  const r2 = await analyzeWordPress({ kind: "backup", bytes: flat, options: { canonicalBase: "https://n.example.org", now: NOW } }); assert.equal(r2.ok, true, JSON.stringify(r2.report?.error)); assert.equal(r2.report.media.hotlinked.length, 0); assert.equal(r2.files.has("wp-content/uploads/cache/x.png"), false, "مجلدات الكاش مستبعدة");
  for (const r_ of [r, r2]) { const all = [...r_.files.values()].map((v) => (typeof v === "string" ? v : Buffer.from(v).toString("latin1"))).join("\n") + JSON.stringify(r_.report); for (const bad of ["p4ss-SECRET", "k-SECRET", "RewriteRule", "Theme Name"]) assert.equal(all.includes(bad), false, bad); for (const k of r_.files.keys()) assert.ok(!/\.(php|htaccess)$/i.test(k), k); }
  assert.equal(await code(() => analyzeBackup(zipOf({ "readme.txt": "لا شيء" }))), "backup_no_content"); assert.equal(await code(() => analyzeBackup(enc("not a zip at all"))), "zip_invalid");
});

test("I2) استيراد رابط عبر REST العام: صفحات/مقالات/تصنيفات/وسائط، يجلب وسائط الموقع نفسه فقط، لا مسودات، ينتج موقعاً صالحاً", async () => {
  const s = fakeSite(); const r = await analyzeWordPress({ kind: "url", url: s.host + "/", fetcher: s.fetcher, options: { now: NOW, canonicalBase: "https://n.example.org" } });
  assert.equal(r.ok, true, JSON.stringify(r.report?.error || r.summary)); assert.equal(r.report.crawl.mode, "rest"); assert.equal(r.summary.imported + r.summary.partial >= 3, true);
  for (const k of ["index.html", "home/index.html", "about/index.html", "news-1/index.html", "category/news/index.html", "tag/hot/index.html", "wp-content/uploads/2024/03/hero-300x200.jpg", "wp-content/uploads/2024/03/thumb.png"]) assert.ok(r.files.has(k), "ينقص: " + k);
  const home = Buffer.from(r.files.get("index.html")).toString(); assert.doesNotMatch(home, /<script|old\.example\.com/, "لا سكربت ولا ربط بالموقع الأصلي"); assert.match(home, /src="\/wp-content\/uploads\/2024\/03\/hero-300x200\.jpg"/); assert.match(home, /src="https:\/\/cdn\.other\.example\/steal\.png"/, "صورة خارجية تبقى رابطاً مباشراً ولا تُجلب");
  assert.ok(s.calls.every((c) => !/cdn\.other\.example|evil\.example/.test(c.url)), "لا جلب من مضيف آخر"); assert.ok(r.report.notes.some((n) => n.code === "url_import_public_only")); assert.match(Buffer.from(r.files.get("category/news/index.html")).toString(), /أخبار &amp; مستجدات/);
  });

test("I3) بدون REST: خرائط الموقع ثم الزحف؛ يستبعد مضيفاً آخر وملفات الوسائط؛ نشاط حدّي: لا شيء ⇒ nothing_found؛ تجاوز الحجم يُبلَّغ", async () => {
  const s = fakeSite({ rest: false }); const r = await analyzeWordPress({ kind: "url", url: s.host + "/", fetcher: s.fetcher, options: { now: NOW } }); assert.equal(r.ok, true, JSON.stringify(r.report?.error)); assert.equal(r.report.crawl.mode, "sitemap");
  assert.ok(r.files.has("about/index.html")); assert.ok(s.calls.every((c) => !/evil\.example/.test(c.url))); assert.equal(s.calls.some((c) => /a\.jpg$/.test(c.url)), false);
  assert.match(Buffer.from(r.files.get("about/index.html")).toString(), /نبذة عن الشركة/); assert.equal(r.report.crawl.menus, "parsed_from_home_nav"); assert.match(Buffer.from(r.files.get("about/index.html")).toString(), /<nav class="sb-nav"><ul>.*<a href="\/about\/">من نحن<\/a>/, "القائمة من nav الصفحة الرئيسية");
  const links = { ...fakeSite({ rest: false }) }; const noMap = async (raw, o) => (/sitemap|robots/.test(raw) ? { url: raw, status: 404, headers: {}, bytes: enc("") } : links.fetcher(raw, o)); const r2 = await importFromUrl(links.host + "/", { fetcher: noMap }); assert.equal(r2.crawl.mode, "links"); assert.ok(r2.model.items.length >= 2);
  const empty = async (raw) => ({ url: raw, status: 200, headers: { "content-type": "text/html" }, bytes: enc("<html><body><p>x</p></body></html>") }); assert.equal(await code(() => importFromUrl("https://e.example.com/", { fetcher: empty })), "nothing_found");
  const dead = async (raw) => ({ url: raw, status: 503, headers: {}, bytes: enc("") }); assert.equal(await code(() => importFromUrl("https://e.example.com/", { fetcher: dead })), "url_unreachable");
});

test("I4) SSRF: IP حرفية/localhost/خاص/ميتاداتا/IPv6/IPv4-mapped/اسم يُحَلّ لداخلي (DNS rebinding)/منفذ/بيانات اعتماد/بروتوكول؛ التحويل لداخلي مرفوض؛ حدود الحجم والتحويلات", async () => {
  const pub = async () => [{ address: "93.184.216.34", family: 4 }];
  for (const bad of ["http://127.0.0.1/", "http://10.0.0.5/", "http://169.254.169.254/latest/meta-data/", "http://192.168.1.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://2130706433/", "http://0x7f.0.0.1/", "http://localhost/", "http://db.internal/", "http://printer.local/", "http://intranet/", "https://example.com:8080/", "https://example.com:22/", "ftp://example.com/", "file:///etc/passwd", "https://user:pw@example.com/", "javascript:alert(1)", "not a url"]) assert.ok(["ssrf_blocked", "bad_url"].includes(await code(() => validateTarget(bad, { resolve: pub }))), bad);
  for (const addr of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.0.9", "169.254.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fe80::1", "fc00::1", "::ffff:10.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "64:ff9b::7f00:1", "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "2002:c0a8:101::", "2001:0:4136:e378:8000:63bf:3fff:fdd2", "2001:db8::1", "::2"]) assert.equal(await code(() => validateTarget("https://rebind.example.com/", { resolve: async () => [{ address: addr, family: addr.includes(":") ? 6 : 4 }] })), "ssrf_blocked", addr);
  assert.equal(await code(() => validateTarget("https://mix.example.com/", { resolve: async () => [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.1", family: 4 }] })), "ssrf_blocked", "أي عنوان داخلي بين النتائج يمنع");
  assert.equal((await validateTarget("https://example.com/p?q=1", { resolve: pub })).address, "93.184.216.34"); assert.equal(await code(() => validateTarget("https://example.com/", { resolve: async () => [] })), "dns_failed");
  // الجالب: التحويل لعنوان داخلي، سلسلة تحويلات، الحجم، الاتصال المثبّت على العنوان المفحوص
  const seen = []; const mkReq = (script) => async (o) => { seen.push({ host: o.url.hostname, address: o.address }); return script(o); };
  const resolve = async (h) => (h === "evil.example.com" ? [{ address: "169.254.169.254", family: 4 }] : [{ address: "93.184.216.34", family: 4 }]);
  const toInternal = createSafeFetcher({ resolve, request: mkReq((o) => (o.url.hostname === "ok.example.com" ? { status: 302, headers: { location: "http://evil.example.com/steal" }, bytes: new Uint8Array() } : { status: 200, headers: {}, bytes: enc("SECRET") })) });
  assert.equal(await code(() => toInternal("https://ok.example.com/")), "ssrf_blocked"); assert.equal(seen.some((s) => s.host === "evil.example.com"), false, "لا اتصال بالهدف الداخلي أصلاً");
  const loop = createSafeFetcher({ resolve, maxRedirects: 3, request: mkReq((o) => ({ status: 301, headers: { location: "/next" + Math.random() }, bytes: new Uint8Array() })) }); assert.equal(await code(() => loop("https://ok.example.com/")), "too_many_redirects");
  const okf = createSafeFetcher({ resolve, request: mkReq(() => ({ status: 200, headers: { "content-type": "text/html" }, bytes: enc("hi") })) }); const g = await okf("https://ok.example.com/a"); assert.equal(g.status, 200); assert.equal(seen.at(-1).address, "93.184.216.34", "الاتصال مثبَّت على العنوان المفحوص");
  const tooBig = createSafeFetcher({ resolve, request: async () => { throw Object.assign(new Error("x"), { code: "too_large" }); } }); assert.equal(await code(() => tooBig("https://ok.example.com/")), "too_large");
  const slow = createSafeFetcher({ resolve, request: async () => { throw Object.assign(new Error("x"), { code: "timeout" }); } }); assert.equal(await code(() => slow("https://ok.example.com/")), "timeout");
  // الاستيراد الكامل: موقع يحوّل الصفحة الرئيسية إلى عنوان داخلي ⇒ يفشل ولا يسرّب
  const rd = fakeSite({ redirectTo: "http://169.254.169.254/latest/" }); const safe = createSafeFetcher({ resolve: async (h) => (h === "169.254.169.254" ? [{ address: "169.254.169.254", family: 4 }] : [{ address: "93.184.216.34", family: 4 }]), request: async (o) => { const r = await rd.fetcher(o.url.href, {}); return { status: r.status, headers: r.headers, bytes: r.bytes }; } });
  assert.equal(await code(() => analyzeWordPress({ kind: "url", url: "https://old.example.com/", fetcher: safe })), "ssrf_blocked");
});

/* ---------- المسارات عبر المنظومة الحقيقية ---------- */
async function world(opts = {}) {
  const s = await boot(tdir("wp-"), { apiLimits: { uploadsPerMinute: 100 }, accounts: ACC }); stacks.push(s);
  const routes = createWordPressRoutes({ state: s.state, storage: s.storage, jobs: s.jobs, fetcher: opts.fetcher || null, limits: opts.limits, now: () => NOW });
  const rl = new Map(), rate = (o, k, max) => { const a = (rl.get(o + k) || 0) + 1; rl.set(o + k, a); if (a > max) { const e = new Error("rate"); e.code = "rate_limited"; throw e; } };
  const call = async (tok, method, path, body, query) => {
    const m = /^\/v1\/projects\/([^/]+)\/wordpress(\/[^?]*)?$/.exec(path); if (!m) return s.api(tok, method, path, body);
    const own = await s.api(tok, "GET", `/v1/projects/${m[1]}`); if (own.status !== 200) return { status: own.status, json: s.J(own) };
    const who = { sub: JSON.parse(Buffer.from(tok.split(".")[1], "base64url")).sub };
    try { const seg = ["v1", "projects", m[1], "wordpress", ...(m[2] || "").split("/").filter(Boolean)]; const raw = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
      return await routes({ req: { method, path, query: query || {}, body: raw }, who, p: { id: m[1] }, seg, acct: { plan: "pro" }, mplan: () => "pro", rate });
    } catch (e) { return { status: { not_found: 404, rate_limited: 429, payload_too_large: 413 }[e.code] || (e.code?.startsWith("url_") || e.code === "ssrf_blocked" ? 422 : 400), json: { error: { code: e.code || "error", message: e.message } } }; }
  };
  const mk = async (tok, id) => { const r = await s.api(tok, "POST", "/v1/projects", { name: id, id }); assert.equal(r.status, 201, r.body.toString()); };
  const drain = async () => { let last = null; for (let i = 0; i < 10; i++) { const r = await s.jobs.runOnce(); if (!r) break; last = r; } return last; };
  return { s, call, mk, drain };
}
const P = (id) => `/v1/projects/${id}/wordpress`;

test("I5) دورة كاملة عبر المنظومة: رفع WXR ← تقرير ← معاينة (ملفات/صفحة/inline) ← اعتماد (يتطلب إقراراً للجزئي) ← نشر فعلي ← خدمة صفحة عربية ووسيط ← عدم تسرّب بيانات", async () => {
  const w = await world(); await w.mk(TA, "wp-ar");
  const up = await w.call(TA, "PUT", P("wp-ar") + "/upload", enc(arabicSiteWxr()), { kind: "wxr", canonicalBase: "https://new.example.org" }); assert.equal(up.status, 201, JSON.stringify(up.json)); const id = up.json.import.id; assert.match(id, /^wp[0-9a-f]{12}$/);
  assert.equal(up.json.import.status, "ready"); assert.equal(up.json.import.summary.status, "partial"); assert.equal(up.json.report.source.kind, "wxr"); assert.ok(up.json.report.limitations.length >= 6);
  const list = await w.call(TA, "GET", P("wp-ar") + "/imports"); assert.equal(list.json.imports.length, 1); assert.equal(list.json.imports[0].id, id);
  const rep = await w.call(TA, "GET", P("wp-ar") + `/imports/${id}`, null, { full: "1" }); assert.equal(rep.status, 200); assert.ok(rep.json.report.items.partial.length >= 1);
  const files = await w.call(TA, "GET", P("wp-ar") + `/imports/${id}/preview`); assert.equal(files.status, 200); assert.ok(files.json.files.some((f) => f.path === "index.html") && files.json.files.some((f) => f.path.startsWith("من-نحن")));
  const pg = await w.call(TA, "GET", P("wp-ar") + `/imports/${id}/preview/${encodeURI("من-نحن")}/`); assert.equal(pg.status, 200); assert.equal(pg.json.encoding, "utf8"); assert.match(pg.json.content, /<h2>رسالتنا<\/h2>/);
  const il = await w.call(TA, "GET", P("wp-ar") + `/imports/${id}/preview/index.html`, null, { inline: "1" }); assert.match(il.json.content, /<style>/); assert.doesNotMatch(il.json.content, /href="\/sb-assets\/style\.css"/); assert.match(il.json.content, /data-sb-path=/);
  for (const bad of ["../../../etc/passwd", "..%2f..%2fsecret", "nope.html"]) assert.equal((await w.call(TA, "GET", P("wp-ar") + `/imports/${id}/preview/${bad}`)).status, 404, bad);
  // الاعتماد يتطلب إقرار الجزئي
  const noAck = await w.call(TA, "POST", P("wp-ar") + `/imports/${id}/approve`, { subdomain: "wp-ar" }); assert.equal(noAck.status, 400); assert.equal(noAck.json.error.code, "partial_needs_ack");
  const ap = await w.call(TA, "POST", P("wp-ar") + `/imports/${id}/approve`, { subdomain: "wp-ar", acknowledgePartial: true }); assert.equal(ap.status, 202, JSON.stringify(ap.json)); assert.ok(ap.json.job.id); const job = await w.drain(); assert.equal(job.status, "succeeded", JSON.stringify(job));
  const home = await w.s.site("wp-ar.sabyor.com", "/"); assert.equal(home.status, 200); assert.match(home.body.toString(), /<html lang="ar" dir="rtl">/); assert.match(home.body.toString(), /متجر النور/);
  const about = await w.s.site("wp-ar.sabyor.com", `/${encodeURI("من-نحن")}/`); assert.equal(about.status, 200, "صفحة بمسار عربي تُخدَم فعلاً"); assert.match(about.body.toString(), /رسالتنا/);
  assert.equal((await w.s.site("wp-ar.sabyor.com", "/sb-assets/style.css")).status, 200); assert.equal((await w.s.site("wp-ar.sabyor.com", "/does-not-exist/")).status, 404); assert.equal((await w.s.site("wp-ar.sabyor.com", "/wp-config.php")).status, 404);
  const body = home.body.toString() + about.body.toString(); for (const bad of ["secret-admin", "visitor-private", "<script"]) assert.equal(body.includes(bad), false, bad);
  assert.ok(up.json.report.media.hotlinked.length >= 1 && body.includes("https://noor.example.org/wp-content/uploads/"), "بلا وسائط مرفوعة: تبقى روابط مباشرة للأصل ومُبلَّغ عنها (حدّ موثّق)");
  // بعد الاعتماد: لا حذف، ولا اعتماد ثانٍ
  assert.equal((await w.call(TA, "DELETE", P("wp-ar") + `/imports/${id}`)).json.error.code, "import_approved"); assert.equal((await w.call(TA, "POST", P("wp-ar") + `/imports/${id}/approve`, { subdomain: "wp-ar", acknowledgePartial: true })).json.error.code, "import_state");
});

test("I6) نجاح كامل لا يحتاج إقراراً؛ SQL/gz عبر الرفع؛ حذف استيراد غير معتمد؛ عزل بين مشروعين ومالكين؛ حدود الحجم والمعدل والنوع؛ ملف فاشل", async () => {
  const w = await world({ limits: { maxUploadBytes: 400000, uploadsPerMinute: 6, keepImports: 2 } }); await w.mk(TA, "wp-en"); await w.mk(TB, "wp-b");
  const a = await w.call(TA, "PUT", P("wp-en") + "/upload", enc(englishBlogWxr()), { kind: "wxr" }); assert.equal(a.status, 201); assert.equal(a.json.import.summary.status, "success");
  const ap = await w.call(TA, "POST", P("wp-en") + `/imports/${a.json.import.id}/approve`, { subdomain: "wp-en" }); assert.equal(ap.status, 202, JSON.stringify(ap.json)); assert.equal((await w.drain()).status, "succeeded"); assert.match((await w.s.site("wp-en.sabyor.com", "/")).body.toString(), /<html lang="en-US" dir="ltr">/);
  // عزل: المالك الآخر لا يرى ولا يعتمد ولا يحذف؛ المشروع الآخر لا يرى استيراد مشروعي
  const id = a.json.import.id; for (const [m, p] of [["GET", `/imports/${id}`], ["GET", `/imports/${id}/preview`], ["DELETE", `/imports/${id}`], ["POST", `/imports/${id}/approve`]]) assert.equal((await w.call(TB, m, P("wp-en") + p, m === "POST" ? { subdomain: "x" } : undefined)).status, 404, "مالك آخر " + m + p);
  assert.equal((await w.call(TB, "GET", P("wp-b") + `/imports/${id}`)).status, 404, "مشروع آخر لنفس المالك لا يصل لاستيراد غيره"); assert.deepEqual((await w.call(TB, "GET", P("wp-b") + "/imports")).json.imports, []);
  // SQL gz + حذف غير معتمد
  const d = mysqlDump({ prefix: "wp_" }), s1 = await w.call(TB, "PUT", P("wp-b") + "/upload", Buffer.from(d.gz), { kind: "sql" }); assert.equal(s1.status, 201, JSON.stringify(s1.json)); assert.equal((await w.call(TB, "DELETE", P("wp-b") + `/imports/${s1.json.import.id}`)).status, 200); assert.equal((await w.call(TB, "GET", P("wp-b") + `/imports/${s1.json.import.id}`)).status, 404);
  // تحقق المدخلات
  assert.equal((await w.call(TB, "PUT", P("wp-b") + "/upload", enc("x"), { kind: "exe" })).json.error.code, "bad_request"); assert.equal((await w.call(TB, "PUT", P("wp-b") + "/upload", enc("x"), { kind: "url" })).json.error.code, "bad_request");
  const junk = await w.call(TB, "PUT", P("wp-b") + "/upload", enc("<rss><nope/></rss>"), { kind: "wxr" }); assert.equal(junk.status, 400); assert.equal(junk.json.error.code, "not_wxr"); assert.equal((await w.call(TB, "GET", P("wp-b") + "/imports")).json.imports.length, 0, "الملف غير الصالح لا يُسجَّل");
  assert.equal((await w.call(TB, "PUT", P("wp-b") + "/upload", Buffer.alloc(500000, 65), { kind: "wxr" })).status, 413);
  assert.equal((await w.call(TB, "PUT", P("wp-b") + "/upload", enc(englishBlogWxr()), { kind: "wxr", canonicalBase: "javascript:alert(1)" })).json.error.code, "bad_request");
  assert.equal((await w.call(TB, "PUT", P("wp-b") + "/upload", enc(englishBlogWxr()), { kind: "wxr" })).status, 429, "الحد 6/دقيقة (كل محاولة تُحسب)");
  assert.equal((await w.call(TB, "POST", P("wp-b") + "/imports", { url: "https://x.example.com/" })).json.error.code, "url_import_disabled", "بلا جالب: معطّل صراحةً لا صامتاً");
  assert.equal((await w.call(TA, "GET", P("wp-en") + "/nothing")).status, 404);
});

test("I7) استيراد رابط عبر المسار: يعمل مع جالب وهمي، يرفض SSRF ورابطاً سيئاً، يسجّل التقرير، ويُنشَر موقعاً صالحاً", async () => {
  const site = fakeSite(); const w = await world({ fetcher: site.fetcher, limits: { urlPerMinute: 20 } }); await w.mk(TA, "wp-url");
  const bad = await w.call(TA, "POST", P("wp-url") + "/imports", { url: "javascript:alert(1)" }); assert.equal(bad.status, 400); assert.equal((await w.call(TA, "POST", P("wp-url") + "/imports", {})).status, 400); assert.equal((await w.call(TA, "POST", P("wp-url") + "/imports", { url: "https://user:pw@old.example.com/" })).status, 400); assert.equal((await w.call(TA, "POST", P("wp-url") + "/imports", { url: "file:///etc/passwd" })).status, 400);
  const ok = await w.call(TA, "POST", P("wp-url") + "/imports", { url: site.host + "/", maxPages: 50 }); assert.equal(ok.status, 201, JSON.stringify(ok.json)); assert.equal(ok.json.import.kind, "url"); assert.equal(ok.json.report.crawl.mode, "rest"); assert.ok(ok.json.report.items.imported.length + ok.json.report.items.partial.length >= 3);
  assert.equal(ok.json.import.summary.verifyOk, true, JSON.stringify(ok.json.report.verify?.failed)); const ap = await w.call(TA, "POST", P("wp-url") + `/imports/${ok.json.import.id}/approve`, { subdomain: "wp-url", acknowledgePartial: true }); assert.equal(ap.status, 202, JSON.stringify(ap.json)); assert.equal((await w.drain()).status, "succeeded");
  assert.match((await w.s.site("wp-url.sabyor.com", "/about/")).body.toString(), /نبذة عن الشركة/); assert.equal((await w.s.site("wp-url.sabyor.com", "/wp-content/uploads/2024/03/hero-300x200.jpg")).status, 200);
  const ssrf = createSafeFetcher({ resolve: async () => [{ address: "10.0.0.7", family: 4 }], request: async () => ({ status: 200, headers: {}, bytes: enc("x") }) }); const w2 = await world({ fetcher: ssrf, limits: { urlPerMinute: 20 } }); await w2.mk(TA, "wp-ssrf");
  const r = await w2.call(TA, "POST", P("wp-ssrf") + "/imports", { url: "https://intranet.example.com/" }); assert.equal(r.status, 422); assert.equal(r.json.error.code, "ssrf_blocked"); assert.deepEqual((await w2.call(TA, "GET", P("wp-ssrf") + "/imports")).json.imports, [], "الفاشل بفحص الشبكة لا يُسجَّل");
});
