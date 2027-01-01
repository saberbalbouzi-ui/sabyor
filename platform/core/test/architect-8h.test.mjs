/* تعديلات ما بعد المراجعة: (1) ترويسة Responsive في المُصرِّف المشترك بلا JS؛ (2) Classic وSoft شخصيتان بنيويتان لا لونان فقط.
   الفحص البصري الفعلي للنماذج الأحد عشر على الهاتف/الحاسوب في e2e/review-shots.cjs؛ هنا فحوص البنية والعقد. */
import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../src/siteengine/architect/index.mjs";
import { compileSite } from "../src/siteengine/compile.mjs";
import { blueprintToDocument } from "../src/siteengine/blueprint.mjs";
import { contrast, mix } from "../src/siteengine/tokens.mjs";

const dec = (b) => new TextDecoder().decode(b), ENV = { SABYOR_ALLOW_SIMULATION: "1" }, SCHEMA = A.buildOutputSchema();
const sec = (kind, extra = {}) => ({ kind, heading: "H " + kind, text: "T " + kind, items: [], cta: null, image: null, ...extra });
const it = (n) => Array.from({ length: n }, (_, i) => ({ title: "I" + i, text: "t" + i, icon: "", meta: "" }));
const page = (slug, sections) => ({ title: slug, slug, desc: "d", sections });
const BP = (lang = "ar", n = 6) => ({ site: { name: "Nour", tagline: "", lang, contact: {} }, theme: { primary: "#157a55", accent: "#c8963e", dark: "#173f35" }, pages: [page("index", [sec("hero", { cta: { label: "Go", href: "#c" } }), sec("cards", { items: it(3) }), sec("steps", { items: it(3) }), sec("cta", { cta: { label: "Go", href: "#c" } })]), ...Array.from({ length: n - 1 }, (_, i) => page("p" + i, [sec("text")]))] });
const build = (direction, lang = "ar", n = 6) => compileSite(blueprintToDocument(A.composeBlueprintV3(BP(lang, n), { design: { direction } }), { rng: () => 0.5, design: A.resolveDesign({ direction }) }));

test("8H.1 ترويسة Responsive بلا JS: شعار + زر قائمة (checkbox/label) + nav بمعرّف، وCSS للهاتف بخصائص منطقية لـRTL، والقائمة لا تدفع الـHero", () => {
  for (const lang of ["ar", "fr", "en"]) {
    const out = build("classic", lang), h = dec(out.files.get("index.html")), css = dec(out.files.get("assets/site.css"));
    assert.match(h, /<header class="hdr"><div class="in"><a href="\/">Nour<\/a><input type="checkbox" id="mtg" class="mtg" aria-label="[^"]+" aria-controls="mnav"><label for="mtg" class="mbtn" aria-hidden="true"><i><\/i><\/label><nav aria-label="[^"]+" id="mnav">/);
    assert.equal((h.match(/<script/g) || []).length, 1, "لا سكربت سوى JSON-LD (القائمة بلا JS)"); assert.equal((h.match(/class="mtg"/g) || []).length, 1);
    const m = /@media\(max-width:720px\)\{\.hdr \.mbtn[\s\S]*?\.hdr nav a:last-child\{border-bottom:0\}\}/.exec(css); assert.ok(m, "كتلة الهاتف غائبة");
    assert.match(m[0], /\.hdr nav\{display:none;position:absolute;inset-inline:0;top:100%/, "القائمة فوق المحتوى لا داخل التدفق"); assert.match(m[0], /\.hdr \.mtg:checked~nav\{display:flex\}/); assert.match(m[0], /inset-inline-end:14px/); assert.match(m[0], /margin-inline-start:auto/);
    assert.doesNotMatch(m[0], /\b(left|right)\s*:/, "لا left/right حرفية (RTL)"); assert.match(css, /\.hdr \.mtg,\.hdr \.mbtn\{display:none\}/, "مخفي على الحاسوب");
    assert.match(css, /\.hdr \.in>a:first-child\{[^}]*text-overflow:ellipsis/, "اسم طويل لا يكسر الصف");
  }
  const one = compileSite(blueprintToDocument(A.composeBlueprintV3({ ...BP("ar", 1) }, { design: { direction: "classic" } }), { rng: () => 0.5 })), h1 = dec(one.files.get("index.html")); assert.doesNotMatch(h1, /class="mtg"/, "صفحة واحدة ⇒ لا زر قائمة");
});

test("8H.2 الترويسة على النماذج المتخصصة الأحد عشر + العام (×اتجاهيها): زر قائمة واحد، كل الصفحات في القائمة، روابطها موجودة فعلاً", async () => {
  const models = ["generic", ...A.PROFILE_IDS]; assert.equal(A.PROFILE_IDS.length, 11); assert.equal(models.length, 12, "11 نموذجاً متخصصاً + العام");
  for (const id of models) {
    const profile = id === "generic" ? A.GENERIC : A.PROFILES[id];
    for (const direction of profile.design.directions.slice(0, 2)) {
      let s = A.newState("ar"); if (id !== "generic") s = A.applyAnswer(s, "field", [id]).state; s = A.applyAnswer(s, "name", "نور").state; s = A.applyAnswer(s, "summary", "نشاط صغير نقدّم فيه خدماتنا بعناية.").state; s = A.applyAnswer(s, "goal", id === "generic" ? "contact" : profile.conversionGoals[0]).state;
      const b = A.composeBrief(s), ids = b.strategy.pages.map((p) => p.id), sealed = A.confirmGenerationSealed(s, { briefHash: b.briefHash, confirm: true }).sealed, raw = A.stateToInput(s);
      const r = await A.runArchitect({ sealed, rawInput: raw, strategyPages: ids, provider: A.createSimulatedProvider({ testMode: true, env: ENV, script: [{ blueprint: A.synthesizeValid({ lang: "ar", name: raw.business.name, offerings: raw.business.offerings, pages: ids }, SCHEMA) }] }), contact: {}, year: 2026, design: { direction } });
      assert.ok(r.ok, id + "/" + direction); const out = compileSite(r.draft.document), h = dec(out.files.get("index.html")), nav = /<nav aria-label="[^"]+" id="mnav">([\s\S]*?)<\/nav>/.exec(h)[1], links = [...nav.matchAll(/<a href="([^"]+)">/g)].map((x) => x[1]);
      assert.equal((h.match(/class="mtg"/g) || []).length, ids.length > 1 ? 1 : 0, id + ": زر القائمة"); assert.equal(links.length, ids.length, id + ": كل الصفحات في القائمة");
      for (const l of links) assert.ok(out.files.has(l === "/" ? "index.html" : l.replace(/^\//, "") + "index.html"), id + ": رابط بلا ملف " + l);
    }
  }
});

test("8H.3 Classic وSoft شخصيتان بنيويتان: رموز وبنية وألوان وهيرو مختلفة، وكلاهما يجتاز تباين AA", () => {
  const c = A.resolveDesign({ direction: "classic" }), s = A.resolveDesign({ direction: "soft" });
  assert.equal(c.tokens.radius, "sharp"); assert.equal(s.tokens.radius, "round"); assert.equal(c.tokens.shadow, "none"); assert.equal(s.tokens.shadow, "soft"); assert.notEqual(c.tokens.density, s.tokens.density);
  const vdiff = Object.keys({ ...c.variants, ...s.variants }).filter((k) => c.variants[k] !== s.variants[k]); assert.ok(vdiff.length >= 5, "متغيّرات مختلفة: " + vdiff); assert.equal(c.variants.hero, "centered"); assert.equal(s.variants.hero, "light");
  const tokDiff = Object.keys(c.tokens).filter((k) => c.tokens[k] !== s.tokens[k]); assert.ok(tokDiff.length >= 3, "3 رموز على الأقل: " + tokDiff);
  const hue = (hx) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hx.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0; const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360; };
  const dh = Math.abs(hue(c.palette.primary) - hue(s.palette.primary)); assert.ok(Math.min(dh, 360 - dh) > 60, "فرق لوني حقيقي في الأساسي: " + dh); assert.notEqual(c.palette.bg, s.palette.bg);
  assert.ok(contrast(c.palette.text, c.palette.bg) >= 12, "Classic عالي التباين (≥12): " + contrast(c.palette.text, c.palette.bg)); assert.ok(contrast(s.palette.text, s.palette.bg) >= 4.5);
  assert.deepEqual(A.checkDesign(c), []); assert.deepEqual(A.checkDesign(s), []);
});

test("8H.4 الفرق يظهر في الناتج المُصرَّف لنفس المخطط: زوايا 0 مقابل 28، هيرو داكن مقابل فاتح، بطاقات مظلَّلة مقابل بيضاء بظل، 3 أعمدة مقابل عمودين", () => {
  const C = build("classic"), S = build("soft"), cc = dec(C.files.get("assets/site.css")), sc = dec(S.files.get("assets/site.css")), ch = dec(C.files.get("index.html")), sh = dec(S.files.get("index.html"));
  assert.match(cc, /border-radius:0px/); assert.doesNotMatch(cc, /border-radius:28px|border-radius:21px/); assert.match(sc, /border-radius:28px|border-radius:21px/);
  assert.match(cc, /linear-gradient\(135deg,#0f1f33/, "هيرو Classic داكن رسمي"); assert.doesNotMatch(sc, /linear-gradient\(135deg,#42584a/, "هيرو Soft ليس قشرة داكنة"); assert.match(sc, /background:#f[0-9a-f]{5}/i);
  assert.match(cc, /flex:0 1 calc\(33\.33%/); assert.match(sc, /flex:0 1 calc\(50%/); assert.doesNotMatch(cc, /box-shadow:0 2px 8px/); assert.match(sc, /box-shadow:0 2px 8px/);
  const tint = mix("#ffffff", "#1e3a5f", 0.1); assert.ok(cc.toLowerCase().includes("background:" + tint), "لوحات Classic مظلَّلة لتبقى مرئية بلا ظل"); assert.equal((ch.match(/<h1[\s>]/g) || []).length, 1); assert.equal((sh.match(/<h1[\s>]/g) || []).length, 1);
  assert.equal(C.report.unsupportedTotal, 0); assert.equal(S.report.unsupportedTotal, 0);
});

test("8H.5 متغيّر الهيرو light: يُقبل من V8، ويسقط بلا نظام تصميم إلى السلوك القديم، ولا يكسر Builder (المنقّي لا يحذف شيئاً)", async () => {
  const { sanitizePbPage } = await import("../src/siteengine/pb.mjs");
  const v3 = A.composeBlueprintV3(BP("ar", 2), { design: { direction: "soft" } }); assert.equal(v3.pages[0].sections[0].variant, "light"); assert.deepEqual(A.v8DesignSystem(v3).issues, []);
  const doc = blueprintToDocument(v3, { rng: () => 0.5, design: A.resolveDesign({ direction: "soft" }) }), pg = structuredClone(doc.pages[0]); pg.pb = true; assert.equal(sanitizePbPage(pg).removed, 0);
  assert.ok(A.resolveDesign({ direction: "classic", variants: { hero: "light" } }).variants.hero === "light");
});
