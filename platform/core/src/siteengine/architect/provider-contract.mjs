/* عقد نتيجة المزوّد: يصنّف الاستجابة (اكتمال/اقتطاع/حجب/فراغ) ويحلّل JSON بتنظيف حتمي محدود. لا شبكة ولا يعرف أي مزوّد بعينه.
   سياسة D11: الناتج غير المكتمل يُرفض ولا يُحفَظ؛ محاولة إصلاح واحدة فقط (يقررها المنسّق لاحقاً)؛ الحجب لا يُعاد لأن المدخل نفسه سيُحجَب. */
import { isObj } from "./util.mjs";

export const BLOCKED_FINISH = Object.freeze(["SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "IMAGE_SAFETY"]);
export function classifyProviderOutcome(r) {
  r = isObj(r) ? r : {};
  const fin = String(r.finishReason ?? "").toUpperCase(), block = String(r.blockReason ?? "");
  if (block || BLOCKED_FINISH.includes(fin)) return { ok: false, code: "ai_blocked", repairable: false, detail: block || fin };
  if (fin === "MAX_TOKENS") return { ok: false, code: "ai_truncated", repairable: true, detail: fin };
  if (!String(r.text ?? "").trim()) return { ok: false, code: "ai_empty", repairable: true, detail: fin || "no_text" };
  return { ok: true, text: String(r.text), model: r.model || null, usage: r.usage || null };
}
export function parseModelJson(text) {
  const cleaned = []; let t = String(text ?? "");
  if (t.charCodeAt(0) === 0xfeff) { t = t.slice(1); cleaned.push("bom"); }
  t = t.trim();
  const f = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(t); if (f) { t = f[1].trim(); cleaned.push("fence"); }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b < a) return { ok: false, code: "ai_bad_output", repairable: true, detail: "no_object" };
  if (a > 0 || b < t.length - 1) { t = t.slice(a, b + 1); cleaned.push("outside_text"); }
  try { const v = JSON.parse(t); if (!isObj(v)) return { ok: false, code: "ai_bad_output", repairable: true, detail: "not_object" }; return { ok: true, value: v, cleaned }; }
  catch (e) { return { ok: false, code: "ai_bad_output", repairable: true, detail: "json_syntax" }; }
}
