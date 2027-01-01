/* Profile: مطاعم ومقاهي ومخابز. مرجع إرشادي بإصدار؛ إجابة العميل تتغلب دائماً. بيانات خالصة بلا نصوص تسويقية جاهزة ولا أرقام ولا أسماء. */
import { t } from "../vocab.mjs";
export default {
  id: "restaurants", version: 1,
  label: t("مطاعم ومقاهي", "Restaurants et cafés", "Restaurants and cafes"),
  subtypes: [
    { id: "restaurant", label: t("مطعم", "Restaurant", "Restaurant") }, { id: "cafe", label: t("مقهى", "Café", "Cafe") },
    { id: "bakery", label: t("مخبزة أو حلويات", "Boulangerie ou pâtisserie", "Bakery or pastry shop") }, { id: "fast-food", label: t("وجبات سريعة", "Restauration rapide", "Fast food") },
    { id: "catering", label: t("تموين ومناسبات", "Traiteur et événements", "Catering and events") },
  ],
  signals: {
    ar: ["مطعم", "مقهى", "كافيه", "مخبز", "مخبزة", "حلويات", "وجبات", "قائمة الطعام", "بيتزا", "شواء", "عصائر", "مأكولات", "مثلجات", "تموين"],
    fr: ["restaurant", "café", "boulangerie", "pâtisserie", "traiteur", "cuisine", "menu", "pizzeria", "snack", "glacier", "brasserie", "salon de thé"],
    en: ["restaurant", "cafe", "coffee shop", "bakery", "pastry", "catering", "menu", "pizzeria", "bistro", "grill", "diner", "food truck"],
  },
  siteTypes: ["brochure", "landing"],
  pages: [
    { id: "index", required: true, kinds: ["hero", "features", "about", "cta"] },
    { id: "menu", kinds: ["list", "text"] },
    { id: "about", kinds: ["about"] },
    { id: "contact", required: true, kinds: ["contact"] },
  ],
  needs: ["phone", "address", "hours"],
  conversionGoals: ["visit", "booking", "order", "contact"],
  design: { presets: ["elegant", "playful", "bold", "calm"], directions: ["soft", "bold", "editorial"] },
  content: {
    tone: "warm, appetizing, welcoming", toneLabel: t("دافئ ومشهٍّ ومرحّب", "Chaleureux, appétissant, accueillant", "Warm, appetizing and welcoming"),
    forbiddenClaims: ["health or diet benefits", "halal or organic certification unless provided", "awards or ratings unless provided", "prices unless provided", "opening hours unless provided", "ingredients origin claims unless provided"],
  },
  questions: [
    { id: "cuisine", type: "text", priority: 1, label: t("ما نوع الأكل أو المشروبات التي تقدّمها؟", "Quel type de cuisine ou de boissons proposez-vous ?", "What kind of food or drinks do you serve?"), hint: t("بعبارة قصيرة", "En quelques mots", "In a few words"), examples: { ar: ["مأكولات تقليدية", "حلويات وقهوة"], fr: ["cuisine traditionnelle", "pâtisseries et café"], en: ["traditional dishes", "pastries and coffee"] } },
    { id: "menu_items", type: "list", maps: "business.offerings", priority: 2, label: t("ما أبرز أطباقك أو منتجاتك؟", "Quels sont vos plats ou produits principaux ?", "What are your main dishes or products?"), hint: t("اكتب كل عنصر في سطر (حتى 8). لا تكتب الأسعار هنا.", "Un élément par ligne (8 maximum). N'indiquez pas les prix ici.", "One item per line (up to 8). Do not write prices here."), examples: { ar: ["خبز تقليدي", "حلويات"], fr: ["pain traditionnel", "pâtisseries"], en: ["traditional bread", "pastries"] } },
    { id: "service_modes", type: "multi", priority: 3, max: 4, options: [{ id: "dine_in", label: t("في المكان", "Sur place", "Dine-in") }, { id: "takeaway", label: t("للأخذ", "À emporter", "Takeaway") }, { id: "delivery", label: t("توصيل", "Livraison", "Delivery") }, { id: "events", label: t("مناسبات وتموين", "Événements et traiteur", "Events and catering") }], label: t("كيف يستفيد الزبون من خدمتك؟", "Comment vos clients profitent-ils de votre service ?", "How do customers use your service?"), hint: t("اختر ما ينطبق", "Choisissez ce qui s'applique", "Pick what applies"), examples: { ar: [], fr: [], en: [] } },
    { id: "booking_note", type: "text", priority: 4, when: { goal: ["booking"] }, label: t("كيف يحجز الزبون؟", "Comment le client réserve-t-il ?", "How does a customer book?"), hint: t("مثلاً بالهاتف أو واتساب", "Par exemple par téléphone ou WhatsApp", "For example by phone or WhatsApp"), examples: { ar: ["بالاتصال", "عبر واتساب"], fr: ["par téléphone", "via WhatsApp"], en: ["by phone", "via WhatsApp"] } },
    { id: "specialty", type: "text", priority: 5, label: t("ما الذي يميّز مكانك في رأيك؟", "Qu'est-ce qui distingue votre lieu selon vous ?", "What makes your place special, in your view?"), hint: t("بكلماتك أنت؛ لن نضيف مزايا لم تذكرها", "Avec vos mots ; nous n'ajouterons aucun atout que vous n'avez pas cité", "In your own words; we will not add strengths you did not mention"), examples: { ar: [], fr: [], en: [] } },
  ],
};
