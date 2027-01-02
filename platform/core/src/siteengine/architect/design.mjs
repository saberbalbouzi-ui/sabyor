/* Design System v1 (8C): اتجاهات التصميم (Design Directions = Presets كبيانات خالصة) + مكتبة Variants المعتمدة. لا CSS ولا HTML حرّ أبداً (D17):
   الاتجاه = حزمة قيم من قوائم مغلقة (رموز + متغيّرات أقسام + لوحة ألوان)، وقوالب الأقسام (blueprint.mjs/sectionToDoc) هي التي تصرّفها إلى خصائص Builder الأصلية.
   كل لوحة ألوان هنا مُختبَرة آلياً لتباين WCAG AA (نص/خلفية، أبيض/داكن، أبيض/أساسي)؛ أي تجاوز من النموذج يمرّ من checkDesign (V8). */
import { CoreError } from "../errors.mjs";
import { DEFAULT_TOKENS, VARIANTS, badTokens, contrast, mix } from "../tokens.mjs";
export { VARIANTS };
import { cleanColor } from "../schema.mjs";

export const DESIGN_VERSION = "1.0.0";
export const PALETTE_KEYS = Object.freeze(["primary", "accent", "dark", "bg", "text"]);
const D = (label, tokens, variants, palette) => Object.freeze({ label, tokens: Object.freeze(tokens), variants: Object.freeze(variants), palette: Object.freeze(palette) });
export const DIRECTIONS = Object.freeze({
  classic: D("كلاسيكي رسمي", { scale: "normal", radius: "sharp", density: "normal", shadow: "none" }, { hero: "centered", cards: "grid3", features: "grid3", testimonials: "grid3", gallery: "grid3", steps: "row", cta: "band" }, { primary: "#1e3a5f", accent: "#b8860b", dark: "#0f1f33", bg: "#ffffff", text: "#0f172a" }),
  editorial: D("افتتاحي تحريري", { scale: "large", radius: "sharp", density: "airy", shadow: "none" }, { hero: "split", cards: "list", features: "list", testimonials: "list", gallery: "wide", steps: "stack", cta: "card" }, { primary: "#8a5a00", accent: "#b8860b", dark: "#1c1b19", bg: "#faf7f2", text: "#1c1b19" }),
  modern: D("عصري هادئ", { scale: "normal", radius: "round", density: "normal", shadow: "soft" }, { hero: "split", cards: "grid3", features: "grid3", testimonials: "grid3", gallery: "grid2", steps: "row", cta: "band" }, { primary: "#3b4cca", accent: "#0ea5a4", dark: "#14182e", bg: "#ffffff", text: "#161a2e" }),
  soft: D("ناعم دافئ", { scale: "normal", radius: "round", density: "airy", shadow: "soft" }, { hero: "light", cards: "grid2", features: "grid2", testimonials: "grid2", gallery: "grid3", steps: "stack", cta: "card" }, { primary: "#4f6f4a", accent: "#c9775a", dark: "#42584a", bg: "#fbf8f3", text: "#2b2a27" }),
  bold: D("جريء مباشر", { scale: "large", radius: "sharp", density: "tight", shadow: "lifted" }, { hero: "band", cards: "grid3", features: "grid3", testimonials: "grid3", gallery: "grid2", steps: "row", cta: "band" }, { primary: "#c2410c", accent: "#facc15", dark: "#0f0f10", bg: "#ffffff", text: "#111111" }),
});
export const DIRECTION_IDS = Object.freeze(Object.keys(DIRECTIONS));

const bad = (m, extra) => { throw new CoreError("bad_design", m, extra); };
/** يحلّ تصميماً من مدخل مغلق {direction?, tokens?, variants?, palette?} إلى قيم كاملة. أي مفتاح/قيمة خارج القوائم يُرفَض (لا يُسقَط بصمت). */
export function resolveDesign(input = {}) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) bad("designSystem ليس كائناً");
  const id = input.direction ?? "classic"; if (!DIRECTIONS[id]) bad("اتجاه تصميم غير معروف", { direction: String(id).slice(0, 30) });
  const unk = Object.keys(input).filter((k) => !["direction", "tokens", "variants", "palette"].includes(k)); if (unk.length) bad("مفاتيح designSystem غير معروفة", { keys: unk.slice(0, 8) });
  const bt = badTokens(input.tokens); if (bt.length) bad("رموز تصميم خارج القائمة المغلقة", { tokens: bt.slice(0, 8) });
  const dir = DIRECTIONS[id], variants = { ...dir.variants };
  if (input.variants !== undefined) {
    if (typeof input.variants !== "object" || input.variants === null || Array.isArray(input.variants)) bad("variants غير صالحة");
    for (const [k, v] of Object.entries(input.variants)) { if (!VARIANTS[k]) bad("نوع قسم بلا متغيّرات", { kind: k.slice(0, 20) }); if (!VARIANTS[k].includes(v)) bad("متغيّر غير معتمد لهذا النوع", { kind: k, variant: String(v).slice(0, 20) }); variants[k] = v; }
  }
  const palette = { ...dir.palette };
  if (input.palette !== undefined) {
    if (typeof input.palette !== "object" || input.palette === null || Array.isArray(input.palette)) bad("palette غير صالحة");
    for (const [k, v] of Object.entries(input.palette)) { if (!PALETTE_KEYS.includes(k)) bad("مفتاح لون غير معروف", { key: k.slice(0, 20) }); const c = cleanColor(v); if (!c || !/^#[0-9a-f]{6}$/i.test(c)) bad("لون غير سداسي صالح", { key: k }); palette[k] = c; }
  }
  return { version: DESIGN_VERSION, direction: id, tokens: { ...DEFAULT_TOKENS, ...dir.tokens, ...(input.tokens || {}) }, variants, palette };
}
/** التصميم الافتراضي بلا اتجاه (مطابق لقوالب ما قبل 8C تماماً). direction = "" فلا يُكتب في theme. */
export const BASE_DESIGN = Object.freeze({ version: DESIGN_VERSION, direction: "", tokens: Object.freeze({ ...DEFAULT_TOKENS }), variants: Object.freeze({}), palette: null });

/** فحوص آلية (فئة A) على تصميم محلول: تباين AA لأزواج الألوان الفعلية. تُرجع قائمة مشاكل (فارغة = سليم). */
export function checkDesign(design) {
  const p = design.palette || {}, out = [], need = (name, fg, bg, min) => { const c = contrast(fg, bg); if (c === null) out.push({ code: "color_invalid", pair: name }); else if (c < min) out.push({ code: "low_contrast", pair: name, ratio: Math.round(c * 100) / 100, min }); };
  need("text/bg", p.text, p.bg, 4.5); need("white/dark", "#ffffff", p.dark, 4.5); need("white/primary", "#ffffff", p.primary, 4.5);
  need("text/tint", p.text, mix(p.bg, p.primary, 0.1), 4.5); need("white/hero-end", "#ffffff", mix(p.dark, p.primary, 0.35), 4.5);
  return out;
}

/** أفضلية الاتجاهات لكل طابع بصري يختاره العميل (الاتجاه نفسه يأتي من قائمة اتجاهات المجال المسموحة فقط). */
const PRESET_DIRS = Object.freeze({ elegant: ["editorial", "classic", "soft"], playful: ["soft", "modern", "bold"], bold: ["bold", "modern"], calm: ["soft", "modern", "classic"], corporate: ["classic", "modern"], minimal: ["modern", "classic"] });
/** يختار تصميم الموقع (النظام لا النموذج — D17′): اتجاه من قائمة المجال يوافق طابع العميل إن أمكن، وألوان الطابع إن اجتازت فحص التباين، وإلا لوحة الاتجاه.
    يعيد مدخل resolveDesign صالحاً دائماً. allowed: اتجاهات المجال المدموج؛ preset: معرّف طابع العميل أو ""؛ presets: ألوان الطوابع (manifest.presets). */
export function pickDesign({ allowed = [], preset = "", presets = {} } = {}) {
  const ok = (allowed || []).filter((d) => DIRECTION_IDS.includes(d)), prefs = PRESET_DIRS[preset] || [];
  const direction = prefs.find((d) => ok.includes(d)) || ok[0] || "modern";
  const base = { direction };
  const pc = presets?.[preset];
  if (pc && pc.primary && pc.accent && pc.dark) {
    const cand = { direction, palette: { primary: pc.primary, accent: pc.accent, dark: pc.dark } };
    try { const r = resolveDesign(cand); if (checkDesign(r).length === 0) return cand; } catch { /* نبقى على لوحة الاتجاه */ }
  }
  return base;
}
