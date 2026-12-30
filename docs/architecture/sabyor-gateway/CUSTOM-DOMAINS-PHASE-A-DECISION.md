# النطاقات المخصصة للعملاء — المرحلة A: القرار المعماري

**الحالة:** دراسة وتصميم فقط. لا تعديل على Cloudflare أو Supabase أو الموزّع أو الواجهة. الأساس المثبت: اختبار `hub.alyssumhub.fyi` (18/18، ملحق `WEB-EDGE-FUNCTION-REPORT.md`) يثبت أن موقعاً نُشر عبر دالة `web` يُخدم على نطاق خارجي بمسار Worker لمضيف واحد داخل حسابنا. **لا يثبت** أن عميلاً خارجياً يستطيع فعل ذلك بنفسه.

## 1) ما هو موجود فعلاً (من الكود والإعدادات، فُحص)
| العنصر | الحالة |
|---|---|
| `saas_sites` | أعمدة جاهزة: `domain`, `domain_mode (platform/own/request)`, `domain_status`, `cf_hostname_id`, `cf_status`, `ssl_status`, `cf_checked_at` ⇒ المخطط يتوقع Custom Hostnames أصلاً |
| `portal_set_domain / portal_remove_domain` (`tenancy-route.sql`) | يسجّلان الطلب (`requested`) ويعيدان `target = origin.sabyor.com`؛ **لا يتصلان بـCloudflare** ولا يتحققان من الملكية |
| `tenancy_route(host)` | يطابق `lower(domain) = host` **دون النظر إلى `domain_status`** (انظر المخاطر ‹أ›) |
| `sabyor-router` | يمرّر الجذر وwww وorigin إلى Pages؛ يحل أي مضيف آخر عبر `tenancy_route`؛ يخدم `ed:`/`core:`/`sb:` |
| Core `domains.mjs` | آلة حالات (`pending_dns → verified → ssl_pending → active/failed`)، تحقق ملكية بـTXT موقَّع (HMAC) + CNAME، حل تنازع المطالبات (غير المتحقَّق منها لا تحجب)، واجهة `sslProvider` قابلة للحقن، `renewDue`، `diagnose` — **مختبر محلياً بمحاكٍ**، لا مزوّد حقيقي |
| دالة `web` (Edge) | `GET domains` يعيد نطاق المنصة فقط؛ غيره **501** |
| Cloudflare (منطقة sabyor.com، خطة Free) | Custom Hostnames مُفعَّل (استعلام القائمة نجح، العدد 0)؛ لا fallback origin مضبوط (`1551 Resource not found`)؛ مسارات: `*.sabyor.com/*→sabyor-router` و`core.sabyor.com/*` (بلا سكربت)؛ DNS: `*.sabyor.com AAAA 100::` (proxied)، لا سجل صريح لـ`origin` |

## 2) حقائق Cloudflare for SaaS (وثائق رسمية، قُرئت)
المصدر: `developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/` (+ `plans/`, `start/getting-started/`, `start/advanced-settings/worker-as-origin/`, `.../apex-proxying/`, `.../validate-certificates/`، وAPI إنشاء custom_hostnames).
- متاح على Free وPro وBusiness؛ **100 اسم مضيف مشمول، ثم 0.10$ لكل اسم إضافي شهرياً، حدّ أقصى 50,000** (غير مصنَّف فوق ذلك).
- يحتاج **fallback origin** بسجل DNS **proxied** في منطقتنا؛ للمصدر الذي هو Worker تنص الوثائق على سجل «بلا أصل» مثل `AAAA 100::`.
- **مسار Worker `*/*` في منطقتنا يعمل لحركة النطاقات المخصصة** (لا مسار لكل عميل)؛ تحذير: مسار أخص بلا Worker يتجاوز السكربت.
- العميل لنطاق **فرعي**: CNAME إلى هدفنا فقط؛ التحقق `http` تلقائي بعد ذلك. الحالة جاهزة عندما `status=active` و`ssl.status=active` والـDNS يشير إلينا.
- **نطاق جذر (apex):** غير مدعوم بسجل A افتراضياً؛ يتطلب «apex proxying» (إضافة مدفوعة، «لبعض العملاء فقط»، بعناوين IP ثابتة). الوثائق لا تذكر CNAME flattening كخيار للعميل.
- لا تُنشأ نطاقات مطابقة لاسم منطقتنا؛ `wildcard` وCA مخصص وشهادات خاصة لـEnterprise.

### غير مؤكَّد (لا يُبنى عليه قبل اختبار حقيقي في C)
1. هل يرى الـWorker `Host` = نطاق العميل (مرجَّح من توصية `request.headers.get("host")`، لكن الوثائق لا تنص).
2. هل يقبل واجهة fallback_origin اسماً يغطيه wildcard DNS أم يلزم سجل صريح (سنُنشئ `origin.sabyor.com AAAA 100::` صراحةً).
3. زمن إصدار الشهادة والتجديد (غير مذكور).
4. حدّ معدّل لـAPI إنشاء/قراءة custom_hostnames (غير مذكور).
5. من يملك التحقق عندما يكون النطاق مضافاً أصلاً في حساب Cloudflare آخر (يحتاج `ownership_verification` TXT؛ نختبره بنطاقين).
6. صفحة الأسعار/الخطة تقول Free مشمولة؛ لا أستطيع قراءة اشتراكات الحساب (مصادقة API الحالية لا تكفي) فأتحقق في C بإنشاء أول مضيف.

## 3) الخيارات
| الخيار | يصلح للعميل الخارجي؟ | القرار |
|---|---|---|
| **أ) Cloudflare for SaaS (Custom Hostnames)** | نعم: العميل يضيف CNAME فقط؛ شهادة آلية؛ مسار Worker واحد | **معتمد** |
| ب) مسار Worker لكل مضيف (ما فعلناه في hub) | لا: النطاق يجب أن يكون في **منطقة داخل حسابنا**؛ عميل خارجي نطاقه عند مزوّد آخر | يبقى أداة داخلية فقط (نطاقاتنا نحن) |
| ج) شهادات ACME ومصدر خاص بنا | نعم لكنه يعيدنا لخادم دائم نريد تجنبه | مرفوض في المرحلة الأولى |

## 4) المعمارية المقترحة
```
عميل: shop.example.com  --CNAME-->  origin.sabyor.com (fallback origin، AAAA 100::، proxied)
                                           │ Cloudflare for SaaS (hostname + شهادة DV آلية)
                                           ▼
                       مسار */* في منطقة sabyor.com → sabyor-router
                       (الجذر/www/origin يمرّون إلى Pages كما الآن؛ core.* بلا سكربت)
                                           │ tenancy_route(host) ← domain_status='connected' فقط
                                           ▼
                                  serveEdge (core:<project>:<version>)
```
**من يتكلم مع Cloudflare؟** دالة Edge `web` (أو دالة `domains` مستقلة) بسرّ `CF_API_TOKEN` محدود الصلاحية (Custom Hostnames:Edit على منطقة sabyor.com فقط) كسرّ Edge Function، **لا** في الواجهة ولا الموزّع. الموزّع يبقى قارئاً فقط.

**آلة الحالات** (تعيد استعمال `DOMAIN_STATES` من Core): `requested → pending_dns → ssl_pending → active | failed`؛ (القيمة المخزَّنة للحالة «تخدم» هي `connected` لأن قيد `domain_status` لا يقبل `active`) تُخزَّن في `saas_sites` (`domain_status`, `cf_hostname_id`, `cf_status`, `ssl_status`, `cf_checked_at`). مزامنة بـGET دوري/عند طلب «تحقق» (لا webhooks في البداية).

**API (في دالة web، B):** `POST /v1/projects/:id/domains {host}` · `GET .../domains` · `POST .../domains/:host/verify` · `DELETE .../domains/:host`. يعيد `{dns:[{type,name,value}], status, reason, next}` (مثل `diagnose` في Core).

**الملكية:** قبل الإنشاء، رفض المضيف المحجوز (`sabyor.com`, `workers.dev`, `pages.dev`, `supabase.co`, نطاقات أليسوم…)؛ مطالبتان على نفس المضيف: **الأولى غير المتحقَّق منها لا تحجب** (قاعدة Core القائمة). التفعيل لا يتم إلا حين تُثبت Cloudflare الملكية/التحقق **و**يشير DNS العميل إلينا.

## 5) المخاطر والقرارات المطلوبة
- **‹أ› ثغرة قائمة (لا تُستغلّ اليوم لكنها تُستغل فور C):** `tenancy_route` يطابق `domain` دون `domain_status`. مع مسار `*/*` سيُخدم أي مضيف يصل إلينا ومسجَّل في `saas_sites.domain` بحالة `requested`. **إصلاح في B:** شرط `domain_status = 'active'`.
- **‹ب› حجز النطاق (squatting):** `portal_set_domain` يرفض (`domain_taken`) أول مطالِب بلا إثبات ملكية. **إصلاح في B:** لا حجز حصري لمطالبة غير متحقَّق منها (نفس قاعدة Core).
- **‹ج› نطاق الجذر:** غير مدعوم على Free. **قرار منتج:** (1) نوصي بـ`www.` + إعادة توجيه الجذر عند مزوّد DNS العميل أو (2) نقل DNS إلى Cloudflare (CNAME flattening عندهم) أو (3) apex proxying مدفوع لاحقاً. **يُعلَن بوضوح** ولا نَعِد بالجذر.
- **‹د› التكلفة:** أول 100 نطاق مجاناً ثم 0.10$/نطاق/شهر ⇒ ميزانية 1,000 نطاق ≈ 90$/شهر؛ نحدّدها بالباقات (مثلاً نطاق واحد مجاناً/موقع، الإضافي مدفوع).
- **‹هـ› نطاقات الحماية:** `*/*` يلتقط الجذر؛ الموزّع يمرّره الآن، ويُختبر في C قبل التفعيل (لا انقطاع لـsabyor.com).
- **‹و› اعتماد على Cloudflare:** تعطّل Cloudflare يوقف المواقع كلها أصلاً (مثبت سابقاً)، لا مخاطرة جديدة.
- **‹ز› الاتساق مع نطاقات أليسوم:** `alyssumhub.fyi` يبقى بمسارات لكل مضيف (خيار ب) ولا يُنقل إلى SaaS.

## 6) حدود المراحل القادمة (بوابات إغلاق)
| المرحلة | يشمل | يتطلب إذنك | دليل الإغلاق |
|---|---|---|---|
| B | إصلاح ‹أ›،‹ب›؛ دوال API في `web`؛ آلة الحالات؛ رفض المحجوز؛ اختبارات برفض ملكية خاطئة | تطبيق SQL على Supabase sabyor + نشر الدالة | اختبارات وحدة + حية بحسابين (مطالبة متنازعة، مضيف محجوز، رفض نطاق غير مُتحقَّق منه) — بلا Cloudflare |
| C | رمز CF مخصص (سرّ)، fallback origin، سجل `origin`، مسار `*/*`، ربط آلي، نطاق خارجي بشهادة صالحة | **تعديل DNS/مسارات منطقة sabyor.com، وسرّ API جديد من نافذة الأمان، ونطاق اختبار خارجي** (مرشَّح: نطاق ثانٍ لديك عند مزوّد غير Cloudflare) | نطاق خارجي حقيقي بشهادة صالحة + الجذر/www/المنصة لا تتأثر |
| D | واجهة العميل (إضافة/تعليمات DNS/تحقق/حذف)، ثلاث لغات | إذن النشر | لقطات وتشغيل بمتصفح |
| E | عزل، تراجع، أعطال Cloudflare، تنظيف | — | تقرير E2E |

**قرار A:** اعتماد الخيار (أ). **قبل C**: ما نطاق الاختبار الخارجي الحقيقي (خارج Cloudflare) الذي يمكنني ربطه؟ بدونه لا يثبت أن عميلاً خارجياً يستطيع الربط.
