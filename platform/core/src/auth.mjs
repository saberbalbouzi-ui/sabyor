/* مصادقة API العميل: نعيد استعمال حسابات SABYOR (Supabase Auth) — لا نظام حسابات ثانٍ. نتحقق من JWT (HS256 بسرّ المشروع، أو ES256/RS256 من JWKS)،
   ثم نقرأ باقة/حالة المالك من saas_customers (محوّل يُحقن). لا يُقبل alg=none ولا خوارزمية غير مصرّح بها لمفتاحها. */
import { createHmac, createPublicKey, createVerify, timingSafeEqual } from "node:crypto";
import { CoreError } from "./errors.mjs";

const b64 = (s) => Buffer.from(s, "base64url");
export function jwtVerifier({ hs256Secret = null, jwks = null, issuer = null, audience = "authenticated", now = () => Date.now(), skewSec = 30 } = {}) {
  const keys = new Map(); for (const k of jwks?.keys || []) if (k.kid) keys.set(k.kid, createPublicKey({ key: k, format: "jwk" }));
  return {
    verify(token) {
      const p = String(token || "").split("."); if (p.length !== 3 || p.some((x) => !/^[A-Za-z0-9_-]+$/.test(x))) return null;
      let h, c; try { h = JSON.parse(b64(p[0]).toString()); c = JSON.parse(b64(p[1]).toString()); } catch { return null; }
      const data = Buffer.from(p[0] + "." + p[1]), sig = b64(p[2]);
      if (h.alg === "HS256" && hs256Secret) { const mac = createHmac("sha256", hs256Secret).update(data).digest(); if (mac.length !== sig.length || !timingSafeEqual(mac, sig)) return null; }
      else if ((h.alg === "ES256" || h.alg === "RS256") && h.kid && keys.has(h.kid)) { const v = createVerify("SHA256").update(data); if (!v.verify(h.alg === "ES256" ? { key: keys.get(h.kid), dsaEncoding: "ieee-p1363" } : keys.get(h.kid), sig)) return null; }
      else return null;
      const t = Math.floor(now() / 1000);
      if (typeof c.exp !== "number" || c.exp + skewSec < t) return null; if (typeof c.nbf === "number" && c.nbf - skewSec > t) return null;
      if (issuer && c.iss !== issuer) return null; if (audience && ![].concat(c.aud ?? []).includes(audience)) return null;
      if (typeof c.sub !== "string" || !/^[0-9a-fA-F-]{8,64}$/.test(c.sub)) return null;
      return { sub: c.sub, email: c.email || null, role: c.role || null };
    },
  };
}
/** محوّل الحسابات: يقرأ saas_customers عبر REST بمفتاح الخدمة (يُحقن). مُختبَر أمام خادم محاكٍ فقط. */
export function supabaseAccounts({ url, serviceKey, fetchFn = globalThis.fetch }) {
  return { async get(sub) {
    const r = await fetchFn(`${url.replace(/\/$/, "")}/rest/v1/saas_customers?owner_uid=eq.${encodeURIComponent(sub)}&select=id,plan,status&limit=1`, { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } });
    if (!r.ok) throw new CoreError("accounts_error", "تعذّر قراءة الحساب", { status: r.status });
    const row = (await r.json())[0]; return row ? { id: row.id, plan: row.plan || "free", status: row.status } : null;
  } };
}
export const memoryAccounts = (map = {}) => ({ async get(sub) { return map[sub] ?? null; } });
