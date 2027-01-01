/* Profile: خدمات مهنية (قانون، محاسبة، استشارات، تدريب، وكالات). مرجع إرشادي بإصدار. */
import { t } from "../vocab.mjs";
export default {
  id: "professional-services", version: 1,
  label: t("خدمات مهنية", "Services professionnels", "Professional services"),
  subtypes: [
    { id: "legal", label: t("قانون ومحاماة", "Droit et avocats", "Legal") }, { id: "accounting", label: t("محاسبة ومالية", "Comptabilité et finance", "Accounting and finance") },
    { id: "consulting", label: t("استشارات", "Conseil", "Consulting") }, { id: "training", label: t("تدريب وتكوين", "Formation", "Training") }, { id: "agency", label: t("وكالة خدمات", "Agence de services", "Service agency") },
  ],
  signals: {
    ar: ["محامي", "محاماة", "مكتب", "استشارات", "استشاري", "محاسب", "محاسبة", "خدمات مهنية", "تدريب", "وكالة", "موثق", "خبير"],
    fr: ["avocat", "cabinet", "conseil", "consultant", "comptable", "expertise", "notaire", "formation", "agence", "juridique"],
    en: ["law firm", "lawyer", "attorney", "consulting", "consultant", "accounting", "accountant", "agency", "advisory", "training"],
  },
  siteTypes: ["services", "brochure"],
  pages: [
    { id: "index", required: true, kinds: ["hero", "features", "about", "cta"] },
    { id: "services", kinds: ["list", "text"] },
    { id: "about", kinds: ["about"] },
    { id: "faq", kinds: ["faq"] },
    { id: "contact", required: true, kinds: ["contact"] },
  ],
  needs: ["phone", "email", "address"],
  conversionGoals: ["inquiry", "booking", "quote", "contact"],
  design: { presets: ["corporate", "minimal", "elegant"], directions: ["classic", "modern"] },
  content: {
    tone: "professional, clear, reassuring without overpromising", toneLabel: t("مهني وواضح ومطمئن بلا وعود مبالغ فيها", "Professionnel, clair, rassurant sans promesses excessives", "Professional, clear and reassuring without overpromising"),
    forbiddenClaims: ["guaranteed outcomes or results", "licenses, bar admissions or certifications unless provided", "client names or case results unless provided", "years of experience unless provided", "fees or prices unless provided", "awards unless provided"],
  },
  questions: [
    { id: "services_list", type: "list", maps: "business.offerings", priority: 1, label: t("ما الخدمات التي تقدّمها؟", "Quels services proposez-vous ?", "Which services do you offer?"), hint: t("اكتب كل خدمة في سطر (حتى 8)", "Un service par ligne (8 maximum)", "One service per line (up to 8)"), examples: { ar: ["استشارة أولية", "إعداد الملفات"], fr: ["consultation initiale", "préparation de dossiers"], en: ["initial consultation", "file preparation"] } },
    { id: "clients", type: "text", maps: "business.audience", priority: 2, label: t("من هم عملاؤك؟", "Qui sont vos clients ?", "Who are your clients?"), hint: t("أفراد، شركات صغيرة، مؤسسات…", "Particuliers, petites entreprises, organisations…", "Individuals, small businesses, organizations…"), examples: { ar: ["أفراد وأسر", "شركات صغيرة"], fr: ["particuliers et familles", "petites entreprises"], en: ["individuals and families", "small businesses"] } },
    { id: "consult_mode", type: "multi", priority: 3, max: 3, options: [{ id: "in_person", label: t("حضورياً", "En présentiel", "In person") }, { id: "online", label: t("عن بُعد", "À distance", "Online") }, { id: "phone", label: t("هاتفياً", "Par téléphone", "By phone") }], label: t("كيف تستقبل عملاءك؟", "Comment recevez-vous vos clients ?", "How do you meet clients?"), hint: t("اختر ما ينطبق", "Choisissez ce qui s'applique", "Pick what applies"), examples: { ar: [], fr: [], en: [] } },
    { id: "process", type: "longtext", priority: 4, label: t("كيف تسير الخدمة مع العميل خطوة بخطوة؟", "Comment se déroule votre accompagnement, étape par étape ?", "How does working with you go, step by step?"), hint: t("اختياري؛ لن نضيف خطوات لم تذكرها", "Facultatif ; nous n'ajouterons aucune étape que vous n'avez pas citée", "Optional; we will not add steps you did not mention"), examples: { ar: [], fr: [], en: [] } },
  ],
};
