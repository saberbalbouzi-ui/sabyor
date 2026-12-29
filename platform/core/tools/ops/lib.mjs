/* مشتركات أدوات النسخ/الاستعادة الحيّة: الاتصال بمشروع SABYOR (Management API للـSQL، Storage/REST بمفتاح الخدمة المقروء في الذاكرة فقط). لا طباعة لأي مفتاح. */
import { supabaseStorage } from "../../src/storage.mjs";
const FORBIDDEN = new Set(["qvdaiundlkfbmjlummni"]);
export const REF = process.env.OPS_SUPABASE_REF || "qsbhblhzhjbyufnzqhqo";
export const argv = process.argv.slice(2);
export const opt = (n, d = null) => { const i = argv.findIndex((a) => a === n || a.startsWith(n + "=")); if (i < 0) return d; return argv[i].includes("=") ? argv[i].slice(n.length + 1) : argv[i + 1] ?? d; };
export const flag = (n) => argv.includes(n);
export function assertRef() { if (FORBIDDEN.has(REF)) { console.error("رفض: مشروع ALYSSUM."); process.exit(2); } if (!/^[a-z]{20}$/.test(REF)) { console.error("ref غير صالح"); process.exit(2); } }
const mgmt = (path, o = {}) => fetch("https://api.supabase.com/v1/projects/" + REF + path, { ...o, headers: { "content-type": "application/json", ...(process.env.SUPABASE_ACCESS_TOKEN ? { authorization: "Bearer " + process.env.SUPABASE_ACCESS_TOKEN } : {}), ...(o.headers || {}) } });
export async function sql(query) { const r = await mgmt("/database/query", { method: "POST", body: JSON.stringify({ query }) }); const t = await r.text(); if (!r.ok) throw new Error(`SQL فشل (HTTP ${r.status}): ${t.slice(0, 200).replace(/\$[a-z0-9]+\$[\s\S]*/i, "…")}`); return JSON.parse(t); }
export async function liveBackend() {
  assertRef(); const r = await mgmt("/api-keys?reveal=true"); const keys = await r.json(); const secret = (Array.isArray(keys) ? keys : []).find((k) => k.type === "secret" || k.name === "service_role")?.api_key; if (!secret) throw new Error("تعذّر الحصول على مفتاح الخدمة");
  const url = `https://${REF}.supabase.co`, H = { apikey: secret, authorization: "Bearer " + secret, "content-type": "application/json" };
  return {
    url, sql,
    async rpc(name, args) { const x = await fetch(`${url}/rest/v1/rpc/${name}`, { method: "POST", headers: H, body: JSON.stringify(args) }); const t = await x.text(); if (!x.ok) throw new Error(`rpc ${name}: HTTP ${x.status} ${t.slice(0, 160)}`); try { return JSON.parse(t); } catch { return t; } },
    storage: supabaseStorage({ url, key: secret, bucket: "sites" }),
    rest: (p, o = {}) => fetch(`${url}/rest/v1/${p}`, { ...o, headers: { ...H, ...(o.headers || {}) } }),
  };
}
export const bucketsToBackup = ["sites"];
