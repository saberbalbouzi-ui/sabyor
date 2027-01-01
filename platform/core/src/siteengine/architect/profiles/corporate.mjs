/* Profile: شركات ومؤسسات (موقع تعريفي لشركة B2B أو صناعية أو خدمية كبيرة). مرجع إرشادي بإصدار؛ لا عملاء ولا أرقام ولا شهادات دون تقديمها من العميل. */
import { t } from "../vocab.mjs";
export default {
  id: "corporate", version: 1,
  label: t("شركات ومؤسسات", "Entreprises et sociétés", "Companies and corporations"),
  subtypes: [
    { id: "b2b-services", label: t("خدمات للشركات", "Services aux entreprises", "B2B services") }, { id: "industrial", label: t("شركة صناعية", "Entreprise industrielle", "Industrial company") },
    { id: "trading", label: t("شركة تجارة وتوزيع", "Société de négoce et distribution", "Trading and distribution company") }, { id: "logistics", label: t("نقل ولوجستيك", "Transport et logistique", "Transport and logistics") },
  ],
  signals: {
    ar: ["شركة صناعية", "شركة توزيع", "مصنع", "مجموعة شركات", "توريد", "استيراد وتصدير", "لوجستيك", "شحن بضائع", "خدمات الشركات", "قطاع صناعي", "مناولة"],
    fr: ["entreprise industrielle", "société de négoce", "usine", "groupe industriel", "fournisseur industriel", "import export", "logistique", "transport de marchandises", "services aux entreprises", "sous-traitance"],
    en: ["industrial company", "distribution company", "factory", "manufacturer", "industrial supplier", "import export", "logistics", "freight", "b2b services", "subcontracting"],
  },
  siteTypes: ["brochure", "services"],
  pages: [
    { id: "index", required: true, kinds: ["hero", "features", "about", "cta"] },
    { id: "about", kinds: ["about", "list"] },
    { id: "services", kinds: ["cards", "list", "text"] },
    { id: "projects", kinds: ["cards", "list", "text"] },
    { id: "faq", kinds: ["faq"] },
    { id: "contact", required: true, kinds: ["contact"] },
  ],
  needs: ["phone", "email", "address"],
  conversionGoals: ["quote", "contact", "inquiry"],
  design: { presets: ["corporate", "minimal", "bold"], directions: ["classic", "editorial"] },
  model: { capabilities: ["contact-cta", "phone-link", "map-link", "faq", "steps"], unconnected: ["online-payment", "user-accounts", "cms-blog"] },
  content: {
    tone: "formal, confident, precise", toneLabel: t("رسمي وواثق ودقيق", "Formel, assuré, précis", "Formal, confident and precise"),
    forbiddenClaims: ["client names, partners or references unless provided", "figures such as revenue, capacity, employees or years unless provided", "certifications, standards or licenses unless provided", "market leadership or best-in-sector claims", "online ordering or online payment claims (not supported)", "client portal or account claims (not supported)", "blog or news feed claims (not supported)", "guaranteed delivery times or results"],
  },
  questions: [
    { id: "company_offerings", type: "list", maps: "business.offerings", priority: 1, label: t("ما منتجات شركتك أو خدماتها الرئيسية؟", "Quels sont les produits ou services principaux de votre société ?", "What are your company's main products or services?"), hint: t("اكتب كل بند في سطر (حتى 8)", "Un élément par ligne (8 maximum)", "One item per line (up to 8)"), examples: { ar: ["توريد مواد", "نقل بضائع"], fr: ["fourniture de matériaux", "transport de marchandises"], en: ["materials supply", "freight transport"] } },
    { id: "client_types", type: "text", maps: "business.audience", priority: 2, label: t("من هم عملاؤك المستهدفون؟", "Qui sont vos clients cibles ?", "Who are your target clients?"), hint: t("شركات، مصانع، جهات عمومية…", "Entreprises, usines, organismes publics…", "Companies, factories, public bodies…"), examples: { ar: ["شركات", "مصانع"], fr: ["entreprises", "usines"], en: ["companies", "factories"] } },
    { id: "coverage", type: "text", maps: "business.region", priority: 3, label: t("ما نطاق عملك الجغرافي؟", "Quelle est votre zone d'activité ?", "What is your geographic coverage?"), hint: t("ولايات أو دول", "Wilayas ou pays", "Regions or countries"), examples: { ar: [], fr: [], en: [] } },
    { id: "differentiator", type: "text", priority: 4, label: t("ما الذي يميّز شركتك في رأيك؟", "Qu'est-ce qui distingue votre société selon vous ?", "What sets your company apart, in your view?"), hint: t("بكلماتك أنت؛ لن نضيف مزايا لم تذكرها", "Avec vos mots ; nous n'ajouterons aucun atout que vous n'avez pas cité", "In your own words; we will not add strengths you did not mention"), examples: { ar: [], fr: [], en: [] } },
    { id: "company_logo", type: "choice", maps: "materials.hasLogo", priority: 5, label: t("هل لديك شعار جاهز؟", "Avez-vous un logo prêt ?", "Do you have a logo ready?"), hint: t("الشعار مهم في المواقع المؤسسية", "Le logo compte beaucoup pour un site d'entreprise", "A logo matters for company sites"), examples: { ar: [], fr: [], en: [] } },
  ],
};
