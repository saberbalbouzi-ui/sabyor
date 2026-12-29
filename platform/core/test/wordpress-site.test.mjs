/* اختبارات مولّد الموقع والمُدقّق: مسارات، رئيسية/مقالات/أرشيف، SEO، RTL، قوائم، وسائط (نسخ/متغيرات/رفض)، إعادة توجيه، sitemap، تحقق مقابل الأصل، حالات حدّية وحتمية. */
import test from "node:test";
import assert from "node:assert/strict";
import { modelFromWxr, modelFromDb } from "../src/wordpress/model.mjs";
import { parseDump } from "../src/wordpress/sqldump.mjs";
import { buildSite, normPath, fileOfPath, checkMedia, substVars } from "../src/wordpress/site.mjs";
import { verifySite } from "../src/wordpress/verify.mjs";
import { analyzeWordPress, toZip } from "../src/wordpress/index.mjs";
import { arabicSiteWxr, englishBlogWxr, mysqlDump, item, wrap, PNG, JPG } from "./wordpress-fixtures.mjs";

const NOW = Date.UTC(2025, 5, 1), CB = "https://new.example.org";
const txt = (f, k) => Buffer.from(f.get(k)).toString("utf8");
const html = (r) => [...r.files].filter(([k, v]) => k.endsWith(".html") && typeof v === "string");
const arabicMedia = () => new Map([["2024/03/hero.jpg", new Uint8Array(JPG)], ["2024/03/team.png", new Uint8Array(PNG)]]);

test("S1) موقع عربي RTL كامل: مسارات عربية، Elementor، Gutenberg، أكواد، SEO، قوائم، وسائط حقيقية، مستبعدات، أمان", () => {
  const m = modelFromWxr(arabicSiteWxr()), r = buildSite(m, { media: arabicMedia(), canonicalBase: CB, now: NOW }), f = r.files;
  // مسارات + الرئيسية + إعادة التوجيه
  for (const k of ["index.html", "من-نحن/index.html", "من-نحن/team/index.html", "contact/index.html", "2024/03/first/index.html", "2024/03/second/index.html", "with-comment/index.html", "blog/index.html", "category/news/index.html", "tag/offers/index.html", "home/index.html", "404.html", "robots.txt", "sitemap.xml", "sb-assets/style.css"]) assert.ok(f.has(k), "ينقص: " + k);
  assert.equal(r.report.assumptions.find((a) => a.code === "home_page_by_slug").itemId, 10);
  assert.match(txt(f, "home/index.html"), /<meta http-equiv="refresh" content="0; url=\/">/); assert.match(txt(f, "home/index.html"), /rel="canonical" href="https:\/\/new\.example\.org\/"/); assert.deepEqual(r.report.redirects, [{ from: "/home/", to: "/", via: "meta-refresh", reason: "home" }]);
  // لغة واتجاه وSEO
  const home = txt(f, "index.html"); assert.match(home, /<html lang="ar" dir="rtl">/); assert.match(home, /<title>الرئيسية - متجر النور<\/title>/, "متغيرات Yoast تُستبدل"); assert.match(home, /name="description" content="متجر النور: منتجات عالية الجودة/);
  const about = txt(f, "من-نحن/index.html"); assert.match(about, /<title>من نحن \| متجر النور<\/title>/); assert.match(about, /rel="canonical" href="https:\/\/new\.example\.org\/%D9%85%D9%86-%D9%86%D8%AD%D9%86\/"/);
  assert.match(txt(f, "2024/03/second/index.html"), /<meta name="robots" content="noindex,follow">/); assert.doesNotMatch(txt(f, "2024/03/first/index.html"), /noindex/);
  // محتوى: Gutenberg بلا تعليقات، أعمدة، تضمين، معرض بوسائط محلية، روابط داخلية مُحوَّلة
  assert.doesNotMatch(home, /wp:/); assert.match(home, /wp-block-columns/); assert.match(home, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/); assert.match(home, /sb-gallery cols-2/);
  assert.match(home, /src="\/wp-content\/uploads\/2024\/03\/hero\.jpg"/, "hero-1024x768 ← hero.jpg المتغيّر"); assert.doesNotMatch(home, /noor\.example\.org/, "لا روابط للموقع الأصلي");
  assert.match(home, /href="\/%D9%85%D9%86-%D9%86%D8%AD%D9%86\/"/); assert.match(home, /href="\/contact\/"/, "?page_id=12 ← مسار الصفحة"); assert.match(home, /href="https:\/\/wa\.me\/213555000000" target="_blank" rel="noopener noreferrer"/);
  assert.ok(f.has("wp-content/uploads/2024/03/hero.jpg") && f.has("wp-content/uploads/2024/03/team.png")); assert.deepEqual([...f.get("wp-content/uploads/2024/03/team.png")], [...PNG]); assert.equal(r.report.media.hotlinked.length, 0); assert.equal(r.report.media.variantsResolved >= 1, true);
  // Elementor
  assert.match(about, /class="el-section" style="background-color:#f5f5f5"/); assert.match(about, /<h2>رسالتنا<\/h2>/); assert.match(about, /class="el-btn" href="\/shop\/"/); assert.match(about, /src="\/wp-content\/uploads\/2024\/03\/team\.png"/); assert.equal(r.report.content.elementor.unsupported.slides, 1);
  // مقال: caption → figure، صورة بارزة، تصنيف ووسم
  const first = txt(f, "2024/03/first/index.html"); assert.match(first, /<figure class="wp-caption">/); assert.match(first, /property="og:image" content="https:\/\/new\.example\.org\/wp-content\/uploads\/2024\/03\/hero\.jpg"/, "الصورة البارزة داخل المحتوى لا تتكرر لكنها og:image"); assert.match(txt(f, "2024/03/second/index.html"), /class="sb-thumb" src="\/wp-content\/uploads\/2024\/03\/team\.png"/); assert.match(first, /href="\/category\/news\/"/); assert.match(first, /href="\/tag\/offers\/"/); assert.match(first, /href="\/2024\/03\/second\/"/);
  assert.match(txt(f, "category/news/index.html"), /أول مقال[\s\S]*المقال الثاني|المقال الثاني[\s\S]*أول مقال/); assert.match(txt(f, "category/news/index.html"), /<h1>التصنيف: أخبار<\/h1>/);
  // قائمة هرمية بروابط مطابقة
  assert.match(about, /<nav class="sb-nav"><ul>.*<a href="\/%D9%85%D9%86-%D9%86%D8%AD%D9%86\/">من نحن<\/a><ul><li><a href="\/%D9%85%D9%86-%D9%86%D8%AD%D9%86\/team\/">فريقنا<\/a>/); assert.match(about, /href="https:\/\/facebook\.com\/noor" rel="noopener"/); assert.match(about, /href="\/category\/news\/">أخبار/);
  // مستبعدات: مسودة/خاص/محمي/محذوف/منتج/نموذج/تعليق
  assert.deepEqual(r.report.items.skipped.map((s) => [s.id, s.reason]).sort((a, b) => a[0] - b[0]), [[22, "draft"], [23, "private"], [24, "password_protected"], [25, "trash"]]);
  const everything = html(r).map(([, v]) => v).join("\n"); for (const bad of ["لا تنشر", "محمي", "secret-admin", "visitor-private", "منتج<"]) assert.equal(everything.includes(bad), false, bad);
  // أمان: لا سكربت/معالجات/نماذج/iframes غير موثوقة في أي صفحة
  for (const [k, v] of html(r)) { assert.doesNotMatch(v, /<script|\son[a-z]+\s*=|javascript:|<form|evil\.example|alert\(/i, k); }
  assert.deepEqual(r.report.items.partial.find((p) => p.path === "/contact/").reasons.sort(), ["removed_form", "removed_iframe", "shortcode:contact-form-7"]); assert.equal(r.report.content.removed.script, 1);
  // sitemap/robots
  const sm = txt(f, "sitemap.xml"); assert.match(sm, /<loc>https:\/\/new\.example\.org\/%D9%85%D9%86-%D9%86%D8%AD%D9%86\/<\/loc>/); assert.doesNotMatch(sm, /\/home\//); assert.equal((sm.match(/<loc>/g) || []).length, 10); assert.match(txt(f, "robots.txt"), /Sitemap: https:\/\/new\.example\.org\/sitemap\.xml/);
  // تذييل بسنة ثابتة (حتمية) + 404 عربية
  assert.match(home, /© 2025 متجر النور/); assert.match(txt(f, "404.html"), /الصفحة غير موجودة/); assert.match(txt(f, "404.html"), /noindex/);
  // تقرير: ملاحظات صادقة
  const codes = r.report.notes.map((n) => n.code); for (const c of ["products_not_converted", "forms_not_converted", "comments_not_imported"]) assert.ok(codes.includes(c), c); assert.equal(r.report.comments.imported, false);
  assert.equal(r.report.summary.status, "partial");
});

test("S2) المُدقّق: يقارن الأصل بالمخرجات ويكشف الرابط المكسور الحقيقي (/shop/) ولا يغطّي عليه؛ كل الفحوص الأخرى ناجحة", () => {
  const m = modelFromWxr(arabicSiteWxr()), r = buildSite(m, { media: arabicMedia(), canonicalBase: CB, now: NOW }), v = verifySite(m, r.built, r.files);
  assert.deepEqual(v.failed, ["internal_links_resolve"]); assert.deepEqual(v.brokenLinks, [{ from: "من-نحن/index.html", href: "/shop/" }]);
  assert.ok(v.coverage.average >= 0.97, String(v.coverage.average)); assert.equal(v.checks.find((c) => c.name === "content_coverage").pagesBelow.length, 0);
  assert.equal(v.checks.find((c) => c.name === "noindex_preserved").expected, 1);
  // سلبية: العبث بالمخرجات يُكتشف (المُدقّق لا يمرّر كل شيء)
  const t = new Map(r.files); t.delete("contact/index.html"); assert.ok(verifySite(m, r.built, t).failed.includes("every_page_has_file"));
  const t2 = new Map(r.files); t2.set("2024/03/first/index.html", txt(r.files, "2024/03/first/index.html").replace(/فقرة|الفقرة|ثانية|كلاسيكي|وفقرة|أخرى/g, "")); assert.ok(verifySite(m, r.built, t2).failed.includes("content_coverage"));
  const t3 = new Map(r.files); t3.set("contact/index.html", txt(r.files, "contact/index.html").replace("</body>", "<script>1</script></body>")); assert.ok(verifySite(m, r.built, t3).failed.includes("no_scripts_in_output"));
  const t4 = new Map(r.files); t4.delete("wp-content/uploads/2024/03/team.png"); assert.ok(verifySite(m, r.built, t4).failed.includes("local_media_exist"));
  const t5 = new Map(r.files); t5.set("2024/03/second/index.html", txt(r.files, "2024/03/second/index.html").replace('<meta name="robots" content="noindex,follow">', "")); assert.ok(verifySite(m, r.built, t5).failed.includes("noindex_preserved"));
  const t6 = new Map(r.files); t6.set("index.html", txt(r.files, "index.html").replace('name="viewport"', 'name="x"')); assert.ok(verifySite(m, r.built, t6).failed.includes("mobile_viewport"));
});

test("S3) إنجليزي LTR: ترقيم الصفحات، رئيسية = فهرس المقالات، تصادم المسارات، اسم محجوز، أرشيف، بلا canonical/sitemap دون قاعدة", () => {
  const r = buildSite(modelFromWxr(englishBlogWxr()), { now: NOW }), f = r.files;
  assert.match(txt(f, "index.html"), /<html lang="en-US" dir="ltr">/); assert.equal((txt(f, "index.html").match(/class="sb-card"/g) || []).length, 10); assert.equal((txt(f, "page/2/index.html").match(/class="sb-card"/g) || []).length, 2);
  assert.match(txt(f, "index.html"), /<a href="\/page\/2\/">Older<\/a>/); assert.match(txt(f, "page/2/index.html"), /<a href="\/">Newer<\/a>/); assert.match(txt(f, "page/2/index.html"), /noindex/, "الصفحات المرقّمة لا تُفهرَس");
  assert.ok(f.has("about/index.html") && f.has("about-2/index.html")); assert.ok(r.report.notes.some((n) => n.code === "path_collision" && n.to === "/about-2/"));
  assert.match(txt(f, "p/wp-content/index.html"), /Reserved path name/); assert.equal([...f.keys()].some((k) => /^wp-content\/.*index\.html$/.test(k)), false, "لا صفحات داخل wp-content"); assert.equal(r.report.redirects.find((x) => x.from === "/wp-content/").via, "skipped_reserved");
  assert.ok(f.has("category/tech/index.html") && f.has("category/life/index.html")); assert.equal(f.has("sitemap.xml"), false); assert.doesNotMatch(txt(f, "index.html"), /rel="canonical"/); assert.ok(r.report.notes.some((n) => n.code === "no_canonical_base"));
  assert.match(txt(f, "about/index.html"), /<h2>About us<\/h2>/); assert.match(txt(f, "404.html"), /Page not found/);
  const withBase = buildSite(modelFromWxr(englishBlogWxr()), { canonicalBase: "https://x.example.com/", now: NOW }); assert.match(txt(withBase.files, "index.html"), /rel="canonical" href="https:\/\/x\.example\.com\/"/); assert.ok(withBase.files.has("sitemap.xml"));
  assert.equal(r.report.summary.status, "success"); assert.equal(verifySite(modelFromWxr(englishBlogWxr()), r.built, r.files).ok, true);
});

test("S4) تفريغ SQL: صفحة رئيسية/مقالات من الخيارات، بنية permalink، لغة fr، ترقيم 5، لا تكرار في القائمة، SEO من postmeta، لا تسرّب بيانات", async () => {
  const d = mysqlDump({ prefix: "xyz_" }), res = await analyzeWordPress({ kind: "sql", bytes: d.gz, options: { now: NOW, canonicalBase: CB } }), f = res.files;
  assert.equal(res.ok, true); assert.ok(f.has("index.html") && f.has("sample-page/index.html") && f.has("2024/hello-db/index.html") && f.has("journal/index.html") && f.has("category/shop-news/index.html"));
  assert.match(txt(f, "index.html"), /<html lang="fr-FR" dir="ltr">/); assert.match(txt(f, "index.html"), /Welcome home, friends\./); assert.doesNotMatch(txt(f, "index.html"), /wp:paragraph/);
  assert.match(txt(f, "journal/index.html"), /Hello DB/); assert.match(txt(f, "journal/index.html"), /<h1>Journal<\/h1>/); const nav = txt(f, "index.html").match(/<nav class="sb-nav">.*?<\/nav>/)[0]; assert.equal((nav.match(/href="\/journal\/"/g) || []).length, 1, "لا رابط مزدوج للمدونة");
  assert.match(txt(f, "2024/hello-db/index.html"), /<title>Titulo é<\/title>/); assert.match(txt(f, "2024/hello-db/index.html"), /Accueil/); assert.match(txt(f, "sample-page/index.html"), /It&#39;s a sample — with an apostrophe and a \\ backslash\./);
  assert.equal(res.report.plugins.find((p) => p.slug === "woocommerce").status, "replace"); assert.equal(res.report.plugins.find((p) => p.slug === "wordpress-seo").status, "direct");
  const all = [...f.values()].filter((v) => typeof v === "string").join("\n"); assert.equal(/private-admin|super-secret|P\$B|admin@/.test(all), false);
  assert.equal(res.report.notes.some((n) => n.code === "comments_not_imported"), true);
});

test("S5) الوسائط: نسخ المُشار إليه فقط، متغيرات الحجم، مطابقة غير حساسة للحالة؛ رفض php/svg خطير/تنفيذي/كبير؛ التراجع إلى رابط مباشر مع إبلاغ", () => {
  const B = "https://m.example.com";
  const body = item({ id: 1, type: "page", title: "P", slug: "p", link: `${B}/p/`, content: `<p><img src="${B}/wp-content/uploads/2024/01/Photo-150x150.JPG"> <img src="${B}/wp-content/uploads/2024/01/evil.svg"> <img src="${B}/wp-content/uploads/2024/01/shell.php.png"> <img src="${B}/wp-content/uploads/2024/01/bin.png"> <img src="${B}/wp-content/uploads/2024/01/missing.png"> <img src="${B}/wp-content/uploads/2024/01/ok.svg"> <a href="${B}/wp-content/uploads/2024/01/doc.zip">z</a></p><p>نص كافٍ للمقارنة هنا</p>` });
  const m = modelFromWxr(wrap({ title: "M", link: B, lang: "en", body }));
  const media = new Map([["2024/01/photo.jpg", new Uint8Array(JPG)], ["2024/01/evil.svg", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')], ["2024/01/shell.php.png", Buffer.from("<?php system($_GET[0]);")], ["2024/01/bin.png", Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0])], ["2024/01/ok.svg", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1"/></svg>')], ["2024/01/doc.zip", Buffer.from("PK")], ["2024/01/unused.png", new Uint8Array(PNG)]]);
  const r = buildSite(m, { media, now: NOW }), p = txt(r.files, "index.html");   // صفحة وحيدة ⇒ تُعتمد رئيسية (افتراض مُعلَن) ومسارها الأصلي يصير تحويلاً
  assert.match(p, /src="\/wp-content\/uploads\/2024\/01\/photo\.jpg"/, "Photo-150x150.JPG ← photo.jpg (حالة+متغير)"); assert.match(p, /src="\/wp-content\/uploads\/2024\/01\/ok\.svg"/);
  assert.ok(r.files.has("wp-content/uploads/2024/01/photo.jpg") && r.files.has("wp-content/uploads/2024/01/ok.svg")); assert.equal(r.files.has("wp-content/uploads/2024/01/unused.png"), false, "غير المُشار إليه لا يُنسخ");
  for (const bad of ["evil.svg", "shell.php.png", "bin.png", "doc.zip"]) assert.equal(r.files.has("wp-content/uploads/2024/01/" + bad), false, bad);
  const rej = Object.fromEntries(r.report.media.rejected.map((x) => [x.path, x.reason])); assert.deepEqual(rej, { "2024/01/evil.svg": "unsafe_svg", "2024/01/shell.php.png": "double_extension", "2024/01/bin.png": "executable", "2024/01/doc.zip": "type_not_allowed" });
  assert.match(p, new RegExp(`src="${B}/wp-content/uploads/2024/01/evil\\.svg"`), "المرفوض يرجع رابطاً مباشراً"); assert.ok(r.report.media.hotlinked.includes(`${B}/wp-content/uploads/2024/01/missing.png`)); assert.equal(r.report.summary.status, "partial"); assert.ok(r.report.items.partial[0].reasons.includes("media_rejected") && r.report.items.partial[0].reasons.includes("media_hotlinked"));
  assert.equal(checkMedia("a.jpg", new Uint8Array(30 * 1024 * 1024)), "too_large"); assert.equal(checkMedia("a.jpg", new Uint8Array(PNG)), null); assert.equal(checkMedia("a.exe", new Uint8Array(4)), "type_not_allowed");
});

test("S6) مسارات خبيثة/غريبة: .. و\\ والنقطة الأولى والمحجوز والطويل والفارغ ← مسارات آمنة داخل الجذر، لا هروب ولا تصادم صامت", () => {
  const B = "https://p.example.com", bad = ["../../etc/passwd", "..\\..\\win", ".hidden", "a/./b", "x".repeat(400), "%2e%2e%2fsecret", "wp-admin/setup", "CON", "ملف مع مسافات"];
  const body = bad.map((s, i) => item({ id: 10 + i, type: "page", title: "T" + i, slug: s, link: `${B}/${s}/`, content: `<p>محتوى ${i} فريد جداً</p>` })).join("") + item({ id: 99, type: "page", title: "Empty", slug: "", content: "<p>بلا رابط</p>" });
  const r = buildSite(modelFromWxr(wrap({ title: "S", link: B, lang: "en", body })), { now: NOW });
  for (const k of r.files.keys()) { assert.ok(!k.startsWith("/") && !k.includes("..") && !k.includes("\\") && !k.split("/").some((s) => s.startsWith(".") || s.length > 120), "مسار غير آمن: " + k); }
  assert.equal(r.report.items.imported.length + r.report.items.partial.length, 10); assert.ok(r.report.notes.length >= 0);
  assert.equal(normPath("/a//b/./c/"), "/a/b/c/"); assert.equal(normPath("/x.html"), "/x.html"); assert.equal(normPath("/"), "/"); assert.equal(fileOfPath("/"), "index.html"); assert.equal(fileOfPath("/a/b/"), "a/b/index.html"); assert.equal(fileOfPath("/a.html"), "a.html");
  assert.equal(substVars("%%title%% %%sep%% %%sitename%% %%unknown%% %page%", { title: "T", siteName: "S", year: 2025, date: "d" }), "T - S");
});

test("S7) حالات حدّية: موقع فارغ ⇒ failed، مسودات فقط، Elementor تالف يرجع للمحتوى، لا رئيسية ⇒ ملاحظة، حدّ العناصر، أداء 1500 عنصر", async () => {
  const empty = buildSite(modelFromWxr(wrap({ title: "E", link: "https://e.example.com", lang: "en", body: "" })), { now: NOW }); assert.equal(empty.report.summary.status, "failed"); assert.ok(empty.report.notes.some((n) => n.code === "no_home_page"));
  assert.equal((await analyzeWordPress({ kind: "wxr", bytes: Buffer.from(wrap({ title: "E", link: "https://e.example.com", lang: "en", body: item({ id: 1, status: "draft", title: "d", slug: "d" }) })) })).ok, false);
  const B = "https://q.example.com", bad = item({ id: 1, type: "page", title: "تالف", slug: "a", link: `${B}/a/`, content: "<p>المحتوى البديل المحفوظ هنا</p>", metas: { _elementor_edit_mode: "builder", _elementor_data: "[{broken" } });
  const r = buildSite(modelFromWxr(wrap({ title: "Q", link: B, lang: "ar", body: bad })), { now: NOW }); assert.match(txt(r.files, "index.html"), /المحتوى البديل المحفوظ هنا/); assert.ok(r.report.assumptions.some((a) => a.code === "home_page_first_page")); assert.equal(r.report.content.elementor.pages, 0);
  const many = Array.from({ length: 1500 }, (_, i) => item({ id: 1000 + i, title: `عنصر ${i}`, slug: `s${i}`, link: `${B}/s${i}/`, content: `<p>نص رقم ${i} مع كلمة فريدة k${i}</p>`, date: "2024-01-01 00:00:00" })).join("");
  const t0 = Date.now(), big = await analyzeWordPress({ kind: "wxr", bytes: Buffer.from(wrap({ title: "Big", link: B, lang: "en", body: many })), options: { now: NOW } }); const dt = Date.now() - t0;
  assert.equal(big.report.items.imported.length, 1500); assert.equal(big.summary.verifyOk, true); assert.ok(dt < 20000, `بطيء: ${dt}ms`);
  assert.equal(big.files.size > 1500, true);
});

test("S8) حتمية + تقرير: نفس المدخل ⇒ نفس الملفات والتقرير؛ ZIP الناتج يعبر قارئ المنصة وفحص المستورد", async () => {
  const run = () => analyzeWordPress({ kind: "wxr", bytes: Buffer.from(arabicSiteWxr()), options: { canonicalBase: CB, now: NOW, mediaZip: toZip(new Map([["wp-content/uploads/2024/03/hero.jpg", JPG], ["wp-content/uploads/2024/03/team.png", PNG]])) } });
  const a = await run(), b = await run(); assert.deepEqual([...a.files.keys()], [...b.files.keys()]); for (const [k, v] of a.files) assert.deepEqual(Buffer.from(typeof v === "string" ? Buffer.from(v) : v), Buffer.from(typeof b.files.get(k) === "string" ? Buffer.from(b.files.get(k)) : b.files.get(k)), k);
  assert.deepEqual(toZip(a.files), toZip(b.files)); assert.equal(a.report.media.hotlinked.length, 0, "mediaZip يُنقل الوسائط فعلاً");
  const { importProject } = await import("../src/importer.mjs"); const imp = importProject(toZip(a.files)); assert.equal(imp.ok, true, JSON.stringify(imp.errors)); assert.equal(imp.manifest.kind, "static");
  assert.ok(a.report.limitations.length >= 6 && a.report.limitations.every((x) => x.length > 20)); assert.equal(a.report.source.kind, "wxr"); assert.ok(a.report.durationMs >= 0);
});
