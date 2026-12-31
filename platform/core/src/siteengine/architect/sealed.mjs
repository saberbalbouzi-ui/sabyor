/* حدّ السرّية (المرحلة 3): نصّ البرومبت (system/prompt/schema) يعيش في ذاكرة الخادم فقط، ولا يخرج في أي استجابة أو واجهة.
   - sealSpec: يغلّف المواصفة بمقبض لا يحمل النص ظاهراً: JSON/توصيف/نسخ/عدّ الخصائص لا تُظهر شيئاً؛ النص لا يُسلَّم إلا لدالة خادمية عبر useSealed (مزوّد التوليد).
   - toClientBrief: القائمة البيضاء الوحيدة لما يُعرض للعميل من الوصف.
   - assertNoLeak/leakCount: حارس أخير على أي حمولة صادرة أو ملف يصل المتصفح: يفشل إن ظهر سطر تعليمات من البرومبت حرفياً.
   لا يعتمد على الإخفاء البصري: لا شيء من النص يُرسَل للمتصفح أصلاً، والحارس يتحقق من ذلك. */
import { CoreError } from "./errors.mjs";
import { confirmGeneration } from "./brief.mjs";

const STORE = new WeakMap(), MIN_LINE = 24, INSPECT = Symbol.for("nodejs.util.inspect.custom");
const norm = (s) => String(s).replace(/\s+/g, " ").trim().toLowerCase();

/** أسطر التعليمات السرّية: كل سطر لغة طبيعية في system، وفي prompt خارج كتلة بيانات العميل. أسطر JSON (بيانات مشتقة من العميل) والوسوم لا تُحسب. */
function secretLines(spec) {
  const out = new Set(), body = String(spec.prompt).replace(/<customer_data>[\s\S]*?<\/customer_data>/g, "");
  for (const t of [spec.system, body]) for (const raw of String(t).split("\n")) {
    const s = raw.trim();
    if (s.length < MIN_LINE || /^=+$/.test(s) || /^[{[<]/.test(s) || /^<\/?[a-z_]+>$/i.test(s)) continue;
    out.add(norm(s));
  }
  return [...out];
}

export function sealSpec(spec) {
  if (!spec || typeof spec.system !== "string" || typeof spec.prompt !== "string" || !spec.schema || !spec.meta) throw new CoreError("bad_spec", "مواصفة غير صالحة للتغليف");
  const meta = Object.freeze(JSON.parse(JSON.stringify(spec.meta))), handle = Object.create(null);
  Object.defineProperty(handle, "sealed", { value: true, enumerable: true });
  Object.defineProperty(handle, "meta", { value: meta, enumerable: true });
  for (const [k, v] of Object.entries({ toJSON: () => ({ sealed: true, specHash: meta.specHash }), toString: () => "[sealed prompt]", [INSPECT]: () => "[sealed prompt]" })) Object.defineProperty(handle, k, { value: v, enumerable: false });
  STORE.set(handle, Object.freeze({ system: spec.system, prompt: spec.prompt, schema: JSON.stringify(spec.schema), lines: secretLines(spec) }));
  return Object.freeze(handle);
}
export const isSealed = (h) => STORE.has(h);

/** المنفذ الوحيد للنص: دالة خادمية (مزوّد التوليد). تُعطى نسخاً نصية؛ لا يُعاد المقبض نفسه ولا يُسجَّل شيء. */
export function useSealed(handle, fn) {
  const e = STORE.get(handle);
  if (!e) throw new CoreError("not_sealed", "ليست مواصفة مغلّفة");
  if (typeof fn !== "function") throw new CoreError("bad_spec", "دالة الاستهلاك مطلوبة");
  return fn({ system: e.system, prompt: e.prompt, schema: JSON.parse(e.schema), meta: handle.meta });
}

/** عدد أسطر التعليمات السرّية الظاهرة حرفياً في نص (أو حمولة). تُطابق النص الخام والنسخة المهرَّبة داخل JSON، بلا حساسية لحالة الأحرف ولا المسافات. */
export function leakCount(handle, payload) {
  const e = STORE.get(handle);
  if (!e) throw new CoreError("not_sealed", "ليست مواصفة مغلّفة");
  const raw = typeof payload === "string" ? payload : JSON.stringify(payload ?? null) ?? "";
  const hay = [norm(raw), norm(raw.replace(/\\n/g, " ").replace(/\\"/g, '"').replace(/\\\\/g, "\\"))];
  let n = 0; for (const l of e.lines) if (hay.some((h) => h.includes(l))) n++;
  return n;
}
/** يرمي إن ظهر أي سطر سرّي. الرسالة لا تكرّر النص المسرَّب. */
export function assertNoLeak(handle, payload, where = "payload") {
  const n = leakCount(handle, payload);
  if (n > 0) throw new CoreError("prompt_leak", `تسرّب ${n} سطر/أسطر من تعليمات البرومبت إلى ${where}`);
  return true;
}

/** القائمة البيضاء لما يراه العميل من الوصف (لا مواصفة ولا نص موجّه ولا بصمات الطبقات). */
export function toClientBrief(brief) {
  const st = brief.strategy || {};
  return {
    text: brief.text, language: brief.language, dir: brief.dir, briefHash: brief.briefHash, disclosure: brief.disclosure,
    missing: (brief.missing || []).map((m) => ({ id: m.id, label: m.label })), warnings: [...(brief.warnings || [])],
    siteType: st.siteTypeLabel ?? null, pages: (st.pages || []).map((p) => ({ id: p.id, title: p.title, origin: p.origin, suggested: p.suggested })), rationale: (st.rationale || []).map((r) => r.text),
  };
}

/** تأكيد التوليد على الخادم: يرجع مقبضاً مغلّفاً + وصفاً آمناً للعرض. لا يوجد مسار يعيد نص المواصفة. */
export function confirmGenerationSealed(state, args, opts) {
  const { spec, brief } = confirmGeneration(state, args, opts);
  return { sealed: sealSpec(spec), brief: toClientBrief(brief) };
}
