/* سجل قدرات المنصة (CapabilityManifest): المصدر الوحيد لما يُطلب من النموذج. يُبنى من الأنواع والحدود الفعلية في الكود (blueprint/schema)،
   فلا يُطلب من Gemini ما لا تنفّذه المنصة؛ ويمكن توسيعه بنوع جديد (buildManifest + extraKinds) دون تغيير بقية Architect. */
import { SECTION_KINDS, BP_LIMITS } from "../blueprint.mjs";
import { COMPILED_TYPES } from "../schema.mjs";
import { stable, sha256, deepFreeze } from "./util.mjs";

export const MANIFEST_VERSION = 1;
export const LANGS = Object.freeze(["ar", "fr", "en"]);
/** حقائق يملكها العميل: لا تمرّ قيمها عبر النموذج؛ يكتب النموذج رمزاً {{fact.<key>}} ويحلّه الخادم. */
export const FACT_KEYS = Object.freeze(["phone", "whatsapp", "email", "address", "hours", "founded_year"]);
export const SITE_TYPES = Object.freeze(["landing", "brochure", "services", "booking", "portfolio", "informational", "catalog"]);
/** ألوان افتراضية لكل طابع (المنفَّذ الآن: الألوان فقط؛ الخط/الزوايا/الكثافة غير منفَّذة). */
export const PRESETS = Object.freeze({
  calm: { primary: "#2f6f73", accent: "#c8963e", dark: "#173f45" },
  bold: { primary: "#c0392b", accent: "#f39c12", dark: "#2b1a17" },
  elegant: { primary: "#6b4f3a", accent: "#b08d57", dark: "#2a211b" },
  playful: { primary: "#7c4dff", accent: "#ff9f1c", dark: "#2b2358" },
  corporate: { primary: "#1f4e79", accent: "#2e8b8b", dark: "#14304d" },
  minimal: { primary: "#222222", accent: "#157a55", dark: "#111111" },
});
/** ما يفعله مُصيِّر الأقسام الفعلي لكل نوع (يُتحقق منه باختبار على blueprintToDocument الحقيقي): image = يرسم عنصر صورة إن وُجد مرجع. */
export const KIND_META = Object.freeze({
  hero: { image: true, items: "none", compiles: true },
  features: { image: false, items: "required", compiles: true },
  about: { image: true, items: "none", compiles: true },
  stats: { image: false, items: "required", compiles: true },
  faq: { image: false, items: "required", compiles: true },
  cta: { image: false, items: "none", compiles: true },
  contact: { image: false, items: "none", compiles: true },
  list: { image: false, items: "required", compiles: true },
  text: { image: true, items: "none", compiles: true },
  gallery: { image: true, items: "none", compiles: true },
  cards: { image: false, items: "required", compiles: true },
  steps: { image: false, items: "required", compiles: true },
  booking: { image: false, items: "none", compiles: true },
  /* أقسام تعتمد على بيانات يملكها العميل (آراء/أسعار/فريق): تُصرَّف وتُحرَّر في Builder لكنها لا تُعرَض على النموذج ما لم يقدّم العميل بياناتها (customerData)، لأن توليدها = اختلاق. */
  testimonials: { image: false, items: "required", compiles: true, needs: "testimonials" },
  pricing: { image: false, items: "required", compiles: true, needs: "prices" },
  team: { image: false, items: "required", compiles: true, needs: "team" },
});
/** سياسة الصور المعتمدة (D10–D13). */
export const IMAGE_POLICY = Object.freeze({
  states: Object.freeze(["pending", "ready", "failed"]),
  storage: "web-media",
  refFormat: "assets/img/pages/m<hash16>.<png|jpg|webp|gif>",
  maxPerSite: 8,
  disclose: true,
  timing: "after-site-creation-per-image",
});

export function buildManifest({ kinds = SECTION_KINDS, kindMeta = KIND_META, extraKinds = {}, limits = BP_LIMITS, compiledTypes = COMPILED_TYPES, presets = PRESETS, customerData = [] } = {}) {
  const meta = { ...kindMeta, ...extraKinds }, sectionKinds = {};
  for (const k of [...kinds, ...Object.keys(extraKinds)]) {
    if (!meta[k]) throw new Error("manifest: نوع قسم بلا وصف: " + k);
    sectionKinds[k] = { image: !!meta[k].image, items: meta[k].items || "none", compiles: meta[k].compiles === true, ...(meta[k].needs ? { needs: meta[k].needs } : {}) };
  }
  const body = {
    version: MANIFEST_VERSION, langs: [...LANGS], factKeys: [...FACT_KEYS], siteTypes: [...SITE_TYPES],
    sectionKinds, offeredKinds: Object.keys(sectionKinds).filter((k) => sectionKinds[k].compiles && (!sectionKinds[k].needs || customerData.includes(sectionKinds[k].needs))), customerData: [...customerData],
    limits: { pages: limits.pages, sections: limits.sections, items: limits.items, text: limits.text, head: limits.head },
    compiledTypes: [...compiledTypes], presets: Object.fromEntries(Object.entries(presets).map(([k, v]) => [k, { ...v }])),
    presetsImplemented: ["colors"], imagePolicy: { ...IMAGE_POLICY, states: [...IMAGE_POLICY.states] },
  };
  return deepFreeze({ ...body, hash: sha256(stable(body)) });
}
export const DEFAULT_MANIFEST = buildManifest();
