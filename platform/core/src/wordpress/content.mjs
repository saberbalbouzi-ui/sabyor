/* محوّل محتوى WordPress → HTML نظيف: كتل Gutenberg (تعليقات wp: تُنزع ويبقى HTML)، الأكواد المختصرة (caption/gallery/embed/video/audio تُحوَّل؛ المجهولة تُنزع مع حفظ النص الداخلي وتُبلَّغ)،
   تضمين يوتيوب/فيميو (روابط خاصة فقط، إطار من قائمة سماح)، wpautop للمحتوى الكلاسيكي، ثم التنقية عبر sanitize (الخط الدفاعي الوحيد). لا يُنفَّذ شيء من المحتوى. */
import { sanitize, autop, escapeHtml, escapeAttr } from "./html.mjs";

export const KNOWN_UNCONVERTED = /^(contact-form-7|wpforms|ninja_form|gravityform|forminator|fluentform|rev_slider|layerslider|smartslider3|metaslider|vc_[\w-]+|et_pb_[\w-]+|elementor-template|woocommerce_[\w-]+|products|product_page|add_to_cart|wpml_[\w-]+|mailchimp[\w-]*|mc4wp_form|tablepress|ultimate_[\w-]+|rank_math_[\w-]+|yoast[\w-]*|login_form|wp_login_form|bbp-[\w-]+|buddypress[\w-]*|learn_press_[\w-]+|recent_posts|latest_posts)$/i;
const SC_RE = /\[(\/?)([a-zA-Z][\w-]*)((?:\s+[^\]]*?)?)\s*(\/?)\]/g;
export function parseAttrs(s) {
  const o = {}, re = /([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'\]]+))/g; let m;
  while ((m = re.exec(s || ""))) o[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
  return o;
}
export function embedUrl(url) {
  let u; try { u = new URL(String(url).trim()); } catch { return null; }
  const h = u.hostname.replace(/^www\./, "").toLowerCase();
  if (h === "youtu.be") { const id = u.pathname.slice(1).split("/")[0]; return /^[\w-]{6,15}$/.test(id) ? { provider: "youtube", src: `https://www.youtube-nocookie.com/embed/${id}` } : null; }
  if (h === "youtube.com" || h === "m.youtube.com" || h === "youtube-nocookie.com") {
    const id = u.searchParams.get("v") || (/^\/(embed|shorts|live)\/([\w-]{6,15})/.exec(u.pathname) || [])[2];
    return id && /^[\w-]{6,15}$/.test(id) ? { provider: "youtube", src: `https://www.youtube-nocookie.com/embed/${id}` } : null;
  }
  if (h === "vimeo.com" || h === "player.vimeo.com") { const id = (/(\d{5,12})/.exec(u.pathname) || [])[1]; return id ? { provider: "vimeo", src: `https://player.vimeo.com/video/${id}` } : null; }
  return null;
}
export const embedHtml = (src, title = "") => `<div class="sb-embed"><iframe src="${escapeAttr(src)}" title="${escapeAttr(title || "video")}" loading="lazy" allowfullscreen></iframe></div>`;

/** ctx: {attachments: Map(id→att), note(kind,name,itemId), itemId, mapUrl, onRef}. يعيد {html, removed, blocks:boolean} */
export function convertContent(raw, ctx = {}) {
  let s = String(raw ?? "").replace(/\r\n?/g, "\n"); const itemId = ctx.itemId, note = ctx.note || (() => {});
  const isBlocks = /<!--\s*wp:/.test(s);
  // كتل ديناميكية ذاتية الإغلاق (لا محتوى مخزَّن لها): تُحذف ويُبلَّغ عنها
  s = s.replace(/<!--\s*wp:([\w/-]+)(\s+\{[\s\S]*?\})?\s*\/-->/g, (m, name) => { if (name !== "more" && name !== "nextpage") note("dynamic_block", name, itemId); return ""; });
  s = s.replace(/<!--\s*\/?wp:[\s\S]*?-->/g, "").replace(/<!--\s*(more|nextpage)[^>]*-->/gi, "");
  // أكواد مختصرة مزدوجة معروفة أولاً
  s = s.replace(/\[caption([^\]]*)\]([\s\S]*?)\[\/caption\]/gi, (m, a, inner) => {
    const img = /(<a\b[^>]*>\s*)?<img\b[^>]*>(\s*<\/a>)?/i.exec(inner); if (!img) return inner;
    const cap = inner.replace(img[0], "").replace(/\s+/g, " ").trim(); return `<figure class="wp-caption">${img[0]}${cap ? `<figcaption>${cap}</figcaption>` : ""}</figure>`;
  });
  s = s.replace(/\[embed[^\]]*\]\s*(https?:\/\/[^\s\[\]<]+)\s*\[\/embed\]/gi, (m, u) => { const e = embedUrl(u); return e ? embedHtml(e.src) : `<p><a href="${escapeAttr(u)}">${escapeHtml(u)}</a></p>`; });
  s = s.replace(/\[gallery([^\]]*)\]/gi, (m, a) => {
    const at = parseAttrs(a), ids = String(at.ids || "").split(",").map((x) => parseInt(x, 10)).filter(Boolean), cols = Math.max(1, Math.min(6, parseInt(at.columns, 10) || 3));
    const list = ids.length ? ids.map((i) => ctx.attachments?.get(i)).filter(Boolean) : [...(ctx.attachments?.values() || [])].filter((x) => x.parent === itemId && /^image\//.test(x.mime));
    if (!list.length) { note("shortcode", "gallery(empty)", itemId); return ""; }
    return `<div class="sb-gallery cols-${cols}">${list.map((x) => `<figure><img src="${escapeAttr(x.url)}" alt="${escapeAttr(x.alt || x.title || "")}"></figure>`).join("")}</div>`;
  });
  s = s.replace(/\[(video|audio)([^\]]*)\](?:\s*\[\/\1\])?/gi, (m, kind, a) => { const at = parseAttrs(a), src = at.src || at.mp4 || at.mp3 || at.webm || at.ogg || at.m4a || at.wav; if (!src) { note("shortcode", kind, itemId); return ""; } return kind.toLowerCase() === "video" ? `<video controls src="${escapeAttr(src)}"></video>` : `<audio controls src="${escapeAttr(src)}"></audio>`; });
  // الباقي: مجهول ⇒ يُنزع مع حفظ النص الداخلي (إن كان الوسم مزدوجاً)
  s = s.replace(/\[\[([a-zA-Z][\w-]*[^\]]*)\]\]/g, "\u0001$1\u0002");   // [[x]] هروب حرفي
  s = s.replace(SC_RE, (m, close, name, attrs) => {
    const pairedHere = !close && new RegExp(`\\[/${name}\\]`, "i").test(s);
    if (!(KNOWN_UNCONVERTED.test(name) || /=/.test(attrs) || /[_-]/.test(name) || close || pairedHere)) return m;   // [sic] [Applause] تبقى نصاً
    if (!close) note("shortcode", name.toLowerCase(), itemId);
    return "";
  });
  s = s.replace(/\u0001/g, "[").replace(/\u0002/g, "]");
  // روابط تضمين وحدها في سطر/فقرة (WordPress autoembed + كتلة embed)
  s = s.replace(/(^|>|\n)\s*(https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be|vimeo\.com)\/[^\s<]+)\s*(?=<|\n|$)/g, (m, pre, u) => { const e = embedUrl(u); return e ? `${pre}${embedHtml(e.src)}` : m; });
  if (!isBlocks) s = autop(s);
  const out = sanitize(s, { mapUrl: ctx.mapUrl, onRef: ctx.onRef });
  return { html: out.html, removed: out.removed, blocks: isBlocks };
}
