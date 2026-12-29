# OPS-MONITORING — مراقبة الأخطاء والاستهلاك والتنبيهات (SABYOR Platform Core)

الحالة: **الأدوات منفَّذة ومُختبرة (محلياً + تشغيل حيّ للقراءة)؛ الجدولة الدورية والتنبيه الخارجي غير مفعّلين** (انظر «ما لم يُفعَّل» أدناه).

## ما يوجد
| الطبقة | الملف | الدور |
|---|---|---|
| مقاييس داخل العملية | `platform/core/src/ops/metrics.mjs` | عدّادات/مدرّج/مقاييس لحظية بلا تبعيات؛ تصدير JSON وPrometheus؛ `withMetrics(api)` يلفّ `api.handle`؛ `instrumentJobs(jobs)` يلفّ تنفيذ المهام |
| قواعد التنبيه | `platform/core/src/ops/alerts.mjs` | عتبات قابلة للضبط، `evaluate()` ⇒ تنبيهات حرجة/تحذير، قنوات (webhook https/ملف/كونسول)، `redact()` يحجب الأسرار من كل مخرج |
| مراقب حيّ (قراءة فقط) | `platform/core/tools/ops/monitor.mjs` | يفحص الصحة، استهلاك Workers (GraphQL)، حجم القاعدة والتخزين، عمر النسخة الاحتياطية؛ تقرير JSON؛ رمز الخروج 0/1/2 |
| مثال جدولة | `platform/core/tools/ops/monitor-workflow.yml.example` | لا يعمل حتى يُنسخ إلى `.github/workflows/` في main |
| اختبارات | `platform/core/test/ops-monitoring.test.mjs` | 6 اختبارات: المقاييس، Prometheus، اللفّ، العتبات، حجب الأسرار، فشل القناة بلا انهيار |

## المقاييس (أسماؤها ثابتة)
`sabyor_api_requests_total{route,status,class}` · `sabyor_api_5xx_total{route}` · `sabyor_rate_limited_total{route}` · `sabyor_api_latency_ms` (مدرّج؛ حدود 25…10000ms) · `sabyor_deploy_jobs_total{status}` · `sabyor_deploy_consecutive_failures` · `sabyor_compile_errors_total{code}` · `sabyor_ai_calls_total{provider,ok}` · `sabyor_ai_tokens_total` · `sabyor_ai_cost_usd_total` · `sabyor_storage_bytes{project}`.
المسارات تُطبَّع (`routeLabel`): المعرّفات تصير `:project` فلا ينفجر عدد السلاسل.

## العتبات الافتراضية (`DEFAULT_RULES`، تُجاوَز عبر `OPS_RULES_JSON` أو `false` للتعطيل)
| القاعدة | تحذير | حرج | ملاحظة |
|---|---|---|---|
| نسبة 5xx | 2% | 5% | تُقيَّم فقط عند ≥ 20 طلباً |
| زمن p95 | 2000ms | 5000ms | |
| فشل نشر متتالٍ | 3 | 5 | |
| استهلاك Workers اليومي | 70% | 90% | حد الخطة المجانية 100,000/يوم (مصدر: Cloudflare Workers limits) |
| حجم التخزين من الحصة الفعلية | 70% | 90% | الحصة الفعلية = 1GB × (1 − 0.25 احتياطي) = 805,306,368B |
| حجم القاعدة | 70% | 90% | حد Supabase Free = 500MB |
| تكلفة الذكاء من الميزانية | 80% | 100% | تتطلب `ai.budgetUsd` |
| الصحة (health) | — | أي فحص فاشل | |
| عمر آخر نسخة احتياطية | 30h | 72h | عند تمرير `--backup-dir` |

## تشغيل حيّ تم (قراءة فقط) — الدليل في `evidence/ops/`
- `monitor-live-1.json` (2026-12-29 05:54Z): الحالة **ok**؛ `sabyor.com` 200، `api.alyssumhub.fyi/health` 200، المضيف المجهول عبر الموزّع 404 (متوقع)، Workers `sabyor-router` خلال 24 ساعة: **8,298 طلباً، 0 أخطاء، 7,037 طلباً فرعياً** (8.3% من 100k)، قاعدة SABYOR 24.6MB من 500MB، التخزين 0 كائن، مواقع=2، لا نسخ احتياطية مُدارة (انظر OPS-BACKUP-RESTORE).
- `monitor-live-alert-demo.json`: نفس الفحص بعتبة تحذير مخفّضة عمداً (5%) لإثبات سلسلة التنبيه كاملة: التنبيه `workers_daily_usage` ظهر بمستوى **warning**، رمز الخروج **1**، وأُرسل إلى قناة الكونسول (`dispatch ok`). القناة الخارجية (webhook) **لم تُجرَّب** لعدم وجود URL.

## ما لم يُفعَّل (بصراحة)
1. **الجدولة الدورية**: لا تعمل `schedule:` إلا من الفرع الافتراضي؛ ممنوع الدمج في main قبل اعتمادك ⇒ الملف مثال فقط. التفعيل: نسخه إلى `.github/workflows/` وإضافة الأسرار المذكورة في رأسه.
2. **قناة تنبيه خارجية**: تحتاج `OPS_WEBHOOK_URL` (Slack/Discord/…) — لم يُحدَّد. بدونها تُكتب التنبيهات للكونسول/الملف فقط ولا تصل لأحد.
3. **ربط المقاييس بالخادم**: `metrics.mjs` وحدة نقية لم أربطها في `api/server/core` (ملفات خارج نطاقي). السطور المطلوبة موضّحة أدناه؛ وبدونها لا توجد مقاييس 5xx/زمن/مهام داخلية — المراقب الحيّ يعتمد فقط على فحوص خارجية وGraphQL.
4. **سجلات أخطاء الموزّع**: المراقب يقرأ عدّادات `workersInvocationsAdaptive` (طلبات/أخطاء/طلبات فرعية) لا نصوص الاستثناءات؛ للاستثناءات استعمل Workers Logs/Tail (غير مفعّل من طرفي).
5. **Cloudflare Notifications / Supabase alerts**: لم تُضبط (لا صلاحية في هذه الجلسة).

## سطور الربط المطلوبة (للمسؤول عن api/server/core)
```js
// platform/core/src/core.mjs — بعد إنشاء api وjobs
import { createMetrics, withMetrics, instrumentJobs } from "./ops/metrics.mjs";
const metrics = createMetrics();
const api = withMetrics(rawApi, metrics);          // يلفّ api.handle: يسجّل المسار/الحالة/الزمن/5xx/429
const jobsM = instrumentJobs(jobs, metrics);        // يرجع نسخة ملفوفة (لا يعدّل الأصل): استعمل jobsM حيث كان jobs — نجاح/فشل/فشل متتالٍ
// في المُصرِّف عند الخطأ: metrics.compileError(err.code);   في محرك الذكاء: metrics.aiCall({provider, ok, tokensIn, tokensOut, costUsd});
// بعد كل نشر: metrics.storageBytes(project, bytes);
// platform/core/src/server.mjs — مسار داخلي محمي بـrouterAuth أو localhost فقط:
//   GET /_metrics → text/plain; version=0.0.4 → metrics.prometheus()      و GET /_metrics.json → metrics.json()
```
بعد الربط يُمرَّر `snapshot` من `metrics.snapshot()` إلى `evaluate()` في المراقب (حقل `api/jobs/ai/storage`).
