#!/usr/bin/env node
/* لقطة حيّة للقراءة فقط (قبل/بعد النشر): node platform/sabyor-router/deploy/live-snapshot.mjs [--out لقطة.json]
   يحتاج CLOUDFLARE_API_TOKEN وCF_ACCOUNT_ID في بيئة المشغّل (أو وكيل يحقنهما). لا يطبع قيم الأسرار ولا يغيّر شيئاً (GET فقط).
   يلتقط: نسخ الـWorker، أسماء الربط (لا القيم)، المسارات، وفحوص HTTP علنية ثابتة (الحالة + بصمة المحتوى). قارن لقطتين بـ --diff a.json b.json. */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const A = process.env.CF_ACCOUNT_ID || "1dffae72b40ca6558da19b84eff8c864", CF = "https://api.cloudflare.com/client/v4", T = process.env.CLOUDFLARE_API_TOKEN;
const hdr = T ? { authorization: "Bearer " + T } : {};
const j = async (p) => { const r = await fetch(CF + p, { headers: hdr }); return r.json(); };
const PROBES = ["https://sabyor.com/", "https://sabyor.com/ar/", "https://www.sabyor.com/", "https://api.alyssumhub.fyi/health", "https://nobody-eg3-probe.sabyor.com/"];
// Cloudflare Email Protection يعشّي عناوين البريد بمفتاح عشوائي لكل طلب (يغيّر الجسم مع بقاء الطول) ولا علاقة له بالموزّع؛ نُسقطه قبل البصمة
const norm = (b) => b.replace(/\/cdn-cgi\/l\/email-protection#[0-9a-f]+/g, "/cdn-cgi/l/email-protection#X").replace(/data-cfemail="[0-9a-f]+"/g, 'data-cfemail="X"').replace(/\d{10,}/g, "");
const sha = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);
async function snap() {
  const o = { at: new Date().toISOString() };
  const [st, vs, rt] = await Promise.all([j(`/accounts/${A}/workers/scripts/sabyor-router/settings`), j(`/accounts/${A}/workers/scripts/sabyor-router/versions?per_page=3`), j(`/zones?name=sabyor.com`)]);
  o.settings = { compatibility_date: st.result?.compatibility_date, bindings: (st.result?.bindings || []).map((b) => `${b.name}:${b.type}`).sort() };   // أسماء وأنواع فقط
  o.versions = (vs.result?.items || []).map((v) => ({ id: v.id, created_on: v.metadata?.created_on }));
  const z = rt.result?.[0]?.id; if (z) { const r = await j(`/zones/${z}/workers/routes`); o.routes = (r.result || []).map((x) => `${x.pattern} -> ${x.script || "(none)"}`).sort(); }
  o.probes = {}; for (const u of PROBES) { try { const r = await fetch(u + (u.includes("?") ? "&" : "?") + "eg3=" + Date.now(), { redirect: "manual" }); const b = await r.text(); o.probes[u] = { status: r.status, len: b.length, sha: sha(norm(b)) }; } catch (e) { o.probes[u] = { error: String(e.message || e).slice(0, 60) }; } }
  return o;
}
const a = process.argv.slice(2);
if (a[0] === "--diff") { const x = JSON.parse(readFileSync(a[1], "utf8")), y = JSON.parse(readFileSync(a[2], "utf8")); const strip = (o) => JSON.stringify({ ...o, at: 0, versions: undefined }, null, 1); console.log(strip(x) === strip(y) ? "IDENTICAL (ما عدا نسخ الـWorker والزمن)" : "DIFFERENT"); console.log("versions:", JSON.stringify(x.versions?.[0]), "→", JSON.stringify(y.versions?.[0])); process.exit(strip(x) === strip(y) ? 0 : 1); }
const s = await snap(); const out = a.indexOf("--out") >= 0 ? a[a.indexOf("--out") + 1] : null; if (out) writeFileSync(out, JSON.stringify(s, null, 2)); console.log(JSON.stringify(s, null, 2));
