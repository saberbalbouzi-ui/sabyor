# AI Website Engine — جرد المحركات الموجودة وما أُضيف (مرحلة إنشاء المواقع من الصفر)

> الحالة: **منفَّذ ومُختبَر محلياً** (11/11 اختبار تكامل في `platform/core/test/siteengine-journey.test.mjs`). **لم يُجرَّب شيء على الإنتاج ولا على مزوّد ذكاء حقيقي ولا على Media Engine حي.**
> نطاق التسليم: `platform/core/src/siteengine/**` + الاختبار. لم يُعدَّل `api.mjs`/`core.mjs`/`server.mjs` (الوصل في §6).

## 1) ما كان موجوداً فعلاً (قبل هذا العمل) — مع الدليل

| المكوّن (بتسمية المالك) | الموجود فعلياً | أين | الحالة / نسبة الاكتمال (تقدير مبني على القراءة والتشغيل) |
|---|---|---|---|
| **Freeform Builder** (التصميم الحر) | «مطوّر الصفحات»: محرّر 4579 سطراً + مُصيِّر/مُصدِّر 1514 سطراً؛ وضع `FREE_ONLY = true` (التصميم الحر) | `scripts/pagebuilder-editor.js`, `scripts/pagebuilder.js`, `assets/js/admin-pb.js` | **مكتمل ويعمل** (يرتكز عليه SABYOR WEB). ~90% للحاجة هنا؛ الناقص: لا واجهة برمجية خادمية (يعمل في متصفح اللوحة فقط، ويحتاج DOMParser). |
| **AI Website Generator** | **غير موجود كمولّد مواقع.** الموجود «ذكاء مساعد» جزئي: `pagebuilder-gen.js` (PBGen: يبني «برومبت سحري» بـ7 لغات ينسخه المستخدم يدوياً إلى مولّد صور خارجي ثم يستورد صورة الصفحة الطويلة ويحوّلها إلى صفحة قابلة للتحرير بـOCR وتقطيع)، `pagebuilder-ai.js` (أدوات صور: توسيع/تحرير سحري)، `pagebuilder-smart.js` (التقاط نص)، `pagebuilder-vgen.js` (فيديو) + وسيط `platform/functions/ai/index.ts` (بوابة Gemini بالرصيد/الحدّ) | `scripts/pagebuilder-*.js`, `platform/functions/ai/index.ts` | **أدوات مساعدة (~25% من «مولّد مواقع»)**. نص `MEDIA-ENGINE.md §4` صريح: «لا يوجد مولّد مواقع في المستودع بعد؛ هذا هو العقد الجاهز له». |
| **Website Reader** | **PBClone**: يفتح موقعاً بالرابط (HTML عبر fetch مباشر/وسيط CORS داخل إطار معزول بلا سكربت) أو لقطة (Tesseract OCR) ويحوّل البنية إلى عناصر حرة قابلة للتحرير؛ `scripts/clone-render.js` (Playwright → لقطة ثابتة) + `.github/workflows/clone-page.yml` (في alyssumdz) + إضافة متصفح `platform/extension/alyssum-clone-helper` | `scripts/pagebuilder-clone*.js` | **يعمل داخل اللوحة** (~70% كقارئ مرجع)، لكنه **متصفحي** (لا يصلح لخادم المنصة) ولا يحمي من SSRF لأنه ليس خادماً. لا نسخة خادمية. |
| **Static Site Compiler** | المُصيِّر/المُصدِّر `PB.fullHtml(page, ctx)` يخرج صفحة HTML كاملة (CSS مضمّن بالمتجاوب d/t/m وRUNTIME_JS) | `scripts/pagebuilder.js` | **يعمل لكن لا يعمل في Node** (يستدعي `DOMParser` في `cleanHtml`)؛ ويتطلّب سياق متجر (products/site). لا يصلح كمُصرِّف خادمي بلا DOM. |
| **Static Publishing Engine** | (أ) `platform/tools/publish-site.py` + `.github/workflows/publish-site.yml` (رفع مجلد ثابت إلى Storage مع بوابة النوع `resolve-site-kind.py`)؛ (ب) **Platform Core**: ZIP → `importProject` → `jobs` → `pipeline` → hosting/edge → الموزّع (مُثبَت حياً حتى EG4) | `platform/tools/`, `platform/core/src/` | **مكتمل ومُختبَر** (المسار (ب) هو المسار الحقيقي للمنتج). |
| Media Engine (توليد/ربط الصور) | عقد جاهز: `asset://<id>` ← مرحلة `media` في الـpipeline | `docs/…/MEDIA-ENGINE.md`, `pipeline.mjs` | منفَّذ (المرحلة 1)؛ **المولّد المستهلِك للعقد هو الفجوة التي سدّها هذا العمل**. |

**الخلاصة الصادقة:** لم يوجد «AI Website Generator» ولا «Static Site Compiler» ولا «Website Reader» خادمي بالمعنى الذي ورد في التفويض. الموجود: محرّر/مُصيِّر عميل-فقط (مكتمل)، قارئ متصفحي، أدوات ذكاء مساعدة، ومسار نشر ثابت مكتمل. لذلك **لم نُعِد بناء المحرّر ولا المُصيِّر** (قاعدة «لا إعادة بناء بلا سبب موثَّق»)، بل أضفنا الطبقة الخادمية الناقصة وربطناها بالمسار الحقيقي.

**سبب إضافة مُصرِّف جديد بدل استدعاء `PB.fullHtml` في الخادم:** (1) يحتاج DOM (`DOMParser`) غير متوفر في Node بلا متصفح كامل؛ (2) يخرج RUNTIME_JS ضخماً وارتباطات متجر (Supabase/products) لا تنطبق على موقع عميل عام؛ (3) إخراج صفحات بلا JavaScript وبلا طلبات خارجية أسهل أمنياً وأسرع. **التوافق محفوظ:** صفحات المستند بصيغة المطوّر نفسها، وتم اختبار أنها تُفتح في **المُصيِّر الحقيقي** (`PB.fullHtml` في Chromium) — اختبار S10.

## 2) ما أُضيف (كله تحت `platform/core/src/siteengine/`)

| الملف | الدور |
|---|---|
| `schema.mjs` | **SiteDocument** (صيغة واحدة للمسارات الثلاثة) + `validateDocument` (حدود: 30 صفحة/60 قسماً/40 عنصراً/عمق 14/2MB؛ أنواع عناصر من قائمة المطوّر الحقيقية؛ يُسقط مفاتيح `on*`/`js`؛ يرفض `javascript:` في الروابط ومفاتيح `__proto__`) + `documentFromFreeformPage` (تبنّي صفحة مطوّر جاهزة). |
| `blueprint.mjs` | عقد **Blueprint** بين النموذج والمحرّك (JSON فقط، لا HTML/CSS/JS) + `validateBlueprint` + قوالب أقسام ثابتة (hero/features/stats/faq/cta/contact/list/text) ⇒ مخرجات النموذج لا تصل الصفحة إلا كنص مُهرَّب. |
| `llm.mjs` | `localProvider` (حتمي بلا شبكة وبلا ذكاء — يُوسَم `local-deterministic` صراحةً) + `aiProxyProvider` (محوّل لدالة `platform/functions/ai` الموجودة: `{token, kind:"text", parts, cfg}`؛ `fetch` محقون؛ مرجع الموقع يُمرَّر داخل `<reference_data>` مع تعليمة عدم اتباع ما بداخله). |
| `reader.mjs` | **Website Reader خادمي**: SSRF (مخطط/بيانات اعتماد/منفذ/localhost/حلّ DNS لكل عنوان بـ`isBlockedIp`/إعادة توجيه يدوية ≤3 مع إعادة فحص كل قفزة)، حدّ حجم، HTML فقط، يستخرج **بنية فقط** (قائمة/عناوين ≤80 حرفاً/ألوان/خطوط/لغة) + إشعار حقوق. |
| `compile.mjs` | **Static Site Compiler**: مستند ← `index.html`/`<slug>/index.html` + `assets/site.css` (RTL/LTR، تجاوب 1024/720 من قيم d/t/m) + `404.html` + `robots.txt` + `sitemap.xml` (عند `baseUrl`). بلا JS وبلا طلبات خارجية؛ HTML المُدخَل يمرّ من منقّي القائمة البيضاء نفسه الخاص باستيراد WordPress. تقرير صريح بما لا يُصرَّف. |
| `ops.mjs` | عمليات التحرير بمعرّفات (set_text/set_widget/add|remove|move_section/add|remove_widget/add|remove_page/set_meta/set_site/replace_section)، ذرّية، مفاتيح `set` من قائمة بيضاء، حدّ 50 عملية. |
| `templates.mjs` | قوالب بدء (landing/store/services/restaurant) + تبنّي قوالب المطوّر الحقيقية. |
| `engine.mjs` | المحرّك: create(ai/template/manual)، patch (قفل + `baseRev` ⇒ 409)، regenerateSection، undo (لقطات 10)، preview، **publish** (مستند ← ZIP ← `importProject` ← تخزين الرفع ← `jobs.enqueue` — **نفس مسار `/deployments`**)، status، history. |
| `routes.mjs` | `/v1/projects/:id/site/**` بأسلوب `api.mjs` (معدّل معدّل الطلبات، عزل بالمالك مرتين). |
| `zipwrite.mjs` | كاتب ZIP حتمي (ترتيب أبجدي + تاريخ ثابت). |

## 3) الرحلة المختبَرة (الأدلة)
`node --test platform/core/test/siteengine-journey.test.mjs` — **11 اختبار، 11 ناجح، 0 فشل، 0 تخطٍّ** (التنفيذ عبر `boot()`: حالة وتخزين على القرص + JWT حقيقي + خادم HTTP محلي + طابور مهام + pipeline + hosting):

| # | ما يُثبته |
|---|---|
| S1 | **وصف ← إنشاء ← معاينة ← نشر ← الموقع يُخدَم عبر HTTP (RTL، CSS، صفحة ثانية، 404) ← تحرير (نص خبيث يُهرَّب) ← إعادة نشر ← `status.dirty` يتحوّل ← `/versions` ← `/rollback` يعيد النسخة الأولى فعلاً** |
| S2 | مساران آخران: **قالب** (مطعم) و**يدوي** (فرنسي LTR + إضافة عناصر وصفحة) يُنشران عبر المسار نفسه؛ بنية المستند واحدة لكل المسارات ونفس المُصرِّف |
| S3 | **العزل**: 8 نقاط نهاية يستدعيها مستخدم آخر ⇒ 404 بلا تسريب؛ مشروعان يُنشران ولا يختلط محتواهما؛ تعديل A لا يمسّ B؛ بلا توكن ⇒ 401 |
| S4 | **الأمان**: مخرجات نموذج خبيثة (script/onerror/javascript:/svg/slug `../`/نوع قسم `__proto__`) لا تصل المخرج؛ 9 عمليات حقن مرفوضة؛ الدفعة ذرّية؛ حدود (51 عملية، 25000 حرف، 31 صفحة، `__proto__`)؛ HTML مخصص يُنقّى (script/form/iframe/javascript:)؛ صور `javascript:` تُرفض عند الاستقبال والمصادر غير الصالحة تُسقط مع تحذير |
| S5 | **SSRF/القارئ**: 16 رابطاً ممنوعاً (localhost، 127.0.0.1، ::1، 10.x، 192.168.x، 169.254.169.254، 0.0.0.0، DNS يشير لداخلي، DNS rebinding (عنوانان أحدهما خاص)، ftp/file، بيانات اعتماد، منفذ 8443، لا يُحلّ، .internal/.localhost)؛ إعادة توجيه إلى 127.0.0.1 تُمنع **دون جلب الهدف**؛ حلقة توجيه؛ غير HTML؛ >1.5MB؛ 500؛ **لا نسخ لنص الفقرات**؛ حقن موجَّه في المرجع لا يُنفّذ ولا يُحرّك نشراً |
| S6 | محوّل الذكاء: شكل الطلب (`kind:"text"`, JSON mime, غلاف `<reference_data>`)، 402⇒`ai_no_credits`، 502، JSON تالف، عدم تهيئة؛ مخرجات خبيثة تُنقّى؛ **فشل التوليد لا يترك موقعاً نصف مكتمل** |
| S7 | تزامن: طلبان بنفس `baseRev` ⇒ 200 و409؛ ثلاث كتابات متوازية بلا `baseRev` تُسلسَل ولا تضيع؛ إعادة توليد قسم؛ undo؛ سجل التاريخ |
| S8 | **نشر مرفوض** عند وجود `asset://` بلا Media Engine (لا مراجع مكسورة)؛ نشر ناجح مع **نطاق مخصص** (يُسجَّل بانتظار التحقق) و`sitemap.xml`/`robots.txt` بعنوان الأساس؛ `baseUrl` خبيث مرفوض؛ مسار الصور مع Media Engine محقون |
| S9 | **قوالب «مطوّر الصفحات» الحقيقية**: 46 قالباً من 47 صفحة تُقبل في المستند؛ 1 مرفوض (`web-business.json` بصيغة غلاف متعدد الصفحات)؛ 27 ملفاً ليست صفحات (صيغ أخرى) |
| S10 | **المُصيِّر الحقيقي `PB.fullHtml` في Chromium** يفتح صفحة AI وصفحة قالب مُولَّدتين بلا أخطاء (أقسامها كلها حاضرة) |
| S11 | الـZIP المولَّد حتمي (بايت-ببايت) ويجتاز `importProject` نفسه (`supported`, `kind: static`) |

الحزمة الكاملة لـ`platform/core` (`node --test test/*.test.mjs` وقت الكتابة): **204 اختباراً، 197 ناجحاً، 7 فاشلة — كلها `I1…I7` في `wordpress-import.test.mjs` (مسار استيراد WordPress الذي يُعمَل عليه بالتوازي ولم يكتمل وقتها)، لا علاقة لها بهذا المحرّك**؛ لا فشل في أي اختبار آخر (الـ11 هنا ناجحة).

## 4) ما كان موجوداً مقابل ما أُكمل وما أُصلح
- **موجود وبقي كما هو (لم يُلمَس):** المحرّر والمُصيِّر الأصلي، PBGen، PBClone، الوسيط `platform/functions/ai`، Media Engine، مسار النشر (importProject/jobs/pipeline/hosting/edge/الموزّع).
- **أُكمل (جديد):** مولّد مواقع خادمي بعقد صارم، قارئ مواقع خادمي آمن، مُصرِّف ثابت بلا DOM، محرّك تحرير بعمليات، ربط كامل بالنشر، القالب واليدوي بنفس البنية.
- **أُصلح أثناء الاختبار (أخطاء وجدتها بنفسي):** (1) إعادة النشر كانت تفشل `bad_subdomain: address_taken` لأن النشر الثاني يعيد تخصيص العنوان نفسه ⇒ المحرّك يمرّر `subdomain/customDomain` في أول نشر فقط؛ (2) القارئ كان يفوّت `<title>` لأن الـtokenizer يعدّه rawtext؛ (3) رفض مبكر مبالغ فيه لأي نص يحوي «javascript:» (حتى كنثر) ⇒ حُصر الرفض بمفاتيح الروابط (`link/src/href/url`) والنص يُهرَّب عند التصريف؛ (4) حدود المستند ضيّقة على قوالب المطوّر الحقيقية (عمق/أعمدة) ⇒ رُفعت بعد قياسها على 47 قالباً.

## 5) حدود وما لم يُختبَر (بصدق)
1. **لم يُستدعَ أي نموذج ذكاء حقيقي.** `aiProxyProvider` مُختبَر بـ`fetch` محقون فقط؛ جودة تصميم/نص ما يولّده Gemini، ومعدّل التزامه بالعقد الصارم، وتكلفته — **غير مقيسة**. `localProvider` يخرج هيكلاً عاماً من كلمات مفتاحية (ليس ذكاءً).
2. **لم يُختبَر القارئ على الإنترنت الحقيقي** (fetch/DNS محقونان). لا يُنفّذ JavaScript؛ مواقع SPA ستعطي بنية فارغة تقريباً (لا لقطات Playwright خادمية هنا).
3. **صور الذكاء:** مسار `image.prompt → images.generate → asset://` مُختبَر بحقن (مولّد ومرحلة media مزيّفان)؛ **لم يُجرَّب Media Engine الحي**. بلا Media Engine تُحذف الصور مع ملاحظة، ولا يُنشر موقع بمراجع `asset://` (يرفض `media_unavailable`).
4. **المُصرِّف الثابت يدعم 13 نوع عنصر من 43** (heading,text,image,button,iconbox,bullets,accordion,counter,spacer,divider,html,contact,anchor). **قوالب المطوّر المتبنّاة تُصرَّف جزئياً:** عبر الـ46 قالباً سُجِّل **263 عنصراً حراً مطلقاً** (`free:*` — تخطيط canvas) و**241 عنصراً قياسياً** غير مدعوم (أكثرها products 39، sfoot 36، countdown 30، coupon 29، shopcats 28) تُسقط من المخرج وتُدرج في `report.unsupported`. أي أن **«تبنّي قالب مطوّر كما هو ثم نشره ثابتاً» ليس بجودة العرض الأصلي**؛ المسار المدعوم بالكامل هو المستندات المولَّدة (AI/قوالب البدء/اليدوي) التي تُنتج عناصر من المجموعة المدعومة. للاقتراب من عرض المطوّر الأصلي يلزم إما تشغيل `PB.fullHtml` في متصفح خادمي (Playwright) أو توسيع المُصرِّف — **غير منفَّذ**.
5. **نموذج الاتصال (contact) غير مدعوم ثابتاً:** يُستبدل بروابط واتساب/هاتف/بريد من `site.contact` مع تحذير (لا يوجد خلفية لاستقبال النماذج في النشر الثابت).
6. **لم تُختبَر واجهة المحرّر نفسها (اللوحة/Freeform Builder) بتحرير بشري** على المستند المولَّد؛ المثبَت أن `PB.fullHtml` يفتحه بلا أخطاء وأن بنيته بنية المطوّر. لم يُلمس `admin.html` (مجمَّدة).
7. **الوصل في `api.mjs` غير منفَّذ** (خارج النطاق بقرار المهمة) ⇒ نقاط `/site/**` **غير مكشوفة بعد** في الـAPI الحي؛ الاختبار يمرّ عبر موجِّه يستعمل API الحقيقي للمصادقة/الملكية ثم `createSiteRoutes`. لا اختبار HTTP مباشر لهذه المسارات حتى الوصل.
8. **التزامن داخل عملية واحدة** (قفل في الذاكرة + `baseRev`): لا يحمي عند تعدد نسخ الخادم؛ يلزم compare-and-set في `state` عند التوسّع.
9. **القياس/الرصيد:** استدعاءات الذكاء تُحاسَب في دالة `ai` (saas_ai_charge) عند الاستعمال الحقيقي؛ لا قياس لعمليات `site/*` في `metering` الخاص بـCore (لم يُضَف).
10. **النطاق المخصص:** يُسجَّل بانتظار التحقق (DNS/SSL بالمحاكاة المحلية)؛ لا نطاق حقيقي جُرِّب. الموقع المنشور على نطاق SABYOR (`*.sabyor.com`) مُختبَر عبر hosting المحلي، لا عبر الموزّع الحي في هذا الاختبار (الموزّع الحي ثبتت سلامته في EG3/EG4 لمسار `core:`).
11. **حدود الحجم:** الصفحة ≤1MB، المستند ≤2MB، ZIP ضمن حدود الاستيراد؛ لم تُقَس أحمال كبيرة (مئات الصفحات).

## 6) الوصل المطلوب في `api.mjs` (لم يُنفَّذ)
```js
// أعلى api.mjs
import { createSiteRoutes } from "./siteengine/routes.mjs";
// داخل createApi(...) — يتطلب تمرير siteEngine = createSiteEngine({ state, storage, jobs, llm, reader, images, mediaReady })
const siteRoutes = createSiteRoutes({ engine: siteEngine });
// داخل route() بعد: const p = await projectOf(seg[2], who.sub), id = p.id, sub = seg[3];
if (sub === "site") return await siteRoutes({ req, who, p, seg, acct, mplan, rate });
```
وفي `core.mjs`: إنشاء `siteEngine` بعد `jobs` وتمريره إلى `createApi`. ثم إضافة رموز الحالة: `bad_document|bad_op|bad_blueprint|bad_template|bad_url|blocked_host|rev_conflict|site_not_found|site_rejected|media_unavailable|ai_*` إلى `STATUS_BY_CODE` (وإلا تُرجَع 400/500 افتراضياً).

## 7) الخلاصة
الحلقة **وصف ← مستند ← تحرير ← معاينة ← نشر عبر المسار الحقيقي ← تحديث/تراجع** تعمل ومُختبَرة محلياً لمسارات AI والقالب واليدوي بنفس المحرّك. ما يمنع إعلان «المرحلة الأولى مغلقة»: **(أ)** لا ذكاء حقيقي مجرَّب، **(ب)** `/site/**` غير موصولة في الـAPI، **(ج)** المُصرِّف يغطي 13/43 نوع عنصر ولا يعرض تخطيط canvas، **(د)** لا اختبار حي للقارئ ولا Media Engine ولا محرّر بشري. هذه النقاط تُدرَج في التقرير النهائي كما هي.
