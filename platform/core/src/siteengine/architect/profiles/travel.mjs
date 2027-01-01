/* Profile: سياحة وسفر (وكالات ومنظّمو رحلات). مرجع إرشادي بإصدار؛ لا وجهات ولا أسعار ولا تراخيص دون تقديمها من العميل. */
import { t } from "../vocab.mjs";
export default {
  id: "travel", version: 1,
  label: t("سياحة وسفر", "Tourisme et voyages", "Travel and tourism"),
  subtypes: [
    { id: "agency", label: t("وكالة أسفار", "Agence de voyages", "Travel agency") }, { id: "tour-operator", label: t("منظّم رحلات", "Organisateur de circuits", "Tour operator") },
    { id: "pilgrimage", label: t("عمرة وحج", "Omra et Hajj", "Umrah and Hajj trips") }, { id: "local-guide", label: t("مرشد سياحي محلي", "Guide touristique local", "Local tour guide") },
  ],
  signals: {
    ar: ["وكالة أسفار", "وكالة سياحة", "رحلات سياحية", "سياحة", "سفر", "تذاكر طيران", "عمرة", "حجز فنادق", "جولات", "مرشد سياحي", "رحلات منظمة", "تأشيرة"],
    fr: ["agence de voyages", "voyage organisé", "tourisme", "circuit touristique", "billets d'avion", "omra", "séjour", "guide touristique", "visa", "excursion", "voyagiste"],
    en: ["travel agency", "tour operator", "tourism", "guided tours", "flight tickets", "umrah", "holiday packages", "tour guide", "visa assistance", "excursions", "trip planner"],
  },
  siteTypes: ["brochure", "booking"],
  pages: [
    { id: "index", required: true, kinds: ["hero", "cards", "steps", "cta"] },
    { id: "services", kinds: ["cards", "list", "text"] },
    { id: "gallery", kinds: ["gallery"] },
    { id: "faq", kinds: ["faq"] },
    { id: "booking", kinds: ["booking", "steps"] },
    { id: "about", kinds: ["about"] },
    { id: "contact", required: true, kinds: ["contact"] },
  ],
  needs: ["phone", "whatsapp", "address"],
  conversionGoals: ["inquiry", "booking", "contact", "quote"],
  design: { presets: ["playful", "bold", "elegant"], directions: ["editorial", "bold", "modern"] },
  model: { capabilities: ["contact-cta", "phone-link", "whatsapp-link", "gallery", "faq", "steps"], unconnected: ["online-booking", "online-payment", "live-availability"] },
  content: {
    tone: "inviting, adventurous, trustworthy", toneLabel: t("مُلهِم ومغامر وموثوق", "Inspirant, aventureux, fiable", "Inspiring, adventurous and trustworthy"),
    forbiddenClaims: ["prices, discounts or special offers unless provided", "flight, visa or hotel availability claims (not supported)", "online booking or online payment claims (not supported)", "licenses, accreditations or authorizations unless provided", "destinations, dates or itineraries unless provided", "reviews, ratings or traveler counts unless provided", "guaranteed visa approval or guaranteed results"],
  },
  questions: [
    { id: "trip_types", type: "list", maps: "business.offerings", priority: 1, label: t("ما أنواع الرحلات أو الخدمات التي تقدّمها؟", "Quels types de voyages ou de services proposez-vous ?", "What kinds of trips or services do you offer?"), hint: t("اكتب كل نوع في سطر (حتى 8)", "Un type par ligne (8 maximum)", "One type per line (up to 8)"), examples: { ar: ["رحلات داخلية", "عمرة"], fr: ["voyages en Algérie", "omra"], en: ["domestic trips", "umrah"] } },
    { id: "destinations", type: "text", priority: 2, label: t("ما الوجهات التي تعمل عليها؟", "Quelles destinations proposez-vous ?", "Which destinations do you work with?"), hint: t("اذكر فقط ما تقدّمه فعلاً", "Ne citez que ce que vous proposez réellement", "List only what you actually offer"), examples: { ar: [], fr: [], en: [] } },
    { id: "traveler_types", type: "text", maps: "business.audience", priority: 3, label: t("لمن تقدّم رحلاتك؟", "À qui s'adressent vos voyages ?", "Who are your trips for?"), hint: t("عائلات، أفراد، مجموعات، شركات…", "Familles, individuels, groupes, entreprises…", "Families, individuals, groups, companies…"), examples: { ar: ["عائلات", "مجموعات"], fr: ["familles", "groupes"], en: ["families", "groups"] } },
    { id: "how_to_book", type: "text", priority: 4, label: t("كيف يحجز الزبون معك اليوم؟", "Comment le client réserve-t-il chez vous aujourd'hui ?", "How does a customer book with you today?"), hint: t("مثلاً بالهاتف أو واتساب أو في المكتب", "Par exemple par téléphone, WhatsApp ou au bureau", "For example by phone, WhatsApp or at the office"), examples: { ar: ["عبر واتساب", "في المكتب"], fr: ["via WhatsApp", "au bureau"], en: ["via WhatsApp", "at the office"] } },
    { id: "has_trip_images", type: "choice", maps: "materials.hasImages", priority: 5, label: t("هل لديك صور لوجهاتك أو رحلاتك؟", "Avez-vous des photos de vos destinations ou voyages ?", "Do you have photos of your destinations or trips?"), hint: t("بدونها لن نقترح صفحة معرض", "Sans elles, nous ne proposerons pas de galerie", "Without them we will not suggest a gallery page"), examples: { ar: [], fr: [], en: [] } },
  ],
};
