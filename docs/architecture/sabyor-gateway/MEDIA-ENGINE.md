# SABYOR Media Engine

محرّك مركزي داخلي للوسائط: يستقبل الصور والملفات (رفع، توليد Gemini، استيراد)، يتحقق منها، يحفظها دائماً في تخزين خاص معزول لكل مستأجر، يسجّلها في Asset Manifest، يعالجها (WebP + نسخ responsive + مصغّرات)، ويربطها بالمواقع والصفحات، ويضمّنها في الموقع المنشور تلقائياً.
**الهدف:** عندما ينشئ العميل موقعاً تُولَّد صوره وتُحفظ وتُربط به دون تنزيل أو استيراد يدوي ودون الاعتماد على جلسة Gemini.

> الحالة (2026-12-28): **مُفعَّل على مشروع SABYOR الجديد فقط** (`qsbhblhzhjbyufnzqhqo`) بإذن المالك: SQL مطبَّق، الحاوية الخاصة `sabyor-media` منشأة، السرّ `MEDIA_SERVICE_KEY` مضبوط، والدالة `media-engine` منشورة (v1، `verify_jwt=true`). لم يُمَسّ مشروع ALYSSUMDZ القديم ولا Cloudflare ولا الموقع. اختبار حي بصفوف مؤقتة (حُذفت بعده): 16/16 (رفع، قراءة مطابقة بايتاً، dedupe، رفض HTML، عزل مستأجر آخر، manifest، عامل Pillow حيّ يضيف WebP والنسخ، حذف). **غير مُفعَّل بعد:** التوليد بـGemini (لا `GEMINI_API_KEY` في المشروع الجديد ← 503 صريح)، وخطوة النشر في `publish-site.yml` (تحتاج `vars.MEDIA_API_URL` وأسرار المستودع)، وجدولة العامل الخلفي.

## 1) ما لا يُمَسّ (قيد ملزم)
إضافة بحتة. لم يُعدَّل أي: صفحة عامة، تطبيق/إضافة، محرّر، لوحة، حساب/اشتراك/رصيد، جدول أو دالة أو سياسة قائمة، عقد API قائم. الدليل: `media-engine-test/verify-additive.sh` يأخذ لقطة كتالوج (جداول، أعمدة، دوال+تعريفاتها، سياسات، مشغّلات، قيود، صلاحيات، حاويات) قبل التطبيق وبعده: **395 عنصراً قائماً لم يتغيّر أيٌّ منها، و128 عنصراً مُضافاً كلها `media`**، والتراجع يعيد المخطط مطابقاً للأصل (ويُعاد تشغيله بأمان). الاستثناء الوحيد في CI/النشر: خطوة اختيارية في `publish-site.yml` تُتخطّى كلياً ما لم تُضبط `MEDIA_API_URL` و`MEDIA_SERVICE_KEY` (لا تغيّر السلوك الحالي).
ولم تُنشأ مكتبة وسائط أخرى: لا مكتبة وسائط قائمة في هذا المستودع (محرّر الصفحات يرفع إلى حاوية `editor` منفصلة، لم تُلمس)، فالمحرّك يقف خلفها لا بدلها.

## 2) المكوّنات (كلها جديدة)
| المسار | الدور |
|---|---|
| `platform/supabase/media-engine.sql` | الجداول (`media_assets`, `media_variants`, `media_links`, `media_log`)، RLS، دوال الخدمة (`SECURITY DEFINER`، `service_role` فقط)، الحاوية الخاصة `sabyor-media` |
| `platform/supabase/media-engine-rollback.sql` | تراجع كامل (يرفض إن بقيت ملفات في الحاوية) |
| `platform/supabase/functions/media-engine/core.js` | نواة المحرّك المستقلة عن وقت التشغيل: كشف النوع، المسارات، المصادقة، الرفع، التوليد، إعادة المحاولة |
| `platform/supabase/functions/media-engine/index.ts` | توصيل Deno (تخزين Supabase، PostgREST، Gemini)؛ **لا يُنشر** |
| `platform/tools/media_process.py` | المعالجة (Pillow): WebP، النسخ، إزالة EXIF؛ ووضع «العامل» الخلفي |
| `platform/tools/media_site.py` | `materialize`: يحوّل `asset://` إلى ملفات في مجلد الموقع قبل النشر؛ `check`: فحص روابط/base64/روابط مؤقتة |
| `platform/supabase/media-engine-test/` + `functions/media-engine/test/` | الاختبارات (انظر 6) |

التخزين: حاوية Supabase Storage **خاصة** `sabyor-media` (البنية القائمة لـ SABYOR؛ لا تخزين موازٍ). المسار الثابت: `<tenant>/<asset-id>/original.<ext>` و`<tenant>/<asset-id>/<variant>.webp`، مُشتق من المعرّفات فقط ومفروض بقيد في القاعدة. المستأجر = `saas_customers.id` والموقع = `saas_sites.id` (نفس الملكية القائمة).

## 3) الواجهة (HTTP على الدالة `media-engine`)
المصادقة: **مستخدم** (`Authorization: Bearer <JWT>`، بريد مؤكَّد، المستأجر يُستنتج من الحساب لا من الطلب) أو **خدمة داخلية** (`x-media-service-key` + `x-tenant-id`؛ المفتاح Secret خادمي فقط). الصلاحيات المنفصلة: `media:read`, `media:write`, `media:delete` (ويمكن تقييد مفتاح الخدمة بصلاحيات أقل).

| الطريقة والمسار | الوصف | من |
|---|---|---|
| `POST /v1/assets` | رفع (الجسم = بايتات خام؛ `x-file-name`، `x-site-id` اختياري) | مستخدم/خدمة |
| `POST /v1/assets/generate` | توليد صور بـ Gemini وحفظها (`{prompt, site_id, count≤4, aspect, name, page, element, role}`) | خدمة |
| `POST /v1/assets/ingest-gemini` | حفظ استجابة Gemini خام يملكها المُنسِّق (`{response, site_id, name}`) | خدمة |
| `GET /v1/assets?site_id&status&source&after&limit` | قائمة (ترقيم بمؤشر) | مستخدم/خدمة |
| `GET /v1/assets/:id` · `GET /v1/assets/:id/content?variant=` | بيانات الأصل · محتواه (النوع من القاعدة، `nosniff`، خاص) | مستخدم/خدمة |
| `POST /v1/assets/:id/links` · `DELETE …/links/:lid` | ربط/فصل بصفحة وعنصر | مستخدم/خدمة |
| `DELETE /v1/assets/:id[?force=1]` | حذف (409 إن كان مستعملاً) | مستخدم/خدمة |
| `GET /v1/sites/:site/manifest` | Asset Manifest للموقع | مستخدم/خدمة |
| `GET /v1/sites/:site/tenant` · `GET /v1/pending` · `POST /v1/assets/:id/variants/:name` · `POST …/ready` | للنشر والعامل الخلفي | خدمة |

مرجع الأصل داخل الصفحات: `asset://<id>` أو `asset://<id>/<full|thumb|w640|w1280>`. **لا base64 في HTML**.

## 4) كيف يستعمله مولّد المواقع (AI Website Generator)
(لا يوجد مولّد مواقع في المستودع بعد؛ هذا هو العقد الجاهز له.) المُنسِّق (على الخادم، يحمل `MEDIA_SERVICE_KEY`):
1. عند إنشاء الموقع: `POST /v1/assets/generate` مع `x-tenant-id` = مالك الموقع (من `GET /v1/sites/:site/tenant`)، `{site_id, prompt, name:"hero", aspect:"16:9", page:"index", element:"hero", role:"hero"}`.
2. يستلم `assets[0].ref` = `asset://<id>` ويضعه في HTML/CSS الذي يولّده (لا يضع روابط مؤقتة ولا base64).
3. عند النشر `publish-site.yml` ينفّذ `media_site.py materialize` فيُنزّل الصور (WebP + النسخ) إلى `assets/media/<id>/…` داخل مجلد الموقع ويستبدل المراجع بمسارات نسبية، ثم `publish-site.py --prune` يرفعها مع الموقع (فلا تُحذف). مرجع ناقص أو لمستأجر آخر ← يفشل النشر صراحةً (exit 3).
4. إن لم يكن لدى المُنسِّق استدعاء Gemini خاص به فبإمكانه تمرير استجابة Gemini الخام إلى `ingest-gemini`.

## 5) استلام صور Gemini وحفظها
`generateContent` ← `candidates[].content.parts[].inlineData{mimeType,data}` (يُدعَم `inline_data` أيضاً) ← فك base64 ← **فحص المحتوى الحقيقي** (لا الثقة بـ`mimeType`) ← كتابة الملف في التخزين ← **بعد نجاح الكتابة فقط** يُعلَّم الأصل `stored`. ما عدا ذلك أخطاء صريحة بلا أصل مسجَّل: نص فقط/رابط مؤقت فقط ← `no_image` (502)، حجب سلامة ← `provider_refused` (422)، مزوّد مشغول/انقطاع ← إعادة محاولة 3 مرات بتراجع أسّي ثم `provider_busy/unreachable`، رفض 4xx ← `provider_error` بلا إعادة. مفتاح Gemini في ترويسة `x-goog-api-key` على الخادم فقط ولا يظهر في ردّ أو سجل.

## 6) الاختبارات (`bash platform/supabase/media-engine-test/run.sh` — 104 + 3 فحوص إضافية)
**حقيقي:** Postgres 16 محلي مبني من ملفات المستودع الفعلية (RLS والصلاحيات والقيود تُختبر على SQL حقيقي)؛ تخزين ملفات على القرص (كتابة وقراءة فعليتان ومطابقة sha256)؛ Pillow لتحويل WebP والنسخ وإزالة EXIF؛ خادم HTTP محلي وسكربتا `media_site.py`/`media_process.py` الحقيقيان.
يغطي: رفع PNG/JPEG/WebP/GIF/PDF وحفظ وقراءة؛ WebP والنسخ (full/w1280/w640/thumb، بلا تكبير) والشفافية؛ إزالة EXIF؛ idempotency؛ رفض SVG/HTML/EXE/PDF مبتور/ملف بامتداد صورة ومحتوى HTML/ملف فارغ/أكبر من 10MB/قنبلة أبعاد؛ Path Traversal؛ عزل مستأجرين (مستخدمان + مفتاح خدمة) ومنع حقن `tenant_id` وتطابق ردّ «ليس لك» مع «غير موجود»؛ 401/403 والصلاحيات المنفصلة؛ RLS (anon/authenticated) ومنع الكتابة المباشرة وتنفيذ دوال الخدمة؛ سجل العمليات إلحاق-فقط ويحجب الأسرار؛ فشل تخزين متقطع (3 محاولات) ودائم (502 ولا أصل «محفوظ» وهمي) وإعادة الرفع بعده؛ فشل المعالجة لا يُفقد الأصل؛ الربط بالصفحات والـmanifest والحذف (409/force) وإزالة الملفات؛ بناء موقع حقيقي من أصول مخزَّنة ومسارات نسبية وفحص روابط (مكسور، base64، روابط مؤقتة)؛ مرجع لأصل مستأجر آخر ← فشل؛ العامل الخلفي يضيف النسخ.
**محاكى (مُعلَن):** استجابة Gemini (بنية API الحقيقية وصورة PNG حقيقية داخلها) وfetch المحقون لحالات 503/400/انقطاع؛ وفشل التخزين المحقون.
**لم يُختبر:** نداء Gemini حقيقي — جرّبتُه (`REAL_GEMINI=1`) فرفضت Google اعتماد الجلسة حتى لقائمة النماذج (`403 PERMISSION_DENIED: Permission denied on the service`)، فهذا قيد في بيئة الجلسة لا في المحرّك (الرفض عولج بصدق: `provider_error` بلا أصل). كذلك لم يُختبر: Supabase Storage/PostgREST/Edge Function الحيّة (الكود في `index.ts` لم يُشغَّل)، Deno، حدود/تأخير الشبكة الحقيقية، ورفع الصور الكبيرة عبر بوابة Supabase.

## 7) الأمان (ملخص)
عزل المستأجر في الخادم (الهوية ← المستأجر) وفي القاعدة (RLS + دوال بمعامل مستأجر إلزامي) وفي مسار التخزين (يبدأ بمعرّف المستأجر، حاوية خاصة، لا روابط عامة). التحقق من النوع بالبايتات (PNG/JPEG/WebP/GIF/PDF فقط)، حدود 10MB و64MP و20000px. الاسم يُعقَّم ولا يدخل المسار. النوع الذي يُقدَّم من القاعدة مع `nosniff` و`Content-Security-Policy: sandbox` والـPDF مرفق. EXIF يُزال من النسخ. مفاتيح التخزين/Gemini/الخدمة خادمية. سجل `media_log` إلحاق-فقط بلا أسرار. **حدود معروفة:** لا تحديد معدّل (rate limit) داخل المحرّك بعد (يعتمد على حدود بوابة Supabase)؛ الأصول الأصلية تحتفظ بـEXIF (للأرشفة، ولا تُنشر)؛ لا فحص فيروسات؛ تعدّد أدوار الفريق (غير المالك) غير مدعوم في v1.

## 8) التفعيل (كل خطوة تحتاج إذناً مستقلاً — لم يُنفَّذ شيء منها)
1. مراجعة `media-engine.sql` ثم تطبيقه على مشروع SABYOR (`qsbhblhzhjbyufnzqhqo`) — يُنشئ الحاوية الخاصة. تراجع: `media-engine-rollback.sql`.
2. Secrets للدالة: `MEDIA_SERVICE_KEY` (عشوائي ≥32 بايت)، و`GEMINI_API_KEY` للتوليد (اختياري)، و`MEDIA_IMAGE_MODEL` (اختياري).
3. نشر الدالة `media-engine` (بوابة JWT الافتراضية مفعّلة: المستدعون يرسلون `Authorization: Bearer <anon/JWT>`؛ الخدمات تضيف `x-media-service-key`).
4. للنشر: `vars.MEDIA_API_URL` و`secrets.MEDIA_SERVICE_KEY` و`secrets.MEDIA_GATEWAY_BEARER` (anon) في مستودع sabyor؛ وجدولة `python3 platform/tools/media_process.py --worker --engine $MEDIA_API_URL` (cron/CI) لإضافة النسخ.
5. معالجة WebP داخل الدالة نفسها غير مفعّلة (Edge Functions لا تُرمِّز WebP أصلياً)، فالأصل صالح فوراً بحالة `stored` وتُضاف النسخ بالعامل.

## 9) التكلفة والمخاطر
الخطة المجانية: تخزين 1GB وحد رفع 50MB للملف في Supabase (المحرّك يحدّ 10MB)، ومعالجة CPU للعامل خارج Supabase. أكبر مخاطرة تشغيلية: نمو التخزين (لا سياسة تنظيف تلقائي بعد)، وتكلفة/حصة Gemini (التوليد للخدمات الداخلية فقط ≤4 صور للطلب). تقدير الحصة لكل مستأجر غير مطبَّق (مقترح تالٍ).

## إعدادات التوليد والنشر (2026-12-28) — مضبوطة دون أي اتصال بمزوّد حقيقي
- **Supabase (مشروع SABYOR):** `MEDIA_IMAGE_MODEL=gemini-2.5-flash-image` مضبوط. **`GEMINI_API_KEY` غير مضبوط عمداً** (لم يُدخل ولم يُجرَّب أي مفتاح حقيقي؛ بإذن صريح لاحق فقط). ما دام غائباً: `/health` يعطي `generation:false` ونقطتا `/generate` و`/ingest-gemini` تعطيان 503 صريحاً.
- **خطوة النشر (`publish-site.yml`):** موصولة؛ `MEDIA_API_URL` له قيمة افتراضية (رابط الدالة العام)، وتُنفَّذ الخطوة فقط إن وُجد السرّان `MEDIA_SERVICE_KEY` (يطابق سرّ الدالة) و`MEDIA_GATEWAY_BEARER` (مفتاح anon العام للمشروع). بدونهما تُتخطّى كلياً ولا يتغيّر النشر الحالي. أسرار Actions لا يمكن ضبطها من هذه الجلسة (المسار محجوب) فيضبطها المالك.
- لتفعيل التوليد لاحقاً: المالك يضع `GEMINI_API_KEY` في أسرار الدالة (لوحة Supabase ← Edge Functions ← Secrets)، ثم يُعطى إذناً صريحاً بتجربة واحدة.
