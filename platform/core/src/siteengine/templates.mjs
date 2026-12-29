/* قوالب البدء (المسار «template»): قوالب صغيرة مولَّدة برمجياً بنفس قوالب أقسام المولّد (blueprint)، فهي قابلة للتحرير بالعمليات نفسها وللتصريف الثابت.
   ملاحظة صدق: ليست قوالب «مطوّر الصفحات» الكاملة (assets/pages/templates) — تلك تُتبنّى عبر adoptFreeformTemplate وتظهر فيها أنواع غير مدعومة في النشر الثابت في تقرير التصريف. */
import { blueprintToDocument, validateBlueprint } from "./blueprint.mjs";
import { documentFromFreeformPage } from "./schema.mjs";
import { localProvider } from "./llm.mjs";

export const TEMPLATE_IDS = Object.freeze(["landing", "store", "services", "restaurant"]);
const BRIEF = { landing: "صفحة هبوط لخدمة", store: "متجر منتجات", services: "شركة خدمات واستشارات", restaurant: "مطعم ومقهى" };
export async function templateDocument(id, { name, lang = "ar", rng } = {}) {
  if (!TEMPLATE_IDS.includes(id)) { const e = new Error("قالب غير معروف"); e.code = "bad_template"; throw e; }
  const bp = validateBlueprint(await localProvider().generateSite({ brief: `${BRIEF[id]} اسمه ${name || "موقعي"}`, language: lang }));
  if (id === "landing") bp.pages = bp.pages.slice(0, 1);
  return blueprintToDocument(bp, { rng });
}
/** يتبنّى قالب «مطوّر الصفحات» الجاهز (صفحة JSON) كما هو. */
export const adoptFreeformTemplate = (page, o) => documentFromFreeformPage(page, o);
