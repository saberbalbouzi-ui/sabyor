/* مستند الموقع (SiteDocument): صيغة واحدة تغذّيها المسارات الثلاثة (ai | template | manual) وتحرّرها العمليات (ops) ويُصرِّفها المُصرِّف الثابت.
   صفحاته بصيغة صفحة «مطوّر الصفحات / التصميم الحر» الموجودة فعلاً (v, title, slug, desc, bg, ff, header, footer, css, sections→cols→widgets)،
   فيمكن فتحها في المحرّر نفسه. هذا الملف هو بوابة التحقق: كل مدخل (نموذج ذكاء/قالب/عملية/استيراد) يمرّ من validateDocument قبل أن يُحفظ. */
import { CoreError } from "../errors.mjs";
import { safeUrl } from "../wordpress/html.mjs";
import { sanitizePbPage } from "./pb.mjs";
import { cleanTokens } from "./tokens.mjs";

export const LIMITS = Object.freeze({ pages: 30, sections: 60, cols: 12, widgets: 40, text: 120000, title: 200, items: 40, docBytes: 2 * 1024 * 1024, ops: 50, depth: 24 });
/** الأنواع التي يُصرِّفها المُصرِّف الثابت هنا (من أنواع المطوّر الفعلية). غيرها يُقبَل في المستند (مفتوح في المحرّر) ويُسجَّل «غير مدعوم في النشر الثابت». */
export const COMPILED_TYPES = Object.freeze(["heading", "text", "image", "button", "iconbox", "bullets", "accordion", "counter", "spacer", "divider", "html", "contact", "anchor", "testimonial", "gallery", "table"]);
/** أنواع المطوّر المعروفة (من WIDGETS في scripts/pagebuilder.js) — أي نوع خارجها يُرفَض. */
export const KNOWN_TYPES = Object.freeze(["heading", "text", "image", "button", "spacer", "divider", "video", "shape", "html", "iconlist", "iconbox", "bullets", "social", "pprice", "poffers", "pgallery", "tbadges", "shopcats", "herow", "sfoot", "sbar", "shdr", "pgal", "contact", "accordion", "counter", "countdown", "testimonial", "gallery", "slider", "products", "orderorig", "anchor", "shortcode", "map", "marquee", "progress", "beforeafter", "view360", "table", "pcard", "addcart", "stock", "coupon"]);
const SLUG = /^[a-z0-9\u0600-\u06ff]+(?:-[a-z0-9\u0600-\u06ff]+)*$/u, FORBID_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const bad = (m, extra) => { throw new CoreError("bad_document", m, extra); };
const ID = /^[A-Za-z0-9_-]{3,24}$/;

function walk(v, d = 0, path = "") {
  if (d > LIMITS.depth) bad("عمق مفرط في المستند", { path });
  if (v === null || typeof v === "boolean") return;
  if (typeof v === "number") { if (!Number.isFinite(v)) bad("رقم غير صالح", { path }); return; }
  if (typeof v === "string") { if (v.length > LIMITS.text) bad("نص أطول من الحد", { path }); return; }
  if (Array.isArray(v)) { if (v.length > 200) bad("مصفوفة أطول من الحد", { path }); v.forEach((x, i) => walk(x, d + 1, path + "[" + i + "]")); return; }
  if (typeof v === "object") { for (const k of Object.keys(v)) { if (FORBID_KEYS.has(k)) bad("مفتاح ممنوع", { path: path + "." + k }); walk(v[k], d + 1, path + "." + k); } return; }
  bad("نوع قيمة غير مسموح", { path });
}

/** يتحقق من المستند ويُرجع نسخة منظَّفة (لا يعدّل المدخل). يرمي CoreError("bad_document") عند أي خلل. */
export function validateDocument(doc) {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) bad("المستند ليس كائناً");
  let raw; try { raw = JSON.stringify(doc); } catch { bad("المستند غير قابل للتسلسل"); }
  if (raw.length > LIMITS.docBytes) bad("المستند أكبر من الحد", { bytes: raw.length, limit: LIMITS.docBytes });
  walk(doc);
  const d = JSON.parse(raw);
  if (d.v !== 1) bad("إصدار المستند غير مدعوم");
  const site = d.site; if (!site || typeof site !== "object") bad("site مفقود");
  site.name = String(site.name || "").trim().slice(0, 80); if (!site.name) bad("اسم الموقع مفقود");
  site.lang = ["ar", "fr", "en"].includes(site.lang) ? site.lang : "ar"; site.dir = site.lang === "ar" ? "rtl" : "ltr";
  site.theme = cleanTheme(site.theme); site.nav = Array.isArray(site.nav) ? site.nav.slice(0, 12).map((n) => ({ label: String(n?.label || "").slice(0, 40), href: cleanHref(n?.href) })).filter((n) => n.label && n.href) : [];
  site.contact = site.contact && typeof site.contact === "object" ? { whatsapp: String(site.contact.whatsapp || "").replace(/[^\d+]/g, "").slice(0, 20), email: /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(site.contact.email || "") ? site.contact.email : "", phone: String(site.contact.phone || "").replace(/[^\d+ ]/g, "").slice(0, 24) } : {};
  if (!Array.isArray(d.pages) || !d.pages.length) bad("لا صفحات");
  if (d.pages.length > LIMITS.pages) bad("صفحات أكثر من الحد", { limit: LIMITS.pages });
  const slugs = new Set();
  d.pages = d.pages.map((pg, pi) => {
    if (!pg || typeof pg !== "object") bad("صفحة غير صالحة", { page: pi });
    pg.v = 1; pg.title = String(pg.title || "").trim().slice(0, LIMITS.title) || site.name; pg.slug = String(pg.slug ?? "").toLowerCase().trim();
    if (pg.slug === "") pg.slug = "index"; if (!SLUG.test(pg.slug) || pg.slug.length > 60) bad("slug غير صالح", { page: pi, slug: pg.slug });
    if (slugs.has(pg.slug)) bad("slug مكرر", { slug: pg.slug }); slugs.add(pg.slug);
    pg.desc = String(pg.desc || "").slice(0, 320); pg.seoTitle = String(pg.seoTitle || "").slice(0, 120); pg.bg = cleanColor(pg.bg) || "#ffffff"; pg.ff = cleanFont(pg.ff); pg.css = cleanCss(pg.css); if (pg.tplCss !== undefined) pg.tplCss = cleanCss(pg.tplCss); if (pg.pb !== undefined) pg.pb = pg.pb === true; if (pg.pb === true) { const c = sanitizePbPage(pg); Object.assign(pg, c.page); } pg.header = pg.header !== false; pg.footer = pg.footer !== false;
    if (!Array.isArray(pg.sections)) bad("sections مفقودة", { page: pi }); if (pg.sections.length > LIMITS.sections) bad("أقسام أكثر من الحد", { page: pi, limit: LIMITS.sections });
    const ids = new Set();
    pg.sections.forEach((s, si) => {
      if (!s || typeof s !== "object") bad("قسم غير صالح", { page: pi, section: si }); s.id = uniq(s.id, ids); s.set = isObj(s.set) ? s.set : {}; scrubSet(s.set, `${pg.slug}/s${si}`);
      if (s.cols === undefined) s.cols = [];
      if (!Array.isArray(s.cols) || s.cols.length > LIMITS.cols) bad("أعمدة غير صالحة", { page: pi, section: si });
      s.cols.forEach((c, ci) => {
        if (!c || typeof c !== "object") bad("عمود غير صالح"); c.id = uniq(c.id, ids); c.set = isObj(c.set) ? c.set : {}; scrubSet(c.set, "col");
        if (!Array.isArray(c.widgets) || c.widgets.length > LIMITS.widgets) bad("عناصر أكثر من الحد", { page: pi, section: si, col: ci });
        c.widgets.forEach((w) => {
          if (!w || typeof w !== "object") bad("عنصر غير صالح"); w.id = uniq(w.id, ids);
          if (!KNOWN_TYPES.includes(w.type)) bad("نوع عنصر غير معروف", { type: String(w.type).slice(0, 30) }); w.set = isObj(w.set) ? w.set : {}; scrubSet(w.set, w.type);
        });
      });
      if (s.free !== undefined) {      // عناصر «التصميم الحر» المطلقة: تُحفَظ وتُتحقَّق (لا تُفقَد عند فتح المحرّر)، ولا يُصرِّفها المُصرِّف الثابت هنا (تُسجَّل في التقرير)
        if (!Array.isArray(s.free) || s.free.length > 120) bad("عناصر حرة غير صالحة", { page: pi, section: si });
        s.free.forEach((w) => { if (!w || typeof w !== "object" || !KNOWN_TYPES.includes(w.type)) bad("نوع عنصر حرّ غير معروف", { page: pi, section: si }); w.id = uniq(w.id, ids); w.set = isObj(w.set) ? w.set : {}; scrubSet(w.set, "free:" + w.type); });
      }
    });
    return pg;
  });
  d.rev = Number.isInteger(d.rev) && d.rev >= 0 ? d.rev : 0;
  return d;
}
/** خط الصفحة: أسماء عائلات فقط (بلا أقواس/نقطتين/فواصل منقوطة). */
export const cleanFont = (f) => { f = String(f ?? "").trim(); return /^[\w\s,'"\-\u0600-\u06ff]{0,120}$/u.test(f) ? f : ""; };
/** CSS مخصص للصفحة: يبقى (ميزة المحرّر) لكن بلا ما يخرج من وسم <style> أو يستدعي تنفيذاً/استيراداً خارجياً. */
export const cleanCss = (c) => String(c ?? "").slice(0, 60000).replace(/<\/?\s*(style|script)[^>]*>/gi, "").replace(/@import\b[^;]*;?/gi, "").replace(/expression\s*\(/gi, "(").replace(/(?:java|vb)script\s*:/gi, "").replace(/-moz-binding|behavior\s*:/gi, "");
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
function uniq(id, seen) { let x = ID.test(String(id || "")) ? String(id) : "x" + Math.random().toString(36).slice(2, 9); while (seen.has(x)) x += "z"; seen.add(x); return x; }
const NAMED = new Set(["transparent", "white", "black", "red", "green", "blue", "gray", "grey", "orange", "yellow", "purple", "pink", "brown", "currentcolor"]);
export const cleanColor = (c) => { c = String(c ?? "").trim(); return /^#[0-9a-f]{3,8}$/i.test(c) || /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/i.test(c) || NAMED.has(c.toLowerCase()) ? c : ""; };
export function cleanHref(h) { h = String(h ?? "").trim(); if (!h) return ""; if (/^(#|\/(?!\/))[\w\u0600-\u06ff\-./?=&%#]*$/u.test(h)) return h; const u = safeUrl(h); return u || ""; }
function cleanTheme(t) { t = isObj(t) ? t : {}; return { primary: cleanColor(t.primary) || "#157a55", accent: cleanColor(t.accent) || "#c8963e", bg: cleanColor(t.bg) || "#ffffff", text: cleanColor(t.text) || "#1f2123", dark: cleanColor(t.dark) || "#173f35", font: ["cairo", "tajawal", "system"].includes(t.font) ? t.font : "cairo", tokens: cleanTokens(t.tokens), direction: /^[a-z][a-z0-9-]{0,24}$/.test(String(t.direction ?? "")) ? t.direction : "" }; }
/** مفاتيح theme المعروفة: غيرها يُرفَض في العمليات (set_site) بدل أن يُسقَط بصمت في cleanTheme. */
export const THEME_KEYS = Object.freeze(["primary", "accent", "bg", "text", "dark", "font", "tokens", "direction"]);
/** مفاتيح تُسقَط دائماً من set: أي معالج/سكربت/تنفيذ. القيم الأخرى تُنقَّى عند التصريف (لا ثقة بالمدخل هنا). */
const DROP = /^(on[a-z]+|js|script|eval|fn|handler|href_js|exec)$/i;
function scrubSet(set, where) { for (const k of Object.keys(set)) { if (DROP.test(k)) delete set[k]; else if (URLISH.has(k) && typeof set[k] === "string" && /^[\s\u0000-\u001f]*(java|vb)script:/i.test(set[k].replace(/[\u0000-\u0020]+/g, ""))) bad("قيمة javascript: ممنوعة في رابط", { where, key: k }); } }
const URLISH = new Set(["link", "src", "href", "url"]);
export const clone = (o) => JSON.parse(JSON.stringify(o));
export const rid = (rng = Math.random) => "x" + Math.floor(rng() * 36 ** 7).toString(36).padStart(7, "0");

/** وثيقة جديدة بصفحة رئيسية فارغة؛ الصفحات بصيغة المطوّر نفسها. */
export function newDocument({ name, lang = "ar", theme, contact, pages } = {}) {
  const doc = { v: 1, rev: 0, site: { name: String(name || "موقعي"), lang, theme: theme || {}, nav: [], contact: contact || {} }, pages: pages?.length ? pages : [{ v: 1, title: name || "الرئيسية", slug: "index", desc: "", bg: "#ffffff", ff: "", header: true, footer: true, css: "", sections: [{ id: "s0hero", set: { layout: "boxed" }, cols: [{ id: "c0hero", set: {}, widgets: [] }] }] }] };
  return validateDocument(doc);
}
/** يتبنّى صفحة مطوّر جاهزة كما هي (قالب/استيراد): تبقى قابلة للفتح في المحرّر، وغير المدعوم في النشر الثابت يُسجَّل في تقرير التصريف. */
export function documentFromFreeformPage(page, { name, lang = "ar", slug = "index" } = {}) {
  const pg = clone(page); pg.slug = slug; return validateDocument({ v: 1, rev: 0, site: { name: name || pg.title || "موقعي", lang, theme: {}, nav: [], contact: {} }, pages: [pg] });
}
