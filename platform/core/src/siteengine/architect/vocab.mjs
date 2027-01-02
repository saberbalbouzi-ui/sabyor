/* مفردات مشتركة ثلاثية اللغات (ar/fr/en): الأهداف، الصفحات، الطوابع، أنواع المواقع، الحقائق، عناوين الوصف. بيانات خالصة بلا منطق ولا شبكة. */
export const t = (ar, fr, en) => ({ ar, fr, en });
export const DIR = Object.freeze({ ar: "rtl", fr: "ltr", en: "ltr" });

export const GOALS = Object.freeze({
  contact: t("أن يتواصل معي الزبائن", "Que les clients me contactent", "Get customers to contact me"),
  inquiry: t("استقبال الاستفسارات", "Recevoir des demandes de renseignements", "Receive inquiries"),
  booking: t("حجز المواعيد أو الطاولات", "Prendre des rendez-vous ou des réservations", "Take appointments or reservations"),
  order: t("استقبال الطلبات عبر التواصل", "Recevoir des commandes par contact direct", "Receive orders through direct contact"),
  visit: t("جلب الزوّار إلى المكان", "Attirer des visiteurs sur place", "Bring visitors to the location"),
  quote: t("طلب عرض سعر", "Recevoir des demandes de devis", "Receive quote requests"),
});
/** صفحات معروفة؛ ما سواها يقبله العميل بمعرّف حرّ ويُعرَض بمعرّفه. VISUAL = صفحات تعتمد على صور من العميل. */
export const PAGES = Object.freeze({
  index: t("الرئيسية", "Accueil", "Home"),
  about: t("من نحن", "À propos", "About"),
  services: t("الخدمات", "Services", "Services"),
  menu: t("القائمة", "Menu", "Menu"),
  products: t("المنتجات", "Produits", "Products"),
  projects: t("المشاريع", "Projets", "Projects"),
  portfolio: t("معرض الأعمال", "Réalisations", "Portfolio"),
  gallery: t("المعرض", "Galerie", "Gallery"),
  team: t("الفريق", "Équipe", "Team"),
  faq: t("أسئلة شائعة", "Questions fréquentes", "FAQ"),
  pricing: t("الأسعار", "Tarifs", "Pricing"),
  booking: t("الحجز", "Réservation", "Booking"),
  contact: t("تواصل معنا", "Contact", "Contact"),
});
export const VISUAL_PAGES = Object.freeze(["projects", "portfolio", "gallery"]);
export const PRESET_LABELS = Object.freeze({
  calm: t("هادئ", "Calme", "Calm"), bold: t("جريء", "Audacieux", "Bold"), elegant: t("أنيق", "Élégant", "Elegant"),
  playful: t("مرح", "Joyeux", "Playful"), corporate: t("مؤسسي", "Institutionnel", "Corporate"), minimal: t("بسيط", "Minimal", "Minimal"),
});
export const SITE_TYPE_LABELS = Object.freeze({
  landing: t("صفحة هبوط واحدة", "Page unique", "Single landing page"), brochure: t("موقع تعريفي", "Site vitrine", "Brochure site"),
  services: t("عرض خدمات", "Présentation de services", "Services showcase"), booking: t("حجز واستقبال طلبات", "Réservation et demandes", "Booking and requests"),
  portfolio: t("معرض أعمال", "Portfolio", "Portfolio"), informational: t("موقع معلوماتي", "Site d'information", "Informational site"), catalog: t("عرض منتجات", "Catalogue de produits", "Product catalog"),
});
export const FACT_LABELS = Object.freeze({
  phone: t("الهاتف", "le téléphone", "phone"), whatsapp: t("واتساب", "WhatsApp", "WhatsApp"), email: t("البريد الإلكتروني", "l'e-mail", "email"),
  address: t("العنوان", "l'adresse", "address"), hours: t("ساعات العمل", "les horaires", "opening hours"), founded_year: t("سنة التأسيس", "l'année de création", "founding year"),
});
export const FACT_PLACEHOLDER_PREFIX = Object.freeze({ ar: "أضف", fr: "Ajoutez", en: "Add" });
export const BRIEF_LABELS = Object.freeze({
  title: t("وصف المشروع", "Description du projet", "Project brief"),
  activity: t("النشاط", "Activité", "Business"), field: t("المجال", "Domaine", "Field"), offers: t("ما يقدّمه", "Ce qu'il propose", "What it offers"),
  audience: t("الجمهور", "Public", "Audience"), region: t("المنطقة", "Zone", "Area"), goal: t("الهدف", "Objectif", "Goal"),
  style: t("الطابع", "Style", "Style"), siteType: t("نوع الموقع", "Type de site", "Site type"), pages: t("الصفحات المقترحة", "Pages proposées", "Proposed pages"),
  details: t("تفاصيل إضافية", "Détails supplémentaires", "Extra details"), available: t("المعلومات المتوفرة", "Informations disponibles", "Information provided"),
  missing: t("المعلومات الناقصة", "Informations manquantes", "Missing information"), words: t("بكلماتك", "Avec vos mots", "In your words"),
  notes: t("ملاحظات", "Remarques", "Notes"), none: t("غير محدد", "Non précisé", "Not specified"), suggested: t("مقترح", "suggéré", "suggested"), confirmed: t("مؤكَّد", "confirmé", "confirmed"), core: t("أساسية", "essentielle", "required"),
});
export const DISCLOSURE = Object.freeze(t(
  "سيُرسَل هذا الوصف إلى مزوّد الذكاء الاصطناعي لتوليد موقعك. بيانات الاتصال التي أدخلتَها في خاناتها (الهاتف، البريد، العنوان…) لا تُرسَل؛ أما ما كتبتَه بحرّية في «بكلماتك» والملاحظات فيُرسَل كما هو، فلا تضع فيه بيانات خاصة.",
  "Cette description sera envoyée au fournisseur d'IA pour générer votre site. Les coordonnées saisies dans leurs champs (téléphone, e-mail, adresse…) ne sont pas envoyées ; en revanche, ce que vous écrivez librement dans « Avec vos mots » et les remarques est envoyé tel quel : n'y mettez pas de données privées.",
  "This brief will be sent to the AI provider to generate your site. Contact details entered in their own fields (phone, email, address…) are not sent; whatever you write freely in “In your words” and the notes is sent as written, so do not put private data there.",
));

/** قدرات مموذج الموقع الممكنة اليوم (ثابتة بلا خادم) وخدمات غير موصولة لا يجوز الادّعاء بها (D18). */
export const MODEL_CAPABILITIES = Object.freeze(["contact-cta", "phone-link", "whatsapp-link", "map-link", "gallery", "faq", "steps"]);
export const MODEL_UNCONNECTED = Object.freeze(["online-booking", "online-payment", "live-availability", "listing-search", "user-accounts", "course-enrollment", "cms-blog"]);

/** اتجاهات التصميم للعميل: اسم + سطر وصف (ثلاثي اللغات). لا قيم CSS ولا نص برومبت. */
export const DIRECTION_LABELS = Object.freeze({
  classic: { label: t("كلاسيكي رسمي", "Classique formel", "Classic formal"), blurb: t("زوايا حادة وتنظيم هادئ يوحي بالثقة والرسمية.", "Angles nets et mise en page posée : confiance et sérieux.", "Sharp corners and calm structure that signal trust and formality.") },
  editorial: { label: t("افتتاحي تحريري", "Éditorial", "Editorial"), blurb: t("عناوين كبيرة ومساحات واسعة وإيقاع يشبه المجلات.", "Grands titres, beaucoup d'espace, un rythme de magazine.", "Large headlines, generous space and a magazine-like rhythm.") },
  modern: { label: t("عصري هادئ", "Moderne et calme", "Modern and calm"), blurb: t("زوايا مستديرة وظلال خفيفة وبطاقات واضحة.", "Coins arrondis, ombres légères, cartes lisibles.", "Rounded corners, soft shadows and clear cards.") },
  soft: { label: t("ناعم دافئ", "Doux et chaleureux", "Soft and warm"), blurb: t("ألوان دافئة ومسافات مريحة تناسب الضيافة والعناية.", "Tons chauds et espaces confortables, idéal pour l'accueil et le soin.", "Warm colours and comfortable spacing, suited to hospitality and care.") },
  bold: { label: t("جريء مباشر", "Audacieux et direct", "Bold and direct"), blurb: t("تباين قوي وعناوين كبيرة ودعوة واضحة للإجراء.", "Fort contraste, grands titres, appel à l'action net.", "Strong contrast, big headlines and a clear call to action.") },
});
/** أنواع الأقسام كما يراها العميل في مراجعة الاستراتيجية. */
export const KIND_LABELS = Object.freeze({
  hero: t("واجهة رئيسية", "Bannière d'accueil", "Hero"), features: t("مزايا", "Atouts", "Features"), cards: t("بطاقات", "Cartes", "Cards"), list: t("قائمة", "Liste", "List"),
  text: t("نص", "Texte", "Text"), steps: t("خطوات", "Étapes", "Steps"), gallery: t("معرض صور", "Galerie", "Gallery"), testimonials: t("آراء", "Avis", "Testimonials"),
  faq: t("أسئلة شائعة", "Questions fréquentes", "FAQ"), cta: t("دعوة للإجراء", "Appel à l'action", "Call to action"), contact: t("تواصل", "Contact", "Contact"),
  about: t("من نحن", "À propos", "About"), booking: t("حجز", "Réservation", "Booking"), stats: t("أرقام", "Chiffres", "Stats"), pricing: t("أسعار", "Tarifs", "Pricing"), team: t("الفريق", "Équipe", "Team"), map: t("موقع", "Localisation", "Location"),
});
