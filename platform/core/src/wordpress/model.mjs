/* النموذج الموحّد للمحتوى المستورد: يُبنى من WXR أو تفريغ SQL أو REST/زحف URL، ثم يمرّ بنفس المحوّل/المُولّد/المُدقّق.
   {source, options, items[], attachments[], terms[], menus[], plugins[], theme, stats, notes[]}.
   لا شيء هنا يكتب أو يتصل: تحويل بيانات خام إلى شكل ثابت فقط. المستخدمون وكلمات المرور لا يدخلون النموذج أبداً. */
import { parseXml, kids, first, txt } from "./xml.mjs";
import { phpUnserialize, phpStrings } from "./sqldump.mjs";

const SYSTEM_TYPES = new Set(["revision", "auto-draft", "customize_changeset", "oembed_cache", "custom_css", "wp_global_styles", "wp_navigation", "wp_template", "wp_template_part", "wp_block", "user_request", "scheduled-action", "nav_menu_item", "attachment", "elementor_library", "e-landing-page", "jet-engine", "acf-field", "acf-field-group", "wpcf7_contact_form", "shop_order", "shop_order_refund", "shop_coupon", "wc_product_tab", "product_variation", "wpforms", "nf_sub", "shop_webhook", "elementor_snippet", "elementor_font", "elementor_icons"]);
export const emptyModel = (kind) => ({ source: { kind, siteUrl: "", homeUrl: "", name: "", description: "", language: "", generator: "", wxrVersion: "" }, options: {}, items: [], attachments: [], terms: [], menus: [], plugins: [], theme: {}, stats: { comments: 0, skippedByType: {}, skippedByStatus: {}, products: 0, forms: [], redirectionRules: [] }, notes: [] });
const metaObj = (arr) => { const o = {}; for (const [k, v] of arr) { if (k in o) { if (!Array.isArray(o[k])) o[k] = [o[k]]; o[k].push(v); } else o[k] = v; } return o; };
const metaOne = (v) => (Array.isArray(v) ? v[0] : v);
const mimeOf = (f) => ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", ico: "image/x-icon", pdf: "application/pdf", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav" })[String(f).split(".").pop().toLowerCase().split("?")[0]] || "application/octet-stream";
const num = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; };
const hostOf = (u) => { try { return new URL(u).host.toLowerCase(); } catch { return ""; } };

/** يستخرج بيانات SEO من حقول Yoast وRank Math وAIOSEO وSEOPress. يعيد {title, description, noindex, canonical, ogImage, plugin}. */
export function seoFromMeta(meta) {
  const g = (k) => { const v = metaOne(meta[k]); return v == null ? "" : String(v); };
  const rmRobots = (() => { const v = metaOne(meta.rank_math_robots); const a = typeof v === "string" && v.startsWith("a:") ? phpStrings(v) : Array.isArray(v) ? v : []; return a; })();
  const title = g("_yoast_wpseo_title") || g("rank_math_title") || g("_aioseo_title") || g("_seopress_titles_title");
  const description = g("_yoast_wpseo_metadesc") || g("rank_math_description") || g("_aioseo_description") || g("_seopress_titles_desc");
  const noindex = g("_yoast_wpseo_meta-robots-noindex") === "1" || rmRobots.includes("noindex") || g("_seopress_robots_index") === "yes";
  const canonical = g("_yoast_wpseo_canonical") || g("rank_math_canonical_url") || g("_seopress_robots_canonical");
  const ogImage = g("_yoast_wpseo_opengraph-image") || g("rank_math_facebook_image") || g("_seopress_social_fb_img");
  const plugin = g("_yoast_wpseo_title") || g("_yoast_wpseo_metadesc") || g("_yoast_wpseo_focuskw") ? "yoast" : g("rank_math_title") || g("rank_math_description") || g("rank_math_focus_keyword") ? "rankmath" : g("_aioseo_title") || g("_aioseo_description") ? "aioseo" : g("_seopress_titles_title") ? "seopress" : "";
  return { title, description, noindex, canonical, ogImage, plugin, focusKeyword: g("_yoast_wpseo_focuskw") || g("rank_math_focus_keyword") };
}

function pushItem(model, it) {
  const type = it.type;
  if (type === "attachment") {
    const file = metaOne(it.meta._wp_attached_file) || "";
    const url = it.attachmentUrl || "";
    model.attachments.push({ id: it.id, url, file: file || (url.includes("/wp-content/uploads/") ? url.split("/wp-content/uploads/")[1] : ""), mime: it.mime || mimeOf(file || url), title: it.title, alt: String(metaOne(it.meta._wp_attachment_image_alt) || ""), caption: it.excerpt || "", parent: it.parent });
    return;
  }
  if (type === "nav_menu_item") { model._menuItems.push(it); return; }
  if (type === "wpcf7_contact_form") { model.stats.forms.push({ plugin: "contact-form-7", id: it.id, title: it.title, fields: [...new Set([...String(metaOne(it.meta._form) || it.content || "").matchAll(/\[(text\*?|email\*?|tel\*?|textarea\*?|select\*?|checkbox\*?|radio\*?|file\*?|number\*?|date\*?|url\*?|acceptance|submit)\s+([\w-]+)?/g)].map((m) => `${m[1]}${m[2] ? ":" + m[2] : ""}`))] }); return; }
  if (type === "product") { model.stats.products++; model.stats.skippedByType.product = (model.stats.skippedByType.product || 0) + 1; return; }
  if (SYSTEM_TYPES.has(type)) { model.stats.skippedByType[type] = (model.stats.skippedByType[type] || 0) + 1; return; }
  model.items.push(it);
}

export function modelFromWxr(input, opts = {}) {
  const root = typeof input === "object" && input && input.name ? input : parseXml(input, opts.xml);
  const ch = first(root, "channel"); if (!ch) { const e = new Error("not_wxr"); e.code = "not_wxr"; throw e; }
  const m = emptyModel("wxr"); m._menuItems = [];
  m.source = { kind: "wxr", siteUrl: txt(ch, "wp:base_site_url") || txt(ch, "link"), homeUrl: txt(ch, "wp:base_blog_url") || txt(ch, "link"), name: txt(ch, "title"), description: txt(ch, "description"), language: txt(ch, "language"), generator: txt(ch, "generator"), wxrVersion: txt(ch, "wp:wxr_version") };
  for (const c of kids(ch, "wp:category")) m.terms.push({ id: num(txt(c, "wp:term_id")), taxonomy: "category", slug: txt(c, "wp:category_nicename"), name: txt(c, "wp:cat_name"), parent: txt(c, "wp:category_parent"), description: txt(c, "wp:category_description") });
  for (const c of kids(ch, "wp:tag")) m.terms.push({ id: num(txt(c, "wp:term_id")), taxonomy: "post_tag", slug: txt(c, "wp:tag_slug"), name: txt(c, "wp:tag_name"), parent: "", description: txt(c, "wp:tag_description") });
  for (const c of kids(ch, "wp:term")) m.terms.push({ id: num(txt(c, "wp:term_id")), taxonomy: txt(c, "wp:term_taxonomy"), slug: txt(c, "wp:term_slug"), name: txt(c, "wp:term_name"), parent: txt(c, "wp:term_parent"), description: txt(c, "wp:term_description") });
  for (const it of kids(ch, "item")) {
    const meta = metaObj(kids(it, "wp:postmeta").map((pm) => [txt(pm, "wp:meta_key"), txt(pm, "wp:meta_value")]));
    const cats = kids(it, "category"); const term = (dom) => cats.filter((c) => c.attrs.domain === dom).map((c) => ({ slug: c.attrs.nicename || "", name: c.text }));
    m.stats.comments += kids(it, "wp:comment").filter((c) => txt(c, "wp:comment_approved") === "1").length;
    pushItem(m, { id: num(txt(it, "wp:post_id")), type: txt(it, "wp:post_type") || "post", status: txt(it, "wp:status") || "publish", slug: txt(it, "wp:post_name"), title: txt(it, "title"), content: txt(it, "content:encoded"), excerpt: txt(it, "excerpt:encoded"), date: txt(it, "wp:post_date"), modified: txt(it, "wp:post_modified") || txt(it, "wp:post_date"), parent: num(txt(it, "wp:post_parent")), menuOrder: num(txt(it, "wp:menu_order")), link: txt(it, "link"), password: txt(it, "wp:post_password"), sticky: txt(it, "wp:is_sticky") === "1", attachmentUrl: txt(it, "wp:attachment_url"), meta, categories: term("category").map((x) => x.slug), tags: term("post_tag").map((x) => x.slug), taxTerms: cats.map((c) => ({ taxonomy: c.attrs.domain, slug: c.attrs.nicename, name: c.text })), author: txt(it, "dc:creator"), format: (cats.find((c) => c.attrs.domain === "post_format") || {}).attrs?.nicename || "" });
  }
  finishMenus(m);
  m.theme = {}; return m;
}

/** يبني القوائم من عناصر nav_menu_item (الاسم عبر المصطلح nav_menu) */
function finishMenus(m) {
  const bySlug = new Map();
  for (const it of m._menuItems) {
    const msl = (it.taxTerms || []).find((t) => t.taxonomy === "nav_menu")?.slug || it.menuSlug || "menu";
    const mn = bySlug.get(msl) || { slug: msl, name: (it.taxTerms || []).find((t) => t.taxonomy === "nav_menu")?.name || msl, items: [] }; bySlug.set(msl, mn);
    const g = (k) => metaOne(it.meta[k]);
    mn.items.push({ id: it.id, title: it.title, type: g("_menu_item_type") || "custom", object: g("_menu_item_object") || "", objectId: num(g("_menu_item_object_id")), url: g("_menu_item_url") || "", parent: num(g("_menu_item_menu_item_parent")), order: it.menuOrder || 0, status: it.status, target: g("_menu_item_target") || "" });
  }
  m.menus = [...bySlug.values()].map((x) => ({ ...x, items: x.items.filter((i) => i.status !== "trash").sort((a, b) => a.order - b.order) }));
  delete m._menuItems;
}

export function modelFromDb(parsed, opts = {}) {
  const m = emptyModel("sql"); m._menuItems = [];
  const T = parsed.tables, opt = {}; for (const r of T.options) opt[r.option_name] = r.option_value;
  m.options = { siteurl: opt.siteurl || "", home: opt.home || "", blogname: opt.blogname || "", blogdescription: opt.blogdescription || "", show_on_front: opt.show_on_front || "posts", page_on_front: num(opt.page_on_front), page_for_posts: num(opt.page_for_posts), permalink_structure: opt.permalink_structure || "", category_base: opt.category_base || "", tag_base: opt.tag_base || "", posts_per_page: num(opt.posts_per_page) || 10, WPLANG: opt.WPLANG || "", template: opt.template || "", stylesheet: opt.stylesheet || "" };
  m.source = { kind: "sql", siteUrl: opt.siteurl || "", homeUrl: opt.home || opt.siteurl || "", name: opt.blogname || "", description: opt.blogdescription || "", language: (opt.WPLANG || "en_US").replace("_", "-"), generator: "wordpress-db", wxrVersion: "" };
  m.plugins = phpStrings(opt.active_plugins).map((p) => ({ slug: p.split("/")[0].replace(/\.php$/, ""), file: p, active: true }));
  m.theme = { template: opt.template || "", stylesheet: opt.stylesheet || "" };
  const mods = opt["theme_mods_" + (opt.stylesheet || "")] ? phpUnserialize(opt["theme_mods_" + opt.stylesheet]) : null;
  if (mods) { m.theme.mods = { custom_logo: num(mods.custom_logo), background_color: mods.background_color || "", header_textcolor: mods.header_textcolor || "", nav_menu_locations: mods.nav_menu_locations || {} }; }
  const metaBy = new Map(); for (const r of T.postmeta) { const id = num(r.post_id); let a = metaBy.get(id); if (!a) { a = []; metaBy.set(id, a); } a.push([r.meta_key, r.meta_value ?? ""]); }
  const tax = new Map(T.term_taxonomy.map((r) => [num(r.term_taxonomy_id), r])), terms = new Map(T.terms.map((r) => [num(r.term_id), r]));
  for (const r of T.term_taxonomy) { const t = terms.get(num(r.term_id)); if (t) m.terms.push({ id: num(r.term_id), taxonomy: r.taxonomy, slug: t.slug, name: t.name, parent: num(r.parent) ? (terms.get(num(r.parent))?.slug || "") : "", description: r.description || "" }); }
  const rel = new Map(); for (const r of T.term_relationships) { const tx = tax.get(num(r.term_taxonomy_id)); if (!tx) continue; const t = terms.get(num(tx.term_id)); if (!t) continue; const id = num(r.object_id); let a = rel.get(id); if (!a) { a = []; rel.set(id, a); } a.push({ taxonomy: tx.taxonomy, slug: t.slug, name: t.name }); }
  m.stats.comments = T.comments.filter((c) => String(c.comment_approved) === "1").length;
  const attachUrlBase = (m.source.siteUrl || "").replace(/\/+$/, "") + "/wp-content/uploads/";
  for (const r of T.posts) {
    const id = num(r.ID), meta = metaObj(metaBy.get(id) || []), tt = rel.get(id) || [];
    const menuSlug = tt.find((x) => x.taxonomy === "nav_menu");
    pushItem(m, { id, type: r.post_type, status: r.post_status, slug: r.post_name || "", title: r.post_title || "", content: r.post_content || "", excerpt: r.post_excerpt || "", date: r.post_date || "", modified: r.post_modified || r.post_date || "", parent: num(r.post_parent), menuOrder: num(r.menu_order), link: "", guid: r.guid || "", password: r.post_password || "", sticky: false, attachmentUrl: r.post_type === "attachment" ? (r.guid || (meta._wp_attached_file ? attachUrlBase + metaOne(meta._wp_attached_file) : "")) : "", mime: r.post_mime_type || "", meta, categories: tt.filter((x) => x.taxonomy === "category").map((x) => x.slug), tags: tt.filter((x) => x.taxonomy === "post_tag").map((x) => x.slug), taxTerms: tt, menuSlug: menuSlug?.slug, author: String(r.post_author || ""), format: tt.find((x) => x.taxonomy === "post_format")?.slug?.replace("post-format-", "") || "" });
  }
  finishMenus(m);
  // قواعد Redirection (إن وُجد جدولها بالتفريغ): ليست ضمن الجداول المطلوبة؛ تُضاف عبر parseExtra
  return m;
}

/** عنصر منشور وعلني؟ يُعيد السبب إن لم يكن. */
export function publicReason(it, opts = {}) {
  if (it.status === "trash") return "trash";
  if (it.status !== "publish") return opts.includeDrafts && ["draft", "pending", "future", "private"].includes(it.status) ? null : it.status;
  if (it.password) return "password_protected";
  return null;
}
export { hostOf, metaOne, num, mimeOf };
