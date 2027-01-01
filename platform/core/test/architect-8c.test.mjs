/* المرحلة 8C — Design System v1: اتجاهات تصميم (Presets كبيانات) + متغيّرات أقسام + رموز مغلقة + استجابة وحركة وتباين.
   بلا شبكة/مفتاح. هذه اختبارات بنية وتباين آلي (فئة A)؛ جودة التكوين البصري فئة H تُراجَع بشرياً (8G). */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { blueprintToDocument } from "../src/siteengine/blueprint.mjs";
import { compileSite } from "../src/siteengine/compile.mjs";
import { renderPbPage, sanitizePbPage } from "../src/siteengine/pb.mjs";
import { validateDocument } from "../src/siteengine/schema.mjs";
import { TOKEN_ENUMS, TOKEN_VALUES, VARIANTS, contrast } from "../src/siteengine/tokens.mjs";
import { DIRECTIONS, DIRECTION_IDS, PALETTE_KEYS, checkDesign, resolveDesign } from "../src/siteengine/architect/design.mjs";

const dec = new TextDecoder(), IMG = "assets/img/pages/m0123456789abcdef.png", sha = (s) => createHash("sha256").update(s).digest("hex").slice(0, 12);
const it = (n) => Array.from({ length: n }, (_, i) => ({ title: "Item " + (i + 1), text: "Short text " + (i + 1), icon: "", meta: "" }));
const KINDS = { hero: { kind: "hero", heading: "Hello", text: "Sub", items: [], cta: { label: "Go", href: "#c" }, image: { prompt: "P", alt: "a" } }, features: { kind: "features", heading: "F", text: "", items: it(4), cta: null, image: null }, cards: { kind: "cards", heading: "C", text: "", items: it(4), cta: null, image: null }, testimonials: { kind: "testimonials", heading: "T", text: "", items: it(3), cta: null, image: null }, team: { kind: "team", heading: "M", text: "", items: it(3), cta: null, image: null }, steps: { kind: "steps", heading: "S", text: "", items: it(3), cta: null, image: null }, gallery: { kind: "gallery", heading: "G", text: "", items: [], cta: null, image: { prompt: "P", alt: "a" } }, cta: { kind: "cta", heading: "Act", text: "now", items: [], cta: { label: "Go", href: "#c" }, image: null } };
const bp = (sections, lang = "en") => ({ site: { name: "N", tagline: "", lang, contact: { phone: "+213555123456" } }, theme: { primary: "#157a55", accent: "#c8963e", dark: "#173f35" }, pages: [{ slug: "index", title: "Home", desc: "d", sections }] });
const docOf = (sections, design, images = { P: IMG }, lang = "en") => blueprintToDocument(bp(sections, lang), { images, design, rng: () => 0.5 });
const files = (doc) => { const r = compileSite(doc); return { r, html: dec.decode(r.files.get("index.html")), css: dec.decode(r.files.get("assets/site.css")) }; };

test("8C.1 كل اتجاه: لوحة ألوان تجتاز تباين WCAG AA آلياً، ورموزه ومتغيّراته من القوائم المغلقة", () => {
  assert.ok(DIRECTION_IDS.length >= 5, DIRECTION_IDS.join());
  for (const id of DIRECTION_IDS) {
    const d = resolveDesign({ direction: id }); assert.deepEqual(checkDesign(d), [], id + " تباين");
    for (const [k, v] of Object.entries(d.tokens)) assert.ok(TOKEN_ENUMS[k].includes(v), `${id}.${k}`);
    for (const [k, v] of Object.entries(d.variants)) assert.ok(VARIANTS[k].includes(v), `${id}.${k}=${v}`);
    for (const k of PALETTE_KEYS) assert.match(d.palette[k], /^#[0-9a-f]{6}$/i, `${id}.${k}`);
  }
  /* الفاحص يرفض فعلاً: لوحة منخفضة التباين */
  const low = resolveDesign({ direction: "classic", palette: { text: "#bbbbbb" } }); assert.ok(checkDesign(low).some((x) => x.code === "low_contrast" && x.pair === "text/bg"));
  assert.ok(contrast("#000000", "#ffffff") > 20 && contrast("#777777", "#ffffff") < 4.6);
});

test("8C.2 لا إسقاط صامت: مدخلات تصميم خارج القوائم تُرفَض بـbad_design", () => {
  const bad = (x, re) => assert.throws(() => resolveDesign(x), (e) => e.code === "bad_design" && re.test(e.message), JSON.stringify(x));
  bad({ direction: "neon" }, /اتجاه/); bad({ direction: "modern", css: "a{}" }, /مفاتيح/); bad({ tokens: { radius: "huge" } }, /رموز/); bad({ tokens: { glow: "soft" } }, /رموز/);
  bad({ variants: { hero: "parallax" } }, /متغيّر/); bad({ variants: { faq: "grid3" } }, /بلا متغيّرات/); bad({ palette: { primary: "red" } }, /سداسي/); bad({ palette: { neon: "#ffffff" } }, /مفتاح لون/); bad([], /كائن/);
  const ok = resolveDesign({ direction: "soft", tokens: { shadow: "none" }, variants: { cards: "list" }, palette: { accent: "#aa5533" } });
  assert.equal(ok.tokens.shadow, "none"); assert.equal(ok.tokens.radius, "round"); assert.equal(ok.variants.cards, "list"); assert.equal(ok.palette.accent, "#aa5533");
});

test("8C.3 كل متغيّر لكل نوع: يُصرَّف بصفر عنصر غير مُصرَّف، وصفحة Builder (pb) تحفظه بلا إسقاط، والمتغيّرات المختلفة تُنتج ناتجاً مختلفاً", () => {
  for (const [kind, list] of Object.entries(VARIANTS)) {
    const seen = new Map();
    for (const v of list) {
      const sec = { ...KINDS[kind], variant: v }, doc = docOf([sec], resolveDesign({ direction: "classic" })), { r, html, css } = files(doc);
      assert.equal(r.report.unsupportedTotal, 0, `${kind}/${v}: ${JSON.stringify(r.report.unsupported)}`);
      const pg = structuredClone(doc.pages[0]); pg.pb = true; assert.equal(sanitizePbPage(pg).removed, 0, `${kind}/${v} pb`); assert.ok(renderPbPage(pg).length > 2000, `${kind}/${v} pb render`);
      validateDocument(doc); seen.set(v, sha(html + css));
    }
    /* لا قيمة متغيّر ميتة: كل متغيّر ينتج ناتجاً مختلفاً عن غيره (باستثناء ما يسقط صراحةً كـ hero split بلا صورة وهو مختبَر أدناه) */
    assert.equal(new Set(seen.values()).size, list.length, `${kind}: متغيّرات متطابقة الناتج ${JSON.stringify([...seen])}`);
  }
});

test("8C.4 hero split بلا صورة يسقط صراحةً إلى centered (لا عمود فارغ)", () => {
  const sec = { ...KINDS.hero, variant: "split" }, withImg = docOf([sec], resolveDesign({ direction: "classic" })), noImg = docOf([sec], resolveDesign({ direction: "classic" }), {});
  assert.equal(withImg.pages[0].sections[0].cols.length, 2); assert.equal(noImg.pages[0].sections[0].cols.length, 1);
  assert.equal(files(noImg).r.report.unsupportedTotal, 0);
});

test("8C.5 الرموز تغيّر خصائص المحرّر الأصلية فعلاً (مقياس الخط، الكثافة، الاستدارة، الظل)", () => {
  const h1 = (d) => d.pages[0].sections[0].cols[0].widgets.find((w) => w.type === "heading").set.fs.d, pad = (d) => d.pages[0].sections[0].set.pad.d[0], rad = (d) => d.pages[0].sections[1].cols[1].widgets[0].set.rad.d, sh = (d) => d.pages[0].sections[1].cols[1].widgets[0].set.shadow;
  const mk = (tokens) => docOf([KINDS.hero, KINDS.cards], resolveDesign({ direction: "classic", tokens }), {});
  assert.equal(h1(mk({ scale: "compact" })), TOKEN_VALUES.scale.compact.h1); assert.equal(h1(mk({ scale: "large" })), TOKEN_VALUES.scale.large.h1);
  assert.equal(pad(mk({ density: "tight" })), TOKEN_VALUES.density.tight.pad); assert.equal(pad(mk({ density: "airy" })), TOKEN_VALUES.density.airy.pad);
  assert.equal(rad(mk({ radius: "sharp" })), 0); assert.equal(rad(mk({ radius: "round" })), 28); assert.equal(sh(mk({ shadow: "lifted" })), "md"); assert.equal(sh(mk({ shadow: "none" })), undefined);
});

test("8C.6 الاتجاهات الخمسة مختلفة فعلاً بصرياً (ناتج HTML+CSS متمايز) وبلا أي عنصر غير مُصرَّف", () => {
  const SEC = ["hero", "cards", "steps", "gallery", "testimonials", "cta"].map((k) => KINDS[k]), hashes = new Map();
  for (const id of DIRECTION_IDS) { const { r, html, css } = files(docOf(SEC, resolveDesign({ direction: id }))); assert.equal(r.report.unsupportedTotal, 0, id); assert.equal(r.report.a11y.pagesWithoutH1, 0); hashes.set(id, sha(html + css)); }
  assert.equal(new Set(hashes.values()).size, DIRECTION_IDS.length, JSON.stringify([...hashes]));
});

test("8C.7 الاستجابة: نقاط كسر هاتف/لوح/مكتب/شاشة كبيرة، وأعمدة النسب تتحوّل إلى صف كامل على الهاتف", () => {
  const { css } = files(docOf([KINDS.cards], resolveDesign({ direction: "modern" })));
  assert.match(css, /@media\(min-width:1600px\)\{[\s\S]*?max-width:1320px/); assert.match(css, /@media\(max-width:1024px\)\{[\s\S]*?flex:0 1 calc\(50%/); assert.match(css, /@media\(max-width:720px\)\{[\s\S]*?flex:0 1 100%/);
  assert.match(css, /calc\(33\.33% - 16px\)/, "ثلاثة أعمدة بمسافة 24");
});

test("8C.8 الحركة والتركيز: reduced-motion يعطّل كل انتقال، والحركة الخفيفة تُعرَّف فقط عند no-preference، وfocus-visible مرئي", () => {
  const { css } = files(docOf([KINDS.hero], resolveDesign({ direction: "bold" })));
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{\*\{[^}]*transition:none!important/); assert.match(css, /@media\(prefers-reduced-motion:no-preference\)\{[\s\S]*?\.btnrow a:hover\{transform:translateY\(-1px\)\}/); assert.match(css, /:focus-visible\{outline/);
  assert.ok(!/animation:[^n]/.test(css.replace(/animation:none!important/g, "")), "لا حركة مستمرة");
  assert.equal((css.match(/@keyframes/g) || []).length, 0);
});

test("8C.9 الأمان: نصوص تحوي حقناً داخل أقسام بمتغيّرات تبقى نصاً، ولا سكربت سوى JSON-LD", () => {
  const X = '<script>alert(1)</script><img src=x onerror=alert(2)>';
  const secs = Object.values(KINDS).map((s) => ({ ...s, heading: X, text: X, items: s.items.map((i) => ({ ...i, title: X, text: X })) }));
  for (const id of DIRECTION_IDS) { const { html, css } = files(docOf(secs, resolveDesign({ direction: id }))); assert.doesNotMatch(html + css, /<script(?![^>]*ld\+json)/i, id); assert.doesNotMatch(html, /<img[^>]*onerror|<img src=x/i, id); }
});

test("8C.10 التوافق للخلف: بلا design يبقى الناتج كما كان (auto/classic الضمني)، والمستند القديم يُصرَّف بلا أخطاء", () => {
  const { r, css } = files(docOf([KINDS.hero, KINDS.cards, KINDS.steps], null)); assert.equal(r.report.unsupportedTotal, 0); assert.ok(!/calc\(33\.33%/.test(css), "auto لا يفرض أعمدة"); assert.match(css, /body\{[^}]*font-size:16px/);
});

test("8C.11 كل Profile (والعام) يعلن ≥2 اتجاه تصميم معروفاً، والدمج يتّحدها، والاتجاه المجهول يُرفَض", async () => {
  const A = await import("../src/siteengine/architect/index.mjs"), { validateProfile } = await import("../src/siteengine/architect/profile.mjs");
  for (const p of [A.GENERIC, ...Object.values(A.PROFILES)]) { assert.ok(p.design.directions.length >= 2, p.id); for (const d of p.design.directions) assert.ok(DIRECTION_IDS.includes(d), `${p.id}:${d}`); }
  const m = A.mergeProfiles([A.PROFILES.restaurants, A.PROFILES.engineering]); assert.ok(m.design.directions.length >= 2 && m.design.directions.length <= 4);
  assert.throws(() => validateProfile({ ...structuredClone(A.GENERIC), design: { presets: ["calm"], directions: ["neon", "soft"] } }), /اتجاه تصميم غير معروف/);
  assert.throws(() => validateProfile({ ...structuredClone(A.GENERIC), design: { presets: ["calm"], directions: ["soft", "soft"] } }), /مكررة/);
});
