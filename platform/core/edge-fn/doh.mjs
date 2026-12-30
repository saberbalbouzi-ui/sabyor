/* محلّل DNS عبر DNS-over-HTTPS (Edge بلا node:dns ثابت). يُحقن في createDomains؛ فشل الشبكة يُرمى (يلتقطه المنادي ويُعلِن lookupFailed)، وNXDOMAIN يعني «لا سجل» (قائمة فارغة). */
const DOH = ["https://cloudflare-dns.com/dns-query", "https://dns.google/resolve"];
async function query(name, type, fetchImpl) {
  let last = new Error("doh_unavailable");
  for (const base of DOH) {
    try {
      const r = await fetchImpl(`${base}?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(4000) });
      if (!r.ok) throw new Error("doh_http_" + r.status);
      const j = await r.json();
      if (j.Status === 3) return [];                     // NXDOMAIN: لا سجل
      if (j.Status !== 0) throw new Error("doh_status_" + j.Status);
      return Array.isArray(j.Answer) ? j.Answer : [];
    } catch (e) { last = e; }
  }
  throw last;
}
const unquote = (d) => { const parts = [...String(d).matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, "$1")); return parts.length ? parts.join("") : String(d); };
/** يعيد محلّلاً بواجهة Node dns/promises التي يتوقعها Core، مع علم failed إن تعذّر الوصول إلى كل مزوّدي DoH في أي استعلام. */
export function createDohResolver({ fetchImpl = fetch } = {}) {
  const r = { failed: false,
    async resolveTxt(name) { try { return (await query(name, "TXT", fetchImpl)).filter((a) => a.type === 16).map((a) => [unquote(a.data)]); } catch (e) { r.failed = true; throw e; } },
    async resolveCname(name) { try { return (await query(name, "CNAME", fetchImpl)).filter((a) => a.type === 5).map((a) => String(a.data)); } catch (e) { r.failed = true; throw e; } } };
  return r;
}
