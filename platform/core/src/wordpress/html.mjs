/* أدوات HTML للاستيراد: محلّل رموز متسامح، مُنقٍّ بقائمة سماح (بلا سكربت ولا معالجات أحداث ولا javascript: ولا نماذج ولا iframe غير موثوق)، إعادة كتابة الروابط والوسائط،
   استخراج نص، wpautop مبسّط، واستخراج منطقة عنصر بالفئة/الوسم. المُنقّي هو خط الدفاع الوحيد بين محتوى مستورد غير موثوق والموقع المنشور.
   كل ما يُحذف يُسجَّل في removed (يُرفَع إلى تقرير الاستيراد) ولا يُسكَت عنه. */

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
export const BLOCK = new Set(["address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "main", "nav", "ol", "p", "pre", "section", "table", "ul", "li", "dd", "dt", "tr", "td", "th", "thead", "tbody", "tfoot", "caption", "iframe", "video", "audio", "picture", "canvas", "noscript", "script", "style"]);
const RAW = new Set(["script", "style", "textarea", "title"]);
const DROP_WITH_CONTENT = new Set(["script", "style", "form", "object", "embed", "applet", "noscript", "template", "svg", "math", "canvas", "select", "textarea", "head", "title", "frameset", "frame"]);
const DROP_VOID = new Set(["link", "meta", "base", "input", "param", "basefont"]);
const ALLOWED = new Set(["a", "abbr", "address", "article", "aside", "audio", "b", "bdi", "bdo", "blockquote", "br", "caption", "cite", "code", "col", "colgroup", "dd", "del", "details", "dfn", "div", "dl", "dt", "em", "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "i", "iframe", "img", "ins", "kbd", "li", "main", "mark", "nav", "ol", "p", "picture", "pre", "q", "s", "samp", "section", "small", "source", "span", "strong", "sub", "summary", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "time", "tr", "track", "u", "ul", "var", "video", "wbr", "button"]);
const GLOBAL_ATTRS = new Set(["class", "id", "title", "lang", "dir", "role", "style", "hidden"]);
const TAG_ATTRS = { a: ["href", "target", "rel", "download", "hreflang"], img: ["src", "srcset", "sizes", "alt", "width", "height", "loading", "decoding"], source: ["src", "srcset", "type", "media", "sizes"], video: ["src", "controls", "poster", "preload", "loop", "muted", "playsinline", "width", "height"], audio: ["src", "controls", "preload", "loop", "muted"], track: ["src", "kind", "srclang", "label", "default"], iframe: ["src", "width", "height", "allowfullscreen", "title", "loading"], td: ["colspan", "rowspan", "headers"], th: ["colspan", "rowspan", "scope", "headers"], col: ["span"], colgroup: ["span"], ol: ["start", "type", "reversed"], li: ["value"], time: ["datetime"], blockquote: ["cite"], q: ["cite"], del: ["cite", "datetime"], ins: ["cite", "datetime"], details: ["open"], button: [] };
export const IFRAME_HOSTS = ["www.youtube.com", "youtube.com", "www.youtube-nocookie.com", "player.vimeo.com", "www.google.com/maps/embed", "maps.google.com", "w.soundcloud.com", "open.spotify.com", "www.dailymotion.com"];
const STYLE_PROPS = new Set(["color", "background", "background-color", "background-image", "background-size", "background-position", "background-repeat", "text-align", "font-size", "font-weight", "font-style", "font-family", "line-height", "letter-spacing", "text-decoration", "text-transform", "margin", "margin-top", "margin-bottom", "margin-left", "margin-right", "padding", "padding-top", "padding-bottom", "padding-left", "padding-right", "width", "max-width", "min-width", "height", "min-height", "max-height", "border", "border-top", "border-bottom", "border-left", "border-right", "border-color", "border-style", "border-width", "border-radius", "display", "flex", "flex-basis", "flex-direction", "flex-wrap", "flex-grow", "flex-shrink", "gap", "row-gap", "column-gap", "justify-content", "align-items", "align-self", "float", "object-fit", "aspect-ratio", "box-shadow", "opacity", "vertical-align", "white-space", "list-style", "overflow", "direction"]);

const decode = (s) => s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos|nbsp|hellip|mdash|ndash|laquo|raquo|rsquo|lsquo|rdquo|ldquo|copy|reg);/g, (m, g) => {
  if (g[0] === "#") { const cp = g[1] === "x" || g[1] === "X" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10); return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : ""; }
  return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", hellip: "…", mdash: "—", ndash: "–", laquo: "«", raquo: "»", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", copy: "©", reg: "®" })[g];
});
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const escapeAttr = escapeHtml;

/** يعيد قائمة رموز مع إزاحات المصدر: {t:'text'|'open'|'close'|'comment'|'doctype', name, attrs:[[k,v]], self, s, e, raw} */
export function tokenize(html) {
  const out = [], n = html.length; let i = 0;
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt < 0) { out.push({ t: "text", s: i, e: n, raw: html.slice(i) }); break; }
    if (lt > i) out.push({ t: "text", s: i, e: lt, raw: html.slice(i, lt) });
    i = lt;
    if (html.startsWith("<!--", i)) { const e = html.indexOf("-->", i + 4); const end = e < 0 ? n : e + 3; out.push({ t: "comment", s: i, e: end, raw: html.slice(i, end) }); i = end; continue; }
    if (html[i + 1] === "!" || html[i + 1] === "?") { const e = html.indexOf(">", i + 2); const end = e < 0 ? n : e + 1; out.push({ t: "doctype", s: i, e: end, raw: html.slice(i, end) }); i = end; continue; }
    const m = /^<(\/?)([A-Za-z][A-Za-z0-9:-]*)/.exec(html.slice(i, i + 80));
    if (!m) { out.push({ t: "text", s: i, e: i + 1, raw: "<" }); i++; continue; }
    let j = i + m[0].length, q = null; while (j < n) { const c = html[j]; if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === ">") break; j++; }
    const end = Math.min(j + 1, n), name = m[2].toLowerCase();
    if (m[1]) { out.push({ t: "close", name, s: i, e: end, raw: html.slice(i, end) }); i = end; continue; }
    const body = html.slice(i + m[0].length, j), attrs = []; let self = /\/\s*$/.test(body);
    const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g; let a; let guard = 0;
    while ((a = re.exec(body)) && guard++ < 80) attrs.push([a[1].toLowerCase(), decode(a[2] ?? a[3] ?? a[4] ?? "")]);
    out.push({ t: "open", name, attrs, self: self || VOID.has(name), s: i, e: end, raw: html.slice(i, end) });
    i = end;
    if (RAW.has(name) && !self) { const re2 = new RegExp("</" + name + "\\s*>", "i"); const rest = html.slice(i); const mm = re2.exec(rest); const stop = mm ? i + mm.index : n; if (stop > i) out.push({ t: "text", s: i, e: stop, raw: html.slice(i, stop), rawtext: true }); i = stop; }
  }
  return out;
}

const SAFE_SCHEME = /^(https?:|mailto:|tel:|sms:|whatsapp:|#|\/|\.\/|\.\.\/|\?)/i;
export function safeUrl(u, { img = false } = {}) {
  const v = String(u ?? "").replace(/[\u0000-\u0020\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]+/g, "");
  if (!v) return "";
  if (/^data:image\/(png|jpe?g|gif|webp|avif);base64,[A-Za-z0-9+/=]+$/i.test(v) && img) return v;
  if (SAFE_SCHEME.test(v)) return String(u).trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) return String(u).trim();   // نسبي بلا مخطط
  return "";
}
export function safeStyle(css, mapUrl = (x) => x) {
  const out = [];
  for (const d of String(css || "").split(";")) {
    const k = d.indexOf(":"); if (k < 0) continue;
    const prop = d.slice(0, k).trim().toLowerCase(); let val = d.slice(k + 1).trim();
    if (!STYLE_PROPS.has(prop) || !val || val.length > 300) continue;
    if (/expression\s*\(|@import|behavior\s*:|-moz-binding|javascript:|vbscript:|<|>|\\/i.test(val)) continue;
    val = val.replace(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi, (m, q, u) => { const s = safeUrl(u, { img: true }); return s ? `url("${escapeAttr(mapUrl(s, "css"))}")` : "url()"; });
    if (/url\(\)/.test(val)) continue;
    out.push(`${prop}:${val}`);
  }
  return out.join(";");
}
const iframeAllowed = (src) => { try { const u = new URL(src, "https://x.invalid"); if (!/^https:$/.test(u.protocol) || u.hostname === "x.invalid") return false; const hp = u.hostname + (u.pathname.startsWith("/maps/embed") ? "/maps/embed" : ""); return IFRAME_HOSTS.includes(u.hostname) || IFRAME_HOSTS.includes(hp); } catch { return false; } };

/** تنقية HTML. opts: mapUrl(url, ctx)→url|null (null=احذف)، onRef({kind,url}) */
export function sanitize(html, opts = {}) {
  const { mapUrl = (u) => u, onRef = null, keepIds = true } = opts;
  const removed = { script: 0, style: 0, form: 0, iframe: 0, svg: 0, object: 0, eventAttrs: 0, badUrls: 0, comments: 0, other: 0 };
  const toks = tokenize(String(html ?? "")), out = []; const stack = []; let skipDepth = 0, skipName = null;
  for (const t of toks) {
    if (skipDepth > 0) { if (t.t === "open" && t.name === skipName && !t.self) skipDepth++; else if (t.t === "close" && t.name === skipName) skipDepth--; continue; }
    if (t.t === "text") { if (t.rawtext) continue; out.push(escapeHtml(decode(t.raw).replace(/\u0000/g, ""))); continue; }
    if (t.t === "comment") { removed.comments++; continue; }
    if (t.t === "doctype") continue;
    if (t.t === "close") {
      const idx = stack.lastIndexOf(t.name); if (idx < 0) continue;
      while (stack.length > idx) { const nm = stack.pop(); out.push(`</${nm}>`); }
      continue;
    }
    const name = t.name;
    if (DROP_WITH_CONTENT.has(name)) { const key = name === "script" ? "script" : name === "style" ? "style" : name === "form" ? "form" : name === "svg" ? "svg" : name === "object" || name === "embed" || name === "applet" ? "object" : "other"; removed[key]++; if (!t.self) { skipDepth = 1; skipName = name; } continue; }
    if (DROP_VOID.has(name)) { removed.other++; continue; }
    if (!ALLOWED.has(name)) { removed.other++; continue; }   // فكّ الغلاف: يُحتفظ بالمحتوى الداخلي
    const attrs = []; const allow = TAG_ATTRS[name] || [];
    let srcOk = true;
    for (const [k, v] of t.attrs) {
      if (k.startsWith("on")) { removed.eventAttrs++; continue; }
      if (k === "id") { if (keepIds && /^[A-Za-z][\w:.-]{0,80}$/.test(v)) attrs.push(["id", v]); continue; }
      if (k === "style") { const s = safeStyle(v, (u) => mapUrl(u, { tag: name, attr: "style" }) ?? u); if (s) attrs.push(["style", s]); continue; }
      if (k === "class") { const c = v.replace(/[^\w\s-]/g, "").trim().slice(0, 300); if (c) attrs.push(["class", c]); continue; }
      if (k.startsWith("aria-")) { if (/^[\w\s.:#-]{0,200}$/.test(v)) attrs.push([k, v]); continue; }
      if (!GLOBAL_ATTRS.has(k) && !allow.includes(k)) continue;
      if (k === "href" || k === "src" || k === "poster" || k === "cite") {
        const s = safeUrl(v, { img: name === "img" }); if (!s) { removed.badUrls++; if (k === "src") srcOk = false; continue; }
        if (name === "iframe" && k === "src" && !iframeAllowed(s)) { removed.iframe++; srcOk = false; continue; }
        const mapped = mapUrl(s, { tag: name, attr: k }); if (mapped == null) { if (k === "src") srcOk = false; continue; }
        onRef?.({ kind: name === "a" ? "link" : "media", url: s, tag: name }); attrs.push([k, mapped]); continue;
      }
      if (k === "srcset") { const parts = v.split(",").map((p) => p.trim()).filter(Boolean).map((p) => { const [u, ...d] = p.split(/\s+/); const s = safeUrl(u, { img: true }); if (!s) return null; const m = mapUrl(s, { tag: name, attr: "srcset" }); if (m == null) return null; onRef?.({ kind: "media", url: s, tag: name }); return [m, ...d].join(" "); }).filter(Boolean); if (parts.length) attrs.push(["srcset", parts.join(", ")]); continue; }
      if (k === "target") { if (v === "_blank") attrs.push(["target", "_blank"]); continue; }
      if (k === "hidden" || k === "controls" || k === "loop" || k === "muted" || k === "playsinline" || k === "allowfullscreen" || k === "open" || k === "default" || k === "reversed") { attrs.push([k, ""]); continue; }
      if (/^[^<>"]{0,500}$/.test(v)) attrs.push([k, v]);
    }
    if (name === "iframe" && !srcOk) { if (!t.self) { skipDepth = 1; skipName = name; } continue; }
    if ((name === "img" || name === "video" || name === "audio" || name === "source") && !srcOk && !attrs.some(([k]) => k === "srcset")) { continue; }
    if (name === "button") { removed.other++; continue; }
    if (name === "a") { const tg = attrs.find(([k]) => k === "target"); if (tg) { const ri = attrs.findIndex(([k]) => k === "rel"); const rel = "noopener noreferrer"; if (ri >= 0) attrs[ri][1] = rel; else attrs.push(["rel", rel]); } }
    if (name === "img") { if (!attrs.some(([k]) => k === "loading")) attrs.push(["loading", "lazy"]); if (!attrs.some(([k]) => k === "alt")) attrs.push(["alt", ""]); }
    const attrStr = attrs.map(([k, v]) => (v === "" && ["hidden", "controls", "loop", "muted", "playsinline", "allowfullscreen", "open", "default", "reversed"].includes(k) ? ` ${k}` : ` ${k}="${escapeAttr(v)}"`)).join("");
    out.push(`<${name}${attrStr}>`);
    if (!t.self && !VOID.has(name)) stack.push(name);
  }
  while (stack.length) out.push(`</${stack.pop()}>`);
  return { html: out.join(""), removed };
}

export function htmlToText(html) {
  const toks = tokenize(String(html ?? "")); const out = []; let skip = 0, skipName = null;
  for (const t of toks) {
    if (skip > 0) { if (t.t === "open" && t.name === skipName && !t.self) skip++; else if (t.t === "close" && t.name === skipName) skip--; continue; }
    if (t.t === "open" && (t.name === "script" || t.name === "style")) { if (!t.self) { skip = 1; skipName = t.name; } continue; }
    if (t.t === "text") { if (!t.rawtext) out.push(decode(t.raw)); }
    else if ((t.t === "open" || t.t === "close") && (BLOCK.has(t.name) || t.name === "br")) out.push(" ");
  }
  return out.join("").replace(/\s+/g, " ").trim();
}
export const words = (text) => String(text).toLowerCase().normalize("NFKC").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);

/** wpautop مبسّط للمحتوى الكلاسيكي: يلفّ المقاطع الحرّة (خارج وسوم الكتل) بـ<p> عند الفراغات المزدوجة و<br> عند الأسطر المفردة. */
export function autop(html) {
  const src = String(html ?? "").replace(/\r\n?/g, "\n"); if (!src.trim()) return "";
  const toks = tokenize(src), out = []; let buf = "";
  const flush = () => { const seg = buf; buf = ""; if (!seg.trim()) return; for (const para of seg.split(/\n\s*\n/)) { const p = para.trim(); if (p) out.push(`<p>${p.replace(/\n/g, "<br />\n")}</p>`); } };
  for (let a = 0; a < toks.length; a++) {
    const t = toks[a];
    if (t.t === "open" && BLOCK.has(t.name)) {
      flush(); if (t.self || VOID.has(t.name)) { out.push(t.raw); continue; }
      let depth = 1, b = a + 1;
      for (; b < toks.length; b++) { const u = toks[b]; if (u.t === "open" && u.name === t.name && !u.self) depth++; else if (u.t === "close" && u.name === t.name && --depth === 0) break; }
      out.push(src.slice(t.s, b < toks.length ? toks[b].e : src.length)); a = b; continue;
    }
    if (t.t === "close" && BLOCK.has(t.name)) continue;
    if (t.t === "comment") continue;
    buf += t.raw;
  }
  flush(); return out.join("\n");
}

/** يجد أول عنصر يحقق الشرط ويعيد {html (داخلي), outer, start, end} أو null. test(token)→bool */
export function findElement(html, test, toks = null) {
  toks = toks || tokenize(html);
  for (let a = 0; a < toks.length; a++) {
    const t = toks[a]; if (t.t !== "open" || !test(t)) continue;
    if (t.self) return { inner: "", outer: t.raw, start: t.s, end: t.e, tag: t.name, attrs: Object.fromEntries(t.attrs) };
    let depth = 1;
    for (let b = a + 1; b < toks.length; b++) { const u = toks[b]; if (u.t === "open" && u.name === t.name && !u.self) depth++; else if (u.t === "close" && u.name === t.name && --depth === 0) return { inner: html.slice(t.e, u.s), outer: html.slice(t.s, u.e), start: t.s, end: u.e, tag: t.name, attrs: Object.fromEntries(t.attrs) }; }
    return { inner: html.slice(t.e), outer: html.slice(t.s), start: t.s, end: html.length, tag: t.name, attrs: Object.fromEntries(t.attrs) };
  }
  return null;
}
export const hasClass = (t, c) => (Object.fromEntries(t.attrs).class || "").split(/\s+/).includes(c);
export const attrOf = (t, k) => { const f = t.attrs.find(([x]) => x === k); return f ? f[1] : null; };
export { decode as decodeHtmlEntities };
