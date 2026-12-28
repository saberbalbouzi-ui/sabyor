# تقرير EG1 — تطبيق بنية الحافة على مشروع SABYOR

**التاريخ:** 2026-12-28 · **المشروع:** SABYOR الجديد `qsbhblhzhjbyufnzqhqo` (eu-central-1، ACTIVE_HEALTHY) · **النطاق المأذون:** البنية والسياسات والدوال وفحوصها فقط.
**النتيجة:** ✔ **EG1 نجح** — طُبّق `edge-activation.sql` كمعاملة واحدة بلا خطأ، و`edge-activation-check.sql` أعاد `EDGE CHECK OK`، وبصمة `saas_sites` لم تتغير. لا انتقال تلقائي إلى EG2.

## 1) ما نُفِّذ فعلاً (وما لم يُنفَّذ)
| نُفِّذ | لم يُنفَّذ (بحسب شروط EG1) |
|---|---|
| لقطة موثّقة قبل التطبيق | أي Route أو نشر Worker أو تعديل DNS |
| `edge-activation.sql` v2 كاملاً في معاملة واحدة (`begin … commit`) على المشروع أعلاه فقط | أي سر أو مفتاح (لا Secrets، لا مفتاح خدمة على مضيف) |
| `edge-activation-check.sql` ← `EDGE CHECK OK` | ربط (`core_edge_bind`) أو تسجيل/رفع/تفعيل أي موقع أو إصدار |
| اختبارات إنفاذ على المشروع الحي داخل معاملة تتراجع تلقائياً (§4) | رفع أي كائن إلى الحاوية `sites` (عددها 0) |
| مقارنة لقطة قبل/بعد (§3) | لمس أليسوم/المشروع القديم `qvdaiundlkfbmjlummni` أو أي حاوية قائمة |

طريقة التطبيق: تنفيذ نص الملف حرفياً عبر SQL على المشروع (وليس `apply_migration`)، لذا **لا يوجد سجل له في `supabase_migrations`**؛ التراجع بملف `edge-activation-rollback.sql` (مُختبَر محلياً، **لم يُشغَّل حيّاً**).

## 2) اللقطة قبل التطبيق (مختصرة)
- `saas_sites`: صفّان؛ البصمة الكاملة `3338fd1fd4e786b53b8dbcc67a350639`، وبدون `updated_at`: `4470405f7824485998e74b799eea6fa3`؛ مشغّلات: `saas_sites_bi, saas_sites_bu, saas_sites_notify`؛ لا مصدر `core:`.
- الحاويات: `tenants` (علنية، 20MiB) و`sabyor-media` (خاصة، 10MiB)؛ لا كائنات في أي حاوية.
- سياسات `public`+`storage`: 24 (بصمتها `666e9b47…`)؛ على `storage.objects` سياسة واحدة `media_owner_read` (authenticated)؛ مشغّلا `protect_objects_delete` و`update_objects_updated_at` (بصمة `dfd66c56…`).
- دوال `public`: 115 (بصمة `76277a48…`)؛ `tenancy_route` بصمتها `2077a6e5…`.
- لا مخطط `platform_core` ولا دوال `core_*`؛ منح الجدول الافتراضية لـanon/authenticated على `storage.objects` (INSERT,SELECT,UPDATE,DELETE) = افتراضيات Supabase.
- الدور المنفِّذ: `postgres` (ليس superuser، يملك صلاحية TRIGGER على `storage.objects`، والجدول مملوك لـ`supabase_storage_admin`).

## 3) المقارنة بعد التطبيق
| البند | قبل | بعد | الحكم |
|---|---|---|---|
| بصمة `saas_sites` الكاملة | `3338fd1f…` | `3338fd1f…` | ✔ مطابقة (وكذلك بدون `updated_at`) |
| عدد صفوف `saas_sites` / مشغّلاته | 2 / 3 | 2 / 3 | ✔ |
| مواقع بمصدر `core:` | 0 | 0 | ✔ |
| `tenancy_route` | `2077a6e5…` | `2077a6e5…` | ✔ لم تُمسّ |
| دوال `public` عدا العشر الجديدة | `76277a48…` (115) | `76277a48…` (125 مع الجديدة) | ✔ القائمة تغيّرت بإضافة العشر فقط |
| سياسات القائمة (عدا `edge_sites_anon_read`) | 24 / `666e9b47…` | `666e9b47…` | ✔ (الإجمالي 25) |
| مشغّلات `storage.objects` القائمة | `dfd66c56…` | `dfd66c56…` | ✔ + `edge_object_guard` فقط (`enabled=O`) |
| الحاويات | tenants، sabyor-media | + `sites` (خاصة، 52428800) | ✔ القائمتان لم تتغيّرا |
| كائنات التخزين | 0 | 0 | ✔ |
| صفوف saas_customers/saas_admins/media_assets/saas_site_events | 1/1/0/0 | 1/1/0/0 | ✔ |
| منح جدول `storage.objects` لـanon/authenticated | افتراضي Supabase | **مطابق (لم نضف ولم نسحب شيئاً)** | ✔ انظر ملاحظة §6 |
| `platform_core` | غير موجود | 5 جداول بـRLS، صفوف: config=1، والباقي 0 | ✔ |

## 4) الفحص الكامل وإثباتات الإنفاذ على المشروع الحي
**`edge-activation-check.sql`:** `EDGE CHECK OK` — يشمل: الحاوية خاصة بحد 52428800؛ سياسة `edge_sites_anon_read` وحيدة (SELECT، anon، مرتبطة بـ`edge_object_readable`)؛ لا سياسة أخرى لـanon/authenticated/public تمسّ `sites` أو بلا تقييد حاوية؛ `edge_object_guard` و`edge_versions_guard` مركّبان ومفعّلان؛ لا دوال حافة لغير service_role (عدا `edge_object_readable` لـanon)؛ RLS على كل جداول `platform_core` ولا منح جداول لغير المالك؛ اتساق المؤشر؛ وفحص فعلي بدور anon (يرى = المنشور المربوط = 0).

**اختبارات إضافية على المشروع الحي** (DO block ينتهي بـ`RAISE` عمداً فتتراجع معاملته كلها؛ تأكّدتُ بعدها: كائنات=0، إصدارات=0، سجل=0، بصمة `saas_sites` ثابتة):
| # | الاختبار | النتيجة |
|---|---|---|
| T1 | إدخال كائن لمشروع/إصدار غير مسجَّل (بدور المالك) | مرفوض `edge:object_not_staging` |
| T2 | اسم بمسار `..` | مرفوض `edge:object_path_invalid` |
| T3 | اسم مسطّح خارج بنية الإصدار | مرفوض `edge:object_path_invalid` |
| T4 | anon يعدّ كائنات `sites` | 0 |
| T5 | anon يكتب كائناً في `sites` | مرفوض (المشغّل) |
| T6 | anon يستدعي `core_get_live` | `permission denied` |
| T7 | anon يستدعي `edge_object_readable` لكائن غير مسجَّل | `false` |
| T8 | anon يقرأ `platform_core.edge_versions` | `permission denied` |
| T9 | authenticated يعدّ كائنات `sites` | 0 |
| T10 | authenticated يكتب كائناً في `sites` | مرفوض (المشغّل) |
| T11 | authenticated يستدعي `core_set_live` | `permission denied` |

## 5) شروط الإغلاق
| الشرط | الحالة |
|---|---|
| الحاوية `sites` خاصة | ✔ (فحص + قائمة الحاويات) |
| قراءة anon تقتصر على المنشور والمربوط | ✔ بنيوياً (السياسة + الدالة + فحص anon الفعلي)؛ ⚠ لم تُجرَّب على كائن منشور حقيقي (لا كائنات بعد) — هذا بند EG2 |
| لا صلاحيات غير مقصودة على `storage.objects` | ✔ لم تُضَف أي منحة؛ المتاح هو افتراضي Supabase ويحكمه RLS + مشغّلنا (ملاحظة §6) |
| المشغّلات مفعّلة وتفرض القيود | ✔ `enabled=O` + T1/T2/T3/T5/T10 |
| بصمة `saas_sites` لم تتغير | ✔ `3338fd1f…` قبل/بعد |
| لا Route/Worker/أسرار/تفعيل موقع | ✔ لم يحدث |

## 6) ما لم يُختبر وملاحظات صريحة
1. **قراءة anon لكائن منشور حقيقي** عبر `/storage/v1/object/authenticated/sites/…` بمفتاح `sb_publishable_…` — غير مُتحقَّق (لا كائنات). إن لم تعمل بهذا الشكل من المفاتيح فالموزّع يفشل مغلقاً (503). يُثبت في EG2.
2. **مسار الرفع الحقيقي عبر Storage API** ومرور مشغّل `edge_object_guard` على عمليات Storage الداخلية (insert ثم update للبيانات الوصفية، `x-upsert`) — لم يُجرَّب حيّاً؛ جُرّب على محاكٍ فوق Postgres حقيقي فقط. يُثبت في EG2.
3. **سلوك الحذف الحقيقي:** يوجد مشغّل Supabase قائم `protect_objects_delete` (يمنع الحذف المباشر إلا عبر Storage API)؛ مشغّلنا يُضاف فوقه. التفاعل بينهما عبر Storage API الحقيقي لم يُجرَّب.
4. **منح `storage.objects` الافتراضية:** anon/authenticated يملكان على الجدول منح INSERT/UPDATE/DELETE/SELECT (افتراضيات Supabase قبل EG1 وبعده)؛ لا يعملان فعلياً لأن RLS مفعّل ولا سياسة كتابة لهما، ومشغّلنا يرفض الكتابة في `sites` حتى لو وُجدت سياسة. لم نغيّر هذه المنح لأنها خارج نطاق EG1 وقد تعتمد عليها حاوية الوسائط؛ مرشّح للمراجعة لاحقاً.
5. الوسائط `sabyor-media` وسياستها لم تُختبر وظيفياً بعد EG1 (لم تتغير بصماتها).
6. لا اختبار حمل، ولا CDN/كاش، ولا تأخر انتشار.
7. تنفيذ التراجع (`edge-activation-rollback.sql`) على المشروع الحي لم يُجرَّب؛ جُرّب محلياً فقط.

## 7) التوصية
EG1 مُغلق ناجحاً. **لا انتقال تلقائياً.** EG2 (اختبار تكامل بموقع تجريبي مؤقت يُنشأ ويُحذف على هذا المشروع) يحتاج موافقتك المستقلة، وهو الذي سيُثبت البنود 1–3 أعلاه. أقترح الموافقة على EG2 بنطاق: ربط موقع تجريبي واحد جديد، نشر إصدارين صغيرين، قراءة anon، تراجع، تنظيف كامل، ثم فحص بصمة `saas_sites` وحذف كل أثر.
