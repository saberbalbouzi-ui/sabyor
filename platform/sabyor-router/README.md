# sabyor-router — موزّع *.sabyor.com

Worker مستقل عن `alyssum-tenant-router` (لا يشاركه شيئاً ولا يلمسه). يحدّد الحساب/الموقع من اسم المضيف عبر دالة Supabase العلنية `tenancy_route` (تعيد النوع والحالة فقط، بلا أسماء ولا بريد ولا معرّفات؛ موقع أليسوم لا يظهر فيها أبداً).

## ما يفعله اليوم (بصدق)
| المضيف | النتيجة |
|---|---|
| `sabyor.com` و`www` و`origin` | يمرّ إلى الأصل (Pages) دون لمس |
| مقبض حساب أو عنوان موقع معروف | صفحة «قيد الإعداد» 200؛ و`/dashboard` صفحة «لوحة التاجر قيد التجهيز» (ع/FR حسب `Accept-Language`) |
| عنوان قُدِّم بعد إعادة تسمية | 301 إلى العنوان الجديد مع المسار والاستعلام |
| موقع **نشط** مصدره `sb:<uuid>` (نُشر بـ`publish-site`) | يقدّم ملفاته الثابتة من `tenants/<uuid>/` في Storage (GET/HEAD فقط)؛ الأنواع من الامتداد (لا `text/plain`)؛ `/dashboard` يبقى «قيد التجهيز» |
| موقع مؤرشف/مغلق أو عنوان مُلغى | 410 |
| غير معروف | 404 |
| فشل البحث أو Storage | 503 + `Retry-After` (لا تخمين ولا تخزين للفشل) |

**لا يخدم بعد:** لوحة التاجر، ولا المواقع التي مصدرها غير `sb:`.

### تقديم المواقع المنشورة (`sb:<uuid>`) — قواعد العزل
- معرّف الموقع يأتي **حصراً** من `tenancy_route` (`source` مع status=active وبصيغة UUID صغيرة صارمة)؛ لا شيء من الطلب يدخل في اختيار المجلد. (`tenancy_route` تعيد `source` للمواقع النشطة؛ المجلد علني أصلاً في Storage.)
- مسار الطلب يُفكّ ثم يُرفض إن حوى `..` أو `.` أو مقطعاً يبدأ بنقطة أو `\` أو NUL/تحكّم أو `//` أو امتداداً غير معروف (php/sql/bak…) ⇒ 404 بلا أي طلب إلى Storage.
- الطلب إلى Storage العلني بلا ترويسات من العميل (لا كوكيز)، ولا تُمرَّر ترويسات المصدر (set-cookie…)؛ `content-type` من جدول الامتدادات مع `nosniff` وHSTS.
- مفقود ⇒ `404.html` للموقع إن وُجد وإلا صفحة المنصة.
- **مخاطرة معروفة:** المواقع على `*.sabyor.com` تشارك نطاقاً مسجَّلاً واحداً؛ كوكي بنطاق `.sabyor.com` يضعه موقع تاجر يصل لبقية المواقع. لوحات المنصة تعتمد localStorage لا كوكيز النطاق؛ والحل الجذري لاحقاً نطاق منفصل للمواقع أو النطاقات الخاصة.

(التفاصيل السابقة:) هذا ينتظر محرك الخلفية (انظر `docs/architecture/sabyor-gateway/D1-LIVE-RESULTS.md`). الصفحات `no-store` و`noindex` ولا تعكس اسم المضيف.

## النشر والتشغيل (نُفِّذ 2026-12-13)
- `cd platform/sabyor-router && npx wrangler deploy` (يربط المسار `*.sabyor.com/*`؛ **ضع `routes` قبل `[vars]`** وإلا قرأه wrangler كمتغير ولم يربط شيئاً).
- سجل DNS: `AAAA * 100::` Proxied (لا خادم أصل فعلي). الشهادة: Universal SSL تغطي `*.sabyor.com`.
- اختبارات: `node --test platform/sabyor-router/test/router.test.mjs` (12، بلا شبكة؛ في CI ضمن «اختبارات المنطق»).
- SQL: `platform/supabase/tenancy-route.sql` (`tenancy_route` علنية؛ `portal_set_domain` و`portal_remove_domain` للمالك المسجَّل فقط).

## النطاق الخاص (لم يُفعَّل بعد)
1. تعيين المضيف الاحتياطي: سجل `origin AAAA 100:: Proxied` ثم `PUT /zones/<zone>/custom_hostnames/fallback_origin {"origin":"origin.sabyor.com"}`.
2. إضافة مسار `*/*` إلى الـWorker (يلتقط المضيفات الخاصة؛ الجذر يمرّ بالفعل لأن الموزّع يمرّره، وفي المقابل أضف مساراً بلا Worker لـ`sabyor.com/*` و`www.sabyor.com/*` لحماية الموقع الرسمي من أي عطل).
3. نشر دالة Edge `domains` (`platform/functions/domains`) مع أسرار `CF_API_TOKEN` (رمز مقيَّد: SSL and Certificates: Edit على المنطقة) و`CF_ZONE_ID` و`FALLBACK_ORIGIN=origin.sabyor.com`. لا أستطيع نقل قيمة الرمز بنفسي؛ يضعها صاحب الحساب في Supabase ← Edge Functions ← Secrets.
4. واجهة «ربط نطاق» في «مواقعي» (تستدعي `portal_set_domain`) ثم `domains{action:"add"}`.
