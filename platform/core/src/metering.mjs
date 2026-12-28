/* قياس الاستهلاك: أحداث تُلحَق (append-only) وتُجمَّع شهرياً. لا فوترة ولا رصيد هنا؛ فقط قياس وحدود وتصدير أحداث قابلة للربط لاحقاً بالاشتراكات الحالية. */
import { CoreError } from "./errors.mjs";

export const METRICS = Object.freeze({
  build_minutes: { kind: "counter", unit: "min" }, bandwidth_bytes: { kind: "counter", unit: "B" }, function_invocations: { kind: "counter", unit: "n" },
  function_errors: { kind: "counter", unit: "n" }, deployments: { kind: "counter", unit: "n" }, requests: { kind: "counter", unit: "n" },
  storage_bytes: { kind: "gauge", unit: "B" }, db_bytes: { kind: "gauge", unit: "B" }, media_bytes: { kind: "gauge", unit: "B" },
});
const MB = 1024 * 1024, GB = 1024 * MB;
export const RESOURCE_LIMITS = Object.freeze({
  free: { build_minutes: 100, storage_bytes: 500 * MB, bandwidth_bytes: 10 * GB, function_invocations: 100000, db_bytes: 500 * MB, deployments: 200, requests: 1e6, media_bytes: 1 * GB, function_errors: null },
  starter: { build_minutes: 400, storage_bytes: 2 * GB, bandwidth_bytes: 50 * GB, function_invocations: 500000, db_bytes: 2 * GB, deployments: 1000, requests: 5e6, media_bytes: 5 * GB, function_errors: null },
  pro: { build_minutes: 1500, storage_bytes: 10 * GB, bandwidth_bytes: 250 * GB, function_invocations: 2e6, db_bytes: 8 * GB, deployments: 5000, requests: 25e6, media_bytes: 25 * GB, function_errors: null },
  enterprise: null,
});
export const periodOf = (ms) => new Date(ms).toISOString().slice(0, 7);
const projOk = (p) => { if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(String(p))) throw new CoreError("bad_project", "معرّف مشروع غير صالح"); return p; };

export function createMetering({ state, now = () => Date.now(), limits = RESOURCE_LIMITS, warnAt = 0.8 }) {
  const ns = (p, per) => `usage:${projOk(p)}:${per}`;
  const api = {
    async record(project, metric, value, { at = now(), meta, id = null } = {}) {
      if (!METRICS[metric]) throw new CoreError("bad_metric", "مقياس غير معروف"); if (!Number.isFinite(value) || value < 0) throw new CoreError("bad_value", "قيمة قياس غير صالحة");
      // id = مفتاح عدم التكرار (مثل jobId:build): إعادة المحاولة لا تُحتسب مرتين. نكتب المعرّف أولاً ثم الحدث، فالانقطاع بينهما ينقص ولا يضاعف.
      if (id != null) { if (!/^[A-Za-z0-9_:.@/+=-]{1,200}$/.test(String(id))) throw new CoreError("bad_usage_id", "معرّف قياس غير صالح"); if (await state.get(`usageids:${projOk(project)}`, `${periodOf(at)}:${id}`)) return { recorded: false, duplicate: true }; await state.put(`usageids:${project}`, `${periodOf(at)}:${id}`, { at, metric }); }
      await state.append(ns(project, periodOf(at)), { metric, value, at, ...(meta ? { meta } : {}), ...(id != null ? { id: String(id) } : {}) });
      return { recorded: true };
    },
    /** الاستهلاك الشهري: العدّادات تُجمع، والمقاييس اللحظية تأخذ آخر قيمة. */
    async usage(project, period = periodOf(now())) {
      const out = Object.fromEntries(Object.keys(METRICS).map((k) => [k, 0]));
      for (const { value: e } of await state.list(ns(project, period))) { if (METRICS[e.metric].kind === "gauge") out[e.metric] = e.value; else out[e.metric] += e.value; }
      return out;
    },
    limitsFor(plan, overrides = {}) { const base = limits[plan]; if (base === undefined) throw new CoreError("bad_plan", "باقة غير معروفة"); return base === null ? Object.fromEntries(Object.keys(METRICS).map((k) => [k, null])) : { ...base, ...overrides }; },
    /** هل يُسمح بإضافة add إلى المقياس؟ level: ok | warn | blocked. لا حظر عند حد null (غير محدود). */
    async check(project, plan, metric, add = 0, overrides = {}) {
      const lim = api.limitsFor(plan, overrides)[metric], used = (await api.usage(project))[metric], total = used + add;
      if (lim == null) return { allowed: true, level: "ok", used, limit: null, remaining: null };
      const level = total > lim ? "blocked" : total >= lim * warnAt ? "warn" : "ok";
      return { allowed: level !== "blocked", level, used, limit: lim, remaining: Math.max(0, lim - total) };
    },
    async status(project, plan, overrides = {}) {
      const u = await api.usage(project), l = api.limitsFor(plan, overrides);
      return { project, period: periodOf(now()), plan, metrics: Object.fromEntries(Object.keys(METRICS).map((k) => [k, { used: u[k], limit: l[k], unit: METRICS[k].unit, pct: l[k] ? Math.round((u[k] / l[k]) * 100) : null }])) };
    },
    /** تصدير أحداث بصيغة محايدة لربطها لاحقاً بنظام الاشتراكات/الأرصدة الحالي (بلا أي فوترة هنا). */
    async exportBillingEvents(project, period = periodOf(now())) { const u = await api.usage(project, period); return Object.entries(u).filter(([, v]) => v > 0).map(([metric, quantity]) => ({ project, period, metric, quantity, unit: METRICS[metric].unit, kind: METRICS[metric].kind })); },
  };
  return api;
}
