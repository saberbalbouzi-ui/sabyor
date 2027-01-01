/* Profile: عقارات (وكالات ووسطاء ومروّجون). مرجع إرشادي بإصدار؛ لا عقارات ولا أسعار ولا مساحات دون تقديمها من العميل. */
import { t } from "../vocab.mjs";
export default {
  id: "real-estate", version: 1,
  label: t("عقارات", "Immobilier", "Real estate"),
  subtypes: [
    { id: "agency", label: t("وكالة عقارية", "Agence immobilière", "Real estate agency") }, { id: "developer", label: t("مروّج عقاري", "Promoteur immobilier", "Property developer") },
    { id: "property-management", label: t("إدارة أملاك", "Gestion locative", "Property management") }, { id: "broker", label: t("وسيط مستقل", "Courtier indépendant", "Independent broker") },
  ],
  signals: {
    ar: ["عقارات", "وكالة عقارية", "بيع شقق", "إيجار", "عقار", "مروّج عقاري", "سمسار", "أراضي", "فيلا", "إدارة أملاك", "ترقية عقارية"],
    fr: ["immobilier", "agence immobilière", "vente appartement", "location", "promoteur immobilier", "courtier", "terrain", "villa", "gestion locative", "promotion immobilière"],
    en: ["real estate", "realtor", "property agency", "property for sale", "apartments", "property developer", "letting", "land plots", "villas", "property management"],
  },
  siteTypes: ["brochure", "catalog", "services"],
  pages: [
    { id: "index", required: true, kinds: ["hero", "cards", "steps", "cta"] },
    { id: "projects", kinds: ["cards", "gallery", "list"] },
    { id: "services", kinds: ["cards", "list", "text"] },
    { id: "about", kinds: ["about"] },
    { id: "faq", kinds: ["faq"] },
    { id: "contact", required: true, kinds: ["contact"] },
  ],
  needs: ["phone", "whatsapp", "address", "email"],
  conversionGoals: ["inquiry", "visit", "contact", "quote"],
  design: { presets: ["corporate", "elegant", "minimal"], directions: ["modern", "classic"] },
  model: { capabilities: ["contact-cta", "phone-link", "whatsapp-link", "map-link", "gallery", "faq", "steps"], unconnected: ["listing-search", "online-booking", "online-payment", "user-accounts"] },
  content: {
    tone: "professional, clear, trustworthy", toneLabel: t("مهني وواضح وموثوق", "Professionnel, clair, fiable", "Professional, clear and trustworthy"),
    forbiddenClaims: ["property details, prices or areas unless provided", "listing search or live inventory claims (not supported)", "online booking or online payment claims (not supported)", "investment returns or guaranteed value growth", "licenses or official authorizations unless provided", "sales counts, clients or reviews unless provided", "guaranteed legal or ownership outcomes", "user accounts or client portal claims (not supported)"],
  },
  questions: [
    { id: "property_types", type: "list", maps: "business.offerings", priority: 1, label: t("ما أنواع العقارات أو الخدمات التي تتعامل بها؟", "Quels types de biens ou de services proposez-vous ?", "Which property types or services do you handle?"), hint: t("اكتب كل نوع في سطر (حتى 8)", "Un type par ligne (8 maximum)", "One type per line (up to 8)"), examples: { ar: ["شقق", "أراضٍ"], fr: ["appartements", "terrains"], en: ["apartments", "land plots"] } },
    { id: "deal_types", type: "multi", priority: 2, max: 4, options: [{ id: "sale", label: t("بيع", "Vente", "Sale") }, { id: "rent", label: t("إيجار", "Location", "Rent") }, { id: "management", label: t("إدارة أملاك", "Gestion", "Management") }, { id: "consulting", label: t("استشارة", "Conseil", "Consulting") }], label: t("ما نوع الصفقات التي تتولاها؟", "Quels types de transactions gérez-vous ?", "Which kinds of deals do you handle?"), hint: t("اختر ما ينطبق", "Choisissez ce qui s'applique", "Pick what applies"), examples: { ar: [], fr: [], en: [] } },
    { id: "areas", type: "text", maps: "business.region", priority: 3, label: t("في أي مناطق تعمل؟", "Dans quelles zones travaillez-vous ?", "Which areas do you cover?"), hint: t("مدينة أو أحياء", "Ville ou quartiers", "City or neighborhoods"), examples: { ar: [], fr: [], en: [] } },
    { id: "client_types", type: "text", maps: "business.audience", priority: 4, label: t("من هم عملاؤك؟", "Qui sont vos clients ?", "Who are your clients?"), hint: t("مشترون، مستأجرون، مستثمرون…", "Acheteurs, locataires, investisseurs…", "Buyers, tenants, investors…"), examples: { ar: ["مشترون", "مستثمرون"], fr: ["acheteurs", "investisseurs"], en: ["buyers", "investors"] } },
    { id: "has_property_images", type: "choice", maps: "materials.hasImages", priority: 5, label: t("هل لديك صور لعقاراتك؟", "Avez-vous des photos de vos biens ?", "Do you have photos of your properties?"), hint: t("بدونها لن نقترح صفحة العقارات", "Sans elles, nous ne proposerons pas de page biens", "Without them we will not suggest a properties page"), examples: { ar: [], fr: [], en: [] } },
  ],
};
