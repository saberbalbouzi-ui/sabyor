/* Image Brief: وصف صورة يُنتجه النموذج؛ لا صورة ولا رابط. سياسة D12: لا أشخاص حقيقيون قابلون للتحديد، لا شعارات/علامات تجارية، لا نصوص داخل الصورة،
   وشخصيات خيالية مسموحة عند الحاجة؛ والصور المولَّدة يُفصَح عنها (D12). التوليد لاحق ولكل صورة (D13) بحالات pending/ready/failed، والتخزين web-media (D10). */
import { cleanText } from "./util.mjs";

export const IMAGE_PURPOSES = Object.freeze(["hero", "about", "service", "gallery", "generic"]);
export const IMAGE_STYLES = Object.freeze(["photo", "illustration", "minimal", "abstract"]);
export const IMAGE_ASPECTS = Object.freeze(["16:9", "4:3", "1:1", "3:4"]);
export const IMAGE_STATES = Object.freeze(["pending", "ready", "failed"]);
export const IMAGE_FIXED_CONSTRAINTS = "No identifiable real people or real faces, no logos or brand marks, no text or lettering in the image, no watermarks. Fictional characters are allowed.";
/** المرجع القانوني لصورة الموقع (D10): ملف في web-media بمعرّف من بصمة المحتوى. */
export const CANONICAL_IMAGE_REF = /^assets\/img\/pages\/m[0-9a-f]{16}\.(?:png|jpg|webp|gif)$/;
export const isCanonicalImageRef = (v) => CANONICAL_IMAGE_REF.test(String(v ?? ""));
/** ما يُرفض من الموضوع قبل أي توليد: شعارات/علامات تجارية/نص داخل الصورة/تقليد شخص حقيقي معروف. */
const FORBIDDEN_SUBJECT = /\b(logo|logotype|brand\s*mark|trademark|watermark|slogan|caption|lettering|text\s+(?:saying|reading)|in\s+the\s+style\s+of|lookalike|celebrity)\b|شعار|لوغو|علامة\s*تجارية|علامة\s*مائية|نص\s*يقول|عبارة\s*مكتوبة|مشهور|logo\b|marque|filigrane|slogan|célébrité|ressemblant/iu;

export function validateImageBrief(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, reason: "not_object" };
  const subject = cleanText(raw.subject, 160), alt = cleanText(raw.alt, 120);
  if (subject.length < 3) return { ok: false, reason: "no_subject" };
  if (!alt) return { ok: false, reason: "no_alt" };
  if (FORBIDDEN_SUBJECT.test(subject) || FORBIDDEN_SUBJECT.test(alt)) return { ok: false, reason: "forbidden_subject" };
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  const avoid = (Array.isArray(raw.avoid) ? raw.avoid : []).slice(0, 5).map((x) => cleanText(x, 40)).filter(Boolean);
  return { ok: true, brief: { purpose: pick(raw.purpose, IMAGE_PURPOSES, "generic"), subject, look: pick(raw.look, IMAGE_STYLES, "photo"), aspect: pick(raw.aspect, IMAGE_ASPECTS, "16:9"), alt, avoid } };
}
/** موجّه توليد حتمي بحد 300 حرف: القيود الثابتة أولاً فلا يقصّها أي اقتطاع لاحق. */
export function composeImagePrompt(brief, max = 300) {
  const head = IMAGE_FIXED_CONSTRAINTS, tail = ` Look: ${brief.look}. Aspect ratio ${brief.aspect}.${brief.avoid?.length ? " Avoid: " + brief.avoid.join(", ") + "." : ""}`;
  const room = Math.max(0, max - head.length - tail.length - 1);
  return `${head} ${brief.subject.slice(0, room)}${tail}`.slice(0, max);
}
