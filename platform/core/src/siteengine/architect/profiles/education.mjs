/* Profile: تعليم وتدريب (مدارس خاصة، مراكز تدريب، دروس دعم، أكاديميات). مرجع إرشادي بإصدار؛ لا شهادات ولا نتائج ولا أسعار دون تقديمها من العميل. */
import { t } from "../vocab.mjs";
export default {
  id: "education", version: 1,
  label: t("تعليم وتدريب", "Éducation et formation", "Education and training"),
  subtypes: [
    { id: "training-center", label: t("مركز تدريب", "Centre de formation", "Training center") }, { id: "private-school", label: t("مدرسة خاصة أو روضة", "École privée ou crèche", "Private school or nursery") },
    { id: "tutoring", label: t("دروس دعم", "Cours de soutien", "Tutoring") }, { id: "language-school", label: t("مدرسة لغات", "École de langues", "Language school") },
    { id: "academy", label: t("أكاديمية مهارات", "Académie de compétences", "Skills academy") },
  ],
  signals: {
    ar: ["مركز تدريب", "دروس دعم", "مدرسة خاصة", "روضة", "أكاديمية", "تكوين مهني", "دورات تدريبية", "معهد", "تعليم لغات", "كورسات", "تحضير امتحانات"],
    fr: ["centre de formation", "cours de soutien", "école privée", "crèche", "académie", "formation professionnelle", "stage de formation", "institut", "cours de langues", "préparation examens"],
    en: ["training center", "tutoring", "private school", "nursery", "academy", "vocational training", "training courses", "institute", "language school", "exam preparation"],
  },
  siteTypes: ["brochure", "services"],
  pages: [
    { id: "index", required: true, kinds: ["hero", "cards", "steps", "cta"] },
    { id: "services", kinds: ["cards", "list", "text"] },
    { id: "about", kinds: ["about"] },
    { id: "faq", kinds: ["faq"] },
    { id: "booking", kinds: ["booking", "steps"] },
    { id: "contact", required: true, kinds: ["contact"] },
  ],
  needs: ["phone", "address", "hours", "whatsapp"],
  conversionGoals: ["inquiry", "contact", "visit", "booking"],
  design: { presets: ["playful", "calm", "corporate"], directions: ["soft", "modern"] },
  model: { capabilities: ["contact-cta", "phone-link", "whatsapp-link", "map-link", "faq", "steps"], unconnected: ["course-enrollment", "online-payment", "user-accounts"] },
  content: {
    tone: "encouraging, clear, trustworthy", toneLabel: t("مشجّع وواضح وموثوق", "Encourageant, clair, fiable", "Encouraging, clear and trustworthy"),
    forbiddenClaims: ["certificates, accreditations or official recognition unless provided", "pass rates, grades or guaranteed results", "prices, fees or discounts unless provided", "online enrollment or online payment claims (not supported)", "student accounts or e-learning platform claims (not supported)", "teacher names, qualifications or experience unless provided", "schedules or start dates unless provided"],
  },
  questions: [
    { id: "programs", type: "list", maps: "business.offerings", priority: 1, label: t("ما البرامج أو الدورات التي تقدّمها؟", "Quels programmes ou formations proposez-vous ?", "Which programs or courses do you offer?"), hint: t("اكتب كل برنامج في سطر (حتى 8)", "Un programme par ligne (8 maximum)", "One program per line (up to 8)"), examples: { ar: ["دروس رياضيات", "تدريب على الحاسوب"], fr: ["cours de mathématiques", "formation informatique"], en: ["math tutoring", "computer training"] } },
    { id: "learner_types", type: "text", maps: "business.audience", priority: 2, label: t("لمن تقدّم التعليم أو التدريب؟", "À qui s'adresse votre enseignement ?", "Who is your teaching for?"), hint: t("أطفال، تلاميذ، طلبة، موظفون…", "Enfants, élèves, étudiants, employés…", "Children, pupils, students, employees…"), examples: { ar: ["تلاميذ", "موظفون"], fr: ["élèves", "employés"], en: ["pupils", "employees"] } },
    { id: "format", type: "multi", priority: 3, max: 3, options: [{ id: "in_person", label: t("حضوري", "Présentiel", "In person") }, { id: "groups", label: t("مجموعات", "En groupe", "Groups") }, { id: "private", label: t("فردي", "Individuel", "One to one") }], label: t("كيف تُقدَّم الحصص؟", "Comment se déroulent les cours ?", "How are the sessions delivered?"), hint: t("اختر ما ينطبق", "Choisissez ce qui s'applique", "Pick what applies"), examples: { ar: [], fr: [], en: [] } },
    { id: "how_to_register", type: "text", priority: 4, label: t("كيف يسجّل الطالب اليوم؟", "Comment s'inscrit-on aujourd'hui ?", "How does a learner register today?"), hint: t("مثلاً بالحضور أو الهاتف", "Par exemple sur place ou par téléphone", "For example in person or by phone"), examples: { ar: ["بالحضور", "بالاتصال"], fr: ["sur place", "par téléphone"], en: ["in person", "by phone"] } },
    { id: "has_facility_images", type: "choice", maps: "materials.hasImages", priority: 5, label: t("هل لديك صور لمكانك أو أنشطتك؟", "Avez-vous des photos du lieu ou des activités ?", "Do you have photos of the place or activities?"), hint: t("بدونها نعرض الصفحات بلا معرض", "Sans elles, nous omettons la galerie", "Without them we leave out the gallery"), examples: { ar: [], fr: [], en: [] } },
  ],
};
