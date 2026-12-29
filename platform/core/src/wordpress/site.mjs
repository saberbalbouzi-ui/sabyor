/* مُولّد الموقع الثابت من نموذج WordPress الموحّد. مدخل: النموذج + خيارات (media: Map<مسار-uploads-نسبي, بايتات>, canonicalBase…) ← مخرج: ملفات (Map) + تقرير + خرائط (للمُدقّق).
   لا قرص ولا شبكة. المحتوى كله يمرّ عبر المُنقّي (sanitize) بعد تحويل الكتل/الأكواد المختصرة/Elementor. المسارات: رابط WXR الأصلي أو بنية permalink من قاعدة البيانات، بتفادي التصادم
   (وإبلاغ عنه)، وإعادة التوجيه meta-refresh + canonical لأن الاستضافة الثابتة لا تدعم 301. لا يُستورد أي مستخدم/كلمة مرور/تعليق (تُعدّ التعليقات فقط). */
import { htmlToText, escapeHtml as E, escapeAttr as A } from "./html.mjs";
import { convertContent } from "./content.mjs";
import { convertElementor } from "./elementor.mjs";
import { THEME_CSS } from "./theme.mjs";
import { publicReason, metaOne, hostOf, seoFromMeta } from "./model.mjs";
import { analyzePlugins } from "./plugins.mjs";
import { execMagic } from "../policy.mjs";

export const SITE_LIMITS = Object.freeze({ maxItems: 8000, maxMediaTotal: 200 * 1024 * 1024, maxMediaFile: 25 * 1024 * 1024 });
const MEDIA_EXT = new Set(["jpg", "jpeg", "png", "gif", "webp", "avif", "bmp", "ico", "svg", "pdf", "mp4", "webm", "m4v", "mp3", "ogg", "wav", "m4a", "txt", "csv", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "woff", "woff2"]);
const RTL = /^(ar|he|fa|ur|ps|sd|ku|yi|dv)(\b|-|_)/i, HOME_SLUGS = new Set(["home", "front-page", "frontpage", "accueil", "الرئيسية", "الرئيسيه", "main", "index", "startseite", "inicio", "homepage"]);
const RESERVED = /^\/(wp-content|wp-admin|wp-includes|sb-assets)(\/|$)/i;
const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const enc = (p) => p.split("/").map((s) => encodeURIComponent(s)).join("/");
const cleanSeg = (s) => String(s).normalize("NFC").replace(/[\u0000-\u001f\u007f\\<>:"|?*]/g, "").replace(/^\.+/, (m) => "_".repeat(m.length)).slice(0, 120);
export function normPath(p) { const s = "/" + String(p).split("/").filter((x) => x && x !== "." && x !== "..").map(cleanSeg).filter(Boolean).join("/"); return /\.html?$/i.test(s) || s === "/" ? s : s + "/"; }
export const fileOfPath = (p) => (p === "/" ? "index.html" : p.endsWith("/") ? p.slice(1) + "index.html" : p.slice(1));
const dateOf = (d) => (/^\d{4}-\d{2}-\d{2}/.test(d || "") && !String(d).startsWith("0000") ? String(d).slice(0, 10) : "");
const trunc = (s, n) => { s = String(s).replace(/\s+/g, " ").trim(); if (s.length <= n) return s; const c = s.slice(0, n), i = c.lastIndexOf(" "); return (i > n * 0.6 ? c.slice(0, i) : c) + "…"; };
const slugify = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
const UI = { ar: { notFound: "الصفحة غير موجودة", home: "الرئيسية", back: "العودة إلى الرئيسية", newer: "الأحدث", older: "الأقدم", posts: "المقالات", cat: "التصنيف", tag: "الوسم", rights: "جميع الحقوق محفوظة", redirect: "تم نقل هذه الصفحة" }, fr: { notFound: "Page introuvable", home: "Accueil", back: "Retour à l’accueil", newer: "Plus récents", older: "Plus anciens", posts: "Articles", cat: "Catégorie", tag: "Étiquette", rights: "Tous droits réservés", redirect: "Cette page a été déplacée" }, en: { notFound: "Page not found", home: "Home", back: "Back to home", newer: "Newer", older: "Older", posts: "Posts", cat: "Category", tag: "Tag", rights: "All rights reserved", redirect: "This page has moved" } };
const uiOf = (lang) => UI[String(lang).slice(0, 2).toLowerCase()] || UI.en;
export function substVars(s, v) { return String(s || "").replace(/%%?([a-z_]+)%%?/gi, (m, k) => ({ title: v.title, sitename: v.siteName, sitetitle: v.siteName, sep: "-", page: "", primary_category: v.category || "", excerpt: v.excerpt || "", currentyear: String(v.year), currentdate: v.date, tagline: v.tagline || "", sitedesc: v.tagline || "" })[k.toLowerCase()] ?? "").replace(/\s+/g, " ").replace(/(\s-\s)+$/, "").trim(); }
const arabicRatio = (s) => { const m = String(s).match(/[\u0600-\u06ff]/g); const t = String(s).match(/[\p{L}]/gu); return t && t.length ? (m ? m.length : 0) / t.length : 0; };

function svgSafe(u8) { const t = Buffer.from(u8).toString("utf8"); return !/<script|<foreignObject|javascript:|<!ENTITY|<iframe|<embed|<object|\son[a-z]+\s*=|data:text\/html/i.test(t); }
export function checkMedia(rel, bytes) {
  const ext = rel.slice(rel.lastIndexOf(".") + 1).toLowerCase();
  if (!MEDIA_EXT.has(ext)) return "type_not_allowed";
  if (bytes.length > SITE_LIMITS.maxMediaFile) return "too_large";
  if (execMagic(bytes)) return "executable";
  if (ext === "svg" && !svgSafe(bytes)) return "unsafe_svg";
  if (/\.(php\d?|phtml|phar|html?|js|exe)(\.|$)/i.test(rel)) return "double_extension";
  return null;
}

export function buildSite(model, options = {}) {
  const o = { includeDrafts: false, canonicalBase: "", media: new Map(), now: Date.now(), extraHosts: [], ...options };
  const files = new Map(), notes = [];
  const report = { summary: { status: "success", items: 0, pages: 0 }, items: { imported: [], partial: [], skipped: [], failed: [] }, media: { referenced: 0, copied: 0, copiedBytes: 0, hotlinked: [], rejected: [], variantsResolved: 0 }, content: { shortcodes: {}, dynamicBlocks: {}, elementor: { pages: 0, unsupported: {} }, removed: {} }, plugins: [], seo: { titles: 0, descriptions: 0, noindex: 0, canonical: false }, redirects: [], links: { external: 0, unresolved: [] }, comments: { found: model.stats?.comments || 0, imported: false }, forms: model.stats?.forms || [], products: model.stats?.products || 0, notes, assumptions: [] };
  const siteUrl = model.source.siteUrl || model.options?.siteurl || "", homeUrl = model.source.homeUrl || model.options?.home || siteUrl;
  const siteName = String(model.source.name || model.options?.blogname || "").trim() || "Site", tagline = String(model.source.description || model.options?.blogdescription || "").trim();
  let basePath = ""; try { basePath = new URL(homeUrl).pathname.replace(/\/+$/, ""); } catch { /* بلا رابط أصلي */ }
  const hosts = new Set(); for (const u of [siteUrl, homeUrl, ...o.extraHosts]) { const h = hostOf(String(u).includes("://") ? u : "https://" + u); if (h) { hosts.add(h); hosts.add(h.startsWith("www.") ? h.slice(4) : "www." + h); } }
  const year = new Date(o.now).getUTCFullYear(), canonBase = String(o.canonicalBase || "").replace(/\/+$/, "");
  const opt = model.options || {}, perPage = Math.max(1, Math.min(50, opt.posts_per_page || 10));
  let lang = String(o.lang || opt.WPLANG || model.source.language || "").replace("_", "-"); const langGuess = !lang;
  if (!lang) { const sample = siteName + " " + model.items.slice(0, 30).map((i) => i.title).join(" "); lang = arabicRatio(sample) > 0.3 ? "ar" : "en"; report.assumptions.push({ code: "language_guessed", value: lang }); }
  const dir = RTL.test(lang) ? "rtl" : "ltr", ui = uiOf(lang);

  // ---- اختيار العناصر العلنية
  const entries = [];
  for (const it of model.items) {
    const why = publicReason(it, o); if (why) { report.items.skipped.push({ id: it.id, type: it.type, title: it.title, reason: why }); continue; }
    if (entries.length >= SITE_LIMITS.maxItems) { report.items.skipped.push({ id: it.id, type: it.type, title: it.title, reason: "limit" }); continue; }
    entries.push(it);
  }
  const byId = new Map(entries.map((i) => [i.id, i])), attById = new Map(model.attachments.map((a) => [a.id, a]));
  const posts = entries.filter((i) => i.type === "post");

  // ---- الصفحة الرئيسية وصفحة المقالات
  let homeItem = null, blogItem = null, blogAtRoot = false;
  if (opt.show_on_front === "page" && byId.get(opt.page_on_front)?.type === "page") { homeItem = byId.get(opt.page_on_front); if (opt.page_for_posts) blogItem = byId.get(opt.page_for_posts) || null; }
  else if (opt.show_on_front === "posts") blogAtRoot = true;
  else {
    homeItem = entries.find((i) => i.type === "page" && !i.parent && HOME_SLUGS.has(dec(i.slug || "").toLowerCase())) || null;
    if (homeItem) report.assumptions.push({ code: "home_page_by_slug", itemId: homeItem.id, slug: homeItem.slug });
    else if (posts.length) { blogAtRoot = true; report.assumptions.push({ code: "home_is_blog_index" }); }
    else { homeItem = entries.filter((i) => i.type === "page").sort((a, b) => a.menuOrder - b.menuOrder || a.id - b.id)[0] || null; if (homeItem) report.assumptions.push({ code: "home_page_first_page", itemId: homeItem.id }); }
  }

  // ---- المسارات
  const taken = new Map(), idMap = new Map(), origIndex = new Map(), finalPaths = new Set();
  const claim = (path, label) => {
    let p = normPath(path); if (RESERVED.test(p)) p = normPath("/p" + p);
    let k = fileOfPath(p).toLowerCase(), n = 1; const base = p;
    while (taken.has(k)) { n++; p = base.endsWith("/") ? base.slice(0, -1) + "-" + n + "/" : base.replace(/(\.html?)$/i, `-${n}$1`); k = fileOfPath(p).toLowerCase(); }
    if (n > 1) notes.push({ code: "path_collision", from: base, to: p, item: label });
    taken.set(k, label); finalPaths.add(p); return p;
  };
  const pageChain = (it) => { const seg = []; let cur = it, guard = 0; while (cur && guard++ < 12) { seg.unshift(dec(cur.slug || "") || "page-" + cur.id); cur = cur.parent ? byId.get(cur.parent) : null; } return seg.join("/"); };
  const derive = (it) => {
    if (it.type === "page") return "/" + pageChain(it) + "/";
    const slug = dec(it.slug || "") || it.type + "-" + it.id;
    if (it.type === "post") {
      const st = opt.permalink_structure; const d = String(it.date || "").match(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/) || [];
      if (st && st.includes("%")) return st.replace(/%year%/g, d[1] || "0000").replace(/%monthnum%/g, d[2] || "00").replace(/%day%/g, d[3] || "00").replace(/%hour%/g, d[4] || "00").replace(/%minute%/g, d[5] || "00").replace(/%second%/g, d[6] || "00").replace(/%post_id%/g, String(it.id)).replace(/%postname%/g, slug).replace(/%category%/g, (it.categories || [])[0] || "uncategorized").replace(/%author%/g, slugify(it.author) || "author");
      return "/" + slug + "/";
    }
    return "/" + it.type + "/" + slug + "/";
  };
  const linkPath = (it) => { if (!it.link) return null; try { const u = new URL(it.link); if (/[?&](p|page_id)=\d+/.test(u.search)) return null; let p = dec(u.pathname); if (basePath && (p === basePath || p.startsWith(basePath + "/"))) p = p.slice(basePath.length) || "/"; return normPath(p); } catch { return null; } };
  if (homeItem) taken.set("index.html", "home"), finalPaths.add("/");
  else if (blogAtRoot) taken.set("index.html", "blog"), finalPaths.add("/");
  const pages = [];
  for (const it of entries) {
    const orig = linkPath(it), wanted = orig || normPath(derive(it));
    const path = it === homeItem ? "/" : claim(wanted, "item:" + it.id);
    idMap.set(it.id, { path, item: it }); if (orig && !origIndex.has(orig)) origIndex.set(orig, path);
    if (orig && orig !== path && origIndex.get(orig) === path) report.redirects.push({ from: orig, to: path, via: "meta-refresh", reason: it === homeItem ? "home" : "path_changed" });
    pages.push({ id: it.id, type: it.type, title: it.title || "", path, file: fileOfPath(path), item: it });
  }
  origIndex.set("/", "/");
  const blogPath = blogItem ? idMap.get(blogItem.id)?.path : posts.length ? (blogAtRoot ? "/" : claim("/blog/", "blog-index")) : null;
  if (blogPath && !blogAtRoot) finalPaths.add(blogPath);

  // ---- وسائط وروابط
  const mediaIn = o.media instanceof Map ? o.media : new Map(Object.entries(o.media || {})), mediaLc = new Map([...mediaIn.keys()].map((k) => [k.toLowerCase(), k]));
  const used = new Map(), refd = new Set(), hot = new Set(), rej = new Map(); let variants = 0, curFlags = null, curBase = homeUrl || "https://invalid.example/";
  const findMedia = (rel) => {
    const cands = [rel, rel.replace(/-\d+x\d+(\.\w+)$/, "$1"), rel.replace(/-scaled(\.\w+)$/, "$1"), rel.replace(/-\d+x\d+(\.\w+)$/, "$1").replace(/-scaled(\.\w+)$/, "$1")];
    for (const c of cands) { const k = mediaIn.has(c) ? c : mediaLc.get(c.toLowerCase()); if (k) { if (c !== rel) variants++; return k; } }
    return null;
  };
  const mediaUrl = (rel, u) => {
    refd.add(rel); const k = findMedia(rel);
    if (k) {
      if (!used.has(k)) { const bytes = mediaIn.get(k), why = checkMedia(k, bytes); if (why) { rej.set(k, why); used.set(k, null); } else used.set(k, bytes); }
      if (used.get(k)) return enc("/wp-content/uploads/" + k) + (u.hash || "");
      curFlags?.add("media_rejected");
    } else curFlags?.add("media_hotlinked");
    hot.add(u.href); return u.href;
  };
  const localize = (raw, ctx = {}) => {
    if (!raw || raw.startsWith("#")) return raw; if (/^(mailto:|tel:|data:)/i.test(raw)) return raw;
    let u; try { u = new URL(raw, curBase); } catch { return raw; } if (!/^https?:$/.test(u.protocol)) return raw;
    if (!hosts.has(u.host.toLowerCase())) { if (ctx.tag === "a") report.links.external++; return raw; }
    let p = dec(u.pathname); if (basePath && (p === basePath || p.startsWith(basePath + "/"))) p = p.slice(basePath.length) || "/";
    const up = /\/wp-content\/uploads\/(.+)$/.exec(p); if (up) return mediaUrl(up[1], u);
    if (/^\/wp-(content|includes)\//.test(p)) { curFlags?.add("external_theme_asset"); return u.href; }
    const id = parseInt(u.searchParams.get("p") || u.searchParams.get("page_id") || "", 10); if (id && idMap.has(id)) return enc(idMap.get(id).path) + u.hash;
    const np = normPath(p); const hit = origIndex.get(np) || (finalPaths.has(np) ? np : null);
    if (hit) return enc(hit) + u.hash;
    if (ctx.tag === "a") { if (!report.links.unresolved.includes(np)) report.links.unresolved.push(np); curFlags?.add("link_unresolved"); }
    return enc(np) + u.hash;
  };
  const mapUrl = (u, ctx) => localize(u, ctx);
  const attachments = new Map(model.attachments.map((a) => [a.id, a]));
  const note = (kind, name, itemId) => { const bag = kind === "dynamic_block" ? report.content.dynamicBlocks : report.content.shortcodes; bag[name] = (bag[name] || 0) + 1; curFlags?.add(kind + ":" + name); };

  // ---- تحويل المحتوى
  const contentFlags = {}; const flagsByItem = new Map();
  for (const pg of pages) {
    const it = pg.item, flags = new Set(); curFlags = flags; curBase = it.link || homeUrl || "https://invalid.example/";
    const ed = metaOne(it.meta?._elementor_data); let html = "", usedEl = false, removed;
    if (ed && String(ed).trim().startsWith("[")) {
      const r = convertElementor(ed, { mapUrl, note, itemId: it.id });
      if (r.ok && r.html.replace(/<[^>]+>/g, "").trim()) { html = r.html; usedEl = true; removed = r.removed; contentFlags.elementor = true; report.content.elementor.pages++; for (const [k, n] of Object.entries(r.unsupported)) { report.content.elementor.unsupported[k] = (report.content.elementor.unsupported[k] || 0) + n; flags.add("elementor_unsupported:" + k); } }
    }
    if (!usedEl) { const r = convertContent(it.content, { itemId: it.id, mapUrl, note, attachments }); html = r.html; removed = r.removed; if (r.blocks) contentFlags.gutenberg = true; }
    for (const [k, n] of Object.entries(removed || {})) if (n && ["script", "form", "iframe", "object", "svg"].includes(k)) { report.content.removed[k] = (report.content.removed[k] || 0) + n; if (k !== "script") flags.add("removed_" + k); }
    const thumbId = parseInt(metaOne(it.meta?._thumbnail_id), 10), tAtt = attById.get(thumbId);
    pg.thumb = tAtt ? localize(tAtt.url, { tag: "img" }) : ""; pg.thumbAlt = tAtt?.alt || "";
    pg.html = html; pg.flags = flags; flagsByItem.set(it.id, flags);
    pg.seo = it.seo || (it.seo = seoFromMetaSafe(it.meta || {}));
    pg.srcText = usedEl ? elementorText(ed) : srcText(it.content);
  }
  curFlags = null;

  // ---- التصنيفات والوسوم
  const catBase = (opt.category_base || "category").replace(/^\/+|\/+$/g, ""), tagBase = (opt.tag_base || "tag").replace(/^\/+|\/+$/g, "");
  const termsBy = new Map(model.terms.filter((t) => t.taxonomy === "category" || t.taxonomy === "post_tag").map((t) => [t.taxonomy + ":" + t.slug, t]));
  const counts = new Map(); for (const p of posts) for (const s of p.categories || []) counts.set("category:" + s, (counts.get("category:" + s) || 0) + 1); for (const p of posts) for (const s of p.tags || []) counts.set("post_tag:" + s, (counts.get("post_tag:" + s) || 0) + 1);
  const archivePath = new Map();   // "category:slug" → path
  for (const [k] of counts) { const [tax, slug] = [k.slice(0, k.indexOf(":")), k.slice(k.indexOf(":") + 1)]; const base = tax === "category" ? catBase : tagBase; const want = "/" + base + "/" + dec(slug) + "/"; if (!taken.has(fileOfPath(normPath(want)).toLowerCase())) archivePath.set(k, claim(want, "archive:" + k)); else notes.push({ code: "archive_skipped_collision", path: want }); }
  const termName = (k) => termsBy.get(k)?.name || dec(k.slice(k.indexOf(":") + 1));
  const termById = new Map(model.terms.map((t) => [t.id, t]));

  // ---- التنقل
  const pickMenu = (re) => model.menus.find((m) => re.test(m.slug + " " + m.name));
  const mainMenu = pickMenu(/main|primary|header|principal|رئيس|الرئيسية|menu-?1|top/i) || model.menus.find((m) => !/footer|تذييل|pied|social/i.test(m.slug + " " + m.name)) || null, footMenu = pickMenu(/footer|تذييل|pied/i) || null;
  const menuHref = (mi) => {
    if (mi.type === "post_type" || mi.type === "post_type_archive") { const r = idMap.get(mi.objectId); return r ? r.path : (mi.type === "post_type_archive" && blogPath ? blogPath : null); }
    if (mi.type === "taxonomy") { const t = termById.get(mi.objectId); return t ? archivePath.get(t.taxonomy + ":" + t.slug) || null : null; }
    if (mi.url) { curBase = homeUrl; const r = localize(mi.url, { tag: "a" }); return r === "#" ? null : r; }
    return null;
  };
  const renderMenu = (menu, cls) => {
    if (!menu || !menu.items.length) return "";
    const kidsOf = (pid) => menu.items.filter((i) => i.parent === pid);
    const li = (mi, depth) => { if (depth > 4) return ""; const h = menuHref(mi), label = E(mi.title || (h && idMap.size && [...idMap.values()].find((x) => x.path === h)?.item.title) || ""), sub = kidsOf(mi.id).map((c) => li(c, depth + 1)).join(""); if (!label && !sub) return ""; const ext = h && /^https?:/i.test(h); return `<li>${h ? `<a href="${A(h.startsWith("/") ? enc(dec(h)) : h)}"${ext ? ' rel="noopener"' : ""}>${label}</a>` : `<span>${label}</span>`}${sub ? `<ul>${sub}</ul>` : ""}</li>`; };
    const top = menu.items.filter((i) => !i.parent || !menu.items.some((x) => x.id === i.parent)); const body = top.map((i) => li(i, 0)).join(""); return body ? `<nav class="${cls}"><ul>${body}</ul></nav>` : "";
  };
  let navHtml = renderMenu(mainMenu, "sb-nav"), footNav = renderMenu(footMenu, "sb-foot-nav");
  if (!navHtml) {
    const tops = pages.filter((p) => p.type === "page" && !p.item.parent && p.item !== homeItem).sort((a, b) => a.item.menuOrder - b.item.menuOrder || a.id - b.id).slice(0, 8);
    navHtml = `<nav class="sb-nav"><ul><li><a href="/">${E(ui.home)}</a></li>${blogPath && blogPath !== "/" && !blogItem ? `<li><a href="${A(enc(blogPath))}">${E(ui.posts)}</a></li>` : ""}${tops.map((p) => `<li><a href="${A(enc(p.path))}">${E(p.title)}</a></li>`).join("")}</ul></nav>`;
    report.assumptions.push({ code: "nav_generated_from_pages" });
  }

  // ---- القالب
  const absOf = (path) => (canonBase ? canonBase + enc(path) : "");
  const head = ({ title, desc, path, noindex, ogImage, ogType = "website", canonical }) => {
    const abs = canonical || absOf(path);
    const img = ogImage && /^https?:/i.test(ogImage) ? ogImage : ogImage && canonBase ? canonBase + ogImage : "";
    return `<!doctype html>\n<html lang="${A(lang)}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${E(title)}</title>${desc ? `<meta name="description" content="${A(desc)}">` : ""}${noindex ? '<meta name="robots" content="noindex,follow">' : ""}${abs ? `<link rel="canonical" href="${A(abs)}">` : ""}<meta property="og:site_name" content="${A(siteName)}"><meta property="og:title" content="${A(title)}">${desc ? `<meta property="og:description" content="${A(desc)}">` : ""}<meta property="og:type" content="${ogType}">${abs ? `<meta property="og:url" content="${A(abs)}">` : ""}${img ? `<meta property="og:image" content="${A(img)}">` : ""}<meta name="twitter:card" content="${img ? "summary_large_image" : "summary"}"><link rel="stylesheet" href="/sb-assets/style.css"></head>`;
  };
  const shell = (headHtml, inner) => `${headHtml}<body><header class="sb-head"><div class="sb-wrap"><a class="sb-brand" href="/">${E(siteName)}</a>${navHtml}</div></header><main class="sb-wrap">${inner}</main><footer class="sb-foot"><div class="sb-wrap">${footNav}<div>© ${year} ${E(siteName)} — ${E(ui.rights)}</div></div></footer></body></html>\n`;
  const put = (path, html) => files.set(fileOfPath(path), html);
  const cards = (list) => `<ul class="sb-cards">${list.map((p) => `<li class="sb-card"><a href="${A(enc(p.path))}">${p.thumb ? `<img src="${A(p.thumb)}" alt="${A(p.thumbAlt)}" loading="lazy">` : ""}<div><h2>${E(p.title || p.item.slug)}</h2>${dateOf(p.item.date) ? `<div class="sb-meta">${dateOf(p.item.date)}</div>` : ""}<p>${E(trunc(htmlToText(p.item.excerpt || "") || htmlToText(p.html), 170))}</p></div></a></li>`).join("")}</ul>`;
  const postList = pages.filter((p) => p.type === "post").sort((a, b) => String(b.item.date).localeCompare(String(a.item.date)) || b.id - a.id);
  const listing = (path, title, list, extraTop = "", desc = "") => {
    const n = Math.max(1, Math.ceil(list.length / perPage)); const at = (i) => (i === 1 ? path : (path === "/" ? "/" : path) + "page/" + i + "/");
    for (let i = 1; i <= n; i++) {
      const slice = list.slice((i - 1) * perPage, i * perPage), pg = at(i);
      const pager = n > 1 ? `<div class="sb-pager"><span>${i < n ? `<a href="${A(enc(at(i + 1)))}">${E(ui.older)}</a>` : ""}</span><span>${i > 1 ? `<a href="${A(enc(at(i - 1)))}">${E(ui.newer)}</a>` : ""}</span></div>` : "";
      const t = i > 1 ? `${title} (${i})` : title;
      put(pg, shell(head({ title: path === "/" && i === 1 ? siteName + (tagline ? " — " + tagline : "") : `${t} — ${siteName}`, desc: desc || tagline, path: pg, noindex: i > 1 }), `${i === 1 ? extraTop : ""}${path === "/" ? "" : `<h1>${E(title)}</h1>`}${cards(slice)}${pager}`));
      report.summary.pages++;
    }
  };

  // ---- كتابة الصفحات
  for (const pg of pages) {
    const it = pg.item, seo = pg.seo, v = { title: it.title, siteName, tagline, year, date: dateOf(it.date), category: termName("category:" + (it.categories?.[0] || "")), excerpt: htmlToText(it.excerpt || "") };
    const title = substVars(seo.title, v) || (pg.path === "/" && homeItem === it ? siteName + (tagline ? " — " + tagline : "") : `${it.title || it.slug || ""} — ${siteName}`);
    const desc = substVars(seo.description, v) || trunc(htmlToText(it.excerpt || "") || htmlToText(pg.html), 155);
    const og = seo.ogImage ? localize(seo.ogImage, { tag: "img" }) : pg.thumb;
    const cats = it.type === "post" ? (it.categories || []).filter((s) => archivePath.has("category:" + s)).map((s) => `<a href="${A(enc(archivePath.get("category:" + s)))}">${E(termName("category:" + s))}</a>`).join("، ") : "";
    const tags = it.type === "post" ? (it.tags || []).filter((s) => archivePath.has("post_tag:" + s)).map((s) => `<a href="${A(enc(archivePath.get("post_tag:" + s)))}">${E(termName("post_tag:" + s))}</a>`).join(" · ") : "";
    const meta = it.type === "post" ? `<div class="sb-meta">${dateOf(it.date) ? `<time datetime="${dateOf(it.date)}">${dateOf(it.date)}</time>` : ""}${cats ? " · " + cats : ""}</div>` : "";
    const isBlogPage = it === blogItem;
    const inner = `<article><h1>${E(it.title || "")}</h1>${meta}${pg.thumb && !pg.html.includes(pg.thumb) ? `<img class="sb-thumb" src="${A(pg.thumb)}" alt="${A(pg.thumbAlt)}">` : ""}<div class="sb-content">${pg.html}</div>${tags ? `<div class="sb-meta">${tags}</div>` : ""}</article>`;
    if (isBlogPage) continue;     // يُكتب مع قائمة المقالات أدناه
    put(pg.path, shell(head({ title, desc, path: pg.path, noindex: seo.noindex, ogImage: og, ogType: it.type === "post" ? "article" : "website" }), inner));
    report.summary.pages++; if (seo.title) report.seo.titles++; if (seo.description) report.seo.descriptions++; if (seo.noindex) report.seo.noindex++;
    pg.title2 = title; pg.desc = desc;
  }
  if (blogPath) {
    const topHtml = blogItem ? `<article><h1>${E(blogItem.title || "")}</h1><div class="sb-content">${pages.find((p) => p.item === blogItem).html}</div></article>` : "";
    listing(blogPath, blogItem?.title || ui.posts, postList, topHtml, "");
    if (blogItem) { const bp = pages.find((p) => p.item === blogItem); bp.title2 = bp.title; }
  }
  for (const [k, path] of archivePath) { const tax = k.slice(0, k.indexOf(":")), list = postList.filter((p) => (tax === "category" ? p.item.categories : p.item.tags || []).includes(k.slice(k.indexOf(":") + 1))); if (list.length) listing(path, `${tax === "category" ? ui.cat : ui.tag}: ${termName(k)}`, list); }
  if (!files.has("index.html")) notes.push({ code: "no_home_page" });

  // ---- إعادة التوجيه (meta-refresh)
  for (const r of report.redirects) {
    if (RESERVED.test(normPath(r.from))) { r.via = "skipped_reserved"; continue; }
    const from = normPath(r.from), key = fileOfPath(from).toLowerCase(); if (taken.has(key) || files.has(fileOfPath(from))) { r.via = "skipped_collision"; continue; }
    const to = r.to, tgt = enc(to);
    put(from, `<!doctype html>\n<html lang="${A(lang)}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${E(ui.redirect)}</title><meta name="robots" content="noindex"><link rel="canonical" href="${A(canonBase ? canonBase + tgt : tgt)}"><meta http-equiv="refresh" content="0; url=${A(tgt)}"></head><body><p><a href="${A(tgt)}">${E(ui.redirect)}</a></p></body></html>\n`); taken.set(key, "redirect");
  }

  // ---- ملفات عامة
  files.set("sb-assets/style.css", THEME_CSS);
  files.set("404.html", shell(head({ title: `${ui.notFound} — ${siteName}`, desc: "", path: "/404.html", noindex: true }), `<h1>${E(ui.notFound)}</h1><p><a href="/">${E(ui.back)}</a></p>`));
  const urls = [...files.keys()].filter((f) => f.endsWith("index.html") && !f.startsWith("sb-assets/") && !report.redirects.some((r) => fileOfPath(normPath(r.from)) === f && r.via === "meta-refresh")).map((f) => (f === "index.html" ? "/" : "/" + f.slice(0, -"index.html".length)));
  files.set("robots.txt", `User-agent: *\nAllow: /\n${canonBase ? `Sitemap: ${canonBase}/sitemap.xml\n` : ""}`);
  if (canonBase) { files.set("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.sort().map((u) => `<url><loc>${E(canonBase + enc(u))}</loc></url>`).join("\n")}\n</urlset>\n`); report.seo.canonical = true; }
  else notes.push({ code: "no_canonical_base", message: "لم يُحدَّد canonicalBase: لا sitemap.xml ولا canonical مطلق؛ أضِفه بعد معرفة نطاق النشر." });

  // ---- الوسائط المنسوخة
  let total = 0; for (const [k, bytes] of used) { if (!bytes) continue; if (total + bytes.length > SITE_LIMITS.maxMediaTotal) { rej.set(k, "total_limit"); continue; } total += bytes.length; files.set("wp-content/uploads/" + k, bytes); report.media.copied++; }
  report.media.copiedBytes = total; report.media.referenced = refd.size; report.media.hotlinked = [...hot]; report.media.rejected = [...rej].map(([path, reason]) => ({ path, reason })); report.media.variantsResolved = variants;

  // ---- تصنيف العناصر + الإضافات + الخلاصة
  for (const pg of pages) {
    const rs = [...pg.flags]; const row = { id: pg.id, type: pg.type, title: pg.title, path: pg.path, file: pg.file };
    if (rs.length) report.items.partial.push({ ...row, reasons: rs }); else report.items.imported.push(row);
  }
  report.plugins = analyzePlugins((model.plugins || []).map((p) => p.slug), { generator: model.source.generator, contentFlags });
  report.summary.items = pages.length;
  report.summary.status = pages.length === 0 ? "failed" : report.items.partial.length || report.media.hotlinked.length || report.media.rejected.length || report.items.skipped.some((s) => s.reason === "limit") ? "partial" : "success";
  if (model.stats?.products) notes.push({ code: "products_not_converted", count: model.stats.products, message: "منتجات WooCommerce لا تُحوَّل؛ أنشئ المتجر بـ SABYOR Commerce." });
  if (model.stats?.forms?.length) notes.push({ code: "forms_not_converted", count: model.stats.forms.length, message: "نماذج الاتصال لا تُحوَّل؛ أعد بناءها بـ SABYOR Form." });
  if (model.stats?.comments) notes.push({ code: "comments_not_imported", count: model.stats.comments });
  return { files, report, built: { pages: pages.map((p) => ({ id: p.id, type: p.type, title: p.title, path: p.path, file: p.file, srcText: p.srcText, seo: p.seo, flags: [...p.flags], html: p.html })), homePath: files.has("index.html") ? "/" : null, blogPath, idMap: new Map([...idMap].map(([k, v]) => [k, v.path])), lang, dir, canonBase } };
}

const seoFromMetaSafe = (m) => { try { return seoFromMeta(m); } catch { return {}; } };
/** نص الأصل للمقارنة (قبل التحويل): بلا تعليقات كتل ولا أكواد مختصرة. */
export function srcText(raw) { return htmlToText(String(raw || "").replace(/<!--[\s\S]*?-->/g, "").replace(/\[\/?[a-zA-Z][\w-]*(?:\s[^\]]*)?\]/g, " ")); }
const ELEM_TEXT_KEYS = new Set(["title", "editor", "text", "description_text", "title_text", "tab_title", "tab_content", "testimonial_content", "testimonial_name", "caption", "html", "prefix", "suffix"]);
export function elementorText(data) {
  let t; try { t = typeof data === "string" ? JSON.parse(data) : data; } catch { return ""; } const out = [];
  const walk = (n, d = 0) => { if (d > 60 || n == null) return; if (Array.isArray(n)) { n.forEach((x) => walk(x, d + 1)); return; } if (typeof n === "object") for (const [k, v] of Object.entries(n)) { if (typeof v === "string" && ELEM_TEXT_KEYS.has(k)) out.push(htmlToText(v)); else if (v && typeof v === "object") walk(v, d + 1); } };
  walk(t); return out.join(" ").trim();
}
