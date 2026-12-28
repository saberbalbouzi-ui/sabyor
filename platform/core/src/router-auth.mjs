/* توقيع طلب الموزّع → بوّابة Platform Core (عقد core v1). HMAC-SHA256 على: النسخة، الطريقة، المشروع، المضيف، المسار+الاستعلام الخام، الطابع الزمني (ثوانٍ).
   المشروع يُشتقّ من tenancy_route عند الموزّع لا من العميل؛ التوقيع يربطه بالمضيف والمسار فلا يصلح لمشروع آخر أو مسار آخر. بلا حالة (لا nonce): الطلبات قراءة فقط (GET/HEAD) ونافذة التكرار ≤ skew. */
import { createHmac, timingSafeEqual } from "node:crypto";

export const ROUTER_HEADERS = Object.freeze(["x-sabyor-project", "x-sabyor-host", "x-sabyor-ts", "x-sabyor-sig"]);
const PROJECT_RE = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;
export const routerMessage = ({ method, project, host, path, ts }) => `v1\n${String(method).toUpperCase()}\n${project}\n${host}\n${path}\n${ts}`;
export const signRouterRequest = ({ secret, method, project, host, path, ts }) => createHmac("sha256", secret).update(routerMessage({ method, project, host, path, ts })).digest("base64url");

/** headers: كائن Node (أسماء صغيرة). يعيد {ok, project, host} أو {ok:false, reason}. لا يكشف السبب للعميل (يُسجَّل داخلياً فقط). */
export function verifyRouterRequest({ secrets, headers, method, path, now = Date.now(), skewSec = 60 }) {
  const list = (Array.isArray(secrets) ? secrets : [secrets]).filter((s) => typeof s === "string" && s.length >= 16);
  if (!list.length) return { ok: false, reason: "no_secret" };
  const project = String(headers["x-sabyor-project"] || ""), host = String(headers["x-sabyor-host"] || "").toLowerCase(), ts = String(headers["x-sabyor-ts"] || ""), sig = String(headers["x-sabyor-sig"] || "");
  if (!PROJECT_RE.test(project)) return { ok: false, reason: "bad_project" };
  if (!host || host.length > 253 || !/^[a-z0-9.-]+$/.test(host)) return { ok: false, reason: "bad_host" };
  if (!/^\d{9,12}$/.test(ts) || Math.abs(Math.floor(now / 1000) - Number(ts)) > skewSec) return { ok: false, reason: "stale" };
  if (!sig || sig.length > 100) return { ok: false, reason: "no_sig" };
  const got = Buffer.from(sig);
  for (const secret of list) { const want = Buffer.from(signRouterRequest({ secret, method, project, host, path, ts })); if (want.length === got.length && timingSafeEqual(want, got)) return { ok: true, project, host }; }
  return { ok: false, reason: "bad_sig" };
}
