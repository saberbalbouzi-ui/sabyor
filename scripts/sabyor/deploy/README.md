# حزمة sabyor.com (Cloudflare Pages) — تجهيز بلا نشر

```
python3 scripts/sabyor/deploy/make-package.py       # dist/sabyor-pages/site + dist/sabyor-site.zip (dist/ خارج git)
python3 scripts/sabyor/deploy/verify-package.py     # 42 فحصاً ساكناً (بلا شبكة)
NODE_PATH=/opt/node-tools/node_modules node scripts/sabyor/deploy/test-package.js   # 99 فحصاً بمتصفح حقيقي + اختبار _worker.js
```
- يبني الموقع بـ`SABYOR_BASE=https://sabyor.com` و`SABYOR_PANEL_URL=https://alyssumdz.com/admin.html`، ويبقى التسجيل العام مغلقاً. المخرجات الحية `lp/saber-digital-pro` لا تتغير (`build.py --check` يثبت ذلك).
- يضيف: `robots.txt` و`sitemap.xml` (3 لغات + hreflang) و`404.html` ثلاثي اللغات و`_worker.js` (www ← 301 إلى النطاق الأساسي + رؤوس الأمان والتخزين المؤقت و`noindex` للحساب واللوحة والمعاينات). الصور والخطوط الثابتة تُنسخ من `lp/saber-digital-pro/assets`.

## النشر (يلزمه إذنك)
**sabyor.com يُخدَّم من مشروع Pages اسمه `sabyor-web`** (مرتبط بالمستودع، فرع `main`، أمر البناء `make-package.py` + `verify-package.py`، ويضم النطاقات `sabyor.com` و`www`). المشروع `sabyor` (رفع مباشر) **غير مربوط بالنطاق** ولا يخدم الزوار.
- **إنشاء نشرة جديدة (من أي جلسة أو جهاز برمز Pages:Edit):** `POST /accounts/<id>/pages/projects/sabyor-web/deployments` بحقل `branch=main` ← تبني Cloudflare من آخر إيداع في `main` وتنشر (≈3 دقائق)؛ ثم افحص الصفحات الحية.
- عنوان خدمة Core مضمَّن افتراضياً (`https://core.sabyor.com`)؛ غيّره بمتغير `SABYOR_CORE_URL` عند البناء.
- **التراجع:** Cloudflare Pages ← `sabyor-web` ← Deployments ← الإصدار السابق ← Rollback.
- الدفع إلى `main` لا ينشئ نشرة تلقائياً (لم يُرصد أن الـwebhook يعمل)؛ كل النشرات السابقة أُنشئت بالطريقة أعلاه.
- `deploy.sh` (wrangler) يستهدف المشروع `sabyor` غير المربوط؛ لا تستعمله للنشر الحي.

## ما لا تغطيه الحزمة
Redirect URLs في Supabase (P3)، تحويل `alyssumdz.com/lp/saber-digital-pro/*` (P4.3)، وضع SSL Full (strict)، وفتح التسجيل العام (شروطه: قالبا البريد وSMTP وحماية كلمات المرور المسرَّبة).

## الـCI
`.github/workflows/sabyor-pages.yml`: عند أي تعديل في `scripts/sabyor/**` أو أصول الموقع يبني الحزمة ويفحصها ويختبرها ويرفعها كأرتيفاكت (14 يوماً). **بلا نشر وبلا أسرار**: سياسة المشروع (`scripts/test-workflow-policy.py` W1) تمنع أسرار Cloudflare وأدوات النشر في أي workflow.

## النشر من جهازك
```
export CLOUDFLARE_API_TOKEN=...            # Pages:Edit فقط
export CLOUDFLARE_ACCOUNT_ID=1dffae72b40ca6558da19b84eff8c864
bash scripts/sabyor/deploy/deploy.sh       # يبني ويفحص ثم يطلب منك كتابة deploy قبل النشر، ويفحص النتيجة (200 و301 للـwww وcanonical)
```
