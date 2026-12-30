/* مزوّد الذكاء الحقيقي: يستدعي دالة Edge `site-ai` في مشروع SABYOR بجلسة المستخدم نفسها (JWT)، لا مفتاح ذكاء عند Core أصلاً.
   سقوف صلبة من جهة Core (استدعاءات/رموز لكل نسخة مزوّد) فوق سقوف الدالة (مدخل 12000 حرف، 3000 رمز خرج، 30 طلباً/ساعة/مستخدم).
   مخرجات النموذج غير موثوقة: تمرّ من validateBlueprint في المحرّك كما مع كل مزوّد. fetch محقون للاختبار. */
import { CoreError } from "../errors.mjs";
import { sitePrompt, sectionPrompt } from "./llm.mjs";

export function supabaseAiProvider({ url, fn = "site-ai", getToken, fetch: f = globalThis.fetch, maxCalls = 10, maxTokens = 40000, timeoutMs = 60000 }) {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(String(url || "")) || typeof getToken !== "function" || typeof f !== "function") throw new CoreError("ai_not_configured", "مزوّد الذكاء غير مهيّأ");
  const stats = { calls: 0, tokensIn: 0, tokensOut: 0, models: {} };
  const call = async (prompt) => {
    if (stats.calls >= maxCalls) throw new CoreError("ai_budget_exceeded", "بلغت سقف استدعاءات الذكاء المسموح");
    if (stats.tokensOut >= maxTokens) throw new CoreError("ai_budget_exceeded", "بلغت سقف رموز الذكاء المسموح");
    const token = await getToken(); if (!token) throw new CoreError("ai_not_configured", "لا جلسة مستخدم للذكاء");
    stats.calls++;
    let r; try { r = await f(`${url}/functions/v1/${fn}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ prompt, json: true, maxOutputTokens: 6000 }), signal: AbortSignal.timeout(timeoutMs) }); }
    catch { throw new CoreError("ai_failed", "تعذّر الاتصال بخدمة الذكاء"); }
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) throw new CoreError(r.status === 429 ? "rate_limited" : "ai_failed", String(j?.error?.message || "تعذّر الذكاء الاصطناعي").slice(0, 160), { status: r.status });
    stats.tokensIn += j.usage?.in || 0; stats.tokensOut += j.usage?.out || 0; stats.models[j.model] = (stats.models[j.model] || 0) + 1;
    try { return JSON.parse(String(j.text).replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "")); } catch { throw new CoreError("ai_bad_output", "مخرجات الذكاء ليست JSON صالحاً"); }
  };
  return { id: "supabase-site-ai", stats, generateSite: (o) => call(sitePrompt(o)), generateSection: (o) => call(sectionPrompt(o)) };
}
