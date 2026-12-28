// SABYOR Media Engine — الدالة الطرفية (Supabase Edge Function). التوصيل فقط؛ كل المنطق في core.js (مُختبَر على قاعدة حقيقية محلية).
// لا تُنشر ولا تُفعَّل دون إذن صريح مستقل (راجع docs/architecture/sabyor-gateway/MEDIA-ENGINE.md). الأسرار (Secrets، بلا قيم في المستودع):
//   MEDIA_SERVICE_KEY  (مفتاح الخدمات الداخلية: المُنسِّق/النشر/العامل)   GEMINI_API_KEY (توليد الصور؛ اختياري)   MEDIA_IMAGE_MODEL (اختياري)
// SUPABASE_URL وSUPABASE_ANON_KEY وSUPABASE_SERVICE_ROLE_KEY تأتي من المنصة. الحاوية الخاصة: sabyor-media (تُنشأ بـ media-engine.sql).
import { makeEngine, geminiClient, MAX_BYTES } from "./core.js";
const URL_ = Deno.env.get("SUPABASE_URL")!, ANON = Deno.env.get("SUPABASE_ANON_KEY")!, SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SERVICE_KEY = Deno.env.get("MEDIA_SERVICE_KEY") ?? "", GKEY = [Deno.env.get("GEMINI_API_KEY"), Deno.env.get("GEMINI_KEY")].map((x) => String(x ?? "").trim()).find(Boolean) ?? "";
const BUCKET = "sabyor-media", FN = "/media-engine";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-file-name, x-site-id, x-media-service-key, x-tenant-id, x-actor", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS" };

const transient = (status: number) => status === 429 || status >= 500;
const storage = {
  async put(path: string, bytes: Uint8Array, mime: string) {
    let r: Response;
    try { r = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${path}`, { method: "POST", headers: { Authorization: "Bearer " + SRV, apikey: SRV, "Content-Type": mime, "x-upsert": "true" }, body: bytes, signal: AbortSignal.timeout(30000) }); }
    catch { const e: any = new Error("storage_unreachable"); e.transient = true; throw e; }
    if (!r.ok) { const e: any = new Error("storage_" + r.status); e.transient = transient(r.status); throw e; }
  },
  async get(path: string) {
    const r = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${path}`, { headers: { Authorization: "Bearer " + SRV, apikey: SRV }, signal: AbortSignal.timeout(30000) });
    if (r.status === 404 || r.status === 400) return null; if (!r.ok) throw new Error("storage_" + r.status);
    return { bytes: new Uint8Array(await r.arrayBuffer()) };
  },
  async remove(paths: string[]) {
    const r = await fetch(`${URL_}/storage/v1/object/${BUCKET}`, { method: "DELETE", headers: { Authorization: "Bearer " + SRV, apikey: SRV, "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: paths }), signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error("storage_" + r.status);
  },
};
const rpc = async (name: string, args: unknown) => {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: SRV, Authorization: "Bearer " + SRV, "Content-Type": "application/json" }, body: JSON.stringify(args), signal: AbortSignal.timeout(15000) });
  const t = await r.text(); if (!r.ok) throw new Error("rpc_" + name + "_" + r.status);
  return t ? JSON.parse(t) : null;
};
const engine = makeEngine({
  rpc, storage, serviceKey: SERVICE_KEY,
  processor: null,      // المعالجة الخلفية: platform/tools/media_process.py --worker (Pillow). Edge Functions لا تُرمِّز WebP أصلياً على الخطة المجانية، فالأصل صالح فوراً (status=stored) وتُضاف النسخ لاحقاً.
  gemini: GKEY ? geminiClient({ fetchFn: fetch, key: GKEY, model: Deno.env.get("MEDIA_IMAGE_MODEL") || "gemini-2.5-flash-image" }) : null,
  verifyUser: async (token: string) => {
    const r = await fetch(URL_ + "/auth/v1/user", { headers: { apikey: ANON, Authorization: "Bearer " + token }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) return null; const u = await r.json().catch(() => null);
    return u && u.id ? { id: String(u.id), email_confirmed_at: u.email_confirmed_at ?? null } : null;   // الهوية من استجابة الجلسة فقط
  },
  log: (e: unknown) => console.error(JSON.stringify(e)),        // منظّم: بلا رموز ولا مفاتيح ولا بريد
});
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (!SERVICE_KEY) return new Response(JSON.stringify({ ok: false, error: { code: "not_configured" } }), { status: 503, headers: { ...CORS, "Content-Type": "application/json" } });
  const u = new URL(req.url); let path = u.pathname; const i = path.indexOf(FN); if (i >= 0) path = path.slice(i + FN.length) || "/";
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES + 2_000_000) return new Response(JSON.stringify({ ok: false, error: { code: "too_large" } }), { status: 413, headers: { ...CORS, "Content-Type": "application/json" } });
  const body = ["GET", "HEAD", "DELETE"].includes(req.method) ? new Uint8Array(0) : new Uint8Array(await req.arrayBuffer());
  const headers: Record<string, string> = {}; req.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  const r = await engine.handle({ method: req.method, path, query: Object.fromEntries(u.searchParams), headers, body });
  if (r.bytes) return new Response(r.bytes, { status: r.status, headers: { ...CORS, ...(r.headers ?? {}) } });
  return new Response(JSON.stringify(r.json), { status: r.status, headers: { ...CORS, "Content-Type": "application/json", ...(r.headers ?? {}) } });
});
