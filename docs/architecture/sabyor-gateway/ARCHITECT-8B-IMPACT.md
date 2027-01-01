# Architect 8B — أثر الرموز (Tokens) والمتغيّرات (Variants) على SiteDocument والمُصرِّف وBuilder

**الحالة:** منجز ومختبَر محلياً (بلا شبكة/مفتاح/نشر). الاختبار: `platform/core/test/architect-8b.test.mjs` (5/5).

## الاكتشافات (ما فُحص فعلاً في الكود)

| # | الاكتشاف | الأثر | المعالجة |
|---|----------|-------|----------|
| 1 | `cleanTheme` كان يُسقط أي مفتاح غير معروف في `site.theme` بصمت | رمز تصميم يُكتب فيُحذف دون خطأ | `theme` صار مغلقاً: `primary, accent, bg, text, dark, font, tokens, direction`؛ و`set_site` يرفض مفتاحاً/قيمة خارج القوائم (`THEME_KEYS`, `badTokens`) |
| 2 | `PB.migrate` في Builder يحفظ المفاتيح المجهولة في الصفحة/القسم/العمود/الودجت | مفتاح `variant` يبقى عبر الحفظ لكنه لا يؤثر | موثَّق؛ اختبار 8B.1 |
| 3 | **Builder لا يقرأ `site.theme` إطلاقاً** | أي رمز يعيش فقط في `theme` يضيع عند أول حفظ من Builder (الصفحة تصير `pb:true`) | **مبدأ التجسيد:** تُسجَّل الرموز في `theme.tokens/direction` للتوثيق، وتُجسَّد وقت التوليد في خصائص Builder الأصلية (`fs, pad, gap, rad, shadow, w, va, rev, cw, al`) ⇒ تبقى بعد الحفظ (8B.2/8B.3) |
| 4 | المُصرِّف الثابت كان يتجاهل `gap/va/rev` للقسم و`w<100` للعمود | اختلاف بين المعاينة (Builder) والموقع المنشور | صار يحترمها (عمود بنسبة: `flex:0 1 calc(W% − فجوة)` مع رجوع لوح/هاتف؛ `justify-content:center` للأعمدة الجزئية) |
| 5 | لا ظل/محاذاة أيقونة/حجم خط أساسي في المُصرِّف الثابت | اختلاف رموز `shadow` و`al` | أُضيفت (`SHADOW_CSS`)؛ خط الجسم يتبع `tokens.scale` فقط عند وجود `direction` (وإلا 16px كما كان) |
| 6 | لا نقطة كسر لشاشة كبيرة | هوامش فارغة على 1920px | `@media(min-width:1600px)` ⇒ `cw:1140` يصير 1320 |
| 7 | لا احترام `prefers-reduced-motion` للتحويم | حركة رغم تفضيل المستخدم | انتقال التحويم يُعرَّف فقط ضمن `no-preference`، و`reduce` يعطّل كل انتقال |

## الأثر حسب الطبقة
- **SiteDocument/Schema:** حقلان مغلقان جديدان (`theme.tokens`, `theme.direction`)، و`variant` نص قصير على القسم في Blueprint. لا تغيير في `validateDocument`.
- **المُصرِّف (`compile.mjs`):** كما في 4–7؛ السلوك الافتراضي (بلا `direction`) مطابق لما قبل 8C (اختبار 8B.5).
- **Builder (المتجر المنسوخ):** **لم يُعدَّل**. كل ما نولّده يستعمل خصائص يفهمها أصلاً؛ لذا يبقى قابلاً للتحرير (اختبار 8C.3: `sanitizePbPage(...).removed === 0` لكل متغيّر).
- **Blueprint/Architect:** `sectionToDoc` يستقبل `design` ويترجمه؛ النموذج لا يختار الرموز (يختارها النظام من Direction).

## ما لم يُثبَت
- لم يُفتح Builder حقيقي في متصفح لتحرير قسم متغيّر وحفظه (الإثبات على مستوى `PB.migrate` + `renderPbPage` في node:vm).
- لا قياس Lighthouse/CWV (فئة P).
