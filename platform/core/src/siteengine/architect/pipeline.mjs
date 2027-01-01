/* خط التوليد الخادمي (المرحلة 6): مزوّد ⇒ تصنيف الاستجابة ⇒ JSON ⇒ V1…V7 ⇒ (محاولة إصلاح واحدة) ⇒ حلّ الحقائق ⇒ blueprintToDocument ⇒ validateDocument.
   قواعد: لا حفظ قبل اجتياز V1–V4 وV6؛ فشل بعد الإصلاح الواحد ⇒ {ok:false} بلا موقع وبعرض «ابدأ من قالب» (لا رجوع صامت للمولّد المحلي)؛
   النتيجة دائماً مسودة «تحتاج مراجعتك»؛ النص السرّي لا يغادر useSealed إلا إلى المزوّد ولا يُسجَّل؛ لا شبكة ولا بيئة هنا (المزوّد مُمرَّر).
   سجلّ ما جرى (rec) لا يحمل نصاً من البرومبت ولا من المزوّد: رموز/أعداد/بصمات فقط. */
import { CoreError } from "./errors.mjs";
import { useSealed, leakCount } from "./sealed.mjs";
import { classifyProviderOutcome, parseModelJson } from "./provider-contract.mjs";
import { validateBlueprintV2 } from "./blueprint-v2.mjs";
import { resolveBlueprintFacts, provenanceMap, reviewReport } from "./facts-policy.mjs";
import { checkSchema } from "./schema-check.mjs";
import { buildContext, v3Coverage, v4Links, v5Fabrication, v6Language, v7Quality } from "./validators.mjs";
import { SIMULATED_BADGE, SIMULATED_ID } from "./simulated.mjs";
import { DEFAULT_MANIFEST } from "./manifest.mjs";
import { sha256, stable, cleanText } from "./util.mjs";
import { blueprintToDocument } from "../blueprint.mjs";
import { resolveDesign } from "./design.mjs";
import { composeBlueprintV3, v8DesignSystem } from "./blueprint-v3.mjs";

export const PIPELINE_VERSION = "0.6.0";
export const MAX_REPAIRS = 1;
const MSG = {
  ar: { fail: "تعذّر إنشاء موقع مكتمل وآمن من الاستجابة. لم يُحفَظ شيء. يمكنك البدء من قالب جاهز أو إعادة المحاولة.", repair: "أعد إنتاج المخطط كاملاً بالبنية نفسها وصحّح الأخطاء المذكورة فقط." },
  fr: { fail: "Impossible de créer un site complet et sûr à partir de la réponse. Rien n'a été enregistré. Vous pouvez partir d'un modèle ou réessayer.", repair: "Renvoyez le plan complet avec la même structure en corrigeant uniquement les erreurs listées." },
  en: { fail: "We could not build a complete, safe site from the response. Nothing was saved. You can start from a template or try again.", repair: "Return the complete blueprint again with the same structure, fixing only the listed errors." },
};
/** مولّد معرّفات حتمي (لا Math.random): نفس المدخل ⇒ نفس المستند. */
export function seededRng(seed = 1) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** مسار في تفاصيل الخطأ: مقاطع بنيوية معروفة فقط؛ أي اسم مفتاح جاء من النموذج يُستبدل بـ«*» فلا يحمل نصاً مولَّداً إلى الاستجابة. */
const SEG = /^(?:\d+|[A-Za-z_][A-Za-z0-9_]{0,24})$/;
export const safePath = (p) => String(p ?? "$").replace(/[^[\].$#]+/g, (seg) => (SEG.test(seg) ? seg : "*")).slice(0, 80);
const brief = (list) => list.slice(0, 12).map((x) => ({ stage: x.stage, code: x.code, path: safePath(x.path ?? x.where) }));

/** تقييم استجابة واحدة (نقي): إمّا {fail} أو {bp, vr, issues, corrections}. */
export function evaluateOutput(value, { schema, ctx, manifest, contact, availableFacts }) {
  const s1 = checkSchema(value, schema); if (s1.length) return { fail: { stage: "V1", code: s1[0].code, issues: s1.map((x) => ({ stage: "V1", ...x })) } };
  let v; try { v = validateBlueprintV2(value, { manifest, contact, availableFacts }); } catch (e) { return { fail: { stage: "V2", code: e?.code || "bad_blueprint", issues: [{ stage: "V2", code: e?.code || "bad_blueprint", path: "$" }] } }; }
  const { blueprint: bp, report: vr } = v;
  const i3 = v3Coverage(bp, vr, ctx).map((x) => ({ stage: "V3", ...x })), b3 = i3.filter((x) => x.severity === "block");
  if (b3.length) return { fail: { stage: "V3", code: b3[0].code, issues: b3 } };
  const r4 = v4Links(bp, vr), r5 = v5Fabrication(bp, ctx);
  const i6 = v6Language(bp, ctx).map((x) => ({ stage: "V6", ...x })), b6 = i6.filter((x) => x.severity === "block");
  if (b6.length) return { fail: { stage: "V6", code: b6[0].code, issues: b6 } };
  const i7 = v7Quality(bp).map((x) => ({ stage: "V7", ...x }));
  const issues = [...i3, ...r4.issues.map((x) => ({ stage: "V4", ...x })), ...r5.issues.map((x) => ({ stage: "V5", ...x })), ...i6, ...i7];
  const corrections = [...r4.corrections.map((x) => ({ stage: "V4", ...x })), ...r5.corrections.map((x) => ({ stage: "V5", ...x }))];
  return { bp, vr, issues, corrections };
}

/** يشغّل التوليد كاملاً. sealed: مقبض مغلَّف؛ rawInput: مدخل Architect الخام (للحقائق والنص الحر)؛ strategyPages: معرّفات الصفحات المتوقعة.
    provider: {id, generate(req)}. لا استثناء للفشل المتوقع: {ok:false,...}. الأخطاء البرمجية فقط تُرمى. */
export async function runArchitect({ sealed, rawInput, strategyPages = [], provider, manifest = DEFAULT_MANIFEST, contact = null, year, seed = 1, design = null } = {}) {
  if (!provider || typeof provider.generate !== "function") throw new CoreError("bad_provider", "مزوّد غير صالح");
  if (provider.simulated && /gemini/i.test(String(provider.id))) throw new CoreError("simulation_mislabeled", "مزوّد محاكى لا يحمل اسم مزوّد حقيقي");
  const lang = ["ar", "fr", "en"].includes(rawInput?.lang) ? rawInput.lang : "ar", m = MSG[lang], simulated = provider.simulated === true;
  const availableFacts = Object.keys(rawInput?.facts || {}).filter((k) => manifest.factKeys.includes(k) && String(rawInput.facts[k] ?? "").trim());
  const ctx = buildContext(rawInput, strategyPages, { year });
  const schema = useSealed(sealed, (r) => r.schema);
  const rec = { pipelineVersion: PIPELINE_VERSION, provider: String(provider.id), simulated, specHash: sealed.meta.specHash, attempts: 0, repaired: false, stages: [], promptLeak: 0 };
  const base = () => ({ rec, badge: simulated ? SIMULATED_BADGE[lang] : null, provider: { id: String(provider.id), simulated }, attempts: rec.attempts });
  const fail = (stage, code, issues) => ({ ok: false, stage, code, issues: brief(issues || []), message: m.fail, offerTemplate: true, saved: false, ...base() });

  /* سياسة التسريب: أي مخرج يحمل سطراً (أو مقطعاً طويلاً) من التعليمات السرّية يُرفض كاملاً ولا يُحفَظ ولا يُصحَّح بصمت ولا تُعاد محاولة إصلاح له؛
     السجل يحمل رمزاً وعدداً فقط، وتفاصيل الفشل رموز بنيوية بلا أي نص من المخرج. */
  const leakFail = (attempt, n) => { rec.stages.push({ attempt, stage: "leak", code: "prompt_leak" }); rec.promptLeak = Math.max(rec.promptLeak, n); return fail("leak", "prompt_leak", [{ stage: "leak", code: "prompt_leak" }]); };
  let errors = null;
  for (let attempt = 0; attempt <= MAX_REPAIRS; attempt++) {
    rec.attempts = attempt + 1;
    const raw = await useSealed(sealed, (r) => provider.generate({ system: r.system, schema: r.schema, prompt: errors ? `${r.prompt}\n\n<validation_errors>\n${JSON.stringify(brief(errors))}\n</validation_errors>\n${m.repair}` : r.prompt }));
    const out = classifyProviderOutcome(raw);
    if (!out.ok) { rec.stages.push({ attempt, stage: "provider", code: out.code }); if (!out.repairable || attempt === MAX_REPAIRS) return fail("provider", out.code, [{ stage: "provider", code: out.code }]); errors = [{ stage: "provider", code: out.code }]; rec.repaired = true; continue; }
    { const n = leakCount(sealed, out.text); if (n > 0) return leakFail(attempt, n); }   /* النص الخام للاستجابة كاملاً قبل أي تحليل (يشمل ما يُسقطه التحليل: خارج JSON، حقول مجهولة، مفاتيح) */
    const parsed = parseModelJson(out.text);
    if (!parsed.ok) { rec.stages.push({ attempt, stage: "parse", code: parsed.code, detail: parsed.detail }); if (attempt === MAX_REPAIRS) return fail("parse", parsed.code, [{ stage: "parse", code: parsed.code }]); errors = [{ stage: "parse", code: parsed.code, path: parsed.detail }]; rec.repaired = true; continue; }
    { const n = leakCount(sealed, parsed.value); if (n > 0) return leakFail(attempt, n); }   /* القيم المحلَّلة مفككةً (ترميز \\u، حقول متجاورة، أسماء مفاتيح) */
    const ev = evaluateOutput(parsed.value, { schema, ctx, manifest, contact, availableFacts });
    if (ev.fail) { rec.stages.push({ attempt, stage: ev.fail.stage, code: ev.fail.code }); if (attempt === MAX_REPAIRS) return fail(ev.fail.stage, ev.fail.code, ev.fail.issues); errors = ev.fail.issues; rec.repaired = true; continue; }

    /* اسم النشاط ولغة الموقع من العميل لا من النموذج (حقيقة يملكها العميل) */
    { const nm = cleanText(rawInput?.business?.name, 80); if (nm) ev.bp.site.name = nm; ev.bp.site.lang = lang; }
    /* نجاح V1–V4/V6: حلّ الحقائق من بيانات العميل (الخادم) ثم المستند */
    const factVals = {}; for (const k of availableFacts) factVals[k] = String(rawInput.facts[k]);
    const rf = resolveBlueprintFacts(ev.bp, factVals, { lang });
    /* تصميم اختياري (8F): designSystem مغلق يختاره النظام/العميل لا النموذج؛ بلا design يبقى السلوك القديم كما هو */
    let bpFinal = rf.blueprint, ds = null, v8 = null;
    if (design) { try { ds = resolveDesign(design); bpFinal = composeBlueprintV3(rf.blueprint, { design: ds }); } catch (e) { rec.stages.push({ attempt, stage: "design", code: e?.code || "bad_design" }); return fail("design", e?.code || "bad_design", [{ stage: "design", code: e?.code || "bad_design" }]); }
      v8 = v8DesignSystem(bpFinal); if (v8.blocked) { rec.stages.push({ attempt, stage: "design", code: "design_system_invalid" }); return fail("design", "design_system_invalid", v8.issues); } }
    let document; try { document = blueprintToDocument(bpFinal, { rng: seededRng(seed), images: {}, design: ds }); } catch (e) { rec.stages.push({ attempt, stage: "document", code: e?.code || "bad_document" }); return fail("document", e?.code || "bad_document", [{ stage: "document", code: e?.code || "bad_document" }]); }
    const review = reviewReport({ blueprint: rf.blueprint, report: ev.vr, placeholders: rf.placeholders });
    rec.stages.push({ attempt, stage: "ok" });
    const sev = (s) => ev.issues.filter((x) => x.severity === s);
    const result = { ok: true, saved: false, needsReview: true, draft: { document, blueprint: bpFinal, provenance: provenanceMap(ev.bp), review, ...(ds ? { designSystem: bpFinal.designSystem, v8: v8.issues } : {}) }, corrections: ev.corrections, warnings: sev("warn"), info: sev("info"), blocksCorrected: sev("block-corrected"), placeholders: rf.placeholders, imageSlots: ev.vr.imageSlots, outputHash: sha256(stable(bpFinal)), ...base() };
    /* الحارس الأخير: النتيجة كاملة (المخطط + المستند + المصدر + المراجعة + التصحيحات + السجل) قبل أن تغادر الخط */
    { const n = leakCount(sealed, result); if (n > 0) return leakFail(attempt, n); }
    return result;
  }
  return fail("exhausted", "ai_failed", []);
}
export { SIMULATED_ID, leakCount };
