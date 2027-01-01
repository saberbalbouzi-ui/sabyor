/* مخطط مخرجات النموذج (Blueprint v2) بصيغة JSON Schema مسطّحة وقابلة للنقل إلى responseSchema في Gemini: مجموعة كلمات محدودة بلا $ref ولا oneOf ولا additionalProperties.
   لا حقل HTML/CSS/JS/URL إطلاقاً. هذا المخطط لتوجيه النموذج فقط؛ التحقق الحقيقي دائماً في validateBlueprintV2 (لا نثق بالتزام النموذج بالمخطط). */
import { DEFAULT_MANIFEST } from "./manifest.mjs";
import { IMAGE_PURPOSES, IMAGE_STYLES, IMAGE_ASPECTS } from "./image-brief.mjs";

export const SCHEMA_KEYWORDS = Object.freeze(["type", "properties", "items", "enum", "required", "description", "maxItems", "minItems"]);
export function buildOutputSchema(manifest = DEFAULT_MANIFEST) {
  const s = (description) => ({ type: "string", description });
  const e = (list, description) => ({ type: "string", enum: [...list], ...(description ? { description } : {}) });
  const L = manifest.limits;
  const item = { type: "object", properties: { title: s("short title"), text: s("short plain text"), meta: s("very short label such as a duration; never a price, rating or person name"), icon: s("one emoji or empty"), suggested: { type: "boolean", description: "true if the customer did not provide this item" } }, required: ["title"] };
  const imageBrief = { type: "object", description: "only for sections that support an image", properties: { purpose: e(IMAGE_PURPOSES), subject: s("what the picture shows; no real people, logos, brands or text"), look: e(IMAGE_STYLES), aspect: e(IMAGE_ASPECTS), alt: s("alt text in the site language"), avoid: { type: "array", maxItems: 5, items: { type: "string" } } }, required: ["subject", "alt"] };
  const section = { type: "object", properties: {
    kind: e(manifest.offeredKinds, "section kind"), heading: s("section heading"), text: s("plain text, no HTML"), suggested: { type: "boolean", description: "true if the customer did not ask for this section" },
    items: { type: "array", maxItems: L.items, items: item }, cta: { type: "object", properties: { label: s("button label"), target: s('"contact", "tel", "whatsapp" or "page:<slug>"') }, required: ["label", "target"] }, imageBrief,
  }, required: ["kind", "heading"] };
  const page = { type: "object", properties: { title: s("page title"), slug: s("lowercase latin slug; first page is index"), purpose: s("what the page is for"), sections: { type: "array", minItems: 1, maxItems: L.sections, items: section } }, required: ["title", "sections"] };
  return {
    type: "object",
    properties: {
      site: { type: "object", properties: { name: s("site name"), tagline: s("short tagline"), lang: e(manifest.langs, "content language") }, required: ["name", "lang"] },
      design: { type: "object", properties: { preset: e(Object.keys(manifest.presets), "visual preset"), colors: { type: "object", properties: { primary: s("hex color"), accent: s("hex color"), dark: s("hex color") } } } },
      strategy: { type: "object", properties: { siteType: e(manifest.siteTypes, "site type"), goals: { type: "array", maxItems: 3, items: { type: "string" } }, tone: s("tone of voice"), rationale: s("why this structure") }, required: ["siteType"] },
      pages: { type: "array", minItems: 1, maxItems: L.pages, items: page },
      suggestions: { type: "array", maxItems: 10, items: { type: "object", properties: { where: s("pages[i].sections[j]"), text: s("the suggestion"), reason: s("why") }, required: ["text"] } },
    },
    required: ["site", "pages"],
  };
}
