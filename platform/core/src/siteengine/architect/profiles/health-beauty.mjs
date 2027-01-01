/* Profile: صحة وجمال (عيادات، أسنان، صالونات، سبا، نوادٍ). مرجع إرشادي بإصدار؛ حذر خاص في الادعاءات الصحية. */
import { t } from "../vocab.mjs";
export default {
  id: "health-beauty", version: 1,
  label: t("صحة وجمال", "Santé et beauté", "Health and beauty"),
  subtypes: [
    { id: "clinic", label: t("عيادة أو مركز صحي", "Cabinet ou centre de santé", "Clinic or health center") }, { id: "dental", label: t("أسنان", "Dentaire", "Dental") },
    { id: "salon", label: t("صالون وتجميل", "Salon et beauté", "Salon and beauty") }, { id: "spa", label: t("سبا وعناية", "Spa et bien-être", "Spa and wellness") }, { id: "gym", label: t("نادٍ رياضي", "Salle de sport", "Fitness club") },
  ],
  signals: {
    ar: ["عيادة", "طبيب", "أسنان", "صالون", "تجميل", "حلاقة", "سبا", "علاج", "رياضة", "نادي", "عناية", "مركز صحي", "مساج"],
    fr: ["clinique", "médecin", "dentiste", "cabinet dentaire", "salon", "coiffure", "beauté", "esthétique", "spa", "kiné", "salle de sport", "bien-être"],
    en: ["clinic", "doctor", "dentist", "salon", "beauty", "barber", "spa", "wellness", "gym", "physiotherapy", "massage", "fitness"],
  },
  siteTypes: ["booking", "services"],
  pages: [
    { id: "index", required: true, kinds: ["hero", "features", "about", "cta"] },
    { id: "services", kinds: ["list", "text"] },
    { id: "about", kinds: ["about"] },
    { id: "faq", kinds: ["faq"] },
    { id: "contact", required: true, kinds: ["contact"] },
  ],
  needs: ["phone", "address", "hours"],
  conversionGoals: ["booking", "contact", "visit", "inquiry"],
  design: { presets: ["calm", "elegant", "minimal"], directions: ["soft", "editorial"] },
  content: {
    tone: "calm, caring, trustworthy, never medical-promising", toneLabel: t("هادئ ومهتم وموثوق بلا وعود علاجية", "Calme, attentionné, fiable, sans promesse thérapeutique", "Calm, caring and trustworthy, with no treatment promises"),
    forbiddenClaims: ["cures or guaranteed treatment results", "medical qualifications, licenses or certifications unless provided", "before-and-after or outcome claims", "health benefit claims", "prices unless provided", "opening hours unless provided", "awards unless provided"],
  },
  questions: [
    { id: "treatments", type: "list", maps: "business.offerings", priority: 1, label: t("ما الخدمات أو الحصص التي تقدّمها؟", "Quels soins ou prestations proposez-vous ?", "Which services or treatments do you offer?"), hint: t("اكتب كل خدمة في سطر (حتى 8). لا تكتب وعوداً علاجية.", "Un soin par ligne (8 maximum). Pas de promesses thérapeutiques.", "One service per line (up to 8). No treatment promises."), examples: { ar: ["قص وتصفيف", "كشف أولي"], fr: ["coupe et coiffage", "consultation initiale"], en: ["cut and styling", "initial consultation"] } },
    { id: "booking_mode", type: "choice", priority: 2, options: [{ id: "phone", label: t("بالهاتف", "Par téléphone", "By phone") }, { id: "whatsapp", label: t("عبر واتساب", "Via WhatsApp", "Via WhatsApp") }, { id: "walk_in", label: t("بدون موعد", "Sans rendez-vous", "Walk-in") }], label: t("كيف يحجز الزبون موعده؟", "Comment le client prend-il rendez-vous ?", "How does a client book?"), hint: t("اختر الأقرب", "Choisissez le plus proche", "Pick the closest"), examples: { ar: [], fr: [], en: [] } },
    { id: "clientele", type: "text", maps: "business.audience", priority: 3, label: t("من تخدم غالباً؟", "Qui accueillez-vous le plus souvent ?", "Who do you mostly serve?"), hint: t("نساء، رجال، عائلات، أطفال…", "Femmes, hommes, familles, enfants…", "Women, men, families, children…"), examples: { ar: ["عائلات", "نساء"], fr: ["familles", "femmes"], en: ["families", "women"] } },
    { id: "premises", type: "text", priority: 4, label: t("صف المكان باختصار", "Décrivez brièvement le lieu", "Briefly describe the place"), hint: t("اختياري؛ بكلماتك فقط", "Facultatif ; avec vos mots uniquement", "Optional; in your own words only"), examples: { ar: [], fr: [], en: [] } },
  ],
};
