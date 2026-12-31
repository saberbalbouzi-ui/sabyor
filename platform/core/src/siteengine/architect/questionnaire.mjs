/* الاستبيان التدريجي: دوال نقية على حالة JSON (تُحفَظ في المتصفح فقط). لا تعديل للمدخل، لا شبكة، لا حالة خفية.
   أسئلة أساسية + أسئلة المجال المختار (مجالان كحد أقصى)؛ حتى 3 أسئلة بالخطوة؛ التخطي متاح لغير الضروري؛ الضروري: الاسم + الوصف الحر + الهدف. */
import { CoreError } from "../errors.mjs";
import { cleanContact } from "../blueprint.mjs";
import { cleanText, isObj } from "./util.mjs";
import { t, GOALS, PRESET_LABELS } from "./vocab.mjs";
import { DEFAULT_MANIFEST, LANGS } from "./manifest.mjs";
import { PROFILES, PROFILE_IDS, resolveProfiles } from "./profiles/index.mjs";
import { validateQuestion } from "./profile.mjs";

export const STATE_VERSION = 1;
export const STEP_SIZE = 3;
const YESNO = [{ id: "yes", label: t("نعم", "Oui", "Yes") }, { id: "no", label: t("لا", "Non", "No") }];
const E = { ar: [], fr: [], en: [] };
const CORE_RAW = [
  { id: "name", type: "text", required: true, priority: 1, maps: null, label: t("ما اسم نشاطك؟", "Quel est le nom de votre activité ?", "What is your business called?"), hint: t("كما سيظهر للزبائن", "Tel qu'il apparaîtra aux clients", "As customers will see it"), examples: E },
  { id: "summary", type: "longtext", required: true, priority: 2, maps: null, label: t("صِف مشروعك بكلماتك", "Décrivez votre projet avec vos mots", "Describe your project in your own words"), hint: t("جملة أو جملتان: ماذا تقدّم ولمن؟ لا تكتب هاتفاً أو بريداً هنا — لهما خانات خاصة.", "Une ou deux phrases : que proposez-vous et à qui ? Pas de téléphone ni d'e-mail ici — ils ont leurs champs.", "One or two sentences: what do you offer and to whom? No phone or email here — they have their own fields."), examples: { ar: ["مخبز عائلي يقدّم الخبز والحلويات لسكان الحي", "مكتب استشارات يساعد الشركات الصغيرة"], fr: ["boulangerie familiale pour les habitants du quartier", "cabinet de conseil pour petites entreprises"], en: ["a family bakery serving the neighborhood", "a consultancy helping small businesses"] } },
  { id: "field", type: "multi", dynamic: true, priority: 3, max: 2, maps: null, label: t("ما مجال نشاطك؟", "Quel est votre domaine ?", "What is your field?"), hint: t("اختر مجالاً أو مجالين، أو تخطَّ إن لم ينطبق أيٌّ منها", "Choisissez un ou deux domaines, ou passez si aucun ne convient", "Pick one or two fields, or skip if none fits"), examples: E },
  { id: "goal", type: "choice", dynamic: true, required: true, priority: 4, maps: null, label: t("ما أهم ما تريده من موقعك؟", "Que voulez-vous avant tout de votre site ?", "What matters most to you from your site?"), hint: t("هدف واحد رئيسي", "Un objectif principal", "One main goal"), examples: E },
  { id: "offerings", type: "list", priority: 10, maps: "business.offerings", label: t("ما الذي تقدّمه؟", "Que proposez-vous ?", "What do you offer?"), hint: t("اكتب كل عنصر في سطر (حتى 8)", "Un élément par ligne (8 maximum)", "One item per line (up to 8)"), examples: E },
  { id: "audience", type: "text", priority: 20, maps: "business.audience", label: t("لمن تقدّم خدمتك؟", "À qui s'adresse votre offre ?", "Who is it for?"), hint: t("الفئة التي تخدمها", "Le public que vous servez", "The people you serve"), examples: E },
  { id: "region", type: "text", priority: 21, maps: "business.region", label: t("أين تعمل؟", "Où exercez-vous ?", "Where do you operate?"), hint: t("مدينة أو منطقة", "Ville ou zone", "City or area"), examples: E },
  { id: "preset", type: "choice", priority: 40, maps: "style.preset", label: t("أي طابع بصري تفضّل؟", "Quel style visuel préférez-vous ?", "Which visual style do you prefer?"), hint: t("يمكن تغييره لاحقاً", "Modifiable plus tard", "You can change it later"), examples: E },
  { id: "has_images", type: "choice", priority: 41, maps: "materials.hasImages", label: t("هل لديك صور خاصة بك؟", "Avez-vous vos propres photos ?", "Do you have your own photos?"), hint: t("المنصة لا تستعمل صوراً لم تقدّمها", "La plateforme n'utilise pas de photos que vous n'avez pas fournies", "The platform will not use photos you did not provide"), examples: E },
  { id: "has_logo", type: "choice", priority: 42, maps: "materials.hasLogo", label: t("هل لديك شعار؟", "Avez-vous un logo ?", "Do you have a logo?"), hint: t("اختياري", "Facultatif", "Optional"), examples: E },
];
const FACT_Q = [
  ["phone", "الهاتف", "le téléphone", "phone number"], ["whatsapp", "رقم واتساب", "le numéro WhatsApp", "WhatsApp number"], ["email", "البريد الإلكتروني", "l'adresse e-mail", "email address"],
  ["address", "العنوان", "l'adresse", "address"], ["hours", "ساعات العمل", "les horaires", "opening hours"], ["founded_year", "سنة التأسيس", "l'année de création", "founding year"],
];
const factQ = (k, ar, fr, en, needed) => ({ id: "fact_" + k, type: "text", priority: needed ? 30 : 35, maps: null, fact: k, label: t(`ما ${ar}؟`, `Quel est ${fr} ?`, `What is your ${en}?`), hint: t("لا يُرسَل هذا إلى النموذج؛ يُدرَج في موقعك مباشرة", "N'est pas envoyé au modèle ; inséré directement dans votre site", "Not sent to the model; inserted directly into your site"), examples: E });
export const CORE_QUESTIONS = Object.freeze([...CORE_RAW.map((q) => validateQuestion(q, { maxPriority: 99 })).map((q, i) => ({ ...q, maps: CORE_RAW[i].maps ?? null })), ...FACT_Q.map((a) => ({ ...validateQuestion(factQ(...a, false), { maxPriority: 99 }), fact: a[0], maps: null }))]);
const REQUIRED_IDS = Object.freeze(CORE_QUESTIONS.filter((q) => q.required).map((q) => q.id));

export function newState(lang = "ar") { return { v: STATE_VERSION, lang: LANGS.includes(lang) ? lang : "ar", profileIds: [], answers: {}, skipped: [], wantedPages: [] }; }
const bad = (m) => { throw new CoreError("bad_answer", m); };
const copy = (s) => ({ ...s, profileIds: [...s.profileIds], answers: { ...s.answers }, skipped: [...s.skipped], wantedPages: [...s.wantedPages] });
function checkState(s) { if (!isObj(s) || s.v !== STATE_VERSION || !isObj(s.answers) || !Array.isArray(s.profileIds)) throw new CoreError("bad_state", "حالة الاستبيان غير صالحة"); return s; }

/** أسئلة الحالة الحالية: الأساسية + أسئلة المجالات المختارة؛ سؤال المجال الذي يعيّن الهدف نفسه يحلّ محل الأساسي. */
export function questionsFor(state, { extraFields = true } = {}) {
  checkState(state);
  const profiles = resolveProfiles(state.profileIds), picked = state.profileIds.length ? profiles : [];
  const needs = new Set(picked.flatMap((p) => p.needs));
  const own = picked.flatMap((p) => p.questions.map((q) => ({ ...q, priority: 10 + q.priority, from: p.id })));
  const ownMaps = new Set(own.map((q) => q.maps).filter(Boolean));
  const seen = new Set(), out = [];
  for (const q of [...CORE_QUESTIONS, ...own]) {
    if (q.maps && q.from === undefined && ownMaps.has(q.maps)) continue;
    if (seen.has(q.id)) continue; seen.add(q.id);
    out.push(q.fact && needs.has(q.fact) ? { ...q, priority: 30 } : q);
  }
  return out.map((q) => withOptions(q, state, picked)).sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : 1));
}
function withOptions(q, state, picked) {
  if (q.id === "field") return { ...q, options: PROFILE_IDS.map((id) => ({ id, label: PROFILES[id].label })) };
  if (q.id === "goal") { const ids = [...new Set([...picked.flatMap((p) => p.conversionGoals), "contact", "inquiry"])].filter((g) => GOALS[g]); return { ...q, options: ids.map((id) => ({ id, label: GOALS[id] })) }; }
  if (q.maps === "style.preset") return { ...q, options: Object.keys(PRESET_LABELS).map((id) => ({ id, label: PRESET_LABELS[id] })) };
  if (q.maps === "materials.hasImages" || q.maps === "materials.hasLogo") return { ...q, options: YESNO };
  if (q.maps === "business.subtype") return { ...q, options: picked.flatMap((p) => p.subtypes).filter((s) => s.label).map((s) => ({ id: s.id, label: s.label })) };
  return q;
}
const answered = (s, id) => s.answers[id] !== undefined && s.answers[id] !== "" && !(Array.isArray(s.answers[id]) && !s.answers[id].length);
function whenOk(q, s) {
  const w = q.when; if (!w) return true;
  if (w.goal && !w.goal.includes(s.answers.goal)) return false;
  if (w.subtype && !w.subtype.includes(s.answers.subtype)) return false;
  if (w.answered && !answered(s, w.answered)) return false;
  if (w.unanswered && answered(s, w.unanswered)) return false;
  return true;
}
/** الخطوة التالية: حتى STEP_SIZE أسئلة لم تُجَب ولم تُتخطَّ ويتحقق شرطها. progress صادق: ما أُجيب/تُخطّي ÷ الأسئلة المؤهَّلة الآن. */
export function nextQuestions(state, { max = STEP_SIZE } = {}) {
  checkState(state);
  const eligible = questionsFor(state).filter((q) => whenOk(q, state));
  const done = (q) => answered(state, q.id) || state.skipped.includes(q.id);
  const pending = eligible.filter((q) => !done(q));
  const requiredLeft = REQUIRED_IDS.filter((id) => !answered(state, id));
  const doneCount = eligible.length - pending.length;
  return { questions: pending.slice(0, Math.max(1, Math.min(max, 5))), canReview: requiredLeft.length === 0, requiredLeft, progress: { done: doneCount, total: eligible.length, percent: eligible.length ? Math.round((doneCount / eligible.length) * 100) : 0 }, finished: pending.length === 0 };
}
const SPLIT = /[\n\r;؛,،]+/;
const toList = (v) => (Array.isArray(v) ? v : String(v ?? "").split(SPLIT)).map((x) => cleanText(x, 80)).filter(Boolean);
const ARDIG = /[٠-٩۰-۹]/g, digits = (s) => String(s).replace(ARDIG, (c) => String(c.charCodeAt(0) - (c.charCodeAt(0) >= 0x06f0 ? 0x06f0 : 0x0660)));
/** يطبّق إجابة ويعيد {state, issues}. غير صالح ⇒ CoreError(bad_answer) ولا يتغيّر شيء؛ الفارغ لغير الضروري يمسح الإجابة. */
export function applyAnswer(state, id, value) {
  checkState(state);
  const q = questionsFor(state).find((x) => x.id === id); if (!q) bad("سؤال غير معروف: " + id);
  const s = copy(state), issues = []; let v;
  const limit = id === "name" ? 80 : q.type === "longtext" ? 600 : q.id.startsWith("fact_") ? 160 : 200;
  const empty = value == null || (typeof value === "string" && !value.trim()) || (Array.isArray(value) && !value.length);
  if (empty) { if (q.required) bad("هذا السؤال ضروري"); delete s.answers[id]; return { state: s, issues }; }
  if (q.type === "text" || q.type === "longtext") { const raw = String(value); v = cleanText(raw, limit); if (!v) bad("الإجابة فارغة بعد التنقية"); if (cleanText(raw, 100000).length > v.length) issues.push("truncated"); }
  else if (q.type === "list") { const all = [...new Map(toList(value).map((x) => [x.toLowerCase(), x])).values()]; v = all.slice(0, 8); if (!v.length) bad("القائمة فارغة بعد التنقية"); if (all.length > 8) issues.push("truncated"); }
  else if (q.type === "choice") { if (typeof value !== "string" || !q.options.some((o) => o.id === value)) bad("خيار غير صالح"); v = value; }
  else { const arr = Array.isArray(value) ? value : [value]; if (arr.some((x) => typeof x !== "string" || !q.options.some((o) => o.id === x))) bad("خيار غير صالح"); v = [...new Set(arr)]; if (v.length > q.max) bad("عدد الخيارات أكبر من المسموح"); }
  if (q.fact === "phone" || q.fact === "whatsapp") { const c = cleanContact({ [q.fact]: digits(v) }); if (!c[q.fact]) bad("رقم غير صالح"); v = c[q.fact]; }
  if (q.fact === "email") { const c = cleanContact({ email: v }); if (!c.email) bad("بريد غير صالح"); v = c.email; }
  if (q.fact === "founded_year") { v = digits(v); if (!/^(19|20)\d\d$/.test(v)) bad("سنة غير صالحة"); }
  s.answers[id] = v; s.skipped = s.skipped.filter((x) => x !== id);
  if (id === "field") { s.profileIds = [...v]; }
  return { state: s, issues };
}
/** تخطّي سؤال غير ضروري (لا يُسأل ثانية). */
export function skipQuestion(state, id) {
  checkState(state);
  if (REQUIRED_IDS.includes(id)) throw new CoreError("cannot_skip", "هذا السؤال ضروري");
  if (!questionsFor(state).some((q) => q.id === id)) bad("سؤال غير معروف: " + id);
  const s = copy(state); delete s.answers[id]; if (!s.skipped.includes(id)) s.skipped.push(id); if (id === "field") s.profileIds = []; return s;
}
/** الصفحات التي أكّدها العميل في مراجعة الاستراتيجية (ملزمة). */
export function setWantedPages(state, ids) {
  checkState(state); const s = copy(state);
  s.wantedPages = [...new Set((Array.isArray(ids) ? ids : []).map((x) => String(x ?? "").toLowerCase().trim()).filter((x) => /^[a-z0-9][a-z0-9-]{0,39}$/.test(x)))].slice(0, 8);
  return s;
}
/** حالة → مدخل خام لـnormalizeInput (القيم الوقائعية تذهب إلى facts فقط). */
export function stateToInput(state) {
  checkState(state);
  const a = state.answers, yes = (k) => a[k] === "yes";
  const qs = questionsFor(state), details = {};
  for (const q of qs) if (!q.maps && !q.fact && !CORE_QUESTIONS.some((c) => c.id === q.id) && answered(state, q.id)) details[q.id] = a[q.id];
  const mapped = (path, fallbackId) => { const q = qs.find((x) => x.maps === path); return q ? a[q.id] : fallbackId ? a[fallbackId] : undefined; };
  const facts = {}; for (const q of qs) if (q.fact && answered(state, q.id)) facts[q.fact] = a[q.id];
  return {
    lang: state.lang,
    business: { name: a.name, field: state.profileIds.join("+"), summary: a.summary, offerings: mapped("business.offerings"), audience: mapped("business.audience"), region: mapped("business.region"), goal: a.goal, ...(Object.keys(details).length ? { details } : {}) },
    style: { preset: mapped("style.preset") }, pages: { wanted: state.wantedPages },
    materials: { hasLogo: mapped("materials.hasLogo") === "yes", hasImages: mapped("materials.hasImages") === "yes" },
    facts, notes: "",
  };
}
export { REQUIRED_IDS, checkState as assertState };
