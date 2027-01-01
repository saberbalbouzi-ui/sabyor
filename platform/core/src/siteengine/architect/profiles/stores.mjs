/* Profile: متاجر وتجارة (عرض منتجات والتواصل للطلب). المنصة لا تُنفّذ سلة ولا دفعاً في موقع Architect؛ المسموح كتالوج عرض + تواصل. */
import { t } from "../vocab.mjs";
export default {
  id: "stores", version: 1,
  label: t("متاجر وتجارة", "Boutiques et commerce", "Stores and retail"),
  subtypes: [
    { id: "fashion", label: t("ملابس وأزياء", "Vêtements et mode", "Clothing and fashion") }, { id: "electronics", label: t("إلكترونيات", "Électronique", "Electronics") },
    { id: "food-products", label: t("منتجات غذائية", "Produits alimentaires", "Food products") }, { id: "home", label: t("منزل وهدايا", "Maison et cadeaux", "Home and gifts") }, { id: "retail", label: t("تجارة متنوعة", "Commerce varié", "General retail") },
  ],
  signals: {
    ar: ["متجر", "محل", "بيع", "منتجات", "ملابس", "أزياء", "إلكترونيات", "توصيل", "متجر إلكتروني", "بضاعة", "هدايا", "تسوق"],
    fr: ["boutique", "magasin", "vente", "produits", "vêtements", "mode", "livraison", "e-commerce", "boutique en ligne", "cadeaux", "commerce"],
    en: ["store", "shop", "boutique", "retail", "products", "clothing", "fashion", "online store", "e-commerce", "delivery", "gifts"],
  },
  siteTypes: ["catalog", "brochure"],
  pages: [
    { id: "index", required: true, kinds: ["hero", "features", "about", "cta"] },
    { id: "products", kinds: ["list", "text"] },
    { id: "about", kinds: ["about"] },
    { id: "faq", kinds: ["faq"] },
    { id: "contact", required: true, kinds: ["contact"] },
  ],
  needs: ["phone", "whatsapp", "email"],
  conversionGoals: ["order", "contact", "visit", "inquiry"],
  design: { presets: ["bold", "playful", "minimal", "elegant"], directions: ["modern", "bold", "soft"] },
  content: {
    tone: "friendly, direct, product-focused", toneLabel: t("ودّي ومباشر ومركّز على المنتجات", "Amical, direct, centré sur les produits", "Friendly, direct and product-focused"),
    forbiddenClaims: ["prices, discounts or promotions unless provided", "stock availability unless provided", "delivery times or free shipping unless provided", "customer reviews or ratings unless provided", "online checkout or payment on this site (not supported; contact-based ordering only)", "brand authenticity or warranty claims unless provided"],
  },
  questions: [
    { id: "categories", type: "list", maps: "business.offerings", priority: 1, label: t("ما فئات منتجاتك الرئيسية؟", "Quelles sont vos principales catégories de produits ?", "What are your main product categories?"), hint: t("اكتب كل فئة في سطر (حتى 8). لا تكتب الأسعار هنا.", "Une catégorie par ligne (8 maximum). N'indiquez pas les prix ici.", "One category per line (up to 8). Do not write prices here."), examples: { ar: ["ملابس نسائية", "إكسسوارات"], fr: ["vêtements femme", "accessoires"], en: ["women's clothing", "accessories"] } },
    { id: "sales_channels", type: "multi", priority: 2, max: 4, options: [{ id: "physical", label: t("محل فعلي", "Magasin physique", "Physical shop") }, { id: "online", label: t("بيع عبر الإنترنت", "Vente en ligne", "Online selling") }, { id: "social", label: t("عبر مواقع التواصل", "Via les réseaux sociaux", "Through social media") }, { id: "delivery", label: t("توصيل", "Livraison", "Delivery") }], label: t("كيف يشتري الزبائن منك؟", "Comment vos clients achètent-ils chez vous ?", "How do customers buy from you?"), hint: t("اختر ما ينطبق", "Choisissez ce qui s'applique", "Pick what applies"), examples: { ar: [], fr: [], en: [] } },
    { id: "delivery_note", type: "text", priority: 3, when: { answered: "sales_channels" }, label: t("هل من ملاحظة عن التوصيل؟", "Une précision sur la livraison ?", "Any note about delivery?"), hint: t("اختياري؛ لن نذكر مدداً أو أسعاراً لم تكتبها", "Facultatif ; nous ne citerons aucun délai ni tarif que vous n'avez pas écrit", "Optional; we will not state times or prices you did not write"), examples: { ar: [], fr: [], en: [] } },
    { id: "has_product_images", type: "choice", maps: "materials.hasImages", priority: 4, label: t("هل لديك صور لمنتجاتك؟", "Avez-vous des photos de vos produits ?", "Do you have photos of your products?"), hint: t("بدونها نقترح صفحة تعريفية بسيطة", "Sans elles, nous proposons une page descriptive simple", "Without them we suggest a simple descriptive page"), examples: { ar: [], fr: [], en: [] } },
  ],
};
