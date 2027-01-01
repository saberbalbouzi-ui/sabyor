/* Profile: معرض أعمال لمستقل أو مبدع (مصوّر، مصمّم، مطوّر، فنان). مرجع إرشادي بإصدار؛ لا مشاريع ولا عملاء ولا جوائز دون تقديمها من صاحبها. */
import { t } from "../vocab.mjs";
export default {
  id: "portfolio", version: 1,
  label: t("معرض أعمال ومبدعون", "Portfolio et créatifs", "Portfolio and creatives"),
  subtypes: [
    { id: "photographer", label: t("مصوّر", "Photographe", "Photographer") }, { id: "designer", label: t("مصمّم", "Designer", "Designer") },
    { id: "developer", label: t("مطوّر أو مبرمج", "Développeur", "Developer") }, { id: "artist", label: t("فنان أو مبدع", "Artiste ou créatif", "Artist or creative") },
  ],
  signals: {
    ar: ["معرض أعمال", "مصوّر", "مصور فوتوغرافي", "مصمم جرافيك", "مصمم", "مطوّر مواقع", "مستقل", "فنان", "فريلانسر", "أعمالي", "مونتاج"],
    fr: ["portfolio", "photographe", "graphiste", "designer", "développeur web", "freelance", "artiste", "mes réalisations", "monteur vidéo", "illustrateur"],
    en: ["portfolio", "photographer", "graphic designer", "designer", "web developer", "freelancer", "artist", "my work", "video editor", "illustrator"],
  },
  siteTypes: ["portfolio", "brochure"],
  pages: [
    { id: "index", required: true, kinds: ["hero", "gallery", "about", "cta"] },
    { id: "portfolio", kinds: ["gallery", "cards"] },
    { id: "about", kinds: ["about"] },
    { id: "services", kinds: ["cards", "list", "text"] },
    { id: "contact", required: true, kinds: ["contact"] },
  ],
  needs: ["email", "phone", "whatsapp"],
  conversionGoals: ["inquiry", "quote", "contact"],
  design: { presets: ["minimal", "bold", "elegant"], directions: ["bold", "editorial"] },
  model: { capabilities: ["contact-cta", "whatsapp-link", "gallery", "steps"], unconnected: ["online-booking", "online-payment", "user-accounts", "cms-blog"] },
  content: {
    tone: "confident, personal, visual-first", toneLabel: t("واثق وشخصي وبصري", "Assuré, personnel, visuel", "Confident, personal and visual-first"),
    forbiddenClaims: ["project names, clients or brands unless provided", "awards, exhibitions or press mentions unless provided", "years of experience or project counts unless provided", "prices or rates unless provided", "tool or technology proficiency unless provided", "testimonials or reviews unless provided", "guaranteed results or delivery times", "online booking or online payment claims (not supported)", "client accounts or blog claims (not supported)"],
  },
  questions: [
    { id: "craft", type: "list", maps: "business.offerings", priority: 1, label: t("ما مجال عملك أو ما الذي تقدّمه؟", "Quel est votre domaine ou ce que vous proposez ?", "What is your craft or what do you offer?"), hint: t("اكتب كل خدمة في سطر (حتى 8)", "Un service par ligne (8 maximum)", "One service per line (up to 8)"), examples: { ar: ["تصوير مناسبات", "تصميم شعارات"], fr: ["photographie d'événements", "création de logos"], en: ["event photography", "logo design"] } },
    { id: "client_types", type: "text", maps: "business.audience", priority: 2, label: t("مع من تحب أن تعمل؟", "Avec qui aimez-vous travailler ?", "Who do you like to work with?"), hint: t("أفراد، شركات، وكالات…", "Particuliers, entreprises, agences…", "Individuals, companies, agencies…"), examples: { ar: ["شركات ناشئة", "أفراد"], fr: ["startups", "particuliers"], en: ["startups", "individuals"] } },
    { id: "style_words", type: "text", maps: "style.preset", priority: 3, label: t("كيف تصف أسلوبك؟", "Comment décrivez-vous votre style ?", "How would you describe your style?"), hint: t("بكلمات قليلة", "En quelques mots", "In a few words"), examples: { ar: ["بسيط", "جريء"], fr: ["minimal", "audacieux"], en: ["minimal", "bold"] } },
    { id: "has_work_images", type: "choice", maps: "materials.hasImages", priority: 4, label: t("هل لديك صور لأعمالك؟", "Avez-vous des images de vos travaux ?", "Do you have images of your work?"), hint: t("معرض الأعمال يعتمد على صورك أنت", "Le portfolio repose sur vos propres images", "A portfolio depends on your own images"), examples: { ar: [], fr: [], en: [] } },
  ],
};
