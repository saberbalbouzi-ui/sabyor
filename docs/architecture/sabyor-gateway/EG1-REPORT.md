# تقرير EG1 — تطبيق بنية الحافة على مشروع SABYOR

**التاريخ:** 2026-12-28 · **المشروع:** SABYOR الجديد `qsbhblhzhjbyufnzqhqo` (eu-central-1، ACTIVE_HEALTHY) · **النطاق المأذون:** البنية والسياسات والدوال وفحوصها فقط.
**النتيجة:** ✔ **EG1 نجح (مقبول من المالك)** — طُبّق `edge-activation.sql` كمعاملة واحدة بلا خطأ، و`edge-activation-check.sql` أعاد `EDGE CHECK OK`، وبصمة `saas_sites` لم تتغير. لا انتقال تلقائي إلى EG2.

## 1) ما نُفِّذ فعلاً (وما لم يُنفَّذ)
| نُفِّذ | لم يُنفَّذ (بحسب شروط EG1) |
|---|---|
| لقطة موثّقة قبل التطبيق | أي Route أو نشر Worker أو تعديل DNS |
| `edge-activation.sql` v2 كاملاً في معاملة واحدة (`begin … commit`) على المشروع أعلاه فقط | أي سر أو مفتاح (لا Secrets، لا مفتاح خدمة على مضيف) |
| `edge-activation-check.sql` ← `EDGE CHECK OK` | ربط (`core_edge_bind`) أو تسجيل/رفع/تفعيل أي موقع أو إصدار |
| اختبارات إنفاذ على المشروع الحي داخل معاملة تتراجع تلقائياً (§4) | رفع أي كائن إلى الحاوية `sites` (عددها 0) |
| مقارنة لقطة قبل/بعد (§3) | لمس أليسوم/المشروع القديم `qvdaiundlkfbmjlummni` أو أي حاوية قائمة |

طريقة التطبيق: تنفيذ عبارات الملف عبر SQL على المشروع (وليس `apply_migration`) مع حذف التعليقات؛ **هوية النص وSHA-256 والإيداع وإثبات التكافؤ في §3-ج**، ولا يوجد سجل له في `supabase_migrations`؛ التراجع بملف `edge-activation-rollback.sql` (مُختبَر محلياً، **لم يُشغَّل حيّاً**).

## 2) اللقطة قبل التطبيق (مختصرة)
- `saas_sites`: صفّان؛ البصمة الكاملة `3338fd1fd4e786b53b8dbcc67a350639`، وبدون `updated_at`: `4470405f7824485998e74b799eea6fa3` (صيغة الحساب في §3-ب)؛ مشغّلات: `saas_sites_bi, saas_sites_bu, saas_sites_notify`؛ لا مصدر `core:`.
- الحاويات: `tenants` (علنية، 20MiB) و`sabyor-media` (خاصة، 10MiB)؛ لا كائنات في أي حاوية.
- سياسات `public`+`storage`: 24 (بصمتها `666e9b477057b44477fcff14447a6356`)؛ على `storage.objects` سياسة واحدة `media_owner_read` (authenticated)؛ مشغّلا `protect_objects_delete` و`update_objects_updated_at` (بصمة `dfd66c561433188d2da9a5187bfc864d`).
- دوال `public`: 115 (بصمة `76277a481d234e286cc57303d2bb21ee`)؛ `tenancy_route` بصمتها `2077a6e5e1733fc20ff7b77675b4da2e`.
- لا مخطط `platform_core` ولا دوال `core_*`؛ منح الجدول الافتراضية لـanon/authenticated على `storage.objects` (INSERT,SELECT,UPDATE,DELETE) = افتراضيات Supabase.
- الدور المنفِّذ: `postgres` (ليس superuser، يملك صلاحية TRIGGER على `storage.objects`، والجدول مملوك لـ`supabase_storage_admin`).

## 3) المقارنة بعد التطبيق
| البند | قبل | بعد | الحكم |
|---|---|---|---|
| بصمة `saas_sites` الكاملة | `3338fd1fd4e786b53b8dbcc67a350639` | `3338fd1fd4e786b53b8dbcc67a350639` | ✔ مطابقة |
| بصمة `saas_sites` بدون `updated_at` | `4470405f7824485998e74b799eea6fa3` | `4470405f7824485998e74b799eea6fa3` | ✔ مطابقة |
| عدد صفوف `saas_sites` / مشغّلاته | 2 / 3 | 2 / 3 | ✔ |
| مواقع بمصدر `core:` | 0 | 0 | ✔ |
| `tenancy_route` | `2077a6e5e1733fc20ff7b77675b4da2e` | `2077a6e5e1733fc20ff7b77675b4da2e` | ✔ لم تُمسّ |
| دوال `public` عدا العشر الجديدة | `76277a481d234e286cc57303d2bb21ee` (115) | `76277a481d234e286cc57303d2bb21ee` (125 مع الجديدة) | ✔ القائمة تغيّرت بإضافة العشر فقط |
| سياسات القائمة (عدا `edge_sites_anon_read`) | 24 / `666e9b477057b44477fcff14447a6356` | `666e9b477057b44477fcff14447a6356` | ✔ (الإجمالي 25) |
| مشغّلات `storage.objects` القائمة | `dfd66c561433188d2da9a5187bfc864d` | `dfd66c561433188d2da9a5187bfc864d` | ✔ + `edge_object_guard` فقط (`enabled=O`) |
| الحاويات | tenants، sabyor-media | + `sites` (خاصة، 52428800) | ✔ القائمتان لم تتغيّرا |
| كائنات التخزين | 0 | 0 | ✔ |
| صفوف saas_customers/saas_admins/media_assets/saas_site_events | 1/1/0/0 | 1/1/0/0 | ✔ |
| منح جدول `storage.objects` لـanon/authenticated | افتراضي Supabase | **مطابق (لم نضف ولم نسحب شيئاً)** | ✔ انظر ملاحظة §6 |
| `platform_core` | غير موجود | 5 جداول بـRLS، صفوف: config=1، والباقي 0 | ✔ |

### 3-ب) صيغ حساب البصمات (لإعادة المقارنة مستقبلاً دون سجلات خارجية)
كلها `md5` ويُنفَّذ على المشروع نفسه؛ **البصمة الكاملة بعد التطبيق (32 خانة)** = الجدول في §3.
```sql
-- saas_sites كاملة            -> 3338fd1fd4e786b53b8dbcc67a350639
select md5(coalesce(string_agg(to_jsonb(s)::text, '|' order by id), '')) from public.saas_sites s;
-- saas_sites بدون updated_at -> 4470405f7824485998e74b799eea6fa3
select md5(coalesce(string_agg((to_jsonb(s) - 'updated_at')::text, '|' order by id), '')) from public.saas_sites s;
-- tenancy_route              -> 2077a6e5e1733fc20ff7b77675b4da2e
select md5(pg_get_functiondef('public.tenancy_route(text)'::regprocedure));
-- دوال public (عدا العشر الجديدة) -> 76277a481d234e286cc57303d2bb21ee
select md5(string_agg(proname||md5(pg_get_functiondef(oid)), '|' order by proname, oid)) from pg_proc
 where pronamespace='public'::regnamespace and prokind='f'
   and proname not in ('core_edge_bind','core_edge_unbind','core_edge_register','core_edge_complete','core_get_live','core_set_live','core_rollback_live','core_edge_purge','core_edge_usage','core_edge_history');
-- سياسات public+storage (عدا edge_sites_anon_read) -> 666e9b477057b44477fcff14447a6356
select md5(coalesce(string_agg(schemaname||'.'||tablename||'.'||policyname||coalesce(qual,'')||coalesce(with_check,''), '|' order by schemaname, tablename, policyname), ''))
  from pg_policies where schemaname in ('public','storage') and policyname <> 'edge_sites_anon_read';
-- مشغّلات storage.objects (عدا edge_object_guard) -> dfd66c561433188d2da9a5187bfc864d
select md5(string_agg(pg_get_triggerdef(oid), '|' order by tgname)) from pg_trigger
 where tgrelid='storage.objects'::regclass and not tgisinternal and tgname <> 'edge_object_guard';
```
(قبل التطبيق كانت القيم نفسها دون الاستثناءات، لأن الدوال والسياسة والمشغّل الجديدة لم تكن موجودة.) صفّا `saas_sites` لم يتغيّرا لأن لا دالة جديدة استُدعيت.

## 3-ج) هوية النص الذي طُبّق فعلياً (لأنه طُبّق مباشرة لا عبر `supabase_migrations`)
| البند | القيمة |
|---|---|
| الملف | `platform/supabase/edge-activation.sql` (377 سطراً، 36078 بايت) |
| **SHA-256** | `a111a4c294417f944f739f02983686179ce8efbf0064c14d487236c8935952cd` |
| **الإيداع الذي يحتوي النسخة المطابقة** | `f13947d6e088d6e59ecc5b4f82ce01c5d5d200bd` (أول إيداع بهذا المحتوى) |
| ثبات المحتوى | الـSHA-256 نفسه في الإيداعين `f13947d` و`40333b6` وفي الشجرة الحالية؛ لم يتغيّر الملف بعد التطبيق |
| الفرع | `platform-core` في `saberbalbouzi-ui/sabyor` |

**تنبيه صدق بشأن المطابقة الحرفية:** النص الذي أُرسل إلى Supabase هو محتوى هذا الملف **بعد حذف أسطر التعليقات والتعليقات الجانبية `-- …`** (نفس العبارات SQL بالترتيب نفسه من `begin;` إلى `commit;`). لذلك **ليس مطابقاً بايتاً ببايت**؛ SHA-256 أعلاه هو للملف المُودَع بتعليقاته. لإثبات التكافؤ فعلياً قارنتُ المشروع الحي بالملف:
- أجسام الدوال: لكل دالة من الـ21 (11 في `platform_core` + 10 في `public`) حسبتُ `md5` لـ`prosrc` الحي بعد حذف التعليقات وتوحيد المسافات، وللنص نفسه من الملف المُودَع؛ **21/21 متطابقة**:

| الدالة | md5 (مطبَّع) |
|---|---|
| `platform_core._edge_apply` | `fe4f769ff38bb12a715a9853db0f0b93` |
| `platform_core._edge_args` | `2209cfe72050172cacf7593a184ad09c` |
| `platform_core._edge_eff_quota` | `ab1f1b060fc3eec0a6c4e987f4f49bf9` |
| `platform_core._edge_fail` | `a45acba0a86b405eb43c4427a87ac3d1` |
| `platform_core._edge_log_guard` | `6dbaf7fd8c760831003643c13874bb21` |
| `platform_core._edge_object_guard` | `c6a7388890f8bdf1808dbdd96a63f158` |
| `platform_core._edge_ref` | `0a4bce55aae1417a915b5ceed0f60ae0` |
| `platform_core._edge_src` | `e6a1550e007b9bc0439976720ebb44d3` |
| `platform_core._edge_verify` | `0097ae29154305eb9d3292f91554ab17` |
| `platform_core._edge_versions_guard` | `46f0b09b6144a9a05d52c133e039f674` |
| `platform_core.edge_object_readable` | `e08c014aa1f03b691d590858109f73cf` |
| `public.core_edge_bind` | `017855ff43f5065ad92a953a6c91867a` |
| `public.core_edge_complete` | `99490ee52c47ea3de3aac94e564875d7` |
| `public.core_edge_history` | `c25b5664991687b4841ebf149f5dbb49` |
| `public.core_edge_purge` | `cf130bc8b8fa07d7e04df083753061b2` |
| `public.core_edge_register` | `201b795138ec3f5da7f7fa51c1e5324a` |
| `public.core_edge_unbind` | `cd2ccbdc6c673874f866f53b7d4f1c5d` |
| `public.core_edge_usage` | `e06309f3583568871b0a8f7156e3296d` |
| `public.core_get_live` | `7d06a82a9f9768fa23c8a3306d89e0e4` |
| `public.core_rollback_live` | `d4eb771e56e3c43ca4b4516ee3cef345` |
| `public.core_set_live` | `c72d7405c14ca29a0bb6581fa1191727` |

  (التطبيع: `md5(btrim(regexp_replace(regexp_replace(prosrc,'--[^\n]*','','g'),'\s+',' ','g')))`، ونفس المنطق على نصوص `$$…$$` في الملف.)
- الجداول والسياسة والمشغّلات والمنح والحاوية: لم تُقارَن نصاً؛ يتحقق منها `edge-activation-check.sql` (`EDGE CHECK OK`) ولقطات §3، وبنيتها مطابقة للمقصود.
- **لم يُقارَن** نصاً حرفياً: الجداول ذات القيود (`check`، المفاتيح الأجنبية)، وتعريف المشغّلين، وعبارة `create policy`، كأجسام SQL — اعتُمد فيها على الفحص الوظيفي. عند الحاجة لإثبات أقوى يمكن مقارنة `pg_get_constraintdef`/`pg_get_triggerdef` الحية بإنتاج الملف على Postgres مؤقت.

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
| بصمة `saas_sites` لم تتغير | ✔ `3338fd1fd4e786b53b8dbcc67a350639` قبل/بعد |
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
