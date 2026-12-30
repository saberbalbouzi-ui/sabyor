// site-ai — وكيل نصّ للذكاء الاصطناعي لمحرك إنشاء المواقع (SABYOR). مستخدم موثَّق فقط، سقوف صلبة، لا يُرجع المفتاح أبداً.
// الأسرار (Edge Functions ← Secrets): GEMINI_API_KEY (إلزامي)، AI_TEXT_MODELS (اختياري، قائمة مفصولة بفواصل).
// العقد: POST {system?, prompt, json?:boolean, maxOutputTokens?} بترويسة Authorization: Bearer <JWT المستخدم> → {ok, text, model, usage:{in,out}} أو {ok:false, error:{code,message}}.
const URL_ = Deno.env.get("SUPABASE_URL") ?? "", GKEY = String(Deno.env.get("GEMINI_API_KEY") ?? "").trim();
const MODELS = String(Deno.env.get("AI_TEXT_MODELS") ?? "gemini-2.5-flash,gemini-flash-latest").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 3);
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const err = (status: number, code: string, message: string, detail = "") => out(status, { ok: false, error: { code, message, ...(detail ? { detail } : {}) } });
const LIM = { prompt: 12000, system: 4000, maxTokens: 8000, perHour: 30 };
const hits = new Map<string, number[]>();
const rate = (uid: string) => { const t = Date.now(), a = (hits.get(uid) || []).filter((x) => t - x < 3600_000); if (a.length >= LIM.perHour) return false; a.push(t); hits.set(uid, a); return true; };
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return err(405, "method_not_allowed", "POST فقط");
  if (!GKEY) return err(503, "ai_not_configured", "الخدمة غير مهيّأة");
  const auth = req.headers.get("authorization") ?? ""; if (!/^Bearer [A-Za-z0-9._-]{20,}$/.test(auth)) return err(401, "unauthorized", "تسجيل الدخول مطلوب");
  let uid = ""; try { const r = await fetch(`${URL_}/auth/v1/user`, { headers: { Authorization: auth, apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "" }, signal: AbortSignal.timeout(8000) }); if (!r.ok) return err(401, "unauthorized", "جلسة غير صالحة"); const u = await r.json(); uid = String(u?.id ?? ""); } catch { return err(503, "auth_unavailable", "تعذّر التحقق"); }
  if (!/^[0-9a-f-]{36}$/.test(uid)) return err(401, "unauthorized", "جلسة غير صالحة");
  if (!rate(uid)) return err(429, "rate_limited", "تجاوزت الحد الساعي لطلبات الذكاء");
  let b: any; try { b = await req.json(); } catch { return err(400, "bad_json", "JSON غير صالح"); }
  const prompt = String(b?.prompt ?? ""), system = String(b?.system ?? ""); if (!prompt.trim() || prompt.length > LIM.prompt || system.length > LIM.system) return err(400, "bad_request", "مدخل غير صالح");
  const maxOutputTokens = Math.min(LIM.maxTokens, Math.max(64, Number(b?.maxOutputTokens) || 2000));
  const body: Record<string, unknown> = { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens, temperature: 0.7, ...(b?.json ? { responseMimeType: "application/json" } : {}) } };
  if (system.trim()) body.systemInstruction = { parts: [{ text: system }] };
  let last = "ai_failed", lastDetail = "";
  for (const m of MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY }, body: JSON.stringify(body), signal: AbortSignal.timeout(50000) });
      if (!r.ok) { last = "upstream_" + r.status; try { const t = (await r.text()).replace(/AIza[0-9A-Za-z_-]{20,}/g, "***").slice(0, 300); console.error("site-ai upstream", m, r.status, t); lastDetail = t; } catch { /* لا شيء */ } if (r.status === 429 || r.status === 404 || r.status >= 500) continue; return err(502, last, "تعذّر التوليد", lastDetail); }
      const d = await r.json(); const text = (d?.candidates?.[0]?.content?.parts ?? []).map((p: any) => String(p?.text ?? "")).join("");
      if (!text) { last = "empty"; continue; }
      return out(200, { ok: true, text, model: m, usage: { in: Number(d?.usageMetadata?.promptTokenCount) || 0, out: Number(d?.usageMetadata?.candidatesTokenCount) || 0 } });
    } catch { last = "upstream_timeout"; }
  }
  return err(502, last, "تعذّر التوليد", lastDetail);
});
