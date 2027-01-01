/* Industry Profile: مرجع إرشادي بإصدار (لا قالب مفروض). بيانات خالصة قابلة للتسلسل JSON؛ إجابة العميل تتغلب دائماً. */
import { CoreError } from "../errors.mjs";
import { cleanText, isObj, has } from "./util.mjs";
import { DEFAULT_MANIFEST, LANGS } from "./manifest.mjs";
import { GOALS, PAGES, MODEL_CAPABILITIES, MODEL_UNCONNECTED } from "./vocab.mjs";
import { DIRECTION_IDS } from "./design.mjs";

const ID = /^[a-z][a-z0-9-]{1,30}$/, PID = /^[a-z][a-z0-9-]{1,30}(?:\+[a-z][a-z0-9-]{1,30})?$/, QID = /^[a-z][a-z0-9_]{1,30}$/;
export const QUESTION_TYPES = Object.freeze(["text", "longtext", "list", "choice", "multi"]);
export const QUESTION_MAPS = Object.freeze(["business.offerings", "business.audience", "business.region", "business.subtype", "style.preset", "materials.hasLogo", "materials.hasImages"]);
const bad = (m) => { throw new CoreError("bad_profile", m); };
const t3 = (v, n, what, req = true) => { const o = {}; for (const l of LANGS) { o[l] = cleanText(v?.[l], n); if (req && !o[l]) bad(`${what} ناقص باللغة ${l}`); } return o; };
const wordsOf = (v) => (Array.isArray(v) ? v : []).slice(0, 40).map((x) => cleanText(x, 30)).filter(Boolean);
export function validateQuestion(q, { subtypeIds = [], maxPriority = 9 } = {}) {
  if (!isObj(q) || !QID.test(String(q.id ?? ""))) bad("معرّف سؤال غير صالح");
  if (!QUESTION_TYPES.includes(q.type)) bad(`نوع سؤال غير معروف: ${q.type}`);
  const when = isObj(q.when) ? q.when : null; let w = null;
  if (when) { w = {}; for (const k of Object.keys(when)) { if (!["goal", "subtype", "answered", "unanswered"].includes(k)) bad(`شرط سؤال غير معروف: ${k}`); w[k] = Array.isArray(when[k]) ? when[k].slice(0, 8).map((x) => cleanText(x, 30)) : cleanText(when[k], 30); } if (w.goal) for (const g of w.goal) if (!GOALS[g]) bad(`هدف غير معروف في شرط سؤال: ${g}`); if (w.subtype) for (const g of w.subtype) if (!subtypeIds.includes(g)) bad(`نوع فرعي غير معروف في شرط سؤال: ${g}`); }
  const maps = q.maps == null ? null : String(q.maps); if (maps && !QUESTION_MAPS.includes(maps)) bad(`هدف تعيين غير معروف: ${maps}`);
  const options = (Array.isArray(q.options) ? q.options : []).slice(0, 8).map((o) => { if (!isObj(o) || !QID.test(String(o.id ?? ""))) bad("خيار سؤال بمعرّف غير صالح"); return { id: o.id, label: t3(o.label, 60, "اسم خيار") }; });
  if ((q.type === "choice" || q.type === "multi") && !maps && q.dynamic !== true && options.length < 2) bad("سؤال الاختيار يحتاج خيارين على الأقل");
  const ex = {}; for (const l of LANGS) ex[l] = (Array.isArray(q.examples?.[l]) ? q.examples[l] : []).slice(0, 4).map((x) => cleanText(x, 100)).filter(Boolean);
  const pr = Number.isInteger(q.priority) ? q.priority : 5; if (pr < 1 || pr > maxPriority) bad(`أولوية سؤال خارج 1..${maxPriority}`);
  return { id: q.id, type: q.type, required: q.required === true, priority: pr, maps, when: w, options, max: Number.isInteger(q.max) ? Math.min(Math.max(q.max, 1), 8) : 4, label: t3(q.label, 120, "نص سؤال"), hint: t3(q.hint, 200, "تلميح سؤال", false), examples: ex };
}
export function validateProfile(raw, manifest = DEFAULT_MANIFEST) {
  if (!isObj(raw)) bad("الـProfile ليس كائناً");
  if (!PID.test(String(raw.id ?? ""))) bad("معرّف Profile غير صالح");
  if (!Number.isInteger(raw.version) || raw.version < 1) bad("إصدار Profile غير صالح");
  const label = {}; for (const l of LANGS) { label[l] = cleanText(raw.label?.[l], 60); if (!label[l]) bad("اسم Profile ناقص باللغة " + l); }
  const list = (v, n, m) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => cleanText(x, m)).filter(Boolean);
  const pages = (Array.isArray(raw.pages) ? raw.pages : []).slice(0, 8).map((p) => {
    if (!isObj(p) || !ID.test(String(p.id ?? ""))) bad("صفحة Profile بمعرّف غير صالح");
    if (!has(PAGES, p.id)) bad(`صفحة غير معروفة في المفردات: ${p.id}`);
    const kinds = list(p.kinds, 12, 20); for (const k of kinds) if (!manifest.offeredKinds.includes(k)) bad(`نوع قسم غير مدعوم في Profile: ${k}`);
    return { id: p.id, required: p.required === true, kinds };
  });
  const needs = list(raw.needs, 6, 20); for (const k of needs) if (!manifest.factKeys.includes(k)) bad(`حقيقة غير معروفة في needs: ${k}`);
  const goals = list(raw.conversionGoals, 6, 30); for (const k of goals) if (!has(GOALS, k)) bad(`هدف تحويل غير معروف: ${k}`);
  const subtypes = (Array.isArray(raw.subtypes) ? raw.subtypes : []).slice(0, 12).map((x) => typeof x === "string" ? { id: cleanText(x, 40), label: null } : { id: cleanText(x?.id, 40), label: t3(x?.label, 60, "اسم نوع فرعي") }).filter((x) => QID.test(x.id.replace(/-/g, "_")));
  const sig = {}; for (const l of LANGS) sig[l] = wordsOf(raw.signals?.[l]);
  const questions = (Array.isArray(raw.questions) ? raw.questions : []).slice(0, 8).map((q) => validateQuestion(q, { subtypeIds: subtypes.map((x) => x.id) })); if (new Set(questions.map((q) => q.id)).size !== questions.length) bad("معرّفات أسئلة مكررة");
  const presets = list(raw.design?.presets, 6, 20); for (const k of presets) if (!has(manifest.presets, k)) bad(`طابع غير معروف: ${k}`);
  const directions = list(raw.design?.directions, 4, 20); for (const k of directions) if (!DIRECTION_IDS.includes(k)) bad(`اتجاه تصميم غير معروف: ${k}`);
  if (new Set(directions).size !== directions.length) bad("اتجاهات تصميم مكررة");
  let model = null;
  if (raw.model != null) {
    if (!isObj(raw.model)) bad("model ليس كائناً");
    const caps = list(raw.model.capabilities, 8, 24), unc = list(raw.model.unconnected, 8, 24);
    for (const k of caps) if (!MODEL_CAPABILITIES.includes(k)) bad(`قدرة غير معروفة في model: ${k}`);
    for (const k of unc) if (!MODEL_UNCONNECTED.includes(k)) bad(`خدمة غير موصولة غير معروفة في model: ${k}`);
    if (caps.some((k) => unc.includes(k))) bad("model: قدرة وخدمة غير موصولة بالمعرّف نفسه");
    model = { capabilities: caps, unconnected: unc };
  }
  const siteTypes = list(raw.siteTypes, 4, 20); for (const k of siteTypes) if (!manifest.siteTypes.includes(k)) bad(`نوع موقع غير معروف: ${k}`);
  return {
    id: raw.id, version: raw.version, label, subtypes, signals: sig, questions, siteTypes, pages, needs, conversionGoals: goals,
    design: { presets, directions },
    ...(model ? { model } : {}), content: { tone: cleanText(raw.content?.tone, 60), toneLabel: t3(raw.content?.toneLabel, 60, "وصف الطابع", false), forbiddenClaims: list(raw.content?.forbiddenClaims, 12, 80) },
    ...(Array.isArray(raw.parts) ? { parts: raw.parts.slice(0, 2).map((x) => ({ id: cleanText(x?.id, 31), version: Number(x?.version) || 1 })) } : {}),
  };
}
