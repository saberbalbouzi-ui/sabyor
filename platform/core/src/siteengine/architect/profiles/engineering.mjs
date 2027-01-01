/* Profile: هندسة وعمارة ومقاولات. مرجع إرشادي بإصدار؛ لا أسماء مشاريع ولا تراخيص دون تقديمها من العميل. */
import { t } from "../vocab.mjs";
export default {
  id: "engineering", version: 1,
  label: t("هندسة وعمارة", "Ingénierie et architecture", "Engineering and architecture"),
  subtypes: [
    { id: "architecture", label: t("عمارة وتصميم", "Architecture et conception", "Architecture and design") }, { id: "civil", label: t("هندسة مدنية ودراسات", "Génie civil et études", "Civil engineering and studies") },
    { id: "interior", label: t("تصميم داخلي وديكور", "Architecture d'intérieur et décoration", "Interior design and decoration") }, { id: "contracting", label: t("مقاولات وبناء", "Entreprise de construction", "Contracting and construction") },
  ],
  signals: {
    ar: ["هندسة", "مهندس", "مكتب دراسات", "معماري", "عمارة", "بناء", "مقاولات", "ديكور", "تصميم داخلي", "إنشاءات", "دراسات", "تشييد"],
    fr: ["ingénierie", "ingénieur", "architecte", "architecture", "bureau d'études", "construction", "bâtiment", "travaux", "décoration", "btp"],
    en: ["engineering", "engineer", "architect", "architecture", "construction", "contractor", "interior design", "structural", "civil works", "building"],
  },
  siteTypes: ["services", "portfolio"],
  pages: [
    { id: "index", required: true, kinds: ["hero", "features", "about", "cta"] },
    { id: "services", kinds: ["list", "text"] },
    { id: "projects", kinds: ["list", "text"] },
    { id: "about", kinds: ["about"] },
    { id: "contact", required: true, kinds: ["contact"] },
  ],
  needs: ["phone", "email", "address"],
  conversionGoals: ["quote", "contact", "inquiry"],
  design: { presets: ["corporate", "minimal", "bold"], directions: ["classic", "bold", "modern"] },
  content: {
    tone: "precise, solid, professional", toneLabel: t("دقيق ومتين ومهني", "Précis, solide, professionnel", "Precise, solid and professional"),
    forbiddenClaims: ["licenses, accreditations or certifications unless provided", "project names, clients or project counts unless provided", "safety or code-compliance claims unless provided", "years of experience unless provided", "guaranteed deadlines or budgets", "awards unless provided"],
  },
  questions: [
    { id: "disciplines", type: "list", maps: "business.offerings", priority: 1, label: t("ما الخدمات أو التخصصات التي تقدّمها؟", "Quels services ou spécialités proposez-vous ?", "Which services or specialties do you offer?"), hint: t("اكتب كل خدمة في سطر (حتى 8)", "Un service par ligne (8 maximum)", "One service per line (up to 8)"), examples: { ar: ["تصميم معماري", "إشراف على الأشغال"], fr: ["conception architecturale", "suivi de chantier"], en: ["architectural design", "site supervision"] } },
    { id: "project_types", type: "text", priority: 2, label: t("ما أنواع المشاريع التي تنفّذها؟", "Quels types de projets réalisez-vous ?", "What kinds of projects do you handle?"), hint: t("سكني، تجاري، صناعي…", "Résidentiel, commercial, industriel…", "Residential, commercial, industrial…"), examples: { ar: ["سكني", "تجاري"], fr: ["résidentiel", "commercial"], en: ["residential", "commercial"] } },
    { id: "client_types", type: "text", maps: "business.audience", priority: 3, label: t("لمن تعمل؟", "Pour qui travaillez-vous ?", "Who do you work for?"), hint: t("أفراد، مستثمرون، مؤسسات…", "Particuliers, investisseurs, institutions…", "Individuals, investors, institutions…"), examples: { ar: ["أفراد", "مستثمرون"], fr: ["particuliers", "investisseurs"], en: ["individuals", "investors"] } },
    { id: "has_project_images", type: "choice", maps: "materials.hasImages", priority: 4, label: t("هل لديك صور لمشاريعك؟", "Avez-vous des photos de vos réalisations ?", "Do you have photos of your projects?"), hint: t("بدونها لن نقترح صفحة مشاريع", "Sans elles, nous ne proposerons pas de page projets", "Without them we will not suggest a projects page"), examples: { ar: [], fr: [], en: [] } },
  ],
};
