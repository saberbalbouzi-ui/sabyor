/* سجل الـProfiles: كلها تُتحقَّق عند التحميل؛ إضافة مجال = ملف جديد + إدراجه هنا + اختبار. الدمج لمجالين فقط. */
import { CoreError } from "../errors.mjs";
import { validateProfile } from "../profile.mjs";
import { DEFAULT_MANIFEST } from "../manifest.mjs";
import generic from "./generic.mjs";
import restaurants from "./restaurants.mjs";
import professional from "./professional-services.mjs";
import health from "./health-beauty.mjs";
import engineering from "./engineering.mjs";
import stores from "./stores.mjs";
import travel from "./travel.mjs";
import hotel from "./hotel.mjs";
import realEstate from "./real-estate.mjs";
import education from "./education.mjs";
import corporate from "./corporate.mjs";
import portfolio from "./portfolio.mjs";

const RAW = [restaurants, professional, health, engineering, stores, travel, hotel, realEstate, education, corporate, portfolio];
export const PROFILES = Object.freeze(Object.fromEntries(RAW.map((p) => [p.id, Object.freeze(validateProfile(p, DEFAULT_MANIFEST))])));
export const GENERIC = Object.freeze(validateProfile(generic, DEFAULT_MANIFEST));
export const PROFILE_IDS = Object.freeze(RAW.map((p) => p.id));

/** يحلّ معرّفات (≤2) إلى Profiles؛ فارغ ⇒ العام. معرّف غير معروف ⇒ خطأ صريح. */
export function resolveProfiles(ids) {
  const list = [...new Set(Array.isArray(ids) ? ids.map(String) : [])].slice(0, 2);
  for (const id of list) if (!Object.prototype.hasOwnProperty.call(PROFILES, id)) throw new CoreError("bad_profile", `مجال غير معروف: ${id}`);
  return list.length ? list.map((id) => PROFILES[id]) : [GENERIC];
}
const uniq = (a) => [...new Set(a)];
/** دمج مجالين: اتحاد الصفحات والأقسام والاحتياجات والأهداف والطوابع والمحظورات بترتيب الأول فالثاني؛ إجابة العميل تتغلب لاحقاً. */
export function mergeProfiles(list) {
  if (!Array.isArray(list) || !list.length) throw new CoreError("bad_profile", "لا Profile للدمج");
  if (list.length === 1) return list[0];
  const [a, b] = list, pages = [];
  for (const p of [...a.pages, ...b.pages]) { const ex = pages.find((x) => x.id === p.id); if (ex) { ex.required = ex.required || p.required; ex.kinds = uniq([...ex.kinds, ...p.kinds]); } else pages.push({ ...p, kinds: [...p.kinds] }); }
  const sig = {}; for (const l of ["ar", "fr", "en"]) sig[l] = uniq([...a.signals[l], ...b.signals[l]]);
  return validateProfile({
    id: `${a.id}+${b.id}`, version: 1, label: { ar: `${a.label.ar} + ${b.label.ar}`, fr: `${a.label.fr} + ${b.label.fr}`, en: `${a.label.en} + ${b.label.en}` },
    subtypes: uniq([...a.subtypes, ...b.subtypes].map((s) => s.id)).map((id) => [...a.subtypes, ...b.subtypes].find((s) => s.id === id)), signals: sig,
    siteTypes: uniq([...a.siteTypes, ...b.siteTypes]).slice(0, 4), pages: pages.slice(0, 8), needs: uniq([...a.needs, ...b.needs]).slice(0, 6), conversionGoals: uniq([...a.conversionGoals, ...b.conversionGoals]).slice(0, 6),
    design: { presets: uniq([...a.design.presets, ...b.design.presets]).slice(0, 6), directions: uniq([...a.design.directions, ...b.design.directions]).slice(0, 4) },
    content: { tone: `${a.content.tone}; ${b.content.tone}`.slice(0, 60), toneLabel: { ar: `${a.content.toneLabel.ar}؛ ${b.content.toneLabel.ar}`.slice(0, 60), fr: `${a.content.toneLabel.fr} ; ${b.content.toneLabel.fr}`.slice(0, 60), en: `${a.content.toneLabel.en}; ${b.content.toneLabel.en}`.slice(0, 60) }, forbiddenClaims: uniq([...a.content.forbiddenClaims, ...b.content.forbiddenClaims]).slice(0, 12) },
    questions: [], parts: [{ id: a.id, version: a.version }, { id: b.id, version: b.version }],
  }, DEFAULT_MANIFEST);
}
