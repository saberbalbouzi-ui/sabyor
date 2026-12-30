# النطاقات المخصصة — المرحلة B: API وإثبات الملكية (مُنفَّذة ومُختبرة، بلا تفعيل استضافة)

**الحالة:** B مكتملة على Supabase. لا يوجد أي تغيير في Cloudflare ولا في الواجهة المنشورة ولا في `main`.
**النتيجة العملية:** العميل يضيف نطاقه ويحصل على سجل TXT، والمنصة تتحقق منه عبر DNS، **لكن لا يُخدَم أي نطاق مخصص بعد** (هذا عمل C). الواجهة تعرض `servingEnabled:false` بصدق.

## ما بُني
| المكوّن | الملف | الوصف |
|---|---|---|
| جدول المطالبات | `platform/supabase/web-domains.sql` | `web_domains(host pk, project, owner, rec)`؛ RLS بلا سياسات، `service_role` فقط |
| بوابة الموزّع | نفس الملف | `tenancy_route` لا يخدم نطاقاً مخصصاً إلا إذا `domain_status='connected'` |
| إغلاق ثغرة الحجز | نفس الملف | سحب `execute` من `authenticated` على `portal_set_domain/portal_remove_domain` (كانتا تحجزان نطاق أي أحد بلا إثبات) |
| الجسر | `web_domain_sync` | الجهة الوحيدة التي تكتب `saas_sites.domain`، وتُستدعى بعد إثبات الملكية فقط، بمفتاح الخدمة |
| التحقق | `edge-fn/doh.mjs` | محلّل DNS-over-HTTPS (Cloudflare ثم Google) بمهلة 4ث؛ NXDOMAIN = لا سجل، وفشل الشبكة يُبلَّغ `lookupFailed` |
| آلة الحالات | `src/domains.mjs` | `sslProvider=null` و`requireCname=false`: الملكية بـTXT وحده وتبقى الحالة `verified` |
| المسارات | `edge-fn/index.ts` | `GET/POST …/domains`، `GET/DELETE …/domains/:host`، `POST …/domains/:host/verify` |

حدود: 3 نطاقات لكل موقع، نطاق مخصص واحد فعّال لكل موقع (`site_has_other_domain`)، 10 إضافات و12 تحققاً في الدقيقة لكل مستخدم.

## الأدلة
- Core: `domains-metering.test.mjs` **10/10** (أُضيف D6: بلا مزوّد شهادات + مطالبة خاطئة لا تُثبت، وD7: TXT وحده).
- حيّ على الدالة المنشورة (النسخة 6): `evidence/web-fn-domains-phase-b-run.txt` **47/47** — حسابان حقيقيان، رفض 17 مضيفاً غير صالح/محجوز و4 أجسام تالفة، عزل كامل بين المشروعين (قراءة/إضافة/تحقق/حذف/تشخيص ⇒ 404)، بلا رمز ⇒ 401، تنازع مطالبتين (لا حجز بلا إثبات)، الحد الأقصى، الحذف، وأن `tenancy_route` يعيد `unknown` لنطاق غير مفعّل. استعلام DoH من داخل Edge يعمل.
- القاعدة (معاملة تتراجع): `verified→dns_ready` لا يُخدَم، `active→connected` يُخدَم، `failed→rejected` لا يُخدَم، `domain_taken`، `site_has_other_domain`، 5 مضيفات مرفوضة، `bad_state`، `not_found`، و`removed` من موقع آخر لا يمسّ نطاق الأول.
- التراجع: نُفِّذ `web-domains-rollback.sql` داخل معاملة وفُحص (الصلاحية عادت، الجدول والجسر زالا، `tenancy_route` عاد لمطابقة `domain` وحده) ثم تراجعت المعاملة؛ والحالة الحيّة تأكدت بعدها.
- النطاقان الموجودان (`alyssumdz.com` و`test.alyssumdz.com`) لا يمرّان عبر `sabyor-router`، فبوابة `connected` لا تؤثر عليهما.
- التنظيف: صفر مستخدمين/عملاء/مواقع/مشاريع/نطاقات/ربط بعد الاختبار (`saas_sites` عاد إلى 2).

## ما لم يُختبر (بصراحة)
1. **نجاح إثبات الملكية فعلاً بسجل TXT حقيقي** على نطاق خارجي: مغطّى بوحدات Core (D3/D6/D7) ومنطق القاعدة، لكن لم يُجرَّب حياً لأن ذلك يتطلب نطاقاً خارجياً — وهو شرط C.
2. أي ربط Cloudflare: لا `custom_hostnames` ولا شهادات ولا `origin.sabyor.com` ولا مسار `*/*` (كلها C).
3. سلوك الـapex (النطاق الجذر) وCNAME المُسطَّح؛ نُبلِّغ `cnameSeen` فقط ولا نشترطه الآن.
4. حدود المعدّل في الذاكرة لكل نسخة Edge (ليست دائمة عبر النسخ)؛ كافية للتجربة، وتحتاج جدولاً دائماً قبل الإطلاق العام.

## مدخلات المرحلة C (تحتاج قرارك)
- نطاق خارجي للتجربة ليس تحت Cloudflare لدينا (تُنشئ عليه سجل TXT وCNAME بنفسك).
- رمز Cloudflare API مخصص (Custom Hostnames:Edit على zone sabyor.com) عبر نافذة الأمان الآمنة، يُحفظ كسرّ لدالة Edge.
- إذن بإضافة السجل `origin.sabyor.com AAAA 100::` (proxied) وضبط الأصل الاحتياطي، وإضافة مسار `*/*` على zone sabyor.com لـ`sabyor-router`.
