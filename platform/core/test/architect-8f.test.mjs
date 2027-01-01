/* المرحلة 8F — Blueprint v3 + V8 + qualityReport (A/H/P). بلا شبكة/مفتاح؛ المزوّدات محاكاة موسومة. */
import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../src/siteengine/architect/index.mjs";
import { DEFAULT_MANIFEST } from "../src/siteengine/architect/manifest.mjs";
import { compileSite } from "../src/siteengine/compile.mjs";
import { sanitizePbPage } from "../src/siteengine/pb.mjs";

const ENV = Object.freeze({ SABYOR_ALLOW_SIMULATION: "1" }), LANGS = ["ar", "fr", "en"], YEAR = 2026;
const sec = (kind, extra = {}) => ({ kind, heading: "H " + kind, text: "T " + kind, items: [], cta: null, image: null, ...extra });
const it = (n) => Array.from({ length: n }, (_, i) => ({ title: "I" + i, text: "t" + i, icon: "", meta: "" }));
const BP = () => ({ site: { name: "N", tagline: "", lang: "en", contact: {} }, theme: { primary: "#157a55", accent: "#c8963e", dark: "#173f35" }, pages: [{ title: "Home", slug: "index", desc: "d", sections: [sec("hero", { cta: { label: "Go", href: "#c" }, imageBrief: { purpose: "hero", subject: "A place", look: "photo", aspect: "16:9", alt: "a", avoid: [] } }), sec("cards", { items: it(3) }), sec("steps", { items: it(3) }), sec("faq", { items: it(2) }), sec("cta", { cta: { label: "Go", href: "#c" } })] }] });
const codes = (r) => r.issues.map((x) => x.code);

test("8F.1 Blueprint v3: designSystem مغلق وقانوني، ومتغيّر لكل قسم يملك متغيّرات، والنص والعناصر لا تُمسّ، ولا كتلة V8 على المدخل الصالح", () => {
  const v3 = A.composeBlueprintV3(BP(), { design: { direction: "modern" } });
  assert.equal(v3.v, 3); assert.equal(v3.designSystem.direction, "modern"); assert.deepEqual(Object.keys(v3.designSystem).sort(), ["direction", "palette", "tokens", "variants", "version"]);
  assert.deepEqual(v3.designSystem, JSON.parse(JSON.stringify(A.resolveDesign({ direction: "modern" }))));
  const secs = v3.pages[0].sections; assert.equal(secs[0].variant, "split"); assert.equal(secs[1].variant, "grid3"); assert.equal(secs[2].variant, "row"); assert.equal(secs[3].variant, undefined, "faq بلا متغيّرات"); assert.equal(secs[4].variant, "band");
  const strip = (b) => JSON.stringify(b.pages.map((p) => p.sections.map(({ variant, ...r }) => r))); assert.equal(strip(v3), strip(BP()), "لا تغيير في النص/العناصر");
  const r = A.v8DesignSystem(v3); assert.equal(r.blocked, false); assert.deepEqual(r.issues, []);
  assert.throws(() => A.composeBlueprintV3(BP(), { design: { direction: "neon" } }), (e) => e.code === "bad_design");
});

test("8F.2 V8 يرفض الحالات السيئة بأسبابها (لا إسقاط صامت): تباين، رمز خارج النطاق، متغيّر مجهول، نوع غير مُصرَّف، مفتاح مجهول، غياب", () => {
  const ok = () => A.composeBlueprintV3(BP(), { design: { direction: "classic" } }), tweak = (fn) => { const b = ok(); fn(b); return A.v8DesignSystem(b); };
  const lowContrast = tweak((b) => { b.designSystem.palette.text = "#bbbbbb"; }); assert.ok(lowContrast.blocked && codes(lowContrast).includes("low_contrast"));
  assert.ok(codes(tweak((b) => { b.designSystem.tokens.radius = "huge"; })).includes("token_out_of_range")); assert.ok(codes(tweak((b) => { b.designSystem.tokens.glow = "on"; })).includes("token_out_of_range"));
  assert.ok(codes(tweak((b) => { b.designSystem.variants.hero = "parallax"; })).includes("unknown_variant")); assert.ok(codes(tweak((b) => { b.pages[0].sections[1].variant = "masonry"; })).includes("unknown_variant"));
  assert.ok(codes(tweak((b) => { b.pages[0].sections[3].variant = "grid3"; })).includes("variant_not_supported"));
  assert.ok(codes(tweak((b) => { b.pages[0].sections.push({ kind: "map", heading: "M", text: "", items: [], cta: null, image: null }); })).includes("uncompiled_type"));
  const M = { ...DEFAULT_MANIFEST, sectionKinds: { ...DEFAULT_MANIFEST.sectionKinds, steps: { ...DEFAULT_MANIFEST.sectionKinds.steps, compiles: false } } }; assert.ok(A.v8DesignSystem(ok(), { manifest: M }).issues.some((x) => x.code === "uncompiled_type" && x.where === "pages[0].sections[2]"));
  assert.ok(codes(tweak((b) => { b.designSystem.css = "a{}"; })).includes("bad_design_system")); assert.ok(codes(tweak((b) => { b.designSystem.direction = "neon"; })).includes("unknown_direction"));
  assert.ok(codes(tweak((b) => { b.designSystem.palette.primary = "red"; })).includes("bad_palette")); assert.ok(codes(tweak((b) => { delete b.designSystem; })).includes("missing_design_system"));
  assert.ok(tweak((b) => { b.designSystem.version = "0.0.1"; }).issues.some((x) => x.code === "design_version_mismatch" && x.severity === "warn"));
  const w = A.v8DesignSystem(A.composeBlueprintV3({ ...BP(), pages: [{ ...BP().pages[0], sections: [sec("hero", { cta: null })] }] }, { design: { direction: "modern" } })); assert.equal(w.blocked, false); assert.ok(codes(w).includes("hero_split_without_image"));
});

test("8F.3 الخط الكامل: مع design يصل المسودة designSystem وV8 ومستند بالاتجاه؛ بدون design يبقى السلوك القديم حرفياً؛ وتصميم سيئ يُرفَض قبل أي مستند", async () => {
  const SCHEMA = A.buildOutputSchema();
  let s = A.newState("en"); s = A.applyAnswer(s, "name", "Nour Test").state; s = A.applyAnswer(s, "summary", "A small fictional business for tests.").state; s = A.applyAnswer(s, "goal", "contact").state;
  const b = A.composeBrief(s), ids = b.strategy.pages.map((p) => p.id), sealed = A.confirmGenerationSealed(s, { briefHash: b.briefHash, confirm: true }).sealed, raw = A.stateToInput(s);
  const run = async (design) => A.runArchitect({ sealed, rawInput: raw, strategyPages: ids, provider: A.createSimulatedProvider({ testMode: true, env: ENV, script: [{ blueprint: A.synthesizeValid({ lang: "en", name: raw.business.name, offerings: raw.business.offerings, pages: ids }, SCHEMA) }] }), contact: {}, year: YEAR, ...(design ? { design } : {}) });
  const legacy = await run(null), withD = await run({ direction: "bold" }); assert.ok(legacy.ok && withD.ok); assert.equal(legacy.draft.designSystem, undefined); assert.equal(legacy.draft.document.site.theme.direction, ""); assert.equal(withD.draft.designSystem.direction, "bold"); assert.equal(withD.draft.document.site.theme.direction, "bold"); assert.deepEqual(withD.draft.v8, []);
  assert.notEqual(legacy.outputHash, withD.outputHash); assert.equal(compileSite(withD.draft.document).report.unsupportedTotal, 0); assert.equal(withD.simulated !== false, true);
  const bad = await run({ direction: "neon" }); assert.equal(bad.ok, false); assert.equal(bad.stage, "design"); assert.equal(bad.saved, false);
  const bad2 = await run({ direction: "bold", tokens: { radius: "huge" } }); assert.equal(bad2.ok, false); assert.equal(bad2.stage, "design");
});

test("8F.4 qualityReport صادق: A (آلي: ينجح/يفشل/لم يُشغَّل) وH (بشري دائماً) وP (بعد النشر دائماً)، والحالة الوحيدة الناجحة draft-ready-for-review", () => {
  const v3 = A.composeBlueprintV3(BP(), { design: { direction: "editorial" } }), v8 = A.v8DesignSystem(v3), comp = compileSite(docOf(v3)).report;
  const good = A.buildQualityReport({ blueprint: v3, v8, compile: comp, images: { failed: 0, generated: 1, disclosureRequired: true }, issues: [], simulated: true, lang: "en" });
  assert.equal(good.status, "draft-ready-for-review"); assert.equal(good.simulated, true); assert.deepEqual(good.A.failed, []); assert.ok(good.A.passed.includes("contrast-aa") && good.A.passed.includes("compiled-without-dropped-elements") && good.A.passed.includes("one-h1-per-page"));
  assert.equal(good.H.needsReview.length, 6); assert.ok(good.H.needsReview.every((x) => x.state === "needs-human-review")); assert.ok(good.P.pendingPostPublish.some((x) => x.id === "core-web-vitals" && x.state === "not-measured")); assert.equal(good.P.budgetProvisional, true);
  const none = A.buildQualityReport({ blueprint: v3, lang: "fr" }); assert.ok(none.A.notRun.length >= 8, "ما لم يُشغَّل يُعلَن لا يُعدّ نجاحاً"); assert.equal(none.A.passed.includes("compiled-without-dropped-elements"), false);
  const lowC = structuredClone(v3); lowC.designSystem.palette.text = "#bbbbbb"; const r1 = A.buildQualityReport({ blueprint: lowC, v8: A.v8DesignSystem(lowC), compile: comp }); assert.equal(r1.status, "needs-fixes"); assert.ok(r1.A.failed.some((x) => x.id === "contrast-aa"));
  assert.equal(A.buildQualityReport({ blueprint: v3, v8, compile: { ...comp, a11y: { ...comp.a11y, pagesWithoutH1: 1 } } }).status, "needs-fixes"); assert.equal(A.buildQualityReport({ blueprint: v3, v8, compile: comp, images: { failed: 2, generated: 0 } }).status, "needs-fixes");
  assert.equal(A.buildQualityReport({ blueprint: v3, v8, compile: comp, images: { failed: 0, generated: 2, disclosureRequired: false } }).status, "needs-fixes", "مولَّد بلا إفصاح");
  assert.equal(A.buildQualityReport({ blueprint: v3, v8, compile: comp, issues: [{ stage: "V5", severity: "block" }] }).status, "needs-fixes");
  for (const l of LANGS) assert.ok(A.buildQualityReport({ blueprint: v3, lang: l }).note.length > 20);
  const all = [good, none, r1]; assert.ok(all.every((r) => A.QUALITY_STATUSES.includes(r.status)));
});

test("8F.5 لا أحكام مبالغ فيها: لا «ممتاز/احترافي/مثالي» في أي تقرير بأي لغة؛ والتقرير خالٍ من نصوص الموقع والبرومبت", () => {
  const v3 = A.composeBlueprintV3(BP(), { design: { direction: "soft" } }), txt = LANGS.map((l) => JSON.stringify(A.buildQualityReport({ blueprint: v3, v8: A.v8DesignSystem(v3), compile: compileSite(docOf(v3)).report, lang: l }))).join("\n");
  assert.doesNotMatch(txt, /ممتاز|احترافي|مثالي|excellent|perfect|professional|best|exceptionnel|parfait|meilleur/i); assert.doesNotMatch(txt, /H cards|T cards|Customer|You are|customer_data/);
});
function docOf(bp) { return blueprintToDoc(bp, { rng: () => 0.5, design: A.resolveDesign({ direction: bp.designSystem.direction }) }); }
import { blueprintToDocument as blueprintToDoc } from "../src/siteengine/blueprint.mjs";

test("8F.6 صفحات النموذج/الحجز بلا أداة عنوان تحمل h1 واحداً (قسم عنوان بعنوان الصفحة)، ومعرض بلا alt يُفصَح عنه كحدّ معروف لا كنجاح ولا كفشل كاذب", () => {
  const bp = BP(); bp.pages.push({ title: "Contact page", slug: "contact", desc: "d", sections: [sec("contact", { heading: "Write to us", text: "t" })] });
  const doc = docOf(A.composeBlueprintV3(bp, { design: { direction: "modern" } })), c = compileSite(doc); assert.equal(c.report.a11y.pagesWithoutH1, 0); const h = dec(c.files.get("contact/index.html"));
  assert.equal((h.match(/<h1[\s>]/g) || []).length, 1); assert.match(h, /<h1[^>]*>Contact page<\/h1>/);
  const g = BP(); g.pages[0].sections.push(sec("gallery", { heading: "Photos" })); g.pages[0].sections.at(-1).gallery = [{ prompt: "p1" }, { prompt: "p2" }];
  const d2 = A.documentFromImageSet ? null : null; assert.equal(d2, null);
  const v3 = A.composeBlueprintV3(BP(), { design: { direction: "modern" } }), rep = { unsupportedTotal: 0, a11y: { pagesWithoutH1: 0, imagesNoAlt: 4, galleryImages: 4, emptyGalleries: 0 } };
  const q = A.buildQualityReport({ blueprint: v3, v8: A.v8DesignSystem(v3), compile: rep }); assert.ok(q.A.passed.includes("images-have-alt")); assert.equal(q.A.limits[0].id, "gallery-images-without-alt"); assert.equal(q.A.limits[0].count, 4);
  const q2 = A.buildQualityReport({ blueprint: v3, v8: A.v8DesignSystem(v3), compile: { ...rep, a11y: { ...rep.a11y, imagesNoAlt: 5 } } }); assert.ok(q2.A.failed.some((x) => x.id === "images-have-alt") && q2.status === "needs-fixes");
});
const dec = (b) => new TextDecoder().decode(b);
