# تقرير تنفيذ EG3 — تجهيز الموزّع لدعم `core:` (مراجعة نشر، بلا نشر)

**التاريخ:** 2026-12-28 · **مرجع القبول:** EG2 على الإيداع `35fd21a34a92fd75307673b659a2ed8029727d81` · **إيداع EG3:** `0af9a2bc02fa9346ef20cd1aaa4c805b779bded3` على `platform-core`
**CI:** [run 52401030271](https://github.com/saberbalbouzi-ui/sabyor/actions/runs/52401030271) — نجح (ci: جميع الوظائف خضراء، بما فيها «SABYOR Platform Core» و«بناء حزمة sabyor.com»)

## النتيجة: **EG3 READY FOR DEPLOYMENT REVIEW — وليس DEPLOYED**
لم يُنفَّذ أي نشر أو تعديل حيّ: لا Cloudflare (لا نشر/Route/DNS/Tunnel/Access/أسرار)، لا SQL ولا تعديل في Supabase، لا `tenancy_route`، لا ALYSSUM، لا دمج إلى main. ما قرأتُه حيّاً كان **قراءة فقط**: سكربت الـWorker المنشور وإعداداته وأسماء ربطه، وSELECT واحد على Supabase، وفحوص HTTP علنية.

## 1) ركيزة المنتج والقيمة والمخاطر
- **الركيزة:** استضافة مواقع العملاء الموثوقة (فصل ALYSSUM/SABYOR، مسار إنتاج بتراجع فوري). **القيمة:** موزّع واحد جاهز لثلاثة مصادر (`sb:` كما هو، `core:<p>` عبر البوّابة الموقَّعة، `core:<p>:<v>` الحافة) دون أن يتغيّر شيء على المواقع القائمة عند نشره.
- **المخاطر الرئيسية:** (أ) أن يتغيّر سلوك `sb:` بالخطأ ← مُنع باختبار مقارنة حرفي. (ب) تفعيل core تلقائياً ← مُنع بفحوص إعداد (§5). (ج) خطأ تصنيف يُعيد محاولات عبثية ← أُصلح (§2). **لم يُختبر أمام Cloudflare/Access الحقيقيين** (§8).

## 2) إصلاح نتيجة EG2: تصنيف رفض الحارس
- **المشكلة المقيسة حيّاً:** رفض `edge_object_guard` يظهر من Storage API كـHTTP 500 `{"error":"DatabaseError","message":"database error, code: P0001"}` فيُصنَّف `storage_error` (عابر) وتُعاد المحاولة بلا جدوى.
- **الإصلاح** (`platform/core/src/storage.mjs`): على حاوية محروسة (`guarded`، افتراضياً `bucket === "sites"`) يُصنَّف **فقط** `500 + error=="DatabaseError" + message فيه P0001` كـ`edge_object_rejected` **دائم** (لـ`put` و`delete`). غيره يبقى `storage_error` عابراً: 500 عام، 500 بكود آخر (مثل 57014)، 500 بجسم غير JSON/فارغ، 502/503/504/429/413، وانقطاع الشبكة (يخرج كما هو). حاوية غير محروسة لا تُخمَّن.
- `edge.mjs`: `edge_object_rejected` أُضيف إلى `EDGE_PERMANENT` ⇒ `withEdge` يعيد `edge_rejected` (ليس في `TRANSIENT`) لا `edge_publish_failed`.
- المحاكي المحلي (`supabase-shim.mjs`) صار يعيد 500/P0001 لرفض مشغّلات `edge:` كما في الحيّ؛ حُدّثت ثلاثة تأكيدات في `edge-pg.test.mjs` (400→500) لتطابق الواقع المقيس.
- لم يُعَد تشغيل EG2 على المشروع الحي ولم تُعدَّل قاعدته.
- لا تسريب: الخطأ لا يحمل المفتاح ولا جسم الاستجابة (SC6).

## 3) الموزّع ودعم `core:` (وفق CORE-ROUTE-CONTRACT.md، بلا بروتوكول جديد)
المراجعة أثبتت أن `platform/sabyor-router/index.js` على الفرع يطبّق العقد كاملاً (serveCore + serveEdge) ولم يلزم تعديل كوده في EG3؛ الجديد هو **الأدلة والحراس**:
| البند | الدليل |
|---|---|
| التحقق من المصدر قبل أي توقيع/طلب | E8: 15 شكلاً غير رسمي + حالات غير active/archived/closed ⇒ لا طلب إلى البوّابة |
| HMAC (صحيح/خاطئ/منتهٍ/مستقبلي/حد 60ث/مضيف/مسار/استعلام/طريقة/مشروع/طابع/توقيع مبتور/ضخم/ترويسة ناقصة/سرّ قصير) | E1، E2 (التحقق بمنطق البوّابة نفسه) |
| تطابق Web Crypto (الموزّع) مع Node crypto (البوّابة) | E18 |
| لا cookies/Authorization/x-forwarded/x-real-ip/cf-access/x-api-key ولا `x-sabyor-*` مزوَّرة؛ قائمة بيضاء حرفية لسبع ترويسات | E4 |
| العزل بين المشاريع، وعدم صلاحية توقيع مشروع لآخر | E14 (+K2 مع بوّابة حقيقية) |
| GET/HEAD فقط، غيرهما 405 بلا اتصال | E6 |
| مسارات خبيثة (15 صيغة) | E7: إمّا لا تصل البوّابة، أو تصلها مُطبَّعة نظيفة وموقَّعة |
| 503 مغلق عند غياب/فشل البوّابة بلا بديل (لا tenants ولا الأصل) | E9: غياب URL/سرّ، شبكة، 500/502/503/403/401/429/302/301/204 |
| مهلة قابلة للضبط + تعافٍ بلا حالة عالقة | E10، E11 |
| قائمة بيضاء لاستجابة المنشأ (لا set-cookie/location/CSP/CORS) و304/404/HEAD | E12، E13 |
| التراجع الفوري `core→sb` وبالعكس بتغيير بيانات فقط | E15 (+K6) |
| السرّ لا يظهر في أي استجابة | E16 |
| `/dashboard` لا يصل البوّابة | E17 |
| تدوير السرّ (جديد+قديم) | E3 (+K7) |
| Access: الاثنان معاً أو لا شيء | E5 (+K8) |

## 4) عدم تراجع المسار القديم `sb:` — إثبات
- **حددتُ الموزّع المنشور:** Worker `sabyor-router` النسخة `69996a87-3a44-4c17-81b0-502ca6f9a96e` (2026-12-27 00:29 UTC). السكربت الحيّ المقروء عبر API يطابق `platform/sabyor-router/index.js` على `origin/main` (الإيداع `85cba8e`) بعد تبسيط `esbuild`/`__name`: **8326 محرفاً لكل منهما، متطابقان**. جُمِّد كمرجع في `test/baseline/router-live-69996a87.mjs` (SHA-256 `bbfdba1a426da37376de98e1346202488013ecc1ee5d06d1d089ef5605e2b388`، مع `BASELINE.json`).
- **اختبار المقارنة** (`baseline-diff.test.mjs`، 47 حالة): الموزّع القديم والجديد على مصفوفة واحدة بنفس محاكي `fetch`: **الحالة + كل الترويسات + الجسم + تسلسل الطلبات الخارجية** مطابقة حرفياً. تشمل: الجذر/www/origin، مجهول، حساب/موقع قيد الطلب (ع/FR)، لوحة قيد التجهيز، redirect سليم ومشبوه، gone/archived/closed، فشل البحث، نطاقات خاصة، وكل حالات `sb:` (index/HEAD/أنواع الملفات/مجلدات/404.html/فشل Storage 500 و503/POST/DELETE/dashboard/php/dotfile/traversal بأربع صيغ/باك سلاش/NUL/`//`/UTF-8/UUID كبير/status غير active/مصدر مشوّه/`gh:`/`ed:`/بلا source/نطاق خاص/كوكيز).
- **تمرين workerd الأصلي G7:** 34/34 (Worker حقيقي على workerd).
- **الفروق المقصودة الوحيدة** (لا صف يملكها اليوم): `core:<p>` بلا `CORE_GATEWAY_*` ⇒ 503 مغلق في الجديد (القديم: «قيد الإعداد» 200)؛ `core:<p>:<v>` ⇒ الجديد يقرأ الحاوية الخاصة بمفتاح anon (فشل مغلق عند غياب البيان)، والقديم لا يعرفه. موثّقان باختبارين صريحين.

## 5) تجهيز النشر (بلا تنفيذ) — `platform/sabyor-router/deploy/`
- `EG3-DEPLOY-RUNBOOK.md`: جدول المتغيرات/الأسرار **بالأسماء فقط**، لماذا لا يتفعّل core تلقائياً، خطوات S1–S4 (كلها بإذن مستقل)، التراجع (`wrangler rollback 69996a87-…`)، تدوير HMAC بلا انقطاع (البوّابة أولاً بـ[جديد، قديم] ثم الموزّع ثم سحب القديم)، وقائمة ما يحتاج إذناً.
- `predeploy-check.mjs`: 16 فحصاً محلياً: لا `CORE_*` في `wrangler.toml`، المتغيرات الثلاثة المتوقعة فقط، المشروع المستقل (يرفض ALYSSUM)، مفتاح علني فقط، لا مفاتيح سرّية، مسار واحد `*.sabyor.com/*`، `routes` قبل `[vars]`، `workers_dev=false`، لا ربط KV/D1/خدمات، لا استيراد في الموزّع، مسار core مغلق افتراضياً، لا مفتاح خدمة. اختبار الطفرات (`deploy-guard.test.mjs`) يثبت أن كل انتهاك يُفشله.
- `live-snapshot.mjs`: لقطة حيّة **للقراءة فقط** (نسخ الـWorker، أسماء الربط بلا قيم، المسارات، فحوص HTTP علنية) مع `--diff` قبل/بعد. لقطة «قبل» أُخذت فعلاً: نسخة `69996a87`، ثلاثة ربط عادية (`PLATFORM_DOMAIN/SUPABASE_KEY/SUPABASE_URL`)، مسار وحيد `*.sabyor.com/* -> sabyor-router`؛ الجذر 200، `/ar/` 200، `www` 301، `api.alyssumhub.fyi/health` 200، مجهول 404.
- `ci.yml`: صار يشغّل **كل** اختبارات الموزّع (`test/*.test.mjs`)؛ اختبارات النواة الجديدة تُلتقط تلقائياً (`ls test/*.test.mjs`).

## 6) إثبات: لا مسار core مفعَّل (قراءة فقط، 2026-12-28)
`select … from public.saas_sites / platform_core` على `qsbhblhzhjbyufnzqhqo`: `core_sources=0`، `sb_sources=0`، `sites=2`، `edge_bind=0`، `edge_live=0`، بصمة `saas_sites` `3338fd1fd4e786b53b8dbcc67a350639` (مطابقة)، `tenancy_route` md5 `2077a6e5e1733fc20ff7b77675b4da2e` (مطابق). `wrangler.toml` لم يتغير عن main. الموزّع المنشور لا يحوي `serveCore`/`serveEdge`.

## 7) نتائج الاختبارات
| المجموعة | النتيجة |
|---|---|
| `storage-classify` (SC1–SC9) | 9/9 |
| `eg3-router` (E1–E18) | 18/18 |
| `sabyor-router/test/*` (router 12 + baseline-diff 47 + deploy-guard 4 + …) | 75/75 |
| `predeploy-check` | 16/16 |
| اختبارات النواة كاملة كما في CI (عدا acceptance-build) | 163/163 بعد إصلاح واحد: حارس I17 (لا `../core/` في ملفات الموزّع) أسقط أول مسوّدة من `deploy-guard` ← أُعيدت صياغتها |
| `core-route` K1–K8، `edge`، `edge-pg` EP1–EP9، `integration` I17 | كلها خضراء |
| G7 workerd (`sabyor-router/rehearsal/run.sh`) | 34/34 |
| core على workerd (`run-core.sh`) | 31/31 |
| الحافة على workerd (`run-edge.sh`) | 31/31 |
| CI على GitHub | نجح (الرابط أعلاه) |

## 8) ما لم يُختبر / حدود
- Cloudflare الحقيقي: نشر النسخة، حدود الـWorker، `fetch` من Worker إلى بوّابة عبر الإنترنت، Tunnel/Access/TLS، الزمن الحقيقي.
- مضيف Platform Core (E2–E8 محجوبة بقرارك).
- تدوير السرّ الحقيقي وسلوك Access الحقيقي (انتهاء الرمز، رسائل الرفض).
- أثر النشر على الذاكرة (`memo`) عبر عزلات Cloudflare المتعددة: الموزّع بلا حالة محتوى؛ الذاكرة الوحيدة نتيجة `tenancy_route` (20ث).
- لم يُكتب صف `core:` ولا موقع تجريبي: لا اختبار حيّ للموزّع الجديد أمام Supabase الحقيقي (ذلك EG4).
- حدّ معروف باقٍ في العقد: لا حدّ معدّل خاص بمسار core، لا nonce (إعادة قراءة داخل 60ث غير ضارة).

## 9) قائمة الملفات (14 ملفاً، +575/−9)
`.github/workflows/ci.yml` · `platform/core/src/{edge,storage}.mjs` · `platform/core/test/{edge-pg,eg3-router,storage-classify}.test.mjs` · `platform/core/test/helpers/supabase-shim.mjs` · `platform/sabyor-router/test/{baseline-diff,deploy-guard}.test.mjs` · `platform/sabyor-router/test/baseline/{BASELINE.json,router-live-69996a87.mjs}` · `platform/sabyor-router/deploy/{EG3-DEPLOY-RUNBOOK.md,live-snapshot.mjs,predeploy-check.mjs}` · (هذا التقرير).

## 10) خطوات النشر الحي المقترحة (كلها بإذن مستقل، لا شيء منها نُفِّذ)
1. مراجعتك لهذا التقرير وللدليل. 2. S1 رفع نسخة غير فعّالة (`wrangler versions upload`). 3. S3 تفعيل تدريجي مع لقطة بعد كل مرحلة. 4. S4 مقارنة اللقطتين (المتوقع IDENTICAL). 5. جاهزية التراجع: `69996a87-…`. 6. **بعدها فقط** وبقرارات منفصلة: كشف البوّابة، أسرار `CORE_*`، مقبض تجريبي واحد (EG4)، إزالته.
