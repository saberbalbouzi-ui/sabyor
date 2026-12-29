/* محوّل Elementor (_elementor_data JSON → HTML). يغطي الهياكل (section/column/container) والأدوات الشائعة؛ كل أداة غير مدعومة تُحذف وتُسجَّل بنوعها وعددها (لا ادّعاء تطابق بصري).
   الإخراج يمرّ عبر sanitize؛ الأنماط الداخلية محصورة بقائمة سماح صارمة (ألوان/أبعاد/خلفية). */
import { sanitize, escapeHtml, escapeAttr } from "./html.mjs";
import { embedUrl, embedHtml } from "./content.mjs";

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]{3,20})$/i;
const unitOf = (u) => (["px", "%", "em", "rem", "vh", "vw"].includes(u) ? u : "px");
const dim = (d) => (d && typeof d === "object" && d.top !== undefined && (d.top !== "" || d.bottom !== "" || d.left !== "" || d.right !== "") ? [d.top, d.right, d.bottom, d.left].map((x) => `${parseFloat(x) || 0}${unitOf(d.unit)}`).join(" ") : "");
const size = (o) => (o && typeof o === "object" && o.size !== "" && o.size != null && Number.isFinite(parseFloat(o.size)) ? `${parseFloat(o.size)}${unitOf(o.unit)}` : "");
const col = (v) => (typeof v === "string" && COLOR.test(v.trim()) ? v.trim() : "");
const url = (v) => (v && typeof v === "object" ? String(v.url || "") : typeof v === "string" ? v : "");
const A = (s) => escapeAttr(String(s ?? "")), E = (s) => escapeHtml(String(s ?? ""));
const wrapLink = (inner, link) => { const u = url(link); return u ? `<a href="${A(u)}"${link?.is_external ? ' target="_blank"' : ""}>${inner}</a>` : inner; };
const style = (pairs) => pairs.filter(([, v]) => v).map(([k, v]) => `${k}:${v}`).join(";");
const sattr = (pairs) => { const s = style(pairs); return s ? ` style="${A(s)}"` : ""; };
const SOCIAL = (cls) => (/facebook/.test(cls) ? "Facebook" : /twitter|x-twitter/.test(cls) ? "X" : /instagram/.test(cls) ? "Instagram" : /youtube/.test(cls) ? "YouTube" : /linkedin/.test(cls) ? "LinkedIn" : /whatsapp/.test(cls) ? "WhatsApp" : /tiktok/.test(cls) ? "TikTok" : /telegram/.test(cls) ? "Telegram" : /pinterest/.test(cls) ? "Pinterest" : "رابط");

function bgOf(s) {
  const o = [["background-color", col(s.background_color)]];
  const img = s.background_image?.url; if (img && /^(background|classic)?$/.test(s.background_background || "classic") || (img && s.background_background === "classic")) o.push(["background-image", `url("${String(img).replace(/"/g, "")}")`], ["background-size", "cover"], ["background-position", "center"]);
  return o;
}
export function convertElementor(data, ctx = {}) {
  let tree = data; if (typeof tree === "string") { try { tree = JSON.parse(tree); } catch { return { ok: false, error: "bad_json", html: "", unsupported: {}, widgets: 0 }; } }
  if (!Array.isArray(tree)) return { ok: false, error: "bad_shape", html: "", unsupported: {}, widgets: 0 };
  const unsupported = {}, note = ctx.note || (() => {}); let widgets = 0, converted = 0, depth = 0;
  const widget = (el) => {
    const s = el.settings || {}, t = el.widgetType; widgets++;
    const al = ["left", "right", "center", "justify"].includes(s.align) ? s.align : "";
    const base = [["text-align", al], ["color", col(s.title_color || s.text_color)]];
    let h = null;
    switch (t) {
      case "heading": { const tag = ["h1", "h2", "h3", "h4", "h5", "h6", "p", "div", "span"].includes(s.header_size) ? s.header_size : "h2"; h = `<${tag}${sattr(base)}>${wrapLink(E(s.title), s.link)}</${tag}>`; break; }
      case "text-editor": h = `<div${sattr(base)}>${s.editor || ""}</div>`; break;
      case "image": { const u = url(s.image); if (!u) { h = ""; break; } h = `<figure${sattr([["text-align", al]])}>${wrapLink(`<img src="${A(u)}" alt="${A(s.image?.alt || s.caption || "")}">`, s.link)}${s.caption ? `<figcaption>${E(s.caption)}</figcaption>` : ""}</figure>`; break; }
      case "button": h = `<p${sattr([["text-align", al]])}><a class="el-btn" href="${A(url(s.link) || "#")}"${s.link?.is_external ? ' target="_blank"' : ""}${sattr([["background-color", col(s.background_color)], ["color", col(s.button_text_color)]])}>${E(s.text || "")}</a></p>`; break;
      case "divider": h = "<hr>"; break;
      case "spacer": h = `<div${sattr([["height", size(s.space) || "20px"]])}></div>`; break;
      case "icon-list": h = `<ul class="el-icon-list">${(s.icon_list || []).map((i) => `<li>${wrapLink(E(i.text), i.link)}</li>`).join("")}</ul>`; break;
      case "image-box": case "icon-box": { const u = url(s.image); h = `<div class="el-box"${sattr(base)}>${t === "image-box" && u ? wrapLink(`<img src="${A(u)}" alt="${A(s.title_text)}">`, s.link) : ""}${s.title_text ? `<h3>${wrapLink(E(s.title_text), s.link)}</h3>` : ""}${s.description_text ? `<p>${E(s.description_text)}</p>` : ""}</div>`; break; }
      case "video": { const src = s.video_type === "vimeo" ? s.vimeo_url : s.video_type === "hosted" ? url(s.hosted_url) : s.youtube_url; if (s.video_type === "hosted") h = src ? `<video controls src="${A(src)}"></video>` : ""; else { const e = embedUrl(src || ""); h = e ? embedHtml(e.src) : (src ? `<p><a href="${A(src)}">${E(src)}</a></p>` : ""); } break; }
      case "html": h = `<div>${s.html || ""}</div>`; break;
      case "tabs": case "accordion": case "toggle": h = `<div class="el-tabs">${(s.tabs || []).map((x, i) => `<details${i === 0 && t === "tabs" ? " open" : ""}><summary>${E(x.tab_title)}</summary><div>${x.tab_content || ""}</div></details>`).join("")}</div>`; break;
      case "counter": h = `<div class="el-counter"${sattr(base)}><span class="el-num">${E(s.prefix)}${E(s.ending_number ?? s.starting_number ?? "")}${E(s.suffix)}</span>${s.title ? `<span class="el-title">${E(s.title)}</span>` : ""}</div>`; break;
      case "testimonial": { const u = url(s.testimonial_image); h = `<blockquote class="el-testimonial">${s.testimonial_content ? `<p>${E(s.testimonial_content)}</p>` : ""}<footer>${u ? `<img src="${A(u)}" alt="${A(s.testimonial_name)}">` : ""}${E(s.testimonial_name)}${s.testimonial_job ? ` — ${E(s.testimonial_job)}` : ""}</footer></blockquote>`; break; }
      case "image-gallery": h = `<div class="sb-gallery cols-${Math.min(6, parseInt(s.gallery_columns, 10) || 4)}">${(s.wp_gallery || []).map((g) => `<figure><img src="${A(g.url)}" alt=""></figure>`).join("")}</div>`; break;
      case "social-icons": h = `<ul class="el-social">${(s.social_icon_list || []).map((i) => { const nm = SOCIAL(String(i.social_icon?.value || i.social || "")); return `<li><a href="${A(url(i.link) || "#")}" rel="noopener">${E(nm)}</a></li>`; }).join("")}</ul>`; break;
      case "google_maps": h = s.address ? `<p class="el-map"><a href="https://www.google.com/maps?q=${encodeURIComponent(String(s.address))}" target="_blank">${E(s.address)}</a></p>` : ""; unsupported["google_maps(link-only)"] = (unsupported["google_maps(link-only)"] || 0) + 1; break;
      case "menu-anchor": case "icon": case "text-path": h = ""; break;   // زخرفية: لا أثر على المحتوى
      case "shortcode": note("shortcode", String(s.shortcode || "").match(/\[(\w[\w-]*)/)?.[1] || "shortcode", ctx.itemId); unsupported[t] = (unsupported[t] || 0) + 1; h = ""; break;
      default: unsupported[t || "unknown"] = (unsupported[t || "unknown"] || 0) + 1; h = null;
    }
    if (h !== null) converted++;
    return h || "";
  };
  const node = (el) => {
    if (!el || typeof el !== "object" || ++depth > 40) { depth--; return ""; }
    const s = el.settings || {}; let out = "";
    const kids = (el.elements || []).map(node).join("");
    if (el.elType === "widget") out = widget(el);
    else if (el.elType === "section") out = `<section class="el-section"${sattr([...bgOf(s), ["padding", dim(s.padding)], ["margin", dim(s.margin)], ["min-height", s.height === "min-height" ? size(s.custom_height) : ""]])}><div class="el-row">${kids}</div></section>`;
    else if (el.elType === "column") { const w = parseFloat(s._column_size); out = `<div class="el-col"${sattr([["flex", Number.isFinite(w) && w > 0 && w <= 100 ? `1 1 ${w}%` : ""], ...bgOf(s), ["padding", dim(s.padding)]])}>${kids}</div>`; }
    else if (el.elType === "container") out = `<div class="el-container${s.flex_direction === "row" || s.flex_direction === "row-reverse" ? " el-row" : ""}"${sattr([...bgOf(s), ["padding", dim(s.padding)], ["margin", dim(s.margin)], ["gap", size(s.flex_gap?.column ? { size: s.flex_gap.column, unit: s.flex_gap.unit } : null)]])}>${kids}</div>`;
    else { unsupported[String(el.elType || "unknown")] = (unsupported[String(el.elType || "unknown")] || 0) + 1; out = kids; }
    depth--; return out;
  };
  const raw = tree.map(node).join("");
  const out = sanitize(raw, { mapUrl: ctx.mapUrl, onRef: ctx.onRef });
  return { ok: true, html: out.html, removed: out.removed, unsupported, widgets, converted, partial: Object.keys(unsupported).length > 0 };
}
