/* أدوات نقية مشتركة لـArchitect: تسلسل ثابت الترتيب وبصمات. بلا شبكة ولا بيئة ولا وقت ولا عشوائية. */
import { createHash } from "node:crypto";

/** JSON ثابت: مفاتيح مرتّبة ⇒ نفس الكائن بأي ترتيب مفاتيح يعطي النص نفسه. */
export function stable(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
  return "{" + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
}
export const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");
export const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const deepFreeze = (o) => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) deepFreeze(o[k]); } return o; };
/** محارف مخفية قد تُستعمل لإخفاء تعليمات أو قلب الاتجاه: تحكم، اتجاه ثنائي، عرض صفري، فاصل الأسطر/الفقرات. */
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
/** نص عميل → نص عادي آمن للتضمين كبيانات: بلا وسوم/أقواس زاوية، بلا محارف مخفية، بلا {{ }}، مسافات مطبّعة، مقتطع. */
export function cleanText(v, n) {
  const raw = typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : ""; /* كائن/مصفوفة/دالة/قيمة منطقية ⇒ فارغ، لا «[object Object]» في الموجّه */
  return raw.normalize("NFKC").replace(HIDDEN, " ").replace(/[<>]/g, " ").replace(/\{\{|\}\}/g, " ").replace(/`{3,}/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
}
