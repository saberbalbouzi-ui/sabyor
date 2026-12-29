#!/usr/bin/env node
/* مراقب التشغيل الحيّ (قراءة فقط). يفحص: صحة الواجهات العامة، استهلاك Workers (GraphQL Analytics لسكربت sabyor-router خلال 24 ساعة)،
   قاعدة وتخزين SABYOR (Management API: SELECT فقط)، عمر آخر نسخة احتياطية، ثم يقيّم قواعد التنبيه ويُصدر تقرير JSON ورمز خروج 0/1/2.
   لا يكتب في أي مكان ولا يطبع أسراراً: الرموز تُحقن بالوكيل (Cloudflare/Supabase) أو تُقرأ من البيئة (CF_API_TOKEN/SUPABASE_ACCESS_TOKEN) ولا تظهر في المخرجات.
   الاستعمال: node monitor.mjs [--out report.json] [--site host]... [--notify] [--backup-dir DIR]     (--notify يرسل التنبيهات إلى OPS_WEBHOOK_URL إن عُيّن)
   متغيرات: OPS_CF_ACCOUNT (افتراضي حساب sabyor)، OPS_CF_SCRIPT (sabyor-router)، OPS_SUPABASE_REF (qsbhblhzhjbyufnzqhqo)، OPS_RULES_JSON (تجاوز العتبات). */
import { writeFileSync, readdirSync, statSync } from "node:fs";
import { evaluate, exitCode, dispatch, webhookChannel, consoleChannel, redact } from "../../src/ops/alerts.mjs";

const FORBIDDEN = new Set(["qvdaiundlkfbmjlummni"]);
const ACCOUNT = process.env.OPS_CF_ACCOUNT || "1dffae72b40ca6558da19b84eff8c864", SCRIPT = process.env.OPS_CF_SCRIPT || "sabyor-router", REF = process.env.OPS_SUPABASE_REF || "qsbhblhzhjbyufnzqhqo";
const DB_LIMIT_BYTES = 500 * 1024 * 1024;                 // Supabase Free: 500MB قاعدة
const argv = process.argv.slice(2), flag = (n) => argv.includes(n), opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; }, multi = (n) => argv.flatMap((a, i) => (a === n ? [argv[i + 1]] : []));
const timeout = (ms) => AbortSignal.timeout(ms);
const ck = { info: [] };

async function http(url, { method = "GET", headers = {}, body, ms = 20000 } = {}) {
  const t = Date.now();
  try { const r = await fetch(url, { method, headers, body, redirect: "manual", signal: timeout(ms) }); const txt = await r.text().catch(() => ""); return { status: r.status, ms: Date.now() - t, text: txt, headers: r.headers }; }
  catch (e) { return { status: 0, ms: Date.now() - t, error: String(e?.cause?.code || e?.name || "error"), text: "" }; }
}
async function health() {
  const probe = `ops-probe-${Date.now().toString(36)}.sabyor.com`, sites = multi("--site");
  const specs = [{ name: "sabyor.com (الجذر)", url: "https://sabyor.com/", ok: (s) => s === 200 }, { name: "api.alyssumhub.fyi/health", url: "https://api.alyssumhub.fyi/health", ok: (s) => s === 200 },
    { name: "الموزّع حيّ (مضيف مجهول ⇒ 404)", url: `https://${probe}/`, ok: (s) => s === 404 || s === 200 }, ...sites.map((h) => ({ name: `موقع مرجعي ${h}`, url: `https://${h}/`, ok: (s) => s === 200 }))];
  const out = []; for (const s of specs) { const r = await http(s.url, { ms: 15000 }); out.push({ name: s.name, ok: s.ok(r.status), status: r.status || undefined, ms: r.ms, error: r.error }); }
  return out;
}
async function workers() {
  const to = new Date(), from = new Date(to.getTime() - 24 * 3600 * 1000);
  const query = "query($acc:String!,$from:Time!,$to:Time!,$name:String!){viewer{accounts(filter:{accountTag:$acc}){workersInvocationsAdaptive(limit:100,filter:{scriptName:$name,datetime_geq:$from,datetime_leq:$to}){sum{requests errors subrequests} dimensions{status}}}}}";
  const h = { "content-type": "application/json", ...(process.env.CF_API_TOKEN ? { authorization: "Bearer " + process.env.CF_API_TOKEN } : {}) };
  const r = await http("https://api.cloudflare.com/client/v4/graphql", { method: "POST", headers: h, body: JSON.stringify({ query, variables: { acc: ACCOUNT, from: from.toISOString(), to: to.toISOString(), name: SCRIPT } }) });
  let j = null; try { j = JSON.parse(r.text); } catch (_) { /* */ }
  const rows = j?.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive;
  if (!Array.isArray(rows)) { ck.info.push("Workers analytics غير متاح: " + (j?.errors?.[0]?.message || "HTTP " + r.status).slice(0, 120)); return null; }
  const sum = (k) => rows.reduce((a, x) => a + (x.sum?.[k] || 0), 0), byStatus = {}; for (const x of rows) byStatus[x.dimensions?.status || "?"] = (byStatus[x.dimensions?.status || "?"] || 0) + (x.sum?.requests || 0);
  return { script: SCRIPT, requests24h: sum("requests"), errors24h: sum("errors"), subrequests24h: sum("subrequests"), byStatus, limit: 100000 };
}
async function sql(query) {
  if (FORBIDDEN.has(REF)) throw new Error("ref ممنوع");
  const h = { "content-type": "application/json", ...(process.env.SUPABASE_ACCESS_TOKEN ? { authorization: "Bearer " + process.env.SUPABASE_ACCESS_TOKEN } : {}) };
  const r = await http(`https://api.supabase.com/v1/projects/${REF}/database/query`, { method: "POST", headers: h, body: JSON.stringify({ query }) }); if (r.status !== 201 && r.status !== 200) throw new Error("HTTP " + r.status);
  return JSON.parse(r.text);
}
async function supabase() {
  const out = {};
  try {
    const [row] = await sql("select pg_database_size(current_database())::bigint db, (select coalesce(sum((metadata->>'size')::bigint),0) from storage.objects where bucket_id='sites')::bigint st, (select count(*) from storage.objects where bucket_id='sites')::int n, (select quota_bytes::bigint from platform_core.edge_config) q, (select quota_reserve::float from platform_core.edge_config) r, (select count(*) from public.saas_sites)::int sites, (select count(*) from platform_core.edge_live)::int live");
    out.db = { bytes: Number(row.db), limitBytes: DB_LIMIT_BYTES }; out.storage = { bytes: Number(row.st), objects: row.n, quotaBytes: Math.floor(Number(row.q) * (1 - Number(row.r))) }; out.counts = { sites: row.sites, liveSites: row.live };
  } catch (e) { ck.info.push("Supabase SQL غير متاح: " + String(e.message).slice(0, 100)); }
  const h = process.env.SUPABASE_ACCESS_TOKEN ? { authorization: "Bearer " + process.env.SUPABASE_ACCESS_TOKEN } : {};
  const b = await http(`https://api.supabase.com/v1/projects/${REF}/database/backups`, { headers: h }); let bj = null; try { bj = JSON.parse(b.text); } catch (_) { /* */ }
  out.managedBackups = bj ? { count: (bj.backups || []).length, pitr: !!bj.pitr_enabled } : null;
  return out;
}
function localBackupAge() {
  const dir = opt("--backup-dir") || process.env.OPS_BACKUP_DIR; if (!dir) return null;
  try { const f = readdirSync(dir).filter((x) => /\.(sbk|zip)(\.enc)?$/.test(x)).map((x) => ({ x, t: statSync(dir + "/" + x).mtimeMs })).sort((a, b) => b.t - a.t)[0]; return f ? { file: f.x, ageHours: (Date.now() - f.t) / 3600000 } : { file: null, ageHours: Infinity }; } catch (_) { return null; }
}

const t0 = Date.now(), [healthRes, wk, sb] = await Promise.all([health(), workers(), supabase()]); const bk = localBackupAge();
const snapshot = { health: healthRes, ...(wk ? { workers: wk } : {}), ...(sb.db ? { db: sb.db } : {}), ...(sb.storage ? { storage: sb.storage } : {}), ...(bk && Number.isFinite(bk.ageHours) ? { backup: { ageHours: bk.ageHours } } : {}) };
let rules = {}; try { rules = JSON.parse(process.env.OPS_RULES_JSON || "{}"); } catch (_) { /* */ }
const alerts = evaluate(snapshot, rules); if (bk && !Number.isFinite(bk.ageHours)) alerts.push({ rule: "backup_age_hours", level: "critical", message: "لا توجد أي نسخة احتياطية في المجلد", channel: "page" });
if (sb.managedBackups && sb.managedBackups.count === 0 && !sb.managedBackups.pitr) ck.info.push("لا نسخ احتياطية مُدارة من Supabase (الخطة الحالية): الاعتماد على أداة النسخ في platform/tools/ops/backup.mjs");
const report = { at: new Date().toISOString(), tookMs: Date.now() - t0, status: ["ok", "warning", "critical"][exitCode(alerts)], alerts, snapshot, counts: sb.counts || null, managedBackups: sb.managedBackups || null, localBackup: bk, info: ck.info };
const clean = redact(report); const text = JSON.stringify(clean, null, 2);
if (opt("--out")) writeFileSync(opt("--out"), text + "\n"); else console.log(text);
if (flag("--notify") && alerts.length) { const ch = [consoleChannel({ write: (s) => process.stderr.write(s + "\n") })]; if (process.env.OPS_WEBHOOK_URL) ch.push(webhookChannel({ url: process.env.OPS_WEBHOOK_URL })); else ck.info.push("OPS_WEBHOOK_URL غير مضبوط: لا قناة خارجية"); const r = await dispatch(alerts, ch); process.stderr.write("dispatch: " + JSON.stringify(r) + "\n"); }
process.exit(exitCode(alerts));
