/* تجهيزات اختبار استيراد WordPress: مواقع واقعية الشكل (عربي RTL + إنجليزي) كتصدير WXR وتفريغ MySQL، بما فيها حالات خبيثة وحدّية. بيانات وهمية بالكامل (لا شبكة). */
import { gzipSync } from "node:zlib";
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
export const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("JFIF-fixture-bytes-0123456789")]);
const cd = (s) => `<![CDATA[${s}]]>`;
const meta = (k, v) => `<wp:postmeta><wp:meta_key>${cd(k)}</wp:meta_key><wp:meta_value>${cd(v)}</wp:meta_value></wp:postmeta>`;
export function item({ id, type = "post", title = "", slug = "", link = "", content = "", excerpt = "", date = "2024-03-05 10:00:00", status = "publish", parent = 0, order = 0, password = "", metas = {}, cats = [], url = "", extra = "" }) {
  return `<item><title>${cd(title)}</title><link>${link}</link><dc:creator>${cd("admin")}</dc:creator><content:encoded>${cd(content)}</content:encoded><excerpt:encoded>${cd(excerpt)}</excerpt:encoded><wp:post_id>${id}</wp:post_id><wp:post_date>${cd(date)}</wp:post_date><wp:post_name>${cd(slug)}</wp:post_name><wp:status>${cd(status)}</wp:status><wp:post_parent>${parent}</wp:post_parent><wp:menu_order>${order}</wp:menu_order><wp:post_type>${cd(type)}</wp:post_type><wp:post_password>${cd(password)}</wp:post_password>${url ? `<wp:attachment_url>${cd(url)}</wp:attachment_url>` : ""}${cats.map(([dom, nice, name]) => `<category domain="${dom}" nicename="${nice}">${cd(name)}</category>`).join("")}${Object.entries(metas).map(([k, v]) => meta(k, v)).join("")}${extra}</item>`;
}
export const wrap = ({ title, link, lang, desc = "", body }) => `<?xml version="1.0" encoding="UTF-8" ?>\n<rss version="2.0" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:wfw="http://wellformedweb.org/CommentAPI/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:wp="http://wordpress.org/export/1.2/"><channel><title>${title}</title><link>${link}</link><description>${desc}</description><language>${lang}</language><wp:wxr_version>1.2</wp:wxr_version><wp:base_site_url>${link}</wp:base_site_url><wp:base_blog_url>${link}</wp:base_blog_url><wp:author><wp:author_id>1</wp:author_id><wp:author_login>${cd("admin")}</wp:author_login><wp:author_email>${cd("secret-admin@example.org")}</wp:author_email><wp:author_display_name>${cd("المدير")}</wp:author_display_name></wp:author><generator>https://wordpress.org/?v=6.5</generator>${body}</channel></rss>`;

const BASE = "https://noor.example.org";
const AR_SLUG = "%d9%85%d9%86-%d9%86%d8%ad%d9%86";   // «من نحن»
/** موقع عربي RTL: صفحات متدرجة، Elementor، Gutenberg، أكواد مختصرة، وسوم SEO، قوائم، وسائط، وحالات خبيثة/مستبعدة. */
export function arabicSiteWxr() {
  const home = `<!-- wp:paragraph --><p>مرحباً بكم في متجر النور، وجهتكم لأفضل المنتجات.</p><!-- /wp:paragraph --><!-- wp:columns --><div class="wp-block-columns"><!-- wp:column --><div class="wp-block-column"><p>جودة عالية وتوصيل سريع لكل الولايات</p></div><!-- /wp:column --><!-- wp:column --><div class="wp-block-column"><p>دفع آمن عند الاستلام</p></div><!-- /wp:column --></div><!-- /wp:columns --><!-- wp:image --><figure class="wp-block-image"><img src="${BASE}/wp-content/uploads/2024/03/hero-1024x768.jpg" alt="صورة رئيسية"/></figure><!-- /wp:image --><p>اطلع على <a href="${BASE}/${AR_SLUG}/">من نحن</a> أو <a href="${BASE}/?page_id=12">اتصل بنا</a> أو <a href="https://wa.me/213555000000" target="_blank">واتساب</a>.</p><p>https://www.youtube.com/watch?v=dQw4w9WgXcQ</p>[gallery ids="30,31" columns="2"]`;
  const elementor = JSON.stringify([{ id: "a1", elType: "section", settings: { background_color: "#f5f5f5" }, elements: [{ id: "b1", elType: "column", settings: { _column_size: 100 }, elements: [{ id: "c1", elType: "widget", widgetType: "heading", settings: { title: "رسالتنا", header_size: "h2" } }, { id: "c2", elType: "widget", widgetType: "text-editor", settings: { editor: "<p>نؤمن بأن كل بيت يستحق منتجاً جيداً وسعراً عادلاً وخدمة تحترم وقتكم.</p>" } }, { id: "c3", elType: "widget", widgetType: "button", settings: { text: "تسوّق الآن", link: { url: `${BASE}/shop/` } } }, { id: "c4", elType: "widget", widgetType: "slides", settings: {} }, { id: "c5", elType: "widget", widgetType: "image", settings: { image: { url: `${BASE}/wp-content/uploads/2024/03/team.png`, alt: "فريق" } } }] }] }]);
  const contact = `<p>راسلونا عبر النموذج التالي</p>[contact-form-7 id="5" title="اتصال"]<script>alert('xss')</script><p onclick="steal()">نص <b>مهم</b></p><iframe src="https://evil.example.net/x"></iframe><form action="/x"><input name="a"></form>`;
  const post1 = `هذا نص كلاسيكي بلا وسوم فقرات.\n\nالفقرة الثانية فيها [caption id="attachment_30" align="aligncenter"]<img src="${BASE}/wp-content/uploads/2024/03/hero.jpg" alt="x"/> تعليق الصورة[/caption] وفقرة أخرى.\n\nوأخيراً <a href="${BASE}/2024/03/second/">المقال الثاني</a>.`;
  const body = [
    `<wp:category><wp:term_id>2</wp:term_id><wp:category_nicename>news</wp:category_nicename><wp:category_parent></wp:category_parent><wp:cat_name>${cd("أخبار")}</wp:cat_name></wp:category>`,
    `<wp:tag><wp:term_id>3</wp:term_id><wp:tag_slug>offers</wp:tag_slug><wp:tag_name>${cd("عروض")}</wp:tag_name></wp:tag>`,
    item({ id: 10, type: "page", title: "الرئيسية", slug: "home", link: `${BASE}/home/`, content: home, metas: { _yoast_wpseo_title: "%%title%% %%sep%% %%sitename%%", _yoast_wpseo_metadesc: "متجر النور: منتجات عالية الجودة وتوصيل لكل الولايات" } }),
    item({ id: 11, type: "page", title: "من نحن", slug: AR_SLUG, link: `${BASE}/${AR_SLUG}/`, content: "<p>fallback</p>", metas: { _elementor_edit_mode: "builder", _elementor_data: elementor, rank_math_title: "من نحن | متجر النور", rank_math_description: "تعرّف على فريق متجر النور" } }),
    item({ id: 12, type: "page", title: "اتصل بنا", slug: "contact", link: `${BASE}/contact/`, content: contact }),
    item({ id: 13, type: "page", title: "فريقنا", slug: "team", parent: 11, link: `${BASE}/${AR_SLUG}/team/`, content: "<p>فريق من المتحمسين لخدمتكم كل يوم.</p>" }),
    item({ id: 20, title: "أول مقال", slug: "first", link: `${BASE}/2024/03/first/`, content: post1, excerpt: "ملخص أول مقال", cats: [["category", "news", "أخبار"], ["post_tag", "offers", "عروض"]], metas: { _thumbnail_id: "30" } }),
    item({ id: 21, title: "المقال الثاني", slug: "second", link: `${BASE}/2024/03/second/`, content: "<p>محتوى المقال الثاني فيه كلمات فريدة مثل زنجبيل وهيل.</p>", date: "2024-03-06 10:00:00", cats: [["category", "news", "أخبار"]], metas: { "_yoast_wpseo_meta-robots-noindex": "1", _thumbnail_id: "31" } }),
    item({ id: 22, title: "مسودة", slug: "draft", content: "<p>لا تنشر</p>", status: "draft" }),
    item({ id: 23, title: "خاص", slug: "private", content: "<p>خاص</p>", status: "private" }),
    item({ id: 24, title: "محمي", slug: "pw", content: "<p>محمي</p>", password: "123" }),
    item({ id: 25, title: "محذوف", slug: "trash", content: "<p>محذوف</p>", status: "trash" }),
    item({ id: 30, type: "attachment", title: "hero", slug: "hero", status: "inherit", url: `${BASE}/wp-content/uploads/2024/03/hero.jpg`, metas: { _wp_attached_file: "2024/03/hero.jpg", _wp_attachment_image_alt: "صورة رئيسية" } }),
    item({ id: 31, type: "attachment", title: "team", slug: "team-img", status: "inherit", url: `${BASE}/wp-content/uploads/2024/03/team.png`, metas: { _wp_attached_file: "2024/03/team.png" } }),
    item({ id: 40, type: "nav_menu_item", title: "الرئيسية", slug: "40", status: "publish", order: 1, cats: [["nav_menu", "main-menu", "main-menu"]], metas: { _menu_item_type: "post_type", _menu_item_object: "page", _menu_item_object_id: "10", _menu_item_menu_item_parent: "0" } }),
    item({ id: 41, type: "nav_menu_item", title: "من نحن", slug: "41", order: 2, cats: [["nav_menu", "main-menu", "main-menu"]], metas: { _menu_item_type: "post_type", _menu_item_object: "page", _menu_item_object_id: "11", _menu_item_menu_item_parent: "0" } }),
    item({ id: 42, type: "nav_menu_item", title: "فريقنا", slug: "42", order: 3, cats: [["nav_menu", "main-menu", "main-menu"]], metas: { _menu_item_type: "post_type", _menu_item_object: "page", _menu_item_object_id: "13", _menu_item_menu_item_parent: "41" } }),
    item({ id: 43, type: "nav_menu_item", title: "فيسبوك", slug: "43", order: 4, cats: [["nav_menu", "main-menu", "main-menu"]], metas: { _menu_item_type: "custom", _menu_item_object: "custom", _menu_item_url: "https://facebook.com/noor", _menu_item_menu_item_parent: "0" } }),
    item({ id: 44, type: "nav_menu_item", title: "أخبار", slug: "44", order: 5, cats: [["nav_menu", "main-menu", "main-menu"]], metas: { _menu_item_type: "taxonomy", _menu_item_object: "category", _menu_item_object_id: "2", _menu_item_menu_item_parent: "0" } }),
    item({ id: 50, type: "wpcf7_contact_form", title: "اتصال", slug: "contact-form-1", metas: { _form: "[text* your-name] [email* your-email] [textarea your-message] [submit]" } }),
    item({ id: 60, type: "product", title: "منتج", slug: "prod", content: "<p>منتج</p>" }),
    item({ id: 70, type: "post", title: "تعليق", slug: "with-comment", content: "<p>مقال بتعليق</p>", date: "2024-03-07 10:00:00", extra: `<wp:comment><wp:comment_id>1</wp:comment_id><wp:comment_author>${cd("زائر")}</wp:comment_author><wp:comment_author_email>${cd("visitor-private@example.org")}</wp:comment_author_email><wp:comment_approved>${cd("1")}</wp:comment_approved><wp:comment_content>${cd("تعليق")}</wp:comment_content></wp:comment>` }),
  ].join("\n");
  return wrap({ title: "متجر النور", link: BASE, lang: "ar", desc: "منتجات عالية الجودة", body });
}
/** موقع إنجليزي LTR: صفحة رئيسية + صفحة مقالات + أعمال متعددة + تعارض مسارات */
export function englishBlogWxr() {
  const B = "https://blog.example.com";
  const posts = Array.from({ length: 12 }, (_, i) => item({ id: 100 + i, title: `Post number ${i + 1}`, slug: `post-${i + 1}`, link: `${B}/2024/0${(i % 9) + 1}/post-${i + 1}/`, content: `<p>Body of post ${i + 1} with unique token zebra${i + 1}.</p>`, date: `2024-0${(i % 9) + 1}-1${i % 9} 08:00:00`, cats: [["category", i % 2 ? "tech" : "life", i % 2 ? "Tech" : "Life"]] }));
  const body = [
    `<wp:category><wp:term_id>5</wp:term_id><wp:category_nicename>tech</wp:category_nicename><wp:cat_name>${cd("Tech")}</wp:cat_name></wp:category>`, `<wp:category><wp:term_id>6</wp:term_id><wp:category_nicename>life</wp:category_nicename><wp:cat_name>${cd("Life")}</wp:cat_name></wp:category>`,
    item({ id: 1, type: "page", title: "Welcome", slug: "welcome", link: `${B}/welcome/`, content: "<p>Welcome to the blog about everything.</p>" }),
    item({ id: 2, type: "page", title: "About", slug: "about", link: `${B}/about/`, content: "<h2>About us</h2><p>We write about technology and life every week.</p>" }),
    item({ id: 3, type: "page", title: "About duplicate", slug: "about", link: `${B}/about/`, content: "<p>Second page claiming the same path.</p>" }),
    item({ id: 4, type: "page", title: "Styles", slug: "wp-content", link: `${B}/wp-content/`, content: "<p>Reserved path name.</p>" }),
    ...posts,
  ].join("\n");
  return wrap({ title: "The Blog", link: B, lang: "en-US", desc: "Notes", body });
}
/** تفريغ MySQL (mysqldump-like) ببادئة مخصصة: صفوف ممتدة، هروب، hex، NULL، سطر متعدد، PHP serialized، وجدول مستخدمين (يجب ألا يتسرّب). */
export function mysqlDump({ prefix = "wp_" } = {}) {
  const T = (n) => prefix + n, q = (s) => "'" + String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n") + "'";
  const home = "https://shop.example.com";
  const creates = `CREATE TABLE \`${T("posts")}\` (\n  \`ID\` bigint unsigned NOT NULL,\n  \`post_author\` bigint,\n  \`post_date\` datetime,\n  \`post_content\` longtext,\n  \`post_title\` text,\n  \`post_excerpt\` text,\n  \`post_status\` varchar(20),\n  \`post_password\` varchar(255),\n  \`post_name\` varchar(200),\n  \`post_modified\` datetime,\n  \`post_parent\` bigint,\n  \`guid\` varchar(255),\n  \`menu_order\` int,\n  \`post_type\` varchar(20),\n  \`post_mime_type\` varchar(100),\n  PRIMARY KEY (\`ID\`)\n) ENGINE=InnoDB;\nCREATE TABLE \`${T("postmeta")}\` (\n  \`meta_id\` bigint,\n  \`post_id\` bigint,\n  \`meta_key\` varchar(255),\n  \`meta_value\` longtext\n) ENGINE=InnoDB;\nCREATE TABLE \`${T("options")}\` (\n  \`option_id\` bigint,\n  \`option_name\` varchar(191),\n  \`option_value\` longtext,\n  \`autoload\` varchar(20)\n) ENGINE=InnoDB;\nCREATE TABLE \`${T("users")}\` (\n  \`ID\` bigint,\n  \`user_login\` varchar(60),\n  \`user_pass\` varchar(255),\n  \`user_email\` varchar(100)\n) ENGINE=InnoDB;\nCREATE TABLE \`${T("terms")}\` (\n  \`term_id\` bigint,\n  \`name\` varchar(200),\n  \`slug\` varchar(200)\n) ENGINE=InnoDB;\nCREATE TABLE \`${T("term_taxonomy")}\` (\n  \`term_taxonomy_id\` bigint,\n  \`term_id\` bigint,\n  \`taxonomy\` varchar(32),\n  \`description\` longtext,\n  \`parent\` bigint\n) ENGINE=InnoDB;\nCREATE TABLE \`${T("term_relationships")}\` (\n  \`object_id\` bigint,\n  \`term_taxonomy_id\` bigint\n) ENGINE=InnoDB;\nCREATE TABLE \`${T("comments")}\` (\n  \`comment_ID\` bigint,\n  \`comment_post_ID\` bigint,\n  \`comment_approved\` varchar(20)\n) ENGINE=InnoDB;\n`;
  const post = (id, o) => `(${id},1,'2024-04-0${id % 9} 10:00:00',${q(o.content)},${q(o.title)},'','${o.status || "publish"}','','${o.slug}','2024-04-0${id % 9} 10:00:00',${o.parent || 0},'${home}/?p=${id}',${o.order || 0},'${o.type || "post"}','${o.mime || ""}')`;
  const rows = [
    post(2, { type: "page", title: "Sample Page", slug: "sample-page", content: "<p>It's a sample — with an apostrophe and a \\ backslash.\nSecond line of the page with unique word quokka.</p>" }),
    post(3, { type: "page", title: "Home", slug: "home", content: "<!-- wp:paragraph --><p>Welcome home, friends.</p><!-- /wp:paragraph -->" }),
    post(4, { type: "page", title: "Journal", slug: "journal", content: "" }),
    post(5, { title: "Hello DB", slug: "hello-db", content: "Classic text\n\nsecond para with \"quotes\" and unique word narwhal." }),
    post(6, { title: "Hidden draft", slug: "hidden", status: "draft", content: "no" }),
    post(7, { type: "attachment", title: "pic", slug: "pic", status: "inherit", content: "", mime: "image/png" }),
  ];
  const sql = [`-- MySQL dump 10.13\nSET NAMES utf8mb4;`, creates,
    `INSERT INTO \`${T("posts")}\` VALUES ${rows.join(",")};`,
    `INSERT INTO \`${T("postmeta")}\` VALUES (1,5,'_thumbnail_id','7'),(2,7,'_wp_attached_file','2024/04/pic.png'),(3,5,'_yoast_wpseo_title',0x546974756c6f20c3a9),(4,5,'_yoast_wpseo_metadesc',NULL),(5,5,'_edit_lock','1:2');`,
    `INSERT INTO \`${T("options")}\` VALUES (1,'siteurl','${home}','yes'),(2,'home','${home}','yes'),(3,'blogname','Quokka Shop','yes'),(4,'blogdescription','Just a shop','yes'),(5,'show_on_front','page','yes'),(6,'page_on_front','3','yes'),(7,'page_for_posts','4','yes'),(8,'permalink_structure','/%year%/%postname%/','yes'),(9,'posts_per_page','5','yes'),(10,'WPLANG','fr_FR','yes'),(11,'active_plugins',${q('a:3:{i:0;s:27:"wordpress-seo/wp-seo.php";i:1;s:35:"woocommerce/woocommerce.php";i:2;s:21:"contact-form-7/wp-contact-form-7.php";}')},'yes'),(12,'template','astra','yes'),(13,'stylesheet','astra','yes');`,
    `INSERT INTO \`${T("users")}\` VALUES (1,'admin','$P$B-super-secret-hash-xyz','private-admin@example.org');`,
    `INSERT INTO \`${T("terms")}\` VALUES (1,'Uncategorized','uncategorized'),(2,'Shop news','shop-news');`,
    `INSERT INTO \`${T("term_taxonomy")}\` VALUES (1,1,'category','',0),(2,2,'category','',0);`,
    `INSERT INTO \`${T("term_relationships")}\` VALUES (5,2);`,
    `INSERT INTO \`${T("comments")}\` VALUES (1,5,'1'),(2,5,'0');`].join("\n");
  return { sql, gz: gzipSync(Buffer.from(sql)) };
}
