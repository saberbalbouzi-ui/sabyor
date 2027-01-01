/* حزمة المراجعة البصرية البشرية (8G): لكل نموذج موقع × اتجاهين من اتجاهاته: مواقع عيّنة كاملة عبر الخط الحقيقي (Architect محاكى موسوم ⇒ Blueprint v3 ⇒ صور محاكاة ⇒ مُصرِّف).
   الاستعمال: node e2e/review-pack.mjs <outDir> [lang]
   تنبيه: النصوص من قوالب المحاكي (ليست ناتج نموذج) والصور تدرّجات لونية (ليست صوراً مولَّدة) ⇒ تُحكَم هنا البنية والتصميم والتجاوب فقط؛ جودة النص والصور الحقيقية فئة H/P تُراجَع بعد المرحلة 9. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import * as A from "../src/siteengine/architect/index.mjs";
import { compileSite } from "../src/siteengine/compile.mjs";
import { PAGES } from "../src/siteengine/architect/vocab.mjs";

const out = process.argv[2], lang = process.argv[3] || "ar";
if (!out) { console.error("usage: review-pack.mjs <outDir> [lang]"); process.exit(2); }
const ENV = { SABYOR_ALLOW_SIMULATION: "1" }, SCHEMA = A.buildOutputSchema(), NAME = { ar: "دار النور", fr: "Maison Nour", en: "Nour House" }[lang], SUM = { ar: "نشاط صغير نقدّم فيه خدماتنا بعناية ونرحّب بكل من يزورنا.", fr: "Une petite activité où nous proposons nos services avec soin.", en: "A small business offering its services with care, welcoming every visitor." }[lang];
const TX = { ar: { items: ["الخدمة الأولى", "الخدمة الثانية", "الخدمة الثالثة", "الخدمة الرابعة"], d: "وصف قصير يوضّح ما ستحصل عليه بلا تعقيد.", q: ["كيف أبدأ؟", "ما الذي يلزمني؟", "كم تستغرق الخدمة؟"], a: "نجيبك بوضوح عند التواصل معنا.", go: "تواصل معنا", more: "اكتشف المزيد", long: "نص تعريفي قصير يحكي قصة المكان وطريقة عمله وما يهتم به أصحابه، بكلمات بسيطة وواضحة." }, fr: { items: ["Premier service", "Deuxième service", "Troisième service", "Quatrième service"], d: "Une courte description de ce que vous obtenez, sans complication.", q: ["Comment commencer ?", "De quoi ai-je besoin ?", "Combien de temps ?"], a: "Nous répondons clairement lors de votre prise de contact.", go: "Contactez-nous", more: "En savoir plus", long: "Un court texte de présentation qui raconte le lieu, sa façon de travailler et ce qui compte pour ses propriétaires, avec des mots simples." }, en: { items: ["First service", "Second service", "Third service", "Fourth service"], d: "A short description of what you get, without the noise.", q: ["How do I start?", "What do I need?", "How long does it take?"], a: "We answer clearly when you get in touch.", go: "Contact us", more: "Learn more", long: "A short introduction telling the story of the place, how it works and what its owners care about, in simple and clear words." } }[lang];
const item = (n, withMeta = false) => Array.from({ length: n }, (_, i) => ({ title: TX.items[i % 4], text: TX.d, icon: "", meta: withMeta ? "—" : "" }));
function sampleBlueprint(base, pages, lang) {
  const P = Object.fromEntries(Object.entries(PAGES).map(([k, v]) => [k, v[lang]])); const mk = (kind, extra = {}) => ({ kind, heading: "", text: "", items: [], cta: null, image: null, ...extra });
  const secs = (pg, first) => {
    const out = [];
    for (const k of (pg.sections && pg.sections.length) ? pg.sections : ["text"]) {
      const head = first && !out.length ? NAME : (pg.title || P[pg.id] || pg.id);
      if (k === "hero") out.push(mk("hero", { heading: NAME, text: SUM, cta: { label: TX.go, href: "#" }, imageBrief: { purpose: "hero", subject: "A welcoming place", look: "photo", aspect: "16:9", alt: NAME, avoid: [] } }));
      else if (k === "features" || k === "cards" || k === "list") out.push(mk(k, { heading: head, text: TX.d, items: item(k === "list" ? 4 : 3, k === "cards") }));
      else if (k === "steps") out.push(mk("steps", { heading: head, items: item(3) }));
      else if (k === "faq") out.push(mk("faq", { heading: head, items: TX.q.map((t) => ({ title: t, text: TX.a, icon: "", meta: "" })) }));
      else if (k === "gallery") out.push(mk("gallery", { heading: head, imageBrief: { purpose: "gallery", subject: "Our place", look: "photo", aspect: "4:3", alt: NAME, avoid: [] } }));
      else if (k === "booking") out.push(mk("booking", { heading: head, text: TX.d, items: item(3), cta: { label: TX.go, href: "#" } }));
      else if (k === "cta") out.push(mk("cta", { heading: TX.more, text: TX.d, cta: { label: TX.go, href: "#" } }));
      else if (k === "contact") out.push(mk("contact", { heading: TX.go, text: TX.d }));
      else out.push(mk(k === "about" ? "about" : "text", { heading: head, text: TX.long }));
    }
    return out;
  };
  return { ...base, pages: pages.map((pg, i) => ({ title: pg.id === "index" ? NAME : (pg.title || pg.id), slug: pg.id, desc: TX.d, sections: secs(pg, i === 0) })) };
}
const models = ["generic", ...A.PROFILE_IDS], summary = [];
for (const id of models) {
  const profile = id === "generic" ? A.GENERIC : A.PROFILES[id];
  for (const direction of profile.design.directions.slice(0, 2)) {
    let s = A.newState(lang); if (id !== "generic") s = A.applyAnswer(s, "field", [id]).state;
    for (const [k, v] of Object.entries({ name: NAME, summary: SUM, goal: id === "generic" ? "contact" : profile.conversionGoals[0] })) if (A.questionsFor(s).some((q) => q.id === k)) s = A.applyAnswer(s, k, v).state;
    const b = A.composeBrief(s), ids = b.strategy.pages.map((p) => p.id), sealed = A.confirmGenerationSealed(s, { briefHash: b.briefHash, confirm: true }).sealed, raw = A.stateToInput(s);
    const valid = A.synthesizeValid({ lang, name: raw.business.name, offerings: raw.business.offerings, pages: ids }, SCHEMA);
    const r = await A.runArchitect({ sealed, rawInput: raw, strategyPages: ids, provider: A.createSimulatedProvider({ testMode: true, env: ENV, script: [{ blueprint: valid }] }), contact: { phone: "+213555123456", email: "hello@example.test" }, year: 2026, design: { direction } });
    if (!r.ok) { summary.push({ model: id, direction, ok: false, stage: r.stage, code: r.code }); continue; }
    /* تركيب العيّنة المرئية: الخط الحقيقي أعلاه أثبت V1–V8؛ هنا نُركّب أقساماً من أنواع كل صفحة المقترحة في استراتيجيتها (بنص نائب موحّد، ليس ناتج نموذج) لنرى تنوّع الأقسام فعلاً، ثم نمرّ بمسار الصور والتصميم */
    const bp = A.composeBlueprintV3(sampleBlueprint(r.draft.blueprint, b.strategy.pages, lang), { design: r.draft.designSystem });
    const style = A.deriveImageStyle({ design: r.draft.designSystem }), store = A.createMemoryImageStore();
    const set = await A.generateImages(A.planImageSet(bp, { style }), A.createSimulatedImageProvider({ testMode: true, env: ENV, size: [640, 360] }), store);
    const doc = A.documentFromImageSet(bp, set, { design: r.draft.designSystem, rng: () => 0.5 }), c = compileSite(doc, { baseUrl: "https://example.test" });
    const dir = join(out, `${id}__${direction}`); for (const [f, bytes] of c.files) { const p = join(dir, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, bytes); }
    for (const [ref, bytes] of store.files) { const p = join(dir, ref); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, bytes); }
    const q = A.buildQualityReport({ blueprint: bp, v8: A.v8DesignSystem(bp), compile: c.report, images: A.summarizeImageSet(set), issues: r.warnings || [], simulated: true, lang });
    writeFileSync(join(dir, "_quality.json"), JSON.stringify(q, null, 1));
    summary.push({ model: id, direction, ok: true, pages: doc.pages.length, status: q.status, failed: q.A.failed.map((x) => x.id), notRun: q.A.notRun.length, images: A.summarizeImageSet(set).ready, unsupported: c.report.unsupportedTotal, bytes: c.report.bytes });
  }
}
writeFileSync(join(out, "_summary.json"), JSON.stringify(summary, null, 1)); console.log(JSON.stringify(summary));
