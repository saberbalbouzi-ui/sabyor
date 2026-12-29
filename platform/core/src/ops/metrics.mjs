/* مقاييس التشغيل (نقية، بلا تبعيات): عدّادات + مقاييس لحظية + مدرّجات. تصدير JSON وPrometheus.
   لا تُخزَّن أي بيانات حساسة: التسميات (labels) من مفردات محدودة (مسار مُطبَّع، حالة، رمز خطأ)، لا معرّفات عملاء ولا رموز.
   الاستعمال في core.mjs/server.mjs (يوصله المالك): const metrics = createMetrics(); api = withMetrics(api, metrics); jobs = instrumentJobs(jobs, metrics). */
export const LATENCY_BUCKETS_MS = Object.freeze([25, 50, 100, 250, 500, 1000, 2000, 5000, 10000]);
const LABEL_RE = /[^a-zA-Z0-9_:.+\-/]/g;
const clean = (v) => String(v ?? "").slice(0, 80).replace(LABEL_RE, "_");
const keyOf = (name, labels) => name + "{" + Object.keys(labels).sort().map((k) => `${k}="${clean(labels[k])}"`).join(",") + "}";

/** يطبّع مسار API إلى قالب بلا معرّفات (يمنع انفجار التسميات ويمنع تسرّب معرّفات العملاء). */
export function routeLabel(method, path) {
  const segs = String(path || "").split("?")[0].split("/").filter(Boolean).slice(0, 8);
  const out = segs.map((s, i) => (i === 2 && segs[0] === "v1" && segs[1] === "projects" ? ":project" : /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(s) || /^[0-9a-f]{12,}$/i.test(s) || /^v[0-9a-z]{4,12}-[0-9a-f]{8}$/.test(s) || /^\d+$/.test(s) ? ":id" : s));
  if (segs[0] === "v1" && segs[1] === "projects" && segs.length > 4) out.length = 5;      // لا نسجّل ذيل المسارات العميقة (مفاتيح، مسارات ملفات)
  return String(method || "GET").toUpperCase() + " /" + out.join("/");
}

export function createMetrics({ now = () => Date.now(), buckets = LATENCY_BUCKETS_MS } = {}) {
  const counters = new Map(), gauges = new Map(), hist = new Map(), meta = new Map(); const started = now();
  const reg = (name, type, help) => { if (!meta.has(name)) meta.set(name, { type, help: help || name }); };
  const m = {
    startedAt: started,
    inc(name, labels = {}, v = 1, help) { reg(name, "counter", help); const k = keyOf(name, labels); const c = counters.get(k) || { name, labels, v: 0 }; c.v += v; counters.set(k, c); return c.v; },
    set(name, labels = {}, v = 0, help) { reg(name, "gauge", help); gauges.set(keyOf(name, labels), { name, labels, v: Number(v) || 0 }); },
    observe(name, labels = {}, v = 0, help) {
      reg(name, "histogram", help); const k = keyOf(name, labels); let h = hist.get(k); if (!h) { h = { name, labels, count: 0, sum: 0, b: buckets.map(() => 0) }; hist.set(k, h); }
      h.count++; h.sum += v; for (let i = 0; i < buckets.length; i++) if (v <= buckets[i]) h.b[i]++;
    },
    // --- مساعدات مسمّاة (المفردات الثابتة للمنصة) ---
    apiRequest(method, path, status, ms) { const route = routeLabel(method, path), cls = Math.floor(status / 100) + "xx"; m.inc("sabyor_api_requests_total", { route, status: String(status), class: cls }, 1, "طلبات API حسب المسار والحالة"); if (status >= 500) m.inc("sabyor_api_5xx_total", { route }, 1, "أخطاء 5xx"); if (status === 429) m.inc("sabyor_rate_limited_total", { route }, 1, "طلبات رُفضت بحدّ المعدّل"); m.observe("sabyor_api_latency_ms", { route }, ms, "زمن استجابة API (ms)"); },
    deployJob(status) { m.inc("sabyor_deploy_jobs_total", { status }, 1, "مهام النشر حسب النتيجة"); const f = m.get("sabyor_deploy_consecutive_failures"); m.set("sabyor_deploy_consecutive_failures", {}, status === "failed" ? f + 1 : status === "succeeded" ? 0 : f, "فشل نشر متتالٍ"); },
    compileError(code) { m.inc("sabyor_compile_errors_total", { code }, 1, "أخطاء المصرِّف/الاستيراد"); },
    aiCall({ ok = true, tokensIn = 0, tokensOut = 0, costUsd = 0, provider = "unknown" } = {}) { m.inc("sabyor_ai_calls_total", { provider, ok: ok ? "1" : "0" }, 1, "استدعاءات الذكاء"); m.inc("sabyor_ai_tokens_total", { provider, dir: "in" }, tokensIn, "رموز الذكاء"); m.inc("sabyor_ai_tokens_total", { provider, dir: "out" }, tokensOut); m.inc("sabyor_ai_cost_usd_total", { provider }, costUsd, "تكلفة الذكاء التقديرية (USD)"); },
    storageBytes(project, bytes) { m.set("sabyor_storage_bytes", { project }, bytes, "حجم التخزين لكل مشروع"); },
    get(name, labels = {}) { const k = keyOf(name, labels); return (gauges.get(k) || counters.get(k) || { v: 0 }).v; },
    sum(name, filter = () => true) { let s = 0; for (const c of counters.values()) if (c.name === name && filter(c.labels)) s += c.v; for (const g of gauges.values()) if (g.name === name && filter(g.labels)) s += g.v; return s; },
    /** p95 تقريبي من المدرّج (حدّ أعلى الدلو). */
    quantile(name, q = 0.95) { let count = 0; const acc = buckets.map(() => 0); for (const h of hist.values()) if (h.name === name) { count += h.count; h.b.forEach((x, i) => { acc[i] += x; }); } if (!count) return 0; const want = Math.ceil(count * q); for (let i = 0; i < buckets.length; i++) if (acc[i] >= want) return buckets[i]; return Infinity; },
    json() {
      return { startedAt: started, uptimeSec: Math.round((now() - started) / 1000), meta: Object.fromEntries(meta), counters: [...counters.values()], gauges: [...gauges.values()], histograms: [...hist.values()].map((h) => ({ name: h.name, labels: h.labels, count: h.count, sum: h.sum, buckets: buckets.map((le, i) => ({ le, count: h.b[i] })) })) };
    },
    /** لقطة مُلخَّصة لمُقيِّم التنبيهات (نافذة = منذ البدء؛ المراقب الخارجي يأخذ فروقاً بين لقطتين). */
    snapshot() {
      const reqs = m.sum("sabyor_api_requests_total"), e5 = m.sum("sabyor_api_5xx_total");
      return { api: { requests: reqs, errors5xx: e5, rate429: m.sum("sabyor_rate_limited_total"), latencyP95Ms: m.quantile("sabyor_api_latency_ms") }, jobs: { consecutiveFailures: m.get("sabyor_deploy_consecutive_failures"), failed: m.sum("sabyor_deploy_jobs_total", (l) => l.status === "failed"), succeeded: m.sum("sabyor_deploy_jobs_total", (l) => l.status === "succeeded") }, ai: { calls: m.sum("sabyor_ai_calls_total"), costUsd: m.sum("sabyor_ai_cost_usd_total") }, storage: { bytes: m.sum("sabyor_storage_bytes") }, compileErrors: m.sum("sabyor_compile_errors_total") };
    },
    prometheus() {
      const L = (labels, extra = {}) => { const all = { ...labels, ...extra }, ks = Object.keys(all).sort(); return ks.length ? "{" + ks.map((k) => `${k}="${clean(all[k])}"`).join(",") + "}" : ""; };
      const lines = [], emitted = new Set(); const head = (name) => { if (emitted.has(name)) return; emitted.add(name); const mm = meta.get(name); lines.push(`# HELP ${name} ${String(mm.help).replace(/\n/g, " ")}`, `# TYPE ${name} ${mm.type}`); };
      const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      for (const c of [...counters.values()].sort(byName)) { head(c.name); lines.push(`${c.name}${L(c.labels)} ${c.v}`); }
      for (const g of [...gauges.values()].sort(byName)) { head(g.name); lines.push(`${g.name}${L(g.labels)} ${g.v}`); }
      for (const h of [...hist.values()].sort(byName)) { head(h.name); h.b.forEach((n, i) => lines.push(`${h.name}_bucket${L(h.labels, { le: buckets[i] })} ${n}`)); lines.push(`${h.name}_bucket${L(h.labels, { le: "+Inf" })} ${h.count}`, `${h.name}_sum${L(h.labels)} ${h.sum}`, `${h.name}_count${L(h.labels)} ${h.count}`); }
      return lines.join("\n") + "\n";
    },
  };
  return m;
}

/** يلفّ api.handle ليسجّل كل طلب (الحالة/المسار المُطبَّع/الزمن). الاستثناءات تُسجَّل 500 وتُعاد رميها. */
export function withMetrics(api, metrics, { clock = () => Date.now() } = {}) {
  const inner = api.handle.bind(api);
  return { ...api, async handle(req) { const t = clock(); try { const r = await inner(req); metrics.apiRequest(req.method, req.path, r?.status ?? 0, clock() - t); return r; } catch (e) { metrics.apiRequest(req.method, req.path, 500, clock() - t); throw e; } } };
}
/** يلفّ jobs.execute لتسجيل نتيجة النشر (succeeded/failed/…). */
export function instrumentJobs(jobs, metrics) {
  if (typeof jobs.execute !== "function") return jobs;
  const exec = jobs.execute.bind(jobs);
  return Object.assign(Object.create(Object.getPrototypeOf(jobs)), jobs, { async execute(j) { const r = await exec(j); const st = r?.status || (r?.ok === false ? "failed" : "succeeded"); if (st === "succeeded" || st === "failed") metrics.deployJob(st); if (st === "failed") { const code = r?.result?.error?.code || r?.error?.code || r?.result?.code; if (code) metrics.compileError(code); } return r; } });
}
