/* Profile عام: افتراضي لأي نشاط غير مصنَّف (لا أسئلة إضافية). بيانات خالصة JSON. */
export default {
  id: "generic", version: 1,
  label: { ar: "نشاط عام", fr: "Activité générale", en: "General business" },
  subtypes: [], siteTypes: ["brochure", "landing"],
  pages: [
    { id: "index", required: true, kinds: ["hero", "features", "about", "cta"] },
    { id: "about", kinds: ["about", "list"] },
    { id: "contact", required: true, kinds: ["contact"] },
  ],
  needs: ["phone", "email"],
  conversionGoals: ["contact", "inquiry"],
  design: { presets: ["calm", "corporate", "minimal"], directions: ["classic", "modern"] },
  content: { tone: "clear and trustworthy", forbiddenClaims: ["guaranteed results", "official certification unless provided", "awards unless provided"] },
};
