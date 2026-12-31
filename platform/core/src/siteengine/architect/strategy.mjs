/* مسودة الاستراتيجية (حتمية، بلا نموذج): نوع الموقع + الصفحات + الأقسام لكل صفحة، بقواعد معلَنة مرتّبة بالأولوية:
   (1) ما أكّده العميل ملزِم، (2) قواعد من الإجابات، (3) أولويات الـProfile تملأ الفراغ فقط. كل قاعدة طُبِّقت تُسجَّل في rationale بلغة العميل. */
import { DEFAULT_MANIFEST } from "./manifest.mjs";
import { t, PAGES, VISUAL_PAGES, SITE_TYPE_LABELS } from "./vocab.mjs";
import { mergeProfiles } from "./profiles/index.mjs";

const RULE_TEXT = Object.freeze({
  confirmed: t("الصفحات التي اخترتَها هي المعتمدة؛ لم نضف غيرها سوى الرئيسية.", "Les pages que vous avez choisies font foi ; seule l'accueil a été ajoutée.", "The pages you picked are used as-is; only Home was added."),
  landing: t("هدفك الحجز وخدماتك قليلة (3 فأقل) فاقترحنا صفحة واحدة قوية.", "Votre objectif est la réservation et vos offres sont peu nombreuses (3 ou moins) : une seule page forte est proposée.", "Your goal is booking and you offer few things (3 or fewer), so one strong page is proposed."),
  many: t("عروضك كثيرة (6 فأكثر) فخُصِّصت لها صفحة مستقلة.", "Vos offres sont nombreuses (6 ou plus) : une page dédiée est proposée.", "You offer many things (6 or more), so a dedicated page is proposed."),
  no_images: t("لا صور لديك فحُذفت صفحة تعتمد على الصور.", "Vous n'avez pas de photos : une page qui en dépend a été retirée.", "You have no photos, so a page that depends on images was removed."),
  no_stats: t("لم تقدّم أرقاماً مؤكَّدة فلا قسم إحصائيات.", "Aucun chiffre confirmé fourni : pas de section statistiques.", "No confirmed numbers were provided, so there is no statistics section."),
  contact_added: t("أُضيف قسم تواصل إلى الرئيسية لأن صفحة التواصل غير مختارة.", "Une section contact a été ajoutée à l'accueil car la page contact n'est pas choisie.", "A contact section was added to Home because the contact page is not selected."),
  profile: t("باقي الصفحات من أولويات مجالك وهي مقترحات تقبلها أو ترفضها.", "Les autres pages viennent des priorités de votre domaine : à accepter ou refuser.", "The other pages come from your field's priorities and are suggestions you can accept or drop."),
  capped: t("اقتُطعت الصفحات عند الحد الأقصى المسموح.", "Les pages ont été limitées au maximum autorisé.", "Pages were capped at the allowed maximum."),
});
const SERVICEISH = ["services", "menu", "products", "projects"];
const humanize = (id) => id.replace(/-/g, " ");
const title = (id, lang) => (PAGES[id] ? PAGES[id][lang] : humanize(id));

/** profile = Profile صالح أو مدمج؛ norm = ناتج normalizeInput. يعيد SiteStrategy كاملة (للعرض) — ولا يُرسَل منها للنموذج إلا toPromptStrategy. */
export function draftStrategy(norm, profile, manifest = DEFAULT_MANIFEST) {
  const d = norm.data, lang = d.language, lim = manifest.limits, offered = new Set(manifest.offeredKinds), rationale = [];
  const note = (rule) => rationale.push({ rule, text: RULE_TEXT[rule][lang] });
  const offers = d.business.offerings.length, goal = d.business.goal, hasYear = Boolean(norm.facts.founded_year);
  const wanted = d.pages.wanted, confirmed = wanted.length > 0;
  const kindsOf = (id) => { const p = profile.pages.find((x) => x.id === id); return (p ? p.kinds : ["text"]).filter((k) => offered.has(k)); };
  let pages = [];
  if (confirmed) {
    const ids = ["index", ...wanted.filter((x) => x !== "index")];
    pages = ids.map((id) => ({ id, origin: "confirmed", required: id === "index", kinds: kindsOf(id) }));
    note("confirmed");
  } else {
    pages = profile.pages.map((p) => ({ id: p.id, origin: p.id === "index" ? "profile" : "profile", required: p.required, kinds: kindsOf(p.id) }));
    if (!pages.some((p) => p.id === "index")) pages.unshift({ id: "index", origin: "profile", required: true, kinds: kindsOf("index").length ? kindsOf("index") : ["hero", "cta"] });
    if (pages.length > 1) note("profile");
  }
  let siteType = profile.siteTypes[0] || "brochure";
  if (!confirmed && goal === "booking" && offers >= 1 && offers <= 3) { pages = pages.filter((p) => p.id === "index"); pages[0].kinds = [...new Set([...pages[0].kinds, "contact"])]; siteType = "landing"; note("landing"); }
  else if (!confirmed && offers >= 6 && !pages.some((p) => SERVICEISH.includes(p.id))) { pages.splice(1, 0, { id: "services", origin: "rule", required: false, kinds: ["list", "text"].filter((k) => offered.has(k)) }); note("many"); }
  else if (goal === "booking" && manifest.siteTypes.includes("booking") && profile.siteTypes.includes("booking")) siteType = "booking";
  if (!d.materials.hasImages) { const before = pages.length; pages = pages.filter((p) => !(VISUAL_PAGES.includes(p.id) && p.origin !== "confirmed")); if (pages.length < before) note("no_images"); }
  let stripped = false;
  for (const p of pages) { const k = p.kinds.filter((x) => x !== "stats" || hasYear); if (k.length < p.kinds.length) stripped = true; p.kinds = k; }
  if (stripped) note("no_stats");
  if (!pages.some((p) => p.kinds.includes("contact"))) { const ix = pages.find((p) => p.id === "index"); if (ix) { ix.kinds = [...ix.kinds, "contact"]; note("contact_added"); } }
  if (pages.length > lim.pages) { pages = pages.slice(0, lim.pages); note("capped"); }
  for (const p of pages) { p.kinds = p.kinds.slice(0, lim.sections); p.suggested = p.origin !== "confirmed" && !p.required; p.title = title(p.id, lang); p.sectionsSuggested = p.kinds.filter((k) => k === "faq"); }
  const goals = [goal || profile.conversionGoals[0] || "contact", ...profile.conversionGoals.filter((g) => g !== goal).slice(0, 1)].filter(Boolean);
  return {
    siteType: manifest.siteTypes.includes(siteType) ? siteType : "brochure", siteTypeLabel: SITE_TYPE_LABELS[siteType]?.[lang] || siteType, goals, audience: d.business.audience || "", tone: profile.content.tone,
    pages: pages.map(({ id, title: ti, origin, required, kinds, suggested, sectionsSuggested }) => ({ id, title: ti, origin, required, sections: kinds, suggested, suggestedSections: sectionsSuggested })),
    conversionPath: { from: "visitor", action: goals[0], via: pages.some((p) => p.id === "contact") ? ["cta", "contact_page"] : ["cta", "contact_section"] },
    rationale,
  };
}
/** ما يُرسَل للنموذج من الاستراتيجية: بلا عناوين محلية ولا شروح (بيانات هيكلية فقط). */
export function toPromptStrategy(st) {
  if (!st) return null;
  return { siteType: st.siteType, goals: st.goals, audience: st.audience, tone: st.tone, pages: st.pages.map((p) => ({ id: p.id, origin: p.origin, required: p.required, suggested: p.suggested, sections: p.sections })), conversionPath: st.conversionPath };
}
export { mergeProfiles };
