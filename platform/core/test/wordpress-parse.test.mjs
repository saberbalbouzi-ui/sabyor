/* اختبارات وحدات استيراد WordPress: XML (XXE/DTD/Billion-Laughs/عمق)، التنقية (XSS/svg/style/iframe)، تفريغ MySQL، النموذج (SEO/قوائم/حالات)، المحتوى (كتل/أكواد/تضمين)، Elementor، الإضافات. لا شبكة. */
import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { parseXml, kids, first, txt } from "../src/wordpress/xml.mjs";
import { sanitize, htmlToText, autop, safeUrl, safeStyle } from "../src/wordpress/html.mjs";
import { parseDump, decodeDump, phpUnserialize, phpStrings } from "../src/wordpress/sqldump.mjs";
import { modelFromWxr, modelFromDb, seoFromMeta, publicReason } from "../src/wordpress/model.mjs";
import { convertContent, embedUrl, parseAttrs } from "../src/wordpress/content.mjs";
import { convertElementor } from "../src/wordpress/elementor.mjs";
import { analyzePlugins } from "../src/wordpress/plugins.mjs";
import { toZip } from "../src/wordpress/zipwrite.mjs";
import { readZip } from "../src/zip.mjs";
import { arabicSiteWxr, mysqlDump } from "./wordpress-fixtures.mjs";

const code = (fn) => { try { fn(); } catch (e) { return e.code || e.message; } return null; };

test("W1) XML: عربي + CDATA + كيانات + مسافات أسماء؛ يرفض DTD/ENTITY/XXE/Billion-Laughs/عمق مفرط/ملف أكبر من الحد", () => {
  const d = parseXml(`<?xml version="1.0" encoding="UTF-8"?><r xmlns:wp="x"><wp:a b="1 &amp; 2">أهلاً &lt;x&gt; &#1575;&#x644;</wp:a><c><![CDATA[<p>خام & ]]></c></r>`);
  assert.equal(txt(d, "wp:a"), "أهلاً <x> ال"); assert.equal(first(d, "wp:a").attrs.b, "1 & 2"); assert.equal(txt(d, "c"), "<p>خام & ");
  assert.equal(code(() => parseXml(`<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><r>&x;</r>`)), "xml_dtd_forbidden");
  assert.equal(code(() => parseXml(`<!DOCTYPE r [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;">]><r>&b;</r>`)), "xml_dtd_forbidden");
  assert.equal(code(() => parseXml("<r>" + "<a>".repeat(200) + "</a>".repeat(200) + "</r>")), "xml_limits");
  assert.equal(code(() => parseXml("<r><a></b></r>")), "xml_mismatch");
  assert.equal(code(() => parseXml("<r><a>")), "xml_unclosed");
  assert.equal(code(() => parseXml("x".repeat(100), { maxBytes: 10 })), "xml_too_large");
  assert.equal(code(() => parseXml("<r>" + "<i/>".repeat(50) + "</r>", { maxNodes: 20 })), "xml_limits");
  assert.equal(code(() => parseXml("")), "xml_empty");
  assert.equal(txt(parseXml("<r><v>&#0; &#xD800; &bogus;</v></r>"), "v").includes("\u0000"), false, "رموز غير صالحة لا تُفكّ");
});

test("W2) التنقية: لا script/handlers/javascript:/data:html/form/iframe غير موثوق/svg/style خطير؛ يحفظ المحتوى المشروع ويحصي المحذوف", () => {
  const bad = `<p onclick="x()" style="position:fixed;background:url(javascript:alert(1));color:red">a<script>alert(1)</script></p><a href="javascript:alert(1)">j</a><a href="  JaVaScRiPt:alert(2)">j2</a><a href="data:text/html;base64,PHNjcmlwdD4=">d</a><a href="https://ok.example/x" target="_blank">ok</a><img src="x" onerror="y()"><img src="data:image/png;base64,AAAA" alt="i"><iframe src="https://evil.example/"></iframe><iframe src="https://www.youtube.com/embed/abc"></iframe><form action="/x"><input name="q"></form><svg onload="z()"><script>1</script></svg><style>body{display:none}</style><object data="x"></object><math><mi>x</mi></math><textarea>t</textarea><b>bold</b><!-- c -->`;
  const { html, removed } = sanitize(bad);
  for (const re of [/<script/i, /onclick|onerror|onload/i, /javascript:/i, /data:text\/html/i, /<form/i, /<svg/i, /<style/i, /<object/i, /evil\.example/, /position:\s*fixed/i, /<textarea/i, /<math/i, /<!--/]) assert.doesNotMatch(html, re, String(re));
  assert.match(html, /href="https:\/\/ok\.example\/x" target="_blank" rel="noopener noreferrer"/); assert.match(html, /<b>bold<\/b>/); assert.match(html, /src="data:image\/png;base64,AAAA"/); assert.match(html, /youtube\.com\/embed\/abc/);
  assert.ok(removed.script >= 1 && removed.form === 1 && removed.eventAttrs >= 2 && removed.iframe >= 1 && removed.badUrls >= 2, JSON.stringify(removed));
  assert.ok(!safeUrl("javascript:alert(1)")); assert.equal(safeUrl("//evil.example/x"), "//evil.example/x"); assert.ok(!safeUrl("data:image/svg+xml;base64,AA", { img: true }), "svg data لا يُسمح");
  assert.equal(safeStyle("color:red;position:fixed;behavior:url(x)").includes("position"), false); assert.match(safeStyle("color:red;text-align:center"), /color:red/);
  assert.equal(htmlToText("<p>أ<b>ب</b></p><script>x</script><p>ج</p>"), "أب ج");
  assert.equal(autop("سطر1\nسطر2\n\n<div>كتلة</div>\n\nأخير").split("<p>").length - 1, 2);
});

test("W3) تفريغ MySQL: INSERT ممتد، هروب \\' و\\\\ و\\n، hex، NULL، بادئة مخصصة، .gz، صف متعدد الأسطر، لا يقرأ جدول المستخدمين، يمنع قنبلة gz", () => {
  const d = mysqlDump({ prefix: "xyz_" }), p = parseDump(d.sql);
  assert.equal(p.prefix, "xyz_"); assert.equal(p.tables.posts.length, 6); assert.equal(p.tables.users, undefined, "لا جدول مستخدمين");
  const sample = p.tables.posts.find((r) => r.post_name === "sample-page"); assert.match(sample.post_content, /It's a sample — with an apostrophe and a \\ backslash\.\nSecond line/);
  const meta = p.tables.postmeta.find((r) => r.meta_key === "_yoast_wpseo_title"); assert.equal(meta.meta_value, "Titulo é");
  assert.equal(p.tables.postmeta.find((r) => r.meta_key === "_yoast_wpseo_metadesc").meta_value, null);
  assert.equal(JSON.stringify(p).includes("super-secret"), false); assert.equal(JSON.stringify(p).includes("private-admin"), false);
  assert.deepEqual(parseDump(decodeDump(d.gz)).tables.posts.map((r) => r.ID), p.tables.posts.map((r) => r.ID));
  // صف بسطر جديد حرفي (بعض الأدوات لا تهرّبه) + عمود INSERT صريح
  const raw = "CREATE TABLE `wp_posts` (\n  `ID` bigint,\n  `post_content` longtext,\n  `post_type` varchar(20),\n  `post_status` varchar(20),\n  `post_title` text,\n  `post_name` varchar(200)\n) ENGINE=InnoDB;\nINSERT INTO `wp_posts` (`ID`,`post_content`,`post_type`,`post_status`,`post_title`,`post_name`) VALUES (1,'line one\nline two','post','publish','T','t'),(2,'x','post','publish','U','u');\n";
  const r2 = parseDump(raw); assert.equal(r2.tables.posts.length, 2); assert.equal(r2.tables.posts[0].post_content, "line one\nline two");
  assert.equal(code(() => decodeDump(gzipSync(Buffer.alloc(4096, 65)), { maxBytes: 1024 })), "dump_bad_gzip");
  assert.equal(code(() => decodeDump(Buffer.alloc(2048), { maxBytes: 1024 })), "dump_too_large");
  assert.equal(parseDump("SELECT 1;").prefix, null);
  const ms = parseDump(raw + "CREATE TABLE `wp_2_posts` (\n  `ID` bigint,\n  `post_content` longtext,\n  `post_type` varchar(20)\n) ENGINE=InnoDB;\n"); assert.equal(ms.multisite, true);
  const rows = parseDump(raw, { maxRows: 1 }); assert.ok(rows.stats.errors >= 1, "حدّ الصفوف يُبلَّغ لا يُخفى");
});

test("W4) PHP serialize: مصفوفات/نصوص فقط، يرفض الكائنات، عمق محدود؛ phpStrings يستخرج الإضافات", () => {
  assert.deepEqual(phpUnserialize('a:2:{i:0;s:3:"abc";s:1:"k";a:1:{i:0;i:5;}}'), { 0: "abc", k: { 0: 5 } });
  assert.equal(phpUnserialize('O:8:"stdClass":0:{}'), null, "الكائنات مرفوضة (لا مفعّلات)");
  assert.equal(phpUnserialize("a:1:{i:0;" + 'a:1:{i:0;'.repeat(30) + "i:1;" + "}".repeat(31)), null, "العمق");
  assert.deepEqual(phpStrings('a:2:{i:0;s:3:"a/b";i:1;s:3:"c/d";}'), ["a/b", "c/d"]);
});

test("W5) النموذج من WXR: أقسام الموقع، المصطلحات، المرفقات، قوائم هرمية، حالات النشر، لا مستخدمين/بريد/تعليقات في النموذج", () => {
  const m = modelFromWxr(arabicSiteWxr());
  assert.equal(m.source.name, "متجر النور"); assert.equal(m.source.language, "ar"); assert.match(m.source.generator, /wordpress\.org/);
  const types = m.items.map((i) => i.type).reduce((a, t) => ((a[t] = (a[t] || 0) + 1), a), {}); assert.deepEqual(types, { page: 4, post: 7 });
  assert.equal(m.attachments.length, 2); assert.equal(m.attachments[0].alt, "صورة رئيسية"); assert.equal(m.terms.length, 2);
  assert.equal(m.menus.length, 1); const mi = m.menus[0].items; assert.equal(mi.length, 5); assert.equal(mi.find((x) => x.title === "فريقنا").parent, 41);
  assert.equal(m.stats.products, 1); assert.equal(m.stats.forms.length, 1); assert.ok(m.stats.forms[0].fields.includes("email*:your-email")); assert.equal(m.stats.comments, 1);
  assert.equal(JSON.stringify(m).includes("secret-admin@example.org"), false); assert.equal(JSON.stringify(m).includes("visitor-private"), false);
  assert.deepEqual(m.items.filter((i) => publicReason(i)).map((i) => [i.id, publicReason(i)]).sort((a, b) => a[0] - b[0]), [[22, "draft"], [23, "private"], [24, "password_protected"], [25, "trash"]]);
  assert.equal(publicReason({ status: "draft" }, { includeDrafts: true }), null);
  assert.equal(code(() => modelFromWxr("<rss><nochannel/></rss>")), "not_wxr");
});

test("W6) النموذج من قاعدة البيانات: خيارات الموقع، الصفحة الرئيسية/المقالات، الإضافات، القالب، علاقات المصطلحات، لغة fr_FR", () => {
  const m = modelFromDb(parseDump(mysqlDump({ prefix: "xyz_" }).sql));
  assert.equal(m.options.show_on_front, "page"); assert.equal(m.options.page_on_front, 3); assert.equal(m.options.page_for_posts, 4); assert.equal(m.options.posts_per_page, 5);
  assert.equal(m.source.language, "fr-FR"); assert.equal(m.source.name, "Quokka Shop");
  assert.deepEqual(m.plugins.map((p) => p.slug), ["wordpress-seo", "woocommerce", "contact-form-7"]); assert.equal(m.theme.stylesheet, "astra");
  assert.deepEqual(m.items.find((i) => i.id === 5).categories, ["shop-news"]); assert.equal(m.attachments.length, 1); assert.equal(m.attachments[0].file, "2024/04/pic.png");
  assert.equal(m.stats.comments, 1, "المعتمدة فقط");
});

test("W7) SEO: Yoast/RankMath/AIOSEO/SEOPress + noindex + canonical + متغيرات القوالب لا تتسرّب", () => {
  assert.deepEqual(seoFromMeta({ _yoast_wpseo_title: "T %%sep%%", _yoast_wpseo_metadesc: "D", "_yoast_wpseo_meta-robots-noindex": "1", _yoast_wpseo_canonical: "https://c/", _yoast_wpseo_focuskw: "k" }), { title: "T %%sep%%", description: "D", noindex: true, canonical: "https://c/", ogImage: "", plugin: "yoast", focusKeyword: "k" });
  const rm = seoFromMeta({ rank_math_title: "R", rank_math_description: "RD", rank_math_robots: 'a:2:{i:0;s:7:"noindex";i:1;s:8:"nofollow";}' }); assert.equal(rm.noindex, true); assert.equal(rm.plugin, "rankmath");
  assert.equal(seoFromMeta({ _aioseo_title: "A" }).plugin, "aioseo"); assert.equal(seoFromMeta({ _seopress_titles_title: "S", _seopress_robots_index: "yes" }).noindex, true);
  assert.equal(seoFromMeta({}).plugin, "");
});

test("W8) المحتوى: كتل Gutenberg تُنزع، أكواد معروفة تُحوَّل (caption/gallery/embed/video)، المجهولة تُنزع وتُبلَّغ، [sic] يبقى نصاً، يوتيوب/فيميو آمن، wpautop", () => {
  const notes = []; const att = new Map([[1, { id: 1, url: "https://s.example/a.jpg", alt: "أ", parent: 0, mime: "image/jpeg" }]]);
  const r = convertContent(`<!-- wp:heading --><h2>عنوان</h2><!-- /wp:heading --><!-- wp:latest-posts /-->[gallery ids="1" columns="2"][embed]https://youtu.be/abcdefghijk[/embed][video src="https://s.example/v.mp4"][my_form id="3"]داخل[/my_form] [sic] [Applause]\n\nhttps://vimeo.com/123456789`, { note: (...a) => notes.push(a), attachments: att, itemId: 9 });
  assert.match(r.html, /<h2>عنوان<\/h2>/); assert.doesNotMatch(r.html, /wp:/); assert.match(r.html, /sb-gallery cols-2/); assert.match(r.html, /youtube-nocookie\.com\/embed\/abcdefghijk/); assert.match(r.html, /<video controls src="https:\/\/s\.example\/v\.mp4">/); assert.match(r.html, /player\.vimeo\.com\/video\/123456789/);
  assert.match(r.html, /داخل/); assert.doesNotMatch(r.html, /my_form|latest-posts/); assert.match(r.html, /\[sic\]/); assert.match(r.html, /\[Applause\]/);
  assert.deepEqual(notes.map((n) => n[1]).sort(), ["latest-posts", "my_form"]); assert.equal(r.blocks, true);
  assert.deepEqual(embedUrl("https://www.youtube.com/watch?v=abc_DEF-123"), { provider: "youtube", src: "https://www.youtube-nocookie.com/embed/abc_DEF-123" }); assert.equal(embedUrl("https://evil.example/watch?v=abc"), null); assert.equal(embedUrl("javascript:alert(1)"), null);
  assert.deepEqual(parseAttrs(`a="1" b='2' c=3`), { a: "1", b: "2", c: "3" });
  const classic = convertContent("فقرة أولى\n\nفقرة ثانية<br>سطر"); assert.equal((classic.html.match(/<p>/g) || []).length, 2); assert.equal(classic.blocks, false);
});

test("W9) Elementor: أدوات مدعومة تُحوَّل، غير المدعومة تُحذف وتُسجَّل بنوعها وعددها، JSON تالف/ليس مصفوفة يُرفض بوضوح، لا أنماط خطرة", () => {
  const data = [{ elType: "section", settings: { background_color: "red; position:fixed", padding: { top: "10", right: "5", bottom: "10", left: "5", unit: "px" } }, elements: [{ elType: "column", settings: { _column_size: 50 }, elements: [{ elType: "widget", widgetType: "heading", settings: { title: "<b>x</b>", header_size: "script" } }, { elType: "widget", widgetType: "icon-list", settings: { icon_list: [{ text: "بند 1" }, { text: "بند 2", link: { url: "javascript:alert(1)" } }] } }, { elType: "widget", widgetType: "slides", settings: {} }, { elType: "widget", widgetType: "slides", settings: {} }, { elType: "widget", widgetType: "form", settings: {} }, { elType: "widget", widgetType: "video", settings: { video_type: "youtube", youtube_url: "https://youtu.be/abcdefghijk" } }, { elType: "widget", widgetType: "tabs", settings: { tabs: [{ tab_title: "ت1", tab_content: "<p>م1</p>" }] } }] }] }];
  const r = convertElementor(JSON.stringify(data)); assert.equal(r.ok, true); assert.deepEqual(r.unsupported, { slides: 2, form: 1 }); assert.equal(r.partial, true);
  assert.match(r.html, /<h2>&lt;b&gt;x&lt;\/b&gt;<\/h2>/); assert.match(r.html, /بند 1/); assert.doesNotMatch(r.html, /javascript:|position:fixed|<script/); assert.match(r.html, /padding:10px 5px 10px 5px/); assert.match(r.html, /youtube-nocookie/); assert.match(r.html, /<details open><summary>ت1<\/summary>/);
  assert.equal(convertElementor("{bad").ok, false); assert.equal(convertElementor('{"a":1}').error, "bad_shape");
  assert.equal(convertElementor(JSON.stringify(Array.from({ length: 1 }, () => { let n = { elType: "widget", widgetType: "divider", settings: {} }; for (let i = 0; i < 60; i++) n = { elType: "container", settings: {}, elements: [n] }; return n; }))).ok, true, "عمق مفرط لا يُسقط المحوّل");
});

test("W10) الإضافات: تصنيف صادق (direct/rebuilt/replace/unnecessary/unsupported/unknown) + إشارات المحتوى", () => {
  const r = analyzePlugins(["wordpress-seo/wp-seo.php", "woocommerce", "contact-form-7", "some-random-plugin", "WORDPRESS-SEO"], { contentFlags: { elementor: true } });
  const by = Object.fromEntries(r.map((x) => [x.slug, x.status])); assert.equal(by["wordpress-seo"], "direct"); assert.equal(by.woocommerce, "replace"); assert.equal(by["some-random-plugin"], "unknown"); assert.ok(by.elementor, "إشارة المحتوى"); assert.equal(r.filter((x) => x.slug === "wordpress-seo").length, 1, "لا تكرار");
  for (const x of r) assert.ok(x.note && x.status, x.slug);
});

test("W11) كاتب ZIP: مخرج حتمي، يُقرأ بقارئ المنصة، أسماء عربية، ملفات ثنائية، يرفض الأسماء الفارغة", () => {
  const files = new Map([["ب/index.html", "<p>ب</p>"], ["a.bin", new Uint8Array([0, 1, 2, 255])], ["أ/ملف.txt", "x".repeat(500)]]);
  const z1 = toZip(files), z2 = toZip(new Map([...files].reverse())); assert.deepEqual(Buffer.from(z1), Buffer.from(z2), "حتمي مهما كان ترتيب الإدخال");
  const r = readZip(z1); assert.deepEqual([...r.files.keys()].sort(), ["a.bin", "أ/ملف.txt", "ب/index.html"].sort()); assert.deepEqual([...r.files.get("a.bin")], [0, 1, 2, 255]); assert.equal(Buffer.from(r.files.get("ب/index.html")).toString(), "<p>ب</p>");
  assert.equal(code(() => toZip(new Map([["", "x"]]))), "zip_bad_path");
});
