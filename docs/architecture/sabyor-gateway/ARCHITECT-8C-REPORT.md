# Architect 8C — Design System v1 + Variants + Presets

**الركيزة:** جودة بصرية وتنوّع حقيقي للمواقع المولَّدة. **القيمة للعميل:** موقعه لا يشبه قوالب متكررة؛ يختلف الشكل (مقياس، استدارة، كثافة، ظل، ترتيب الأقسام) لا اللون وحده. **التكلفة/المخاطر:** لا تبعيات جديدة؛ المخاطرة في أن «الاختلاف» يُحكَم بشرياً (فئة H).

## المنجز
- `siteengine/tokens.mjs`: رموز مغلقة (`scale/radius/density/shadow`) بقيم رقمية، `VARIANTS` مغلقة لكل نوع، أدوات تباين WCAG.
- `architect/design.mjs`: 5 اتجاهات (`classic, editorial, modern, soft, bold`) كبيانات خالصة (رموز + متغيّرات + لوحة ألوان)، `resolveDesign` مغلق يرمي `bad_design` على أي مفتاح/قيمة خارج القوائم، و`checkDesign` يفحص تباين AA لكل زوج نص/خلفية وزر.
- متغيّرات: hero(centered|split|band)، features/cards/testimonials/team(auto|grid3|grid2|list)، steps(auto|row|stack)، gallery(grid3|grid2|wide)، cta(band|card). `hero split` بلا صورة يسقط صراحةً إلى `centered`.
- `design.directions` في كل Profile (والعام): ≥2 اتجاه معروف؛ الدمج يتّحدها؛ المجهول أو المكرر يُرفَض.
- استجابة: هاتف/لوح/مكتب/شاشة كبيرة (1600+)؛ حركة: `reduce` يعطّل الانتقال؛ تركيز مرئي.

## الأدلة
| الفحص | النتيجة |
|-------|---------|
| `test/architect-8c.test.mjs` | 11/11 |
| `test/architect-8b.test.mjs` | 5/5 |
| Core كاملة (وقت الإغلاق) | 413/413 |
| لقطات Playwright: 5 اتجاهات + أساس × (390/768/1280/1920) = 24 تشغيلاً | صفر تجاوز أفقي، صفر صورة مكسورة، صفر خطأ صفحة، h1 واحد، انتقال `0s` تحت reduce |
| `evidence/architect-8c/sheet-desktop.jpg` و`sheet-phone.jpg` + لقطات لوح/شاشة كبيرة | الاتجاهات متمايزة فعلاً في hero وشبكات البطاقات والاستدارة والظل |

المشغّل: `node e2e/design-samples.mjs <out> ar` ثم `e2e/design-shots.cjs <out> <shots>` (عيّنات ثابتة، ليست ناتج نموذج).

## حدود لم تُثبَت
- تقييم «الجمال» والتنوع بشري (H) ⇒ يُراجَع في 8G.
- لا CWV/Lighthouse (P)، ولا فتح Builder حقيقي على كل متغيّر.
- الصور في العيّنات لوحة رمادية موحّدة لا صور حقيقية.
