/* مراقبة التشغيل: مقاييس + تنبيهات + قنوات (بلا شبكة). */
import test from "node:test";
import assert from "node:assert/strict";
import { createMetrics, withMetrics, instrumentJobs, routeLabel } from "../src/ops/metrics.mjs";
import { evaluate, exitCode, redact, webhookChannel, consoleChannel, fileChannel, dispatch, DEFAULT_RULES } from "../src/ops/alerts.mjs";

test("routeLabel: يطبّع المعرّفات ولا يسرّب معرّفات العملاء/المفاتيح", () => {
  assert.equal(routeLabel("get", "/v1/projects/my-site-123/jobs/ab12cd34ef56?x=1"), "GET /v1/projects/:project/jobs/:id");
  assert.equal(routeLabel("PUT", "/v1/projects/acme-shop/secrets/production/DB_PASSWORD_VALUE_X"), "PUT /v1/projects/:project/secrets/production/DB_PASSWORD_VALUE_X".split("/").slice(0, 6).join("/"));
  assert.ok(!routeLabel("GET", "/v1/projects/acme-shop/site/preview/a/b/c/d/e/f").includes("acme-shop"));
  assert.equal(routeLabel("GET", "/v1/projects"), "GET /v1/projects");
});

test("metrics: عدّادات/مدرّج/مقاييس لحظية، JSON وPrometheus صالحان", () => {
  let t = 1000; const m = createMetrics({ now: () => t });
  m.apiRequest("GET", "/v1/projects", 200, 40); m.apiRequest("GET", "/v1/projects", 200, 300); m.apiRequest("POST", "/v1/projects/x1y2/deployments", 502, 1200); m.apiRequest("PUT", "/v1/projects/x1y2/upload", 429, 5);
  m.deployJob("succeeded"); m.deployJob("failed"); m.deployJob("failed"); m.compileError("zip_bad_path"); m.aiCall({ provider: "g", tokensIn: 100, tokensOut: 50, costUsd: 0.002 }); m.storageBytes("x1y2", 5000);
  const s = m.snapshot();
  assert.equal(s.api.requests, 4); assert.equal(s.api.errors5xx, 1); assert.equal(s.api.rate429, 1); assert.equal(s.jobs.consecutiveFailures, 2); assert.equal(s.jobs.failed, 2); assert.equal(s.ai.costUsd, 0.002); assert.equal(s.storage.bytes, 5000);
  assert.equal(m.quantile("sabyor_api_latency_ms", 0.5), 50); assert.equal(m.quantile("sabyor_api_latency_ms", 1), 2000);
  m.deployJob("succeeded"); assert.equal(m.snapshot().jobs.consecutiveFailures, 0);
  t = 6000; const j = m.json(); assert.equal(j.uptimeSec, 5); assert.ok(j.histograms[0].buckets.length > 5);
  const p = m.prometheus(); assert.match(p, /# TYPE sabyor_api_requests_total counter/); assert.match(p, /sabyor_api_latency_ms_bucket\{le="\+Inf",route="GET_\/v1\/projects"\} 2/); assert.match(p, /sabyor_deploy_jobs_total\{status="failed"\} 2/);
  assert.ok(p.trim().split("\n").every((l) => l.startsWith("#") || /^[a-z0-9_]+(\{[^}]*\})? -?[0-9.e+]+$/.test(l)), "كل سطر Prometheus صالح");
  assert.ok(!/eyJ|secret/i.test(p));
  const heads = [...p.matchAll(/^# TYPE (\S+)/gm)].map((x) => x[1]); assert.equal(new Set(heads).size, heads.length, "كل مقياس يُصرَّح مرة واحدة (عيّنات متجاورة)");
});

test("withMetrics/instrumentJobs: يسجّلان ولا يغيّران النتيجة ولا يبتلعان الاستثناء", async () => {
  const m = createMetrics(); let n = 0;
  const api = withMetrics({ async handle(req) { if (req.path === "/boom") throw new Error("x"); return { status: req.path === "/e" ? 503 : 200, json: {} }; } }, m, { clock: () => (n += 10) });
  assert.equal((await api.handle({ method: "GET", path: "/v1/projects" })).status, 200); assert.equal((await api.handle({ method: "GET", path: "/e" })).status, 503);
  await assert.rejects(() => api.handle({ method: "GET", path: "/boom" })); assert.equal(m.snapshot().api.requests, 3); assert.equal(m.snapshot().api.errors5xx, 2);
  const jobs = instrumentJobs({ calls: 0, async execute(j) { return j; } }, m); await jobs.execute({ status: "failed", result: { error: { code: "build_failed" } } }); await jobs.execute({ status: "succeeded" });
  assert.equal(m.get("sabyor_deploy_jobs_total", { status: "failed" }), 1); assert.equal(m.get("sabyor_compile_errors_total", { code: "build_failed" }), 1);
});

test("alerts: العتبات (5xx، نشر، Workers 70/90%، تخزين، ذكاء، صحة) وترتيب الحرج أولاً ورمز الخروج", () => {
  assert.deepEqual(evaluate({}), []); assert.equal(exitCode([]), 0);
  assert.deepEqual(evaluate({ api: { requests: 10, errors5xx: 10 } }), [], "أقل من الحدّ الأدنى للطلبات ⇒ لا ضجيج");
  let a = evaluate({ api: { requests: 100, errors5xx: 3 } }); assert.equal(a[0].level, "warning"); a = evaluate({ api: { requests: 100, errors5xx: 6 } }); assert.equal(a[0].level, "critical");
  assert.equal(evaluate({ workers: { requests24h: 69999, limit: 100000 } }).length, 0);
  assert.equal(evaluate({ workers: { requests24h: 70000, limit: 100000 } })[0].level, "warning"); assert.equal(evaluate({ workers: { requests24h: 90000, limit: 100000 } })[0].level, "critical");
  assert.equal(evaluate({ workers: { requests24h: 75000 } })[0].rule, "workers_daily_usage", "الحد الافتراضي 100k");
  assert.equal(evaluate({ jobs: { consecutiveFailures: 2 } }).length, 0); assert.equal(evaluate({ jobs: { consecutiveFailures: 3 } })[0].level, "warning"); assert.equal(evaluate({ jobs: { consecutiveFailures: 5 } })[0].level, "critical");
  assert.equal(evaluate({ storage: { bytes: 800, quotaBytes: 1000 } })[0].rule, "storage_usage"); assert.equal(evaluate({ ai: { costUsd: 5, budgetUsd: 5 } })[0].level, "critical");
  assert.equal(evaluate({ backup: { ageHours: 100 } })[0].level, "critical");
  const mix = evaluate({ jobs: { consecutiveFailures: 3 }, health: [{ name: "x", ok: false, status: 500 }, { name: "y", ok: true }] }); assert.equal(mix[0].level, "critical"); assert.equal(mix[0].rule, "health_down"); assert.equal(mix.length, 2); assert.equal(exitCode(mix), 2); assert.equal(exitCode([mix[1]]), 1);
  assert.equal(evaluate({ workers: { requests24h: 99999 } }, { workers_daily_usage: false }).length, 0, "تعطيل قاعدة");
  assert.equal(evaluate({ workers: { requests24h: 50000 } }, { workers_daily_usage: { warn: 40 } })[0].level, "warning", "تعديل العتبة");
  assert.ok(DEFAULT_RULES.workers_daily_usage.warn === 70 && DEFAULT_RULES.workers_daily_usage.crit === 90);
});

test("redact: لا أسرار في أي قناة (مفاتيح بالاسم، JWT، sb_secret، Bearer، AIza، هاش طويل)", () => {
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abcDEF123456789xyz";
  const o = redact({ authorization: "Bearer abcdefghijklmnop123", note: `رمز ${jwt} و sb_secret_AbCdEf1234567890 و AIzaSyA1234567890abcdefghijkl`, nested: { apiKey: "zzz", ok: "عادي", hash: "a".repeat(64) }, list: [{ password: "p" }] });
  const s = JSON.stringify(o); assert.ok(!/eyJ|sb_secret_|AIza|zzz|abcdefghijklmnop|aaaaaaaa/.test(s), s); assert.equal(o.nested.ok, "عادي"); assert.equal(o.list[0].password, "[REDACTED]");
});

test("القنوات: webhook يهرّب ولا يرمي عند الفشل/المهلة/URL سيّئ، وفشل قناة لا يوقف غيرها", async () => {
  const seen = []; const good = webhookChannel({ url: "https://hooks.example.com/x", fetcher: async (u, o) => { seen.push(o.body); return { ok: true, status: 200 }; } });
  const bad = webhookChannel({ url: "https://hooks.example.com/y", name: "bad", fetcher: async () => { throw new Error("connect ECONNREFUSED https://hooks.example.com/y?token=SECRET"); } });
  const http = webhookChannel({ url: "http://insecure.example.com", name: "http" }); const empty = webhookChannel({ url: "", name: "empty" });
  const lines = []; const cons = consoleChannel({ write: (s) => lines.push(s) }); const thrower = { name: "thrower", send() { throw new Error("boom"); } }; const fl = fileChannel({ path: "/x", append: async () => { throw new Error("disk full"); } });
  const alerts = evaluate({ health: [{ name: "site", ok: false, status: 500 }] }); alerts[0].extra = { token: "tok123456789012345", url: "https://x" };
  const res = await dispatch(alerts, [good, bad, http, empty, cons, thrower, fl]);
  assert.equal(res.length, 7); assert.equal(res[0].ok, true); assert.equal(res[1].ok, false); assert.ok(!/SECRET|hooks\.example\.com/.test(res[1].error), res[1].error); assert.equal(res[2].ok, false); assert.equal(res[3].ok, false); assert.equal(res[4].ok, true); assert.equal(res[5].ok, false); assert.equal(res[6].ok, false);
  assert.ok(!/tok123456789012345/.test(seen[0] + lines[0])); assert.match(seen[0], /health_down/); assert.deepEqual(await dispatch([], [good]), []);
});
