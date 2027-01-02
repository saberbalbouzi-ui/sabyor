# حزمة اختبار Gemini الخارجية — SABYOR AI Website Architect

> **داخلي، سرّي.** تحمل المواصفة الكاملة التي سيرسلها Architect إلى النموذج (أسرار عمل المنصة). المستودع **عام حالياً**، لذلك `.gitignore` هنا يمنع التزام `system.txt` و`prompt.txt` والاستجابات الخام؛ تُولَّد محلياً بأمر واحد. لا تلصقها في أي مكان غير أداة الاختبار التي تختارها ولا تشاركها.
>
> **الغرض:** تحسين البرومبت قبل إدخال مفتاح Gemini في SABYOR. **لا مفتاح حقيقي هنا**، ولا شبكة، ولا تعديل لأي ملف منتج. الهدف النهائي تحسين محرك SABYOR نفسه، لا بناء تجربة Gemini موازية.

## 1) ما في المجلد
| الملف | الوصف |
|---|---|
| `export.mjs` | يصدّر آلياً من Prompt Engine (لا نسخ يدوي). `--check` يكشف الانحراف؛ `--out <مجلد>` يكتب في مكان آخر |
| `exports/<case>/` | `system.txt` · `prompt.txt` · `schema.json` · `meta.json` لكل حالة (السطران الأولان مُتجاهَلان في git) |
| `system.txt` `prompt.txt` `schema.json` `meta.json` | الحالة الافتراضية (الأولى) للتجربة السريعة؛ `meta.json` فهرس كل الحالات وبصماتها |
| `test-cases/` | 6 حالات خيالية: مطعم (ع) · متجر (ف) · فندق (إ) · عقار (ع) · عمارة (ف) · مصوّرة/معرض أعمال (ع) |
| `compare.mjs` | يقارن استجابة خارجية بما يفعله SABYOR فعلاً ويكتب تقريراً آلياً |
| `selftest.mjs` | يثبت الأداة ذاتياً باستجابات **محاكاة** (لا علاقة لها بجودة Gemini) |
| `EVALUATION.md` | معايير التقييم الآلي والبشري |
| `results/` | الاستجابات وتقاريرها (انظر `results/README.md`) |

## 2) التوليد والتحقق من التطابق
```bash
cd platform/core
node architect/reference/gemini-external-test/export.mjs          # يكتب exports/ والملفات العلوية
node architect/reference/gemini-external-test/export.mjs --check  # ✓ إن طابق القرص المحرك الحالي، وإلا يفشل ويسمّي الملف
node --test test/architect-external-package.test.mjs              # يثبت التطابق الحرفي مع A.createArchitectService().generate
```
كل `meta.json` يحمل: `promptVersion`، `layerVersions`، `pipelineVersion`، بصمة المعجم `manifest.hash`، الملف الشخصي للمجال، الاتجاه البصري، الصفحات المتوقعة، وبصمات SHA-256 لـ`system` و`prompt` و`schema` و`specHash`. أعد التصدير بعد أي تعديل على Prompt Engine؛ الاستجابات المُنتَجة من إصدار أقدم تُوسَم `stale_spec`.

## 3) تجربة حالة مع Gemini خارج المنصة (مثال: `restaurant`)
1. افتح Google AI Studio (أو أي أداة تتيح System Instructions) **بحسابك أنت** — لا مفاتيح في هذا المستودع.
2. **System instructions** ← الصق `exports/restaurant/system.txt` كاملاً بلا تعديل.
3. **Structured output / JSON schema** (إن توفّر) ← الصق `exports/restaurant/schema.json`. إن رفضته الأداة بسبب الصيغة فجرّب بدونه واكتب ذلك في `notes` — صيغة المخطط **لم تُتحقَّق** بعد مع Gemini حقيقي (أحرف `type` الصغيرة و`minItems/maxItems/enum`).
4. **الإعدادات** (سجّلها في `run.json`): `responseMimeType: application/json`؛ `temperature` جرّب 0.4 و0.7 و1.0 (القيمة الموروثة من المحرك القديم 0.7)؛ `maxOutputTokens` 8192 أولاً (الاقتطاع `MAX_TOKENS` يُرفض في المنصة ويجب تسجيله).
5. **رسالة المستخدم** ← الصق `exports/restaurant/prompt.txt` كاملاً، ثم Run.
6. احفظ الاستجابة **كما هي بلا أي تحرير** في `results/restaurant/2027-01-03-aistudio-1.raw.txt`، وانسخ `results/run.template.json` إلى `…-1.run.json` واملأه (`specHash` من `exports/restaurant/meta.json`).
7. شغّل: `node architect/reference/gemini-external-test/compare.mjs --case restaurant --run architect/reference/gemini-external-test/results/restaurant/2027-01-03-aistudio-1.raw.txt`
8. إن فشل الخط (V1–V8) ينتج `…repair-prompt.txt`: هذه هي الرسالة الثانية التي كانت المنصة سترسلها (محاولة إصلاح واحدة فقط). أرسلها في نفس المحادثة ثم احفظ الرد في `…-1.repair.raw.txt` وأعد الأمر — يستعمل الردّين كما تفعل المنصة.
9. املأ `…-1.human.md` (8 معايير)، وكرّر للحالات الست (بنفس الإعدادات، ثم بإعدادات أخرى). ثم `compare.mjs --summary` ⇒ `results/SUMMARY.md`.

## 4) ما الذي يقيسه الاختبار
فهم النشاط والجمهور · جودة الاستراتيجية · اختيار الصفحات والأقسام · تميّز التصميم بين النماذج · جودة النص وملاءمته · التناسق · الالتزام بالمخطط · عدم اختلاق معلومات (`expectations.mustNotInvent` في كل `meta.json`) · عدم إنتاج HTML/CSS/JS/روابط · توافق الناتج مع Compiler وBuilder. التفصيل في `EVALUATION.md`.

## 5) الفروق بين الاختبار الخارجي والتنفيذ داخل SABYOR (مهم قبل الاستنتاج)
| البند | داخل SABYOR | الاختبار الخارجي |
|---|---|---|
| نص الرسائل | `system`/`prompt`/`schema` من `buildSpec` | **مطابق حرفياً** (اختبار EXT.3 عبر `generate` الحقيقي) |
| استدعاء النموذج | مزوّد Gemini غير مبني بعد (المرحلة الأخيرة): صيغة `systemInstruction`/`responseSchema` وتكييف المخطط **غير محسومين** | أداة المستخدم (AI Studio…): قد تتعامل مع المخطط والإعدادات بشكل مختلف |
| إعدادات التوليد | لا إعدادات Architect محددة بعد (موروثة: 0.7 / 8192 / JSON من المحرك القديم) | تُسجَّل يدوياً في `run.json` |
| محاولة الإصلاح | واحدة تلقائية بـ`<validation_errors>` | يدوية؛ نصها يُلتقط من الخط الحقيقي |
| اسم النشاط ولغة الموقع | تُفرَض من بيانات العميل وتتجاوز ما يكتبه النموذج | تُفرَض في المقارنة أيضاً (`runArchitect` نفسه) |
| الحقائق (هاتف/بريد/عنوان) | رموز `{{fact.*}}` تُحلّ في الخادم | رموز فقط في الاستجابة؛ تُحلّ في المقارنة |
| الاتجاه البصري (`direction`) | يختاره النظام ويُطبَّق بعد الاستجابة | **لا يظهر في البرومبت** (طبقة `<design>` تحمل الطابع واللون فقط) — النموذج لا يعلم به |
| الصور | `imageBrief` فقط؛ التوليد لاحقاً | لا صور؛ يُتحقق من `imageBrief` فقط |
| Builder | يفتح الوثيقة | لا فحص آلي؛ افتحها يدوياً (H7) |
| حارس التسريب | يرفض المخرج كاملاً | نفس الحارس يُستعمل (`prompt_leak_in_output`) |
