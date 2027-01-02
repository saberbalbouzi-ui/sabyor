/* خدمة From Description الخادمية: واجهة بلا حالة (state يعيش عند العميل لكنه يُعاد بناؤه وتنقيته هنا في كل استدعاء).
   كل ما فيه برومبت (layers/spec/profiles) يبقى هنا: ما يخرج للعميل قائمة بيضاء (أسئلة مُترجَمة، اقتراحات، وصف مراجعة)، ولا مسار يعيد نص المواصفة.
   التوليد: confirmGenerationSealed ← runArchitect (المزوّد مُمرَّر؛ الإنتاج لاحقاً) ← نتيجة مسودة فقط. لا حفظ هنا (المحرّك يحفظ بعد النجاح).
   أخطاء المزوّد لا تُعاد حرفياً أبداً (قد تحمل نص الطلب): تُحوَّل إلى رمز ثابت. لا شبكة ولا ساعة ولا بيئة: السنة تُمرَّر. */
import { CoreError } from "./errors.mjs";
import { isObj, cleanText } from "./util.mjs";
import { DEFAULT_MANIFEST, LANGS } from "./manifest.mjs";
import { PROFILES, PROFILE_IDS } from "./profiles/index.mjs";
import { newState, questionsFor, nextQuestions, applyAnswer, skipQuestion, setWantedPages, STATE_VERSION, REQUIRED_IDS } from "./questionnaire.mjs";
import { analyzeDescription, acceptSuggestions } from "./extract.mjs";
import { composeBrief, confirmGeneration } from "./brief.mjs";
import { sealSpec, assertNoLeak, leakCount, toClientBrief, confirmGenerationSealed } from "./sealed.mjs";
import { runArchitect } from "./pipeline.mjs";
import { SIMULATED_BADGE } from "./simulated.mjs";
import { stateToInput } from "./questionnaire.mjs";
import { PAGES } from "./vocab.mjs";

export const STATE_MAX_BYTES = 20000;
const TIPS = {
  ar: ["اذكر ما تقدّمه فعلاً (خدمات أو منتجات).", "اذكر لمن تقدّمه (زبائن، عائلات، شركات…).", "اذكر أين تعمل (مدينة أو منطقة).", "اذكر ما يميّزك إن وُجد، بلا مبالغة.", "لا تكتب أرقام الهاتف أو البريد هنا: سنسألك عنها لاحقاً."],
  fr: ["Dites ce que vous proposez réellement (services ou produits).", "Dites à qui vous vous adressez (clients, familles, entreprises…).", "Dites où vous exercez (ville ou zone).", "Dites ce qui vous distingue, sans exagérer.", "N'écrivez pas téléphone ou e-mail ici : nous vous les demanderons plus tard."],
  en: ["Say what you really offer (services or products).", "Say who it is for (customers, families, businesses…).", "Say where you operate (city or area).", "Say what makes you different, without exaggeration.", "Don't write phone numbers or emails here: we will ask for them later."],
};
const DRAFT = {
  ar: { head: (n, f) => (f ? `${n} نشاط في مجال ${f}.` : `${n}.`), offers: (o) => `نقدّم: ${o.join("، ")}.`, aud: (a) => `نخدم ${a}.`, reg: (r) => `نعمل في ${r}.` },
  fr: { head: (n, f) => (f ? `${n} est une activité dans le domaine : ${f}.` : `${n}.`), offers: (o) => `Nous proposons : ${o.join(", ")}.`, aud: (a) => `Nous nous adressons à ${a}.`, reg: (r) => `Nous exerçons à ${r}.` },
  en: { head: (n, f) => (f ? `${n} is a business in ${f}.` : `${n}.`), offers: (o) => `We offer: ${o.join(", ")}.`, aud: (a) => `We serve ${a}.`, reg: (r) => `We operate in ${r}.` },
};
const lab = (o, lang) => (isObj(o) ? o[lang] ?? o.en ?? "" : String(o ?? ""));

/** سؤال آمن للعميل: قائمة بيضاء، نصوص بلغة الحالة، بلا when/maps/priority. */
export function clientQuestion(q, lang) {
  const out = { id: q.id, type: q.type, required: q.required === true, label: lab(q.label, lang), hint: lab(q.hint, lang), examples: (q.examples?.[lang] || []).slice(0, 4) };
  if (q.type === "multi") out.max = q.max;
  if (q.options?.length) out.options = q.options.map((o) => ({ id: o.id, label: lab(o.label, lang) }));
  if (q.fact) out.fact = q.fact;
  return out;
}
const progressView = (s) => { const n = nextQuestions(s); return { questions: n.questions.map((q) => clientQuestion(q, s.lang)), canReview: n.canReview, requiredLeft: n.requiredLeft, progress: n.progress, finished: n.finished }; };

/** إعادة بناء الحالة من إجاباتها (تنقية كاملة): أي إجابة غير صالحة ⇒ bad_state. يمنع حالة مُلفَّقة من العميل. */
export function canonState(raw) {
  if (!isObj(raw) || raw.v !== STATE_VERSION || !isObj(raw.answers) || !Array.isArray(raw.profileIds)) throw new CoreError("bad_state", "حالة الاستبيان غير صالحة");
  let size = 0; try { size = JSON.stringify(raw).length; } catch { size = Infinity; }
  if (!(size <= STATE_MAX_BYTES)) throw new CoreError("bad_state", "حالة الاستبيان أكبر من الحد");
  let s = newState(LANGS.includes(raw.lang) ? raw.lang : "ar");
  try {
    if (raw.answers.field !== undefined) s = applyAnswer(s, "field", raw.answers.field).state;
    const order = questionsFor(s).map((q) => q.id);
    for (const id of order) { if (id === "field") continue; if (raw.answers[id] !== undefined) s = applyAnswer(s, id, raw.answers[id]).state; }
    for (const k of Object.keys(raw.answers)) if (!order.includes(k)) throw new CoreError("bad_state", "إجابة لسؤال غير معروف");
    for (const id of Array.isArray(raw.skipped) ? raw.skipped.slice(0, 40) : []) { if (typeof id === "string" && questionsFor(s).some((q) => q.id === id) && !REQUIRED_IDS.includes(id) && s.answers[id] === undefined) s = skipQuestion(s, id); }
    s = setWantedPages(s, raw.wantedPages);
  } catch (e) { if (e instanceof CoreError && e.code === "bad_state") throw e; throw new CoreError("bad_state", "حالة الاستبيان غير صالحة"); }
  return s;
}
const contactOf = (facts) => { const f = isObj(facts) ? facts : {}; return { phone: f.phone, whatsapp: f.whatsapp, email: f.email }; };

export function createArchitectService({ provider = null, manifest = DEFAULT_MANIFEST } = {}) {
  const cap = () => ({ available: Boolean(provider), simulated: provider?.simulated === true, badge: provider?.simulated === true ? SIMULATED_BADGE : null, langs: [...LANGS] });
  const svc = {
    capabilities: cap,
    /** قائمة المجالات (مسمّيات فقط) + الحدود: لا شيء من محتوى Profile الذي يغذّي البرومبت. */
    profiles(lang = "ar") { const l = LANGS.includes(lang) ? lang : "ar"; return { ...cap(), maxFields: 2, fields: PROFILE_IDS.map((id) => ({ id, label: lab(PROFILES[id].label, l) })) }; },
    /** خطوة استبيان: start | next | answer | skip | accept | pages؛ تُعيد الحالة المنقّاة + الأسئلة التالية. */
    step({ state = null, lang = "ar", action = "next", id, value, ids } = {}) {
      let s = state === null || state === undefined ? newState(lang) : canonState(state), issues = [], accepted = [], ignored = [];
      if (action === "answer") { if (typeof id !== "string") throw new CoreError("bad_request", "id مطلوب"); const r = applyAnswer(s, id, value); s = r.state; issues = r.issues; }
      else if (action === "skip") { if (typeof id !== "string") throw new CoreError("bad_request", "id مطلوب"); s = skipQuestion(s, id); }
      else if (action === "accept") { const r = acceptSuggestions(s, Array.isArray(ids) ? ids.slice(0, 20) : []); s = canonState(r.state); accepted = r.accepted; ignored = r.ignored; }
      else if (action === "pages") s = setWantedPages(s, ids);
      else if (action !== "next" && action !== "start") throw new CoreError("bad_request", "إجراء غير معروف");
      return { state: s, issues, accepted, ignored, ...progressView(s) };
    },
    /** مساعد الوصف: تحليل نص حرّ (حقائق مقترحة بلا تطبيق تلقائي) + نصائح + تحذيرات. لا نموذج ولا اختلاق. */
    analyze({ state = null, text = "", lang = "ar" } = {}) {
      const s = state ? canonState(state) : newState(lang), l = s.lang, a = analyzeDescription(String(text ?? ""), { lang: l });
      const fieldLabel = (v) => lab(PROFILES[v]?.label, l);
      const suggestions = a.suggestions.map((g) => ({ id: g.id, kind: g.kind, value: g.value, label: g.kind === "field" ? fieldLabel(g.value) : g.value }));
      const len = cleanText(text, 100000).length, tips = TIPS[l].slice();
      return { language: a.language, languageMismatch: a.language !== l, length: len, tooShort: len < 40, suggestions, warnings: a.warnings, tips, truncated: a.truncated };
    },
    /** مسوّدة وصف من إجابات العميل نفسها فقط (لا إضافة لأي معلومة لم يقدّمها)؛ يحرّرها العميل قبل القبول. */
    assist({ lang = "ar", name = "", fields = [], offerings = [], audience = "", region = "" } = {}) {
      const l = LANGS.includes(lang) ? lang : "ar", D = DRAFT[l], n = cleanText(name, 80);
      if (!n) throw new CoreError("bad_request", "الاسم مطلوب");
      const f = (Array.isArray(fields) ? fields : []).filter((x) => PROFILE_IDS.includes(x)).slice(0, 2).map((x) => lab(PROFILES[x].label, l)).join(l === "ar" ? " و" : " / ");
      const o = (Array.isArray(offerings) ? offerings : String(offerings || "").split(/[\n;؛,،]+/)).map((x) => cleanText(x, 80)).filter(Boolean).slice(0, 8), a = cleanText(audience, 200), r = cleanText(region, 120);
      const parts = [D.head(n, f)]; if (o.length) parts.push(D.offers(o)); if (a) parts.push(D.aud(a)); if (r) parts.push(D.reg(r));
      return { text: cleanText(parts.join(" "), 600), fromAnswersOnly: true };
    },
    /** ملخص المراجعة للعميل (قائمة بيضاء) + حارس تسريب نهائي ضد نص المواصفة. */
    brief({ state }) {
      const s = canonState(state), b = composeBrief(s, { manifest }), client = toClientBrief(b);
      const { spec } = confirmGeneration(s, { briefHash: b.briefHash, confirm: true }, { manifest }); assertNoLeak(sealSpec(spec), client, "brief");
      const l = s.lang; return { state: s, brief: { ...client, pageOptions: client.pages.map((p) => ({ ...p, label: p.title || lab(PAGES[p.id], l) || p.id })) } };
    },
    /** توليد: مقبض مغلَّف ← خط التحقق. يعيد {ok:true,...} أو يرمي architect_failed بتفاصيل آمنة. لا حفظ هنا. */
    async generate({ state, briefHash, confirm, year, seed = 1 }) {
      if (!provider) throw new CoreError("architect_not_configured", "خدمة الإنشاء من الوصف غير مفعّلة بعد");
      const s = canonState(state), { sealed } = confirmGenerationSealed(s, { briefHash, confirm }, { manifest }), rawInput = stateToInput(s);
      const cb = composeBrief(s, { manifest }), pages = cb.strategy.pages.map((p) => p.id);
      let r; try { r = await runArchitect({ sealed, rawInput, strategyPages: pages, provider, manifest, contact: contactOf(rawInput.facts), year, seed, design: cb.design }); }
      catch (e) { if (e instanceof CoreError && /^(simulation_|bad_provider)/.test(e.code)) throw e; throw new CoreError("architect_failed", "تعذّر الاتصال بخدمة الإنشاء", { details: { stage: "provider", code: "ai_failed", retryable: true, offerTemplate: true } }); }
      /* تفاصيل الفشل: رموز بنيوية فقط. وإن ظهر فيها أي سطر سرّي رغم ذلك تُختزل إلى المرحلة والرمز. */
      if (!r.ok) {
        let details = { stage: r.stage, code: r.code, issues: r.issues, attempts: r.attempts, retryable: r.stage === "provider" || r.stage === "parse" || r.stage === "V1" || r.stage === "leak", offerTemplate: true, simulated: r.provider.simulated };
        if (leakCount(sealed, details) > 0) details = { stage: r.stage, code: r.code, retryable: details.retryable, offerTemplate: true, simulated: r.provider.simulated };
        throw new CoreError("architect_failed", r.message, { details });
      }
      /* الحارس الأخير: النتيجة كاملة (المستند + المخطط + المصدر + المراجعة + التحذيرات + التصحيحات + السجل)، لا أجزاء منها. لا يُحفظ شيء قبل اجتيازه. */
      if (leakCount(sealed, r) > 0) throw new CoreError("architect_failed", "تعذّر إنشاء موقع مكتمل وآمن من الاستجابة. لم يُحفَظ شيء.", { details: { stage: "leak", code: "prompt_leak", retryable: true, offerTemplate: true, simulated: r.provider?.simulated === true } });
      return { ...r, state: s, specHash: sealed.meta.specHash };
    },
  };
  return Object.freeze(svc);
}
export { REQUIRED_IDS };
