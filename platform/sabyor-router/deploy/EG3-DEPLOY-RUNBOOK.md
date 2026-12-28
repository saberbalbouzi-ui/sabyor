# دليل نشر الموزّع (EG3) — للمراجعة فقط، لم يُنفَّذ منه شيء

**الحالة:** READY FOR DEPLOYMENT REVIEW — الموزّع الجديد (`platform/sabyor-router/index.js`) لم يُنشر. المنشور حيّاً: Worker `sabyor-router` النسخة `69996a87-3a44-4c17-81b0-502ca6f9a96e` (2026-12-27).
**كل خطوة في §3 تحتاج إذناً مستقلاً.** هذا الدليل لا يمنح إذناً بأي منها.

## 1) المتغيرات والأسرار
| الاسم | النوع | أين يُضبط | يُضبط في نشر EG3؟ | ملاحظة |
|---|---|---|---|---|
| `SUPABASE_URL` | متغير عادي | `wrangler.toml` | نعم (كما هو) | مشروع SABYOR المستقل |
| `SUPABASE_KEY` | متغير عادي (علني) | `wrangler.toml` | نعم (كما هو) | `sb_publishable_…` فقط؛ لا مفتاح خدمة أبداً في الموزّع |
| `PLATFORM_DOMAIN` | متغير عادي | `wrangler.toml` | نعم (كما هو) | `sabyor.com` |
| `CORE_GATEWAY_URL` | متغير عادي | `wrangler secret`/لوحة عند التفعيل فقط | **لا** | يغيب ⇒ مسار `core:<p>` مغلق 503 |
| `CORE_GATEWAY_SECRET` | **سرّ** | `wrangler secret put` | **لا** | ≥ 16 محرفاً؛ HMAC |
| `CORE_ACCESS_CLIENT_ID` / `CORE_ACCESS_CLIENT_SECRET` | **سرّان** | `wrangler secret put` | **لا** | الاثنان معاً أو لا شيء (نصف الإعداد ⇒ 503) |
| `CORE_TIMEOUT_MS` | متغير عادي | عند التفعيل | لا | افتراضي 8000، حدود 500–30000 |

**لا قيمة سرّ في الكود ولا في هذا الدليل.** أسماء فقط. `predeploy-check.mjs` يفشل لو ظهر أي اسم `CORE_*` في `wrangler.toml`.

## 2) لماذا لا يُفعَّل أي مسار core تلقائياً
1. النشر لا يضبط `CORE_GATEWAY_*` ⇒ أي مصدر `core:<p>` يعطي 503 مغلقاً (بلا قراءة من مكان آخر).
2. لا صف في `tenancy_route` بمصدر `core:` (فحص حيّ للقراءة فقط 2026-12-28: 0). `core:<p>:<v>` (الحافة) لا يُكتب إلا عبر `core_set_live`، ولا موقع مربوط.
3. `sb:<uuid>` و«قيد الإعداد» والمجهول والمحوّل: مطابقة حرفية للمنشور (اختبار `baseline-diff.test.mjs`: 40 حالة).
4. التفعيل = ثلاثة قرارات منفصلة لاحقة: (أ) كشف البوّابة (نفق/Access)، (ب) وضع الأسرار على الـWorker، (ج) صف `tenancy_route`. لا يحدث أي منها بنشر الكود.

## 3) خطوات النشر المقترحة (كل خطوة بإذن مستقل)
**قبل (محلي، لا يحتاج إذناً):**
- `node platform/sabyor-router/deploy/predeploy-check.mjs` ← 16/16.
- `node --test platform/sabyor-router/test/*.test.mjs` و`cd platform/core && node --test test/eg3-router.test.mjs test/storage-classify.test.mjs`.
- لقطة قبل (قراءة فقط): `NODE_USE_ENV_PROXY=1 node platform/sabyor-router/deploy/live-snapshot.mjs --out before.json`.

**S1 — رفع نسخة بلا تفعيل (يحتاج إذناً):** `cd platform/sabyor-router && npx wrangler versions upload` (تُنشئ نسخة غير فعّالة ولا تغيّر الحركة).
**S2 — فحص النسخة قبل التفعيل (يحتاج إذناً):** معاينة `Preview URL`/`wrangler dev --remote` ليس مطلوباً؛ يكفي S1 + مراجعة الحجم.
**S3 — التفعيل (يحتاج إذناً):** `npx wrangler versions deploy <الجديدة>@100%` (أو تدريجي 10%→50%→100% مع لقطة بعد كل مرحلة). بديل: `npx wrangler deploy`.
**S4 — تحقق بعد (قراءة فقط):** `live-snapshot.mjs --out after.json` ثم `--diff before.json after.json` ← المتوقع: `IDENTICAL` عدا رقم النسخة؛ فحص الجذر/`/ar/`/`www`/المجهول/`api.alyssumhub.fyi/health` بلا تغيير. ثم فحص أي موقع `sb:` منشور إن وُجد.

## 4) التراجع (rollback) — فوري ودون كود
- النسخة السابقة المثبتة: `69996a87-3a44-4c17-81b0-502ca6f9a96e` (ثم `dd8c767c-1169-4fcf-8206-4c83c42d3d5e`).
- الأمر: `npx wrangler rollback 69996a87-3a44-4c17-81b0-502ca6f9a96e` (أو `versions deploy 69996a87…@100%`)، ثم `live-snapshot.mjs` والمقارنة مع `before.json`.
- معيار التراجع: أي اختلاف في فحوص S4، أو 5xx جديدة على الجذر، أو شكوى من موقع `sb:`.
- لا حالة بيانات تُرجَع: الموزّع بلا حالة والنشر لا يكتب في قاعدة البيانات.

## 5) تدوير سرّ HMAC (عند التفعيل لاحقاً، بلا انقطاع)
1. ولّد سرّاً جديداً محلياً (`openssl rand -base64 48`) دون طباعته في سجل مشترك؛ ≥ 16 محرفاً.
2. **البوّابة أولاً:** `routerAuth.secrets = [الجديد, القديم]` (تقبل الاثنين).
3. **ثم الموزّع:** `wrangler secret put CORE_GATEWAY_SECRET` (القيمة عبر stdin) ← تصبح الطلبات موقَّعة بالجديد.
4. تحقق: لا 403 من البوّابة (سجل `onReject` = 0) لمدة نافذة كافية (≥ 5 دقائق).
5. **أخيراً:** أزل القديم من `routerAuth.secrets`. أي سرّ < 16 محرفاً يُرفض تلقائياً.
6. رمز Access: رمزان نشطان بالتوازي (بالتصميم)، نفس الترتيب.
7. كل التدوير اختُبر محلياً (K7، E3)؛ لم يُختبر أمام Cloudflare/Access الحقيقيين.

## 6) ما يحتاج إذناً مستقلاً (ولم يُنفَّذ)
نشر الموزّع (S1–S3) · وضع أي سرّ/متغير `CORE_*` · إنشاء نفق/تطبيق Access/سجل DNS · أي صف `tenancy_route` بمصدر `core:` · ربط `core-gateway.sabyor.com` · الدمج إلى main · EG4 وما بعده.
