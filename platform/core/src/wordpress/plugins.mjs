/* تحليل إضافات WordPress: يصنّف كل إضافة معروفة إلى (direct: بياناتها تُنقل، rebuilt: تُعاد بناؤها جزئياً، replace: بديلها داخل SABYOR، unnecessary: لا حاجة لها في موقع ثابت، unsupported: لا بديل آلي، unknown: تحتاج مراجعة).
   لا يدّعي تحويلاً لم يحدث: كل حالة مرتبطة بسلوك المحوّل الفعلي (مثلاً Yoast = direct لأن الحقول تُقرأ فعلاً في seoFromMeta). */
export const PLUGIN_CATALOG = Object.freeze({
  // SEO — البيانات تُنقل
  "wordpress-seo": { name: "Yoast SEO", status: "direct", area: "seo", note: "العناوين والأوصاف وnoindex والكانونيكال تُنقل لكل صفحة." },
  "wordpress-seo-premium": { name: "Yoast SEO Premium", status: "direct", area: "seo", note: "كما Yoast؛ قواعد إعادة التوجيه المدفوعة تحتاج مراجعة يدوية." },
  "seo-by-rank-math": { name: "Rank Math", status: "direct", area: "seo", note: "العناوين والأوصاف وnoindex والكانونيكال تُنقل." },
  "all-in-one-seo-pack": { name: "All in One SEO", status: "direct", area: "seo", note: "العناوين والأوصاف تُنقل." },
  "wp-seopress": { name: "SEOPress", status: "direct", area: "seo", note: "العناوين والأوصاف وnoindex تُنقل." },
  // منشئو الصفحات
  "elementor": { name: "Elementor", status: "rebuilt", area: "builder", note: "الأدوات الأساسية (عنوان/نص/صورة/زر/أيقونات/فيديو/تبويبات…) تُحوَّل إلى HTML؛ الأدوات المتقدمة تُحذف ويُبلَّغ عنها." },
  "elementor-pro": { name: "Elementor Pro", status: "rebuilt", area: "builder", note: "أدوات Pro (نماذج، قوائم ديناميكية، قوالب) لا تُحوَّل آلياً." },
  "js_composer": { name: "WPBakery", status: "rebuilt", area: "builder", note: "الأكواد المختصرة تُنزع ويُحفظ النص الداخلي؛ التخطيط يُعاد بناؤه." },
  "divi-builder": { name: "Divi Builder", status: "rebuilt", area: "builder", note: "الأكواد المختصرة تُنزع ويُحفظ النص؛ التخطيط يُعاد بناؤه." },
  "beaver-builder-lite-version": { name: "Beaver Builder", status: "rebuilt", area: "builder", note: "يُستخرج المحتوى المقدَّم فقط." },
  "siteorigin-panels": { name: "SiteOrigin Page Builder", status: "rebuilt", area: "builder", note: "يُستخرج المحتوى المقدَّم فقط." },
  "kadence-blocks": { name: "Kadence Blocks", status: "rebuilt", area: "builder", note: "الكتل المخزَّنة كـHTML تُحفظ؛ الديناميكية منها لا." },
  "ultimate-addons-for-gutenberg": { name: "Spectra", status: "rebuilt", area: "builder", note: "الكتل المخزَّنة كـHTML تُحفظ." },
  // نماذج
  "contact-form-7": { name: "Contact Form 7", status: "replace", area: "forms", sabyor: "SABYOR Form", note: "النموذج لا يُنقل؛ أعد بناءه في SABYOR Form (حقوله مسرودة في التقرير)." },
  "wpforms-lite": { name: "WPForms", status: "replace", area: "forms", sabyor: "SABYOR Form", note: "أعد بناء النموذج في SABYOR Form." },
  "ninja-forms": { name: "Ninja Forms", status: "replace", area: "forms", sabyor: "SABYOR Form", note: "أعد بناء النموذج في SABYOR Form." },
  "fluentform": { name: "Fluent Forms", status: "replace", area: "forms", sabyor: "SABYOR Form", note: "أعد بناء النموذج في SABYOR Form." },
  "formidable": { name: "Formidable Forms", status: "replace", area: "forms", sabyor: "SABYOR Form", note: "أعد بناء النموذج في SABYOR Form." },
  "gravityforms": { name: "Gravity Forms", status: "replace", area: "forms", sabyor: "SABYOR Form", note: "أعد بناء النموذج في SABYOR Form." },
  // تجارة
  "woocommerce": { name: "WooCommerce", status: "replace", area: "commerce", sabyor: "SABYOR Commerce", note: "المنتجات والطلبات لا تُستورد هنا؛ تُنقل إلى SABYOR Commerce عبر مسار استيراد المتجر." },
  "easy-digital-downloads": { name: "Easy Digital Downloads", status: "replace", area: "commerce", sabyor: "SABYOR Commerce", note: "نقل يدوي." },
  // أداء/كاش/أمان/نسخ احتياطي: لا حاجة في موقع ثابت
  "wp-super-cache": { name: "WP Super Cache", status: "unnecessary", area: "performance", note: "الموقع ثابت وموزَّع عبر الحافة." },
  "w3-total-cache": { name: "W3 Total Cache", status: "unnecessary", area: "performance", note: "غير لازمة." },
  "litespeed-cache": { name: "LiteSpeed Cache", status: "unnecessary", area: "performance", note: "غير لازمة." },
  "wp-rocket": { name: "WP Rocket", status: "unnecessary", area: "performance", note: "غير لازمة." },
  "autoptimize": { name: "Autoptimize", status: "unnecessary", area: "performance", note: "غير لازمة." },
  "wp-fastest-cache": { name: "WP Fastest Cache", status: "unnecessary", area: "performance", note: "غير لازمة." },
  "wordfence": { name: "Wordfence", status: "unnecessary", area: "security", note: "لا PHP ولا قاعدة بيانات على الواجهة المنشورة." },
  "sucuri-scanner": { name: "Sucuri", status: "unnecessary", area: "security", note: "غير لازمة." },
  "better-wp-security": { name: "iThemes Security", status: "unnecessary", area: "security", note: "غير لازمة." },
  "updraftplus": { name: "UpdraftPlus", status: "unnecessary", area: "backup", note: "النسخ الاحتياطي تتولاه المنصة (إصدارات + تراجع)." },
  "duplicator": { name: "Duplicator", status: "unnecessary", area: "backup", note: "غير لازمة." },
  "all-in-one-wp-migration": { name: "All-in-One WP Migration", status: "unnecessary", area: "backup", note: "صيغة .wpress غير مدعومة؛ استعمل تصدير WXR أو ZIP+SQL." },
  "wp-smushit": { name: "Smush", status: "unnecessary", area: "media", note: "الصور تُخدَم كما هي." },
  "imagify": { name: "Imagify", status: "unnecessary", area: "media", note: "غير لازمة." },
  "ewww-image-optimizer": { name: "EWWW", status: "unnecessary", area: "media", note: "غير لازمة." },
  "akismet": { name: "Akismet", status: "unnecessary", area: "comments", note: "التعليقات لا تُستورد." },
  "disqus": { name: "Disqus", status: "unsupported", area: "comments", note: "التعليقات لا تُنقل." },
  // تحليلات وتتبع
  "google-site-kit": { name: "Site Kit", status: "replace", area: "analytics", sabyor: "إعدادات التتبع", note: "أضف معرّف التتبع يدوياً في إعدادات الموقع." },
  "google-analytics-for-wordpress": { name: "MonsterInsights", status: "replace", area: "analytics", sabyor: "إعدادات التتبع", note: "أضف معرّف التتبع يدوياً." },
  "duracelltomi-google-tag-manager": { name: "GTM4WP", status: "replace", area: "analytics", sabyor: "إعدادات التتبع", note: "أضف حاوية GTM يدوياً." },
  // عروض/لغات/عضويات
  "revslider": { name: "Slider Revolution", status: "unsupported", area: "slider", note: "السلايدر لا يُحوَّل؛ يُحذف ويُبلَّغ عنه." },
  "smart-slider-3": { name: "Smart Slider 3", status: "unsupported", area: "slider", note: "السلايدر لا يُحوَّل." },
  "ml-slider": { name: "MetaSlider", status: "unsupported", area: "slider", note: "السلايدر لا يُحوَّل." },
  "sitepress-multilingual-cms": { name: "WPML", status: "unsupported", area: "i18n", note: "تعدد اللغات يحتاج استيراداً لكل لغة على حدة." },
  "polylang": { name: "Polylang", status: "unsupported", area: "i18n", note: "تعدد اللغات يحتاج استيراداً لكل لغة على حدة." },
  "memberpress": { name: "MemberPress", status: "unsupported", area: "membership", note: "المحتوى المحمي بعضوية لا يُنقل." },
  "buddypress": { name: "BuddyPress", status: "unsupported", area: "community", note: "لا مكافئ." },
  "learnpress": { name: "LearnPress", status: "unsupported", area: "lms", note: "لا مكافئ." },
  "bbpress": { name: "bbPress", status: "unsupported", area: "community", note: "لا مكافئ." },
  "redirection": { name: "Redirection", status: "direct", area: "redirects", note: "قواعد التحويل النصية تُقرأ من التفريغ إن توفّر جدولها وتُدرج في إعادة التوجيه." },
  "safe-redirect-manager": { name: "Safe Redirect Manager", status: "rebuilt", area: "redirects", note: "أعد إدخال القواعد يدوياً." },
  "advanced-custom-fields": { name: "ACF", status: "rebuilt", area: "fields", note: "الحقول المخصصة لا تُعرض؛ ما كان داخل المحتوى يُحفظ." },
  "classic-editor": { name: "Classic Editor", status: "direct", area: "editor", note: "المحتوى الكلاسيكي يُحوَّل بفقرات تلقائية." },
});
export const STATUSES = ["direct", "rebuilt", "replace", "unnecessary", "unsupported", "unknown"];

export function analyzePlugins(slugs, { generator = "", contentFlags = {} } = {}) {
  const out = [], seen = new Set();
  for (const raw of slugs) { const slug = String(raw).toLowerCase().replace(/\.php$/, "").split("/")[0]; if (!slug || seen.has(slug)) continue; seen.add(slug); const c = PLUGIN_CATALOG[slug]; out.push(c ? { slug, ...c } : { slug, name: slug, status: "unknown", area: "unknown", note: "إضافة غير معروفة: راجع وظيفتها يدوياً." }); }
  // إشارات من المحتوى (حتى عند غياب قائمة الإضافات): Elementor/Divi/WPBakery...
  for (const [slug, hit] of Object.entries(contentFlags)) if (hit && !seen.has(slug) && PLUGIN_CATALOG[slug]) { seen.add(slug); out.push({ slug, ...PLUGIN_CATALOG[slug], detectedFrom: "content" }); }
  return out;
}
