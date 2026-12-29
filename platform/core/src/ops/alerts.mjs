/* تنبيهات: قواعد عتبات قابلة للضبط تُقيَّم على «لقطة» موحّدة وتنتج تنبيهات؛ وقنوات إرسال لا تنهار عند الفشل ولا تُسرّب أسراراً.
   اللقطة (snapshot) — كل الحقول اختيارية؛ القاعدة تتخطى ما لا بيانات له:
   { api:{requests,errors5xx,latencyP95Ms}, jobs:{consecutiveFailures}, workers:{requests24h,limit}, storage:{bytes,quotaBytes}, ai:{costUsd,budgetUsd}, health:[{name,ok,status,ms,error?}], db:{bytes,limitBytes}, backup:{ageHours} } */
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const pct = (a, b) => (num(a) != null && num(b) ? (a / b) * 100 : null);

export const DEFAULT_RULES = Object.freeze({
  api_5xx_rate: { warn: 2, crit: 5, minRequests: 20, unit: "%" },              // نسبة 5xx من الطلبات
  api_latency_p95: { warn: 2000, crit: 5000, unit: "ms" },
  deploy_consecutive_failures: { warn: 3, crit: 5 },
  workers_daily_usage: { warn: 70, crit: 90, unit: "%" },                      // من حدّ 100k/يوم للخطة المجانية
  storage_usage: { warn: 70, crit: 90, unit: "%" },                            // من حصة الحاوية الفعلية
  db_usage: { warn: 70, crit: 90, unit: "%" },
  ai_cost: { warn: 80, crit: 100, unit: "%" },                                 // من ميزانية الذكاء
  health_down: { crit: 1 },                                                    // أي فحص صحة فاشل
  backup_age_hours: { warn: 30, crit: 72, unit: "h" },
});
const level = (v, r) => (r.crit != null && v >= r.crit ? "critical" : r.warn != null && v >= r.warn ? "warning" : null);

/** يقيّم القواعد على لقطة ⇒ مصفوفة تنبيهات مرتبة (الحرجة أولاً). rules تُدمج فوق الافتراضية (rules.x=false يعطّل القاعدة). */
export function evaluate(snapshot = {}, rules = {}) {
  const R = Object.fromEntries(Object.entries(DEFAULT_RULES).map(([k, v]) => [k, rules[k] === false ? null : { ...v, ...(rules[k] || {}) }])); const out = [];
  const push = (rule, lv, message, value, threshold) => { if (lv) out.push({ rule, level: lv, message, value, threshold, channel: lv === "critical" ? "page" : "notify" }); };
  const s = snapshot;
  if (R.api_5xx_rate && num(s.api?.requests) >= R.api_5xx_rate.minRequests && num(s.api?.errors5xx) != null) { const v = pct(s.api.errors5xx, s.api.requests); push("api_5xx_rate", level(v, R.api_5xx_rate), `نسبة أخطاء 5xx ${v.toFixed(1)}% من ${s.api.requests} طلب`, +v.toFixed(2), R.api_5xx_rate); }
  if (R.api_latency_p95 && num(s.api?.latencyP95Ms) != null) push("api_latency_p95", level(s.api.latencyP95Ms, R.api_latency_p95), `زمن الاستجابة p95 = ${s.api.latencyP95Ms}ms`, s.api.latencyP95Ms, R.api_latency_p95);
  if (R.deploy_consecutive_failures && num(s.jobs?.consecutiveFailures) != null) push("deploy_consecutive_failures", level(s.jobs.consecutiveFailures, R.deploy_consecutive_failures), `${s.jobs.consecutiveFailures} مهمة نشر فاشلة متتالية`, s.jobs.consecutiveFailures, R.deploy_consecutive_failures);
  if (R.workers_daily_usage) { const v = pct(s.workers?.requests24h, s.workers?.limit ?? 100000); if (v != null) push("workers_daily_usage", level(v, R.workers_daily_usage), `استهلاك Workers ${s.workers.requests24h} من ${s.workers.limit ?? 100000} طلب/يوم (${v.toFixed(1)}%)`, +v.toFixed(2), R.workers_daily_usage); }
  if (R.storage_usage) { const v = pct(s.storage?.bytes, s.storage?.quotaBytes); if (v != null) push("storage_usage", level(v, R.storage_usage), `حجم التخزين ${(s.storage.bytes / 1048576).toFixed(1)}MB من ${(s.storage.quotaBytes / 1048576).toFixed(0)}MB (${v.toFixed(1)}%)`, +v.toFixed(2), R.storage_usage); }
  if (R.db_usage) { const v = pct(s.db?.bytes, s.db?.limitBytes); if (v != null) push("db_usage", level(v, R.db_usage), `حجم القاعدة ${(s.db.bytes / 1048576).toFixed(1)}MB (${v.toFixed(1)}% من الحد)`, +v.toFixed(2), R.db_usage); }
  if (R.ai_cost) { const v = pct(s.ai?.costUsd, s.ai?.budgetUsd); if (v != null) push("ai_cost", level(v, R.ai_cost), `تكلفة الذكاء ${s.ai.costUsd} من ميزانية ${s.ai.budgetUsd} USD (${v.toFixed(0)}%)`, +v.toFixed(2), R.ai_cost); }
  if (R.health_down) for (const h of s.health || []) if (h && h.ok === false) push("health_down", "critical", `فحص الصحة فشل: ${h.name} (${h.status ?? h.error ?? "?"})`, 1, R.health_down);
  if (R.backup_age_hours && num(s.backup?.ageHours) != null) push("backup_age_hours", level(s.backup.ageHours, R.backup_age_hours), `آخر نسخة احتياطية منذ ${s.backup.ageHours.toFixed(0)} ساعة`, s.backup.ageHours, R.backup_age_hours);
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "critical" ? -1 : 1));
}
/** رمز الخروج للمراقب: 0 سليم، 1 تحذير، 2 حرج. */
export const exitCode = (alerts) => (alerts.some((a) => a.level === "critical") ? 2 : alerts.length ? 1 : 0);

// ---------- التهريب (لا أسرار في أي قناة) ----------
const SENSITIVE_KEY = /(token|secret|password|passwd|authorization|api[-_]?key|apikey|cookie|jwt|bearer|credential|service[-_]?role)/i;
const SENSITIVE_VAL = [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, /sb_(?:secret|publishable)_[A-Za-z0-9_-]{8,}/g, /\b(?:sk|pk|rk)_[A-Za-z0-9_-]{16,}/g, /Bearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, /AIza[0-9A-Za-z_-]{20,}/g, /\b[0-9a-f]{40,}\b/gi];
export function redact(v, depth = 0) {
  if (depth > 8) return "[…]";
  if (typeof v === "string") { let s = v; for (const re of SENSITIVE_VAL) s = s.replace(re, "[REDACTED]"); return s.length > 4000 ? s.slice(0, 4000) + "…" : s; }
  if (Array.isArray(v)) return v.slice(0, 200).map((x) => redact(x, depth + 1));
  if (v && typeof v === "object") { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = SENSITIVE_KEY.test(k) ? "[REDACTED]" : redact(x, depth + 1); return o; }
  return v;
}

// ---------- القنوات ----------
/** webhook عام: POST JSON إلى url (من متغير بيئة يمرّره المستدعي). fetcher محقون. لا يرمي: يعيد {ok,error}. */
export function webhookChannel({ url, fetcher = globalThis.fetch, timeoutMs = 8000, name = "webhook" } = {}) {
  return { name, async send(payload) {
    if (!url || !/^https:\/\//i.test(String(url))) return { ok: false, channel: name, error: "url غير صالح أو غير https" };
    try { const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeoutMs); const r = await fetcher(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(redact(payload)), signal: ac.signal }); clearTimeout(t); return { ok: r.ok, channel: name, status: r.status }; }
    catch (e) { return { ok: false, channel: name, error: String(e?.message || e).slice(0, 200).replace(/https?:\/\/\S+/g, "[url]") }; }
  } };
}
export function consoleChannel({ write = (s) => process.stdout.write(s + "\n"), name = "stdout" } = {}) { return { name, async send(payload) { try { write(JSON.stringify(redact(payload))); return { ok: true, channel: name }; } catch (e) { return { ok: false, channel: name, error: String(e?.message || e).slice(0, 200) }; } } }; }
export function fileChannel({ path, append, name = "file" } = {}) { return { name, async send(payload) { try { await append(path, JSON.stringify(redact(payload)) + "\n"); return { ok: true, channel: name }; } catch (e) { return { ok: false, channel: name, error: String(e?.message || e).slice(0, 200) }; } } }; }

/** يرسل التنبيهات إلى القنوات: الحرجة إلى كل القنوات، والتحذيرات إلى غير القنوات المعلَّمة criticalOnly. فشل قناة لا يوقف غيرها ولا يرمي. */
export async function dispatch(alerts, channels, { source = "sabyor-ops", at = new Date().toISOString() } = {}) {
  if (!alerts.length) return [];
  const payload = { source, at, summary: `${alerts.filter((a) => a.level === "critical").length} حرج / ${alerts.filter((a) => a.level === "warning").length} تحذير`, alerts };
  const res = await Promise.allSettled(channels.map(async (c) => { try { return await c.send(payload); } catch (e) { return { ok: false, channel: c.name || "?", error: String(e?.message || e).slice(0, 200) }; } }));
  return res.map((r) => (r.status === "fulfilled" ? r.value : { ok: false, error: String(r.reason?.message || r.reason).slice(0, 200) }));
}
