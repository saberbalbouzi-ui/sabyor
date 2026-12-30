/* مزوّد شهادات حقيقي عبر Cloudflare for SaaS (Custom Hostnames). الواجهة نفسها لمزوّد المنصة: issue(host)→{ref}، status(host,ref)→{state,notAfter,reason?}،
   renew(host,ref)→{ref,notAfter}، revoke(host). لا يحتفظ بأي حالة: كل شيء يُستعلَم من Cloudflare بالاسم (لذا إعادة المحاولة آمنة وغير مكرِّرة).
   لا يطبع الرمز ولا يعيده ولا يضعه في أي رسالة خطأ. */
import { CoreError } from "../errors.mjs";

const API = "https://api.cloudflare.com/client/v4";
const FAIL_SSL = new Set(["validation_timed_out", "timed_out_validation", "expired", "deleted", "pending_deletion", "backup_issued_failed"]);
const FAIL_HOST = new Set(["blocked", "moved", "deleted", "pending_deletion"]);

export function cloudflareSslProvider({ token, zoneId, fetchImpl = fetch, timeoutMs = 15000, minTls = "1.2" }) {
  if (!token || !zoneId || !/^[a-f0-9]{32}$/.test(zoneId)) throw new CoreError("bad_config", "إعداد Cloudflare غير مكتمل");
  async function call(method, path, body) {
    let r; try { r = await fetchImpl(API + path, { method, headers: { Authorization: "Bearer " + token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) }); }
    catch { throw new CoreError("ssl_provider_unreachable", "تعذّر الوصول إلى مزوّد الشهادات"); }
    let j = null; try { j = await r.json(); } catch { /* */ }
    if (!j || j.success !== true) { const e = j?.errors?.[0]; throw Object.assign(new CoreError("ssl_provider_error", "رفض مزوّد الشهادات الطلب"), { cfCode: e?.code || null, httpStatus: r.status }); }
    return j;
  }
  const byName = async (host) => (await call("GET", `/zones/${zoneId}/custom_hostnames?hostname=${encodeURIComponent(host)}&per_page=1`)).result?.[0] || null;
  const notAfter = (h) => { const c = h?.ssl?.certificates?.[0]?.expires_on || h?.ssl?.expires_on; const t = c ? Date.parse(c) : NaN; return Number.isFinite(t) ? t : null; };
  const classify = (h) => {
    const hs = h?.status, ss = h?.ssl?.status;
    if (hs === "active" && ss === "active") return { state: "active", notAfter: notAfter(h) };
    if (FAIL_HOST.has(hs)) return { state: "failed", reason: "host_" + hs };
    if (FAIL_SSL.has(ss)) return { state: "failed", reason: "ssl_" + ss };
    return { state: "pending", detail: { host: hs || null, ssl: ss || null } };
  };
  return {
    kind: "cloudflare-for-saas",
    async issue(host) {
      const ex = await byName(host); if (ex) return { ref: "cf:" + ex.id };                       // موجود (إعادة محاولة): لا نكرّر
      try {
        const r = await call("POST", `/zones/${zoneId}/custom_hostnames`, { hostname: host, ssl: { method: "http", type: "dv", settings: { min_tls_version: minTls, http2: "on" } } });
        return { ref: "cf:" + r.result.id };
      } catch (e) { if (e.cfCode === 1406 || e.cfCode === 1414) throw new CoreError("ssl_issue_failed", "النطاق مستعمل لدى مزوّد الشهادات في حساب آخر"); throw e; }
    },
    async status(host, ref) {
      const id = String(ref || "").startsWith("cf:") ? ref.slice(3) : null; if (!id) return { state: "failed", reason: "unknown_ref" };
      try { return classify((await call("GET", `/zones/${zoneId}/custom_hostnames/${id}`)).result); }
      catch (e) { if (e.cfCode === 1551 || e.httpStatus === 404) return { state: "failed", reason: "not_found" }; throw e; }
    },
    async renew(host, ref) { const s = await this.status(host, ref); if (s.state !== "active") throw new CoreError("ssl_renew_failed", "الشهادة غير جاهزة للتجديد"); return { ref, notAfter: s.notAfter }; },   // Cloudflare تجدّد تلقائياً
    async revoke(host) { const ex = await byName(host); if (ex) await call("DELETE", `/zones/${zoneId}/custom_hostnames/${ex.id}`); },
    /** فحص قراءة فقط: هل الرمز يعمل على هذه المنطقة؟ لا يعيد أي بيانات سوى قيمة منطقية. */
    async probe() { try { await call("GET", `/zones/${zoneId}/custom_hostnames?per_page=1`); return { reachable: true }; } catch (e) { return { reachable: false, reason: e.code === "ssl_provider_unreachable" ? "unreachable" : e.httpStatus === 403 || e.httpStatus === 401 ? "unauthorized" : "error" }; } },
  };
}
