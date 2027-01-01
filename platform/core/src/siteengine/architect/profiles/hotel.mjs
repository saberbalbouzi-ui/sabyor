/* Profile: فنادق ونُزُل وبيوت ضيافة. مرجع إرشادي بإصدار؛ لا أسعار ولا تصنيف نجوم ولا مرافق دون تقديمها من العميل. */
import { t } from "../vocab.mjs";
export default {
  id: "hotel", version: 1,
  label: t("فنادق وضيافة", "Hôtels et hébergement", "Hotels and hospitality"),
  subtypes: [
    { id: "hotel", label: t("فندق", "Hôtel", "Hotel") }, { id: "guesthouse", label: t("بيت ضيافة", "Maison d'hôtes", "Guesthouse") },
    { id: "resort", label: t("منتجع أو قرية سياحية", "Complexe touristique", "Resort") }, { id: "vacation-rental", label: t("شاليه أو شقق للإيجار السياحي", "Location saisonnière", "Vacation rental") },
  ],
  signals: {
    ar: ["فندق", "نزل", "بيت ضيافة", "منتجع", "شاليه", "غرف", "إقامة", "ضيافة", "إيواء", "قرية سياحية", "أجنحة"],
    fr: ["hôtel", "maison d'hôtes", "gîte", "chambre d'hôtes", "hébergement", "complexe touristique", "résidence hôtelière", "auberge", "location saisonnière", "suites"],
    en: ["hotel", "guesthouse", "guest house", "resort", "bed and breakfast", "lodge", "hostel", "vacation rental", "accommodation", "suites"],
  },
  siteTypes: ["brochure", "booking"],
  pages: [
    { id: "index", required: true, kinds: ["hero", "cards", "about", "cta"] },
    { id: "services", kinds: ["cards", "list", "text"] },
    { id: "gallery", kinds: ["gallery"] },
    { id: "booking", kinds: ["booking", "steps"] },
    { id: "faq", kinds: ["faq"] },
    { id: "about", kinds: ["about"] },
    { id: "contact", required: true, kinds: ["contact"] },
  ],
  needs: ["phone", "address", "hours", "whatsapp"],
  conversionGoals: ["booking", "inquiry", "contact", "visit"],
  design: { presets: ["elegant", "calm", "minimal"], directions: ["editorial", "soft", "classic"] },
  model: { capabilities: ["contact-cta", "phone-link", "whatsapp-link", "map-link", "gallery", "faq", "steps"], unconnected: ["online-booking", "online-payment", "live-availability"] },
  content: {
    tone: "welcoming, calm, refined", toneLabel: t("مرحّب وهادئ وراقٍ", "Accueillant, calme, raffiné", "Welcoming, calm and refined"),
    forbiddenClaims: ["star ratings, classification or awards unless provided", "prices, discounts or special offers unless provided", "room availability or online booking claims (not supported)", "online payment claims (not supported)", "facilities or amenities unless provided", "check-in or check-out times unless provided", "reviews or guest counts unless provided", "distance or location claims unless provided"],
  },
  questions: [
    { id: "stay_types", type: "list", maps: "business.offerings", priority: 1, label: t("ما أنواع الإقامة التي تقدّمها؟", "Quels types d'hébergement proposez-vous ?", "What kinds of stay do you offer?"), hint: t("اكتب كل نوع في سطر (حتى 8)", "Un type par ligne (8 maximum)", "One type per line (up to 8)"), examples: { ar: ["غرف مزدوجة", "أجنحة عائلية"], fr: ["chambres doubles", "suites familiales"], en: ["double rooms", "family suites"] } },
    { id: "amenities", type: "text", priority: 2, label: t("ما المرافق التي تقدّمها فعلاً؟", "Quels équipements proposez-vous réellement ?", "Which facilities do you actually offer?"), hint: t("اذكر فقط ما هو متوفر", "Ne citez que ce qui est disponible", "List only what is available"), examples: { ar: [], fr: [], en: [] } },
    { id: "guest_types", type: "text", maps: "business.audience", priority: 3, label: t("من هم ضيوفك عادةً؟", "Qui sont vos clients habituels ?", "Who are your typical guests?"), hint: t("عائلات، رجال أعمال، سياح…", "Familles, voyageurs d'affaires, touristes…", "Families, business travelers, tourists…"), examples: { ar: ["عائلات", "رجال أعمال"], fr: ["familles", "voyageurs d'affaires"], en: ["families", "business travelers"] } },
    { id: "how_to_reserve", type: "text", priority: 4, label: t("كيف يحجز الضيف اليوم؟", "Comment le client réserve-t-il aujourd'hui ?", "How does a guest reserve today?"), hint: t("مثلاً بالهاتف أو واتساب", "Par exemple par téléphone ou WhatsApp", "For example by phone or WhatsApp"), examples: { ar: ["بالاتصال", "عبر واتساب"], fr: ["par téléphone", "via WhatsApp"], en: ["by phone", "via WhatsApp"] } },
    { id: "has_place_images", type: "choice", maps: "materials.hasImages", priority: 5, label: t("هل لديك صور لمكانك وغرفك؟", "Avez-vous des photos du lieu et des chambres ?", "Do you have photos of the place and rooms?"), hint: t("بدونها لن نقترح صفحة معرض", "Sans elles, nous ne proposerons pas de galerie", "Without them we will not suggest a gallery page"), examples: { ar: [], fr: [], en: [] } },
  ],
};
