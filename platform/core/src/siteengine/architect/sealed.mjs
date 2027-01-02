/* حدّ السرّية (المرحلة 3): نصّ البرومبت (system/prompt/schema) يعيش في ذاكرة الخادم فقط، ولا يخرج في أي استجابة أو واجهة.
   - sealSpec: يغلّف المواصفة بمقبض لا يحمل النص ظاهراً: JSON/توصيف/نسخ/عدّ الخصائص لا تُظهر شيئاً؛ النص لا يُسلَّم إلا لدالة خادمية عبر useSealed (مزوّد التوليد).
   - toClientBrief: القائمة البيضاء الوحيدة لما يُعرض للعميل من الوصف.
   - assertNoLeak/leakCount: حارس أخير على أي حمولة صادرة أو ملف يصل المتصفح: يفشل إن ظهر سطر تعليمات من البرومبت حرفياً.
   لا يعتمد على الإخفاء البصري: لا شيء من النص يُرسَل للمتصفح أصلاً، والحارس يتحقق من ذلك. */
import { CoreError } from "./errors.mjs";
import { confirmGeneration } from "./brief.mjs";
import { resolveDesign } from "./design.mjs";
import { DIRECTION_LABELS, KIND_LABELS } from "./vocab.mjs";

/** MIN_LINE: أقصر سطر يُعدّ سرّياً. SHINGLE: أقصر مقطع متتابع (بالكلمات) من سطر طويل يكفي للإدانة ⇒ يكشف التسريب الجزئي دون رفض جملة عادية قصيرة. */
const STORE = new WeakMap(), MIN_LINE = 24, SHINGLE = 10, MAX_DEPTH = 64, INSPECT = Symbol.for("nodejs.util.inspect.custom");
const norm = (s) => String(s).replace(/\s+/g, " ").trim().toLowerCase();

/** أسطر التعليمات السرّية: كل سطر لغة طبيعية في system، وفي prompt خارج كتلة بيانات العميل. أسطر JSON (بيانات مشتقة من العميل) والوسوم لا تُحسب. */
function secretLines(spec) {
  const out = new Set(), body = String(spec.prompt).replace(/<customer_data>[\s\S]*?<\/customer_data>/g, "");
  for (const t of [spec.system, body]) for (const raw of String(t).split("\n")) {
    const s = raw.trim();
    if (s.length < MIN_LINE || /^=+$/.test(s) || /^[{[<]/.test(s) || /^<\/?[a-z_]+>$/i.test(s)) continue;
    out.add(norm(s));
  }
  /* نصوص مخطط المخرجات (الأوصاف والتعليمات) جزء من المواصفة السرّية أيضاً */
  (function walk(v, d = 0) { if (d > MAX_DEPTH) return; if (typeof v === "string") { const s = v.trim(); if (s.length >= MIN_LINE) out.add(norm(s)); } else if (Array.isArray(v)) v.forEach((x) => walk(x, d + 1)); else if (v && typeof v === "object") Object.values(v).forEach((x) => walk(x, d + 1)); })(spec.schema);
  return [...out];
}
/** فهرس نوافذ SHINGLE كلمة من كل سطر طويل ⇒ رقم السطر. */
function shingleIndex(lines) {
  const m = new Map();
  lines.forEach((l, i) => { const w = l.split(" "); if (w.length >= SHINGLE) for (let k = 0; k + SHINGLE <= w.length; k++) { const sh = w.slice(k, k + SHINGLE).join(" "); if (!m.has(sh)) m.set(sh, i); } });
  return m;
}

export function sealSpec(spec) {
  if (!spec || typeof spec.system !== "string" || typeof spec.prompt !== "string" || !spec.schema || !spec.meta) throw new CoreError("bad_spec", "مواصفة غير صالحة للتغليف");
  const meta = Object.freeze(JSON.parse(JSON.stringify(spec.meta))), handle = Object.create(null);
  Object.defineProperty(handle, "sealed", { value: true, enumerable: true });
  Object.defineProperty(handle, "meta", { value: meta, enumerable: true });
  for (const [k, v] of Object.entries({ toJSON: () => ({ sealed: true, specHash: meta.specHash }), toString: () => "[sealed prompt]", [INSPECT]: () => "[sealed prompt]" })) Object.defineProperty(handle, k, { value: v, enumerable: false });
  STORE.set(handle, Object.freeze({ system: spec.system, prompt: spec.prompt, schema: JSON.stringify(spec.schema), ...(() => { const lines = secretLines(spec); return { lines, shingles: shingleIndex(lines) }; })() }));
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

/** كل النصوص (مفاتيح وقيم) في حمولة متداخلة، بعمق محدود. */
function flatStrings(v, out = [], d = 0) {
  if (d > MAX_DEPTH) return out;
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => flatStrings(x, out, d + 1));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { out.push(k); flatStrings(x, out, d + 1); }
  return out;
}
const unescapeJson = (t) => t.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\n/g, " ").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
/** عدد أسطر التعليمات السرّية التي ظهرت في نص أو حمولة متداخلة: سطراً كاملاً، أو أي SHINGLE كلمات متتالية منه (تسريب جزئي).
    يُطابق: النص الخام، النسخة المهرَّبة داخل JSON (\n \" \\ \uXXXX)، ونصوص الحمولة مفككةً (مفاتيح + قيم) ومضمومةً بمسافة (سطر مقسوم على حقلين متجاورين).
    بلا حساسية لحالة الأحرف ولا المسافات. لا يعيد نصاً ولا يكتب في أي سجل. */
export function leakCount(handle, payload) {
  const e = STORE.get(handle);
  if (!e) throw new CoreError("not_sealed", "ليست مواصفة مغلّفة");
  const raw = typeof payload === "string" ? payload : JSON.stringify(payload ?? null) ?? "";
  const hay = [norm(raw), norm(unescapeJson(raw))];
  if (payload && typeof payload === "object") hay.push(norm(flatStrings(payload).join(" ")));
  const hit = new Set();
  e.lines.forEach((l, i) => { if (hay.some((h) => h.includes(l))) hit.add(i); });
  if (e.shingles.size) for (const h of hay) { const w = h.split(" "); for (let k = 0; k + SHINGLE <= w.length; k++) { const i = e.shingles.get(w.slice(k, k + SHINGLE).join(" ")); if (i !== undefined) hit.add(i); } }
  return hit.size;
}
/** يرمي إن ظهر أي سطر سرّي. الرسالة لا تكرّر النص المسرَّب. */
export function assertNoLeak(handle, payload, where = "payload") {
  const n = leakCount(handle, payload);
  if (n > 0) throw new CoreError("prompt_leak", `تسرّب ${n} سطر/أسطر من تعليمات البرومبت إلى ${where}`);
  return true;
}

/** القائمة البيضاء لما يراه العميل من الوصف (لا مواصفة ولا نص موجّه ولا بصمات الطبقات). */
/** الاتجاه البصري المتوقع للعرض: اسم + وصف + لوحة ألوان (بيانات عرض فقط؛ لا رموز CSS ولا نص مواصفة). */
function designView(design, lang) {
  if (!design) return null;
  const r = resolveDesign(design), L = DIRECTION_LABELS[r.direction], p = r.palette;
  return { direction: r.direction, label: L?.label?.[lang] || r.direction, blurb: L?.blurb?.[lang] || "", palette: { primary: p.primary, accent: p.accent, dark: p.dark, bg: p.bg, text: p.text }, shape: r.tokens.radius, density: r.tokens.density };
}
export function toClientBrief(brief) {
  const st = brief.strategy || {}, lang = brief.language || "ar";
  return {
    text: brief.text, language: brief.language, dir: brief.dir, briefHash: brief.briefHash, disclosure: brief.disclosure,
    missing: (brief.missing || []).map((m) => ({ id: m.id, label: m.label })), warnings: [...(brief.warnings || [])],
    siteType: st.siteTypeLabel ?? null, pages: (st.pages || []).map((p) => ({ id: p.id, title: p.title, origin: p.origin, suggested: p.suggested, sections: (p.sections || []).map((k) => ({ id: k, label: KIND_LABELS[k]?.[lang] || k })) })), rationale: (st.rationale || []).map((r) => r.text),
    design: designView(brief.design, lang),
  };
}

/** تأكيد التوليد على الخادم: يرجع مقبضاً مغلّفاً + وصفاً آمناً للعرض. لا يوجد مسار يعيد نص المواصفة. */
export function confirmGenerationSealed(state, args, opts) {
  const { spec, brief } = confirmGeneration(state, args, opts);
  return { sealed: sealSpec(spec), brief: toClientBrief(brief) };
}
