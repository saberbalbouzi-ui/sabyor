/* المرحلة 8A — توسيع القدرات الأساسية: أقسام جديدة (معرض، بطاقات، خطوات، حجز، آراء، أسعار، فريق) تُصرَّف، وتُحرَّر في Builder، وضمن ميزانية الأداء المبدئية، بلا عنصر غير مُصرَّف؛
   + أساس الوصول (a11y) وSEO. لا Gemini ولا مفتاح: مزوّد محاكى موسوم حيث لزم. هذه اختبارات بنية وتكامل، لا اختبار جودة نموذج. */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as A from "../src/siteengine/architect/index.mjs";
import { layerCapabilities } from "../src/siteengine/architect/layers.mjs";
import { SECTION_KINDS, blueprintToDocument, validateBlueprint } from "../src/siteengine/blueprint.mjs";
import { compileSite, PERF_BUDGET } from "../src/siteengine/compile.mjs";
import { renderPbPage, sanitizePbPage } from "../src/siteengine/pb.mjs";
import { validateDocument, COMPILED_TYPES } from "../src/siteengine/schema.mjs";
import { applyOps } from "../src/siteengine/ops.mjs";

const NEW = ["gallery", "cards", "steps", "booking", "testimonials", "pricing", "team"], GATED = ["testimonials", "pricing", "team"];
const IMG = "assets/img/pages/m0123456789abcdef.png";
const dec = new TextDecoder();
const items = (n, meta) => Array.from({ length: n }, (_, i) => ({ title: `Item ${i + 1}`, text: `Text ${i + 1} about the offer.`, icon: "", meta: meta ? `${meta} ${i + 1}` : "" }));
const SEC = {
  gallery: { kind: "gallery", heading: "Our work", text: "A few pictures", items: [], cta: null, image: { prompt: "P1", alt: "alt" } },
  cards: { kind: "cards", heading: "Offers", text: "What we offer", items: items(3, "3 days"), cta: null, image: null },
  steps: { kind: "steps", heading: "How it works", text: "", items: items(4), cta: null, image: null },
  booking: { kind: "booking", heading: "Book now", text: "Choose a time", items: [], cta: { label: "Reserve", href: "#contact" }, image: null },
  testimonials: { kind: "testimonials", heading: "Clients", text: "", items: items(3, "Oran"), cta: null, image: null },
  pricing: { kind: "pricing", heading: "Plans", text: "", items: items(3, "from 1000"), cta: null, image: null },
  team: { kind: "team", heading: "Team", text: "", items: items(3, "Role"), cta: null, image: null },
};
const bpOf = (sections, lang = "en", contact = { phone: "+213555123456", email: "a@b.example" }) => ({ site: { name: "Dar Test", tagline: "t", lang, contact }, theme: { primary: "#157a55", accent: "#c8963e", dark: "#173f35" }, pages: [{ slug: "index", title: "Home", desc: "d", sections: [{ kind: "hero", heading: "Hello", text: "x", items: [], cta: null, image: null }, ...sections] }] });
const docOf = (kinds, lang) => blueprintToDocument(bpOf(kinds.map((k) => SEC[k]), lang), { images: { P1: IMG }, rng: () => 0.5 });
const html = (doc, file = "index.html", opts) => dec.decode(compileSite(doc, opts).files.get(file));

test("8A.1 سجل القدرات: الأقسام الجديدة مسجّلة ومُصرَّفة؛ أقسام «بيانات العميل» لا تُعرَض على النموذج ما لم يقدّم العميل بياناتها", () => {
  for (const k of NEW) assert.ok(SECTION_KINDS.includes(k) && A.DEFAULT_MANIFEST.sectionKinds[k].compiles === true, k);
  for (const k of ["gallery", "cards", "steps", "booking"]) assert.ok(A.DEFAULT_MANIFEST.offeredKinds.includes(k), k + " يُعرَض");
  for (const k of GATED) { assert.ok(!A.DEFAULT_MANIFEST.offeredKinds.includes(k), k + " لا يُعرَض افتراضياً"); assert.equal(A.DEFAULT_MANIFEST.sectionKinds[k].needs, { testimonials: "testimonials", pricing: "prices", team: "team" }[k]); }
  const m = A.buildManifest({ customerData: ["testimonials", "prices"] }); assert.ok(m.offeredKinds.includes("testimonials") && m.offeredKinds.includes("pricing") && !m.offeredKinds.includes("team"));
  assert.notEqual(m.hash, A.DEFAULT_MANIFEST.hash);
  for (const t of ["testimonial", "gallery", "table"]) assert.ok(COMPILED_TYPES.includes(t), t);
  /* النموذج لا يستطيع اختلاق آراء/أسعار/فريق: النوع يسقط إلى text مع تسجيل */
  for (const k of GATED) { const r = A.validateBlueprintV2({ site: { name: "N", lang: "en" }, pages: [{ title: "t", sections: [{ kind: k, heading: "h", items: [{ title: "Someone", text: "Great!", meta: "5 stars" }] }] }] }); assert.equal(r.blueprint.pages[0].sections[0].kind, "text", k); assert.equal(r.report.kindFallbacks, 1); }
  const ok = A.validateBlueprintV2({ site: { name: "N", lang: "en" }, pages: [{ title: "t", sections: [{ kind: "pricing", heading: "h", items: [{ title: "Basic", text: "x", meta: "1000" }] }] }] }, { manifest: m });
  assert.equal(ok.blueprint.pages[0].sections[0].kind, "pricing"); assert.equal(ok.blueprint.pages[0].sections[0].items[0].meta, "1000");
  assert.match(layerCapabilities(A.DEFAULT_MANIFEST), /- gallery: image=supported/); assert.doesNotMatch(layerCapabilities(A.DEFAULT_MANIFEST), /- pricing:/);
});

test("8A.2 كل قسم جديد: يُنتج مستنداً صالحاً ويُصرَّف بصفر عنصر غير مُصرَّف وبناتج ظاهر", () => {
  for (const k of NEW) {
    const doc = docOf([k]); const out = compileSite(doc); assert.equal(out.report.unsupportedTotal, 0, `${k}: ${JSON.stringify(out.report.unsupported)}`);
    const h = dec.decode(out.files.get("index.html")); assert.ok(h.includes("Hello"), k);
    const probe = { gallery: `<img src="/${IMG}"`, cards: "3 days", steps: ">4<", booking: "Reserve", testimonials: "<blockquote>", pricing: "<th scope=\"col\">Plan</th>", team: "Role 1" }[k];
    assert.ok(h.includes(probe), `${k}: لا أثر ظاهر في HTML (${probe})`);
  }
  const all = docOf(NEW); assert.equal(compileSite(all).report.unsupportedTotal, 0);
});

test("8A.3 قابلية التحرير في Builder: عناصر القسم أنواع Builder الحقيقية وتُصرَّف بمُصرِّف المحرّر نفسه دون إسقاط", () => {
  const doc = docOf(NEW), KNOWN = new Set(["heading", "text", "image", "button", "iconbox", "contact", "gallery", "testimonial", "table"]);
  const types = new Set(); (function w(n) { if (Array.isArray(n)) n.forEach(w); else if (n && typeof n === "object") { if (typeof n.type === "string" && n.set) types.add(n.type); Object.values(n).forEach(w); } })(doc.pages);
  for (const t of types) assert.ok(KNOWN.has(t), "نوع عنصر غير متوقع: " + t);
  for (const t of ["gallery", "testimonial", "table"]) assert.ok(types.has(t), t + " غائب");
  const pg = structuredClone(doc.pages[0]); pg.pb = true;
  const { page: clean, removed } = sanitizePbPage(pg); assert.equal(removed, 0, "المنقّي أسقط شيئاً من عناصر القسم");
  const out = renderPbPage(pg); assert.ok(out.length > 2000);
  assert.match(out, /pb-ts/, "مُصرِّف المحرّر لا يعرف testimonial"); assert.match(out, /pb-gal/, "gallery"); assert.match(out, /<table/, "table"); assert.match(out, /Reserve/);
  /* لا مفاتيح set خارج ما يعرّفه المحرّر لنفس النوع */
  const def = (t) => ({ testimonial: ["img", "name", "role", "text", "stars", "tbg", "rad"], gallery: ["grid", "imgs", "cols", "gap", "ratio", "rad", "gcols", "grows", "cells", "gfit", "rows"], table: ["tbl", "thead", "tzb", "thbg", "thc", "tbd", "tbfs", "tbal"] })[t];
  (function w(n) { if (Array.isArray(n)) n.forEach(w); else if (n && typeof n === "object") { if (def(n.type) && n.set) for (const k of Object.keys(n.set)) assert.ok(def(n.type).includes(k), `${n.type}.${k} ليس حقلاً في المحرّر`); Object.values(n).forEach(w); } })(doc.pages);
});

test("8A.4 التحرير الفعلي: عملية تعديل على عنصر جديد تغيّر الناتج المنشور ولا تكسر المستند", () => {
  const doc = docOf(["testimonials", "pricing"]); let wid = null, tb = null;
  (function w(n) { if (Array.isArray(n)) n.forEach(w); else if (n && typeof n === "object") { if (n.type === "testimonial" && !wid) wid = n.id; if (n.type === "table") tb = n.id; Object.values(n).forEach(w); } })(doc.pages);
  const r = applyOps(doc, [{ op: "set_widget", page: "index", widget: wid, set: { text: "EDITED-QUOTE", name: "Amina", stars: 5 } }, { op: "set_widget", page: "index", widget: tb, set: { tbl: "A | B\nEDITED-CELL | 1" } }], { rng: () => 0.3 });
  const d2 = r.doc || r; validateDocument(d2); const h = html(d2); assert.ok(h.includes("EDITED-QUOTE") && h.includes("Amina") && h.includes("EDITED-CELL") && h.includes('aria-label="5/5"'));
  assert.throws(() => applyOps(doc, [{ op: "set_widget", page: "index", widget: wid, set: { onclick: "x" } }], {}), /غير/);
});

test("8A.5 الأمان: حقن في كل حقول الأقسام الجديدة يبقى نصاً مهرَّباً، ومعرض بلا صور لا يُنشر فارغاً", () => {
  const X = `<script>alert(1)</script><img src=x onerror=alert(2)> javascript:alert(3) "|<b>`;
  const secs = NEW.map((k) => ({ ...SEC[k], heading: X, text: X, items: SEC[k].items.map((i) => ({ ...i, title: X, text: X, meta: X })) }));
  const bp = validateBlueprint(bpOf(secs)); const doc = blueprintToDocument(bp, { images: {} }); const out = compileSite(doc);
  const all = [...out.files.values()].map((u) => dec.decode(u)).join("\n");
  assert.doesNotMatch(all, /<script(?![^>]*ld\+json)/i); assert.doesNotMatch(all, /onerror\s*=|<img src=x|href="javascript:/i);
  assert.equal(out.report.a11y.emptyGalleries, 1, "المعرض بلا صور يُسجَّل ولا يُنشر فارغاً"); assert.doesNotMatch(dec.decode(out.files.get("index.html")), /class="w\d+"><\/div>/);
  /* آراء بلا أي صورة أو نجوم مختلقة */
  assert.doesNotMatch(all, /class="stars"/, "لا نجوم تقييم مختلقة");
});

test("8A.6 أساس الوصول وSEO: تخطَّ للمحتوى، main، nav مسمّاة، تركيز مرئي، تقليل الحركة، h1 واحد، JSON-LD كتلة بيانات فقط", () => {
  for (const lang of ["ar", "fr", "en"]) {
    const out = compileSite(docOf(NEW, lang), { baseUrl: "https://dar.sabyor.com" }), h = dec.decode(out.files.get("index.html")), css = dec.decode(out.files.get("assets/site.css"));
    assert.match(h, /<a class="skip" href="#main">/); assert.match(h, /<main id="main">/); assert.match(h, /<nav aria-label="[^"]+"[^>]*>/); assert.equal((h.match(/<h1[\s>]/g) || []).length, 1, "h1 واحد");
    assert.match(css, /:focus-visible\{outline/); assert.match(css, /prefers-reduced-motion:reduce/); assert.match(h, /<html lang="(ar|fr|en)" dir="(rtl|ltr)"/);
    const ld = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]; assert.equal(ld.length, 1); const j = JSON.parse(ld[0][1]); assert.equal(j["@graph"][0]["@type"], "WebSite"); assert.equal(j["@graph"][0].inLanguage, lang);
    assert.equal(j["@graph"][1].telephone, "+213555123456"); assert.equal(j["@graph"][1].url, "https://dar.sabyor.com/");
    assert.equal((h.match(/<script/g) || []).length, 1, "لا سكربت سوى كتلة البيانات المنظَّمة"); assert.equal(out.report.a11y.pagesWithoutH1, 0);
  }
  /* og:image فقط لمسار مطلق معروف؛ مراجع asset:// لا تُخمَّن */
  const h1 = html(docOf(["gallery"]), "index.html", { baseUrl: "https://dar.sabyor.com" }); assert.doesNotMatch(h1, /og:image/);
  const d = docOf(["cards"]); d.pages[0].sections[0].cols[0].widgets.push({ id: "imgx1", type: "image", set: { src: "/assets/hero.png", alt: "hero" } });
  const h2 = html(d, "index.html", { baseUrl: "https://dar.sabyor.com" }); assert.match(h2, /og:image" content="https:\/\/dar\.sabyor\.com\/assets\/hero\.png"/); assert.match(h2, /fetchpriority="high"/);
  /* لا نقص: JSON-LD لا يحمل "<" خاماً */
  const x = docOf([]); x.site.name = "A</script><b>"; assert.doesNotMatch(html(x), /<\/script><b>/);
});

test("8A.7 الميزانية المبدئية: تُقاس وتُسجَّل في التقرير؛ الموقع الكامل بكل الأقسام ضمنها؛ والتجاوز يُكشف لا يُخفى", () => {
  const out = compileSite(docOf(NEW)), b = out.report.budget; assert.equal(b.provisional, true); assert.equal(b.measured.jsBytes, 0);
  assert.ok(b.measured.largestHtml.bytes > 0 && b.measured.largestHtml.bytes < PERF_BUDGET.pageHtmlBytes, "HTML الصفحة " + b.measured.largestHtml.bytes); assert.ok(b.measured.cssBytes < PERF_BUDGET.cssBytes, "CSS " + b.measured.cssBytes);
  assert.deepEqual(b.exceeded, []);
  const big = docOf([]); for (let i = 0; i < 2; i++) big.pages[0].sections[0].cols[0].widgets.push({ id: "bigtx" + i, type: "text", set: { html: "<p>" + "x".repeat(90 * 1024) + "</p>" } });
  assert.deepEqual(compileSite(big).report.budget.exceeded, ["pageHtml:index.html"]);
});

test("8A.8 مسار Architect: مخرج نموذج محاكى يستعمل الأقسام الجديدة يمرّ V1–V7 بلا إسقاط ويُصرَّف بصفر عنصر غير مُصرَّف", async () => {
  const ENV = { SABYOR_ALLOW_SIMULATION: "1" };
  let s = A.newState("en"); for (const [k, v] of Object.entries({ name: "Dar Test", summary: "A small family restaurant serving traditional dishes, open every day in Oran.", goal: "contact" })) { if (A.questionsFor(s).some((q) => q.id === k)) s = A.applyAnswer(s, k, v).state; }
  const b = A.composeBrief(s), sealed = A.confirmGenerationSealed(s, { briefHash: b.briefHash, confirm: true }).sealed, rawInput = A.stateToInput(s), pages = b.strategy.pages.map((p) => p.id);
  const base = A.synthesizeValid({ lang: "en", name: "Dar Test", offerings: rawInput.business.offerings, pages }, A.buildOutputSchema());
  const bp = JSON.parse(JSON.stringify(base)); bp.pages[0].sections.push(
    { kind: "cards", heading: "Our dishes", text: "Made daily with care and attention.", items: [{ title: "Couscous", text: "Steamed and served warm.", meta: "Lunch" }, { title: "Tagine", text: "Slow cooked in clay.", meta: "Dinner" }] },
    { kind: "steps", heading: "How to order", items: [{ title: "Call us", text: "Tell us your date." }, { title: "Choose", text: "Pick your dishes." }, { title: "Enjoy", text: "We take care of the rest." }] },
    { kind: "gallery", heading: "The place", text: "A look inside.", imageBrief: { purpose: "gallery", subject: "a warm dining room with wooden tables", look: "photo", aspect: "4:3", alt: "Dining room" } },
    { kind: "booking", heading: "Reserve a table", text: "We will confirm quickly.", cta: { label: "Book", target: "contact" } });
  const prov = A.createSimulatedProvider({ testMode: true, env: ENV, script: () => ({ blueprint: bp }) });
  const r = await A.runArchitect({ sealed, rawInput, strategyPages: pages, provider: prov, contact: { phone: "+213555123456" }, year: 2026, seed: 1 });
  assert.equal(r.ok, true, `${r.stage}/${r.code} ${JSON.stringify(r.issues || []).slice(0, 300)}`);
  const kinds = r.draft.blueprint.pages[0].sections.map((x) => x.kind); for (const k of ["cards", "steps", "gallery", "booking"]) assert.ok(kinds.includes(k), k + " أُسقط: " + kinds);
  assert.equal(r.corrections.filter((c) => /kind/i.test(JSON.stringify(c))).length, 0, "لا تحويل نوع صامت");
  const out = compileSite(r.draft.document); assert.equal(out.report.unsupportedTotal, 0); assert.ok(dec.decode(out.files.get("index.html")).includes("Couscous"));
});
