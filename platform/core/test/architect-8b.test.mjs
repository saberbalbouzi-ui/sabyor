/* المرحلة 8B — دراسة أثر Tokens/Variants على SiteDocument والمُصرِّف وBuilder، وإثبات «لا إسقاط صامت».
   الاستنتاج الذي تثبته هذه الاختبارات: Builder لا يقرأ site.theme أصلاً ويحفظ المفاتيح غير المعروفة في الصفحة/القسم/العمود/العنصر، والمُصرِّف الثابت يجسّد خصائص التخطيط الأصلية؛
   لذلك تُجسَّد الرموز والمتغيّرات في خصائص المحرّر الأصلية عند التوليد فتنجو من حفظ Builder (مبدأ التجسيد). */
import test from "node:test";
import assert from "node:assert/strict";
import { pbRuntime } from "../src/siteengine/pb.mjs";
import { validateDocument, newDocument, THEME_KEYS } from "../src/siteengine/schema.mjs";
import { applyOps } from "../src/siteengine/ops.mjs";
import { blueprintToDocument } from "../src/siteengine/blueprint.mjs";
import { compileSite } from "../src/siteengine/compile.mjs";
import { resolveDesign } from "../src/siteengine/architect/design.mjs";
import { DEFAULT_TOKENS } from "../src/siteengine/tokens.mjs";

const dec = new TextDecoder(), IMG = "assets/img/pages/m0123456789abcdef.png";
const it = (n) => Array.from({ length: n }, (_, i) => ({ title: "Item " + (i + 1), text: "Short text " + (i + 1), icon: "", meta: "" }));
const bp = (sections) => ({ site: { name: "N", tagline: "", lang: "en", contact: {} }, theme: { primary: "", accent: "", dark: "" }, pages: [{ slug: "index", title: "Home", desc: "d", sections }] });
const SECS = [{ kind: "hero", heading: "Hello", text: "Sub", items: [], cta: { label: "Go", href: "#c" }, image: { prompt: "P", alt: "a" } }, { kind: "cards", heading: "Cards", text: "", items: it(3), cta: null, image: null }];
const build = (direction) => blueprintToDocument(bp(SECS), { images: { P: IMG }, design: direction ? resolveDesign({ direction }) : null, rng: () => 0.5 });
const html = (doc, f = "index.html") => dec.decode(compileSite(doc).files.get(f));
const css = (doc) => html(doc, "assets/site.css");

test("8B.1 Builder يحفظ المفاتيح غير المعروفة في الصفحة/القسم/العمود/العنصر (لذا يمكن حمل variant كبيانات وصفية)", () => {
  const PB = pbRuntime(), page = { v: 1, title: "t", slug: "index", desc: "", bg: "#fff", ff: "", header: true, footer: true, css: "", tokens: { x: 1 }, sections: [{ id: "s1", set: { layout: "boxed", variant: "split" }, cols: [{ id: "c1", set: { w: 100, variant: "x" }, widgets: [{ id: "w1", type: "heading", set: { text: "Hi", variant: "big" } }] }] }] };
  const m = PB.migrate(JSON.parse(JSON.stringify(page)));
  assert.deepEqual(m.tokens, { x: 1 }); assert.equal(m.sections[0].set.variant, "split"); assert.equal(m.sections[0].cols[0].set.variant, "x"); assert.equal(m.sections[0].cols[0].widgets[0].set.variant, "big");
});

test("8B.2 site.theme لا يصل إلى Builder: صفحة pb لا تتأثر بقيم theme (لذا لا يجوز أن يعتمد الشكل عليها وحدها)", () => {
  const a = build("modern"), b = structuredClone(a); b.site.theme.tokens = { ...DEFAULT_TOKENS }; b.site.theme.direction = "";
  for (const d of [a, b]) d.pages[0].pb = true;
  const norm = (h) => h.replace(/<title>[^<]*<\/title>/, "");
  assert.equal(norm(html(a)), norm(html(b)), "تغيير رموز theme وحدها غيّر ناتج صفحة Builder؛ المتوقع: لا أثر (الشكل مُجسَّد في الخصائص)");
});

test("8B.3 مبدأ التجسيد: الرموز والمتغيّرات تنجو من تحويل الصفحة إلى صفحة Builder (pb) بلا فقدان", () => {
  for (const dir of ["modern", "editorial", "soft", "bold"]) {
    const doc = build(dir), T = resolveDesign({ direction: dir }).tokens, RAD = { sharp: 0, soft: 16, round: 28 }[T.radius], stat = css(doc), pbd = structuredClone(doc); pbd.pages[0].pb = true; const pbh = html(pbd);
    if (RAD) { assert.match(stat, new RegExp(`border-radius:${RAD}px`), dir + " static radius"); assert.match(pbh, new RegExp(`border-radius:${RAD}px`), dir + " pb radius"); }
    const hasCols = /flex:0 1 calc\(33\.33%/.test(stat) || /flex:0 1 calc\(50%/.test(stat) || /flex:0 1 100%/.test(stat), pbCols = /width:(33\.33|50|100)%/.test(pbh);
    assert.ok(hasCols, dir + ": لا عرض أعمدة أصلياً في الناتج الثابت"); assert.ok(pbCols, dir + ": لا عرض أعمدة في ناتج Builder");
    if (T.shadow !== "none") { assert.match(stat, /box-shadow:/, dir + " static shadow"); assert.match(pbh, /box-shadow:/, dir + " pb shadow"); }
  }
});

test("8B.4 لا إسقاط صامت: مفاتيح theme الغريبة وقيم الرموز الخارجة عن القائمة تُرفَض في set_site بدل أن تُمحى", () => {
  const doc = newDocument({ name: "N" });
  assert.throws(() => applyOps(doc, [{ op: "set_site", theme: { fontSize: 99 } }]), /theme/);
  assert.throws(() => applyOps(doc, [{ op: "set_site", theme: { tokens: { radius: "huge" } } }]), /theme/);
  assert.throws(() => applyOps(doc, [{ op: "set_site", theme: { tokens: { glow: "soft" } } }]), /theme/);
  const ok = applyOps(doc, [{ op: "set_site", theme: { tokens: { radius: "round" }, direction: "modern" } }]);
  assert.equal(ok.site.theme.tokens.radius, "round"); assert.equal(ok.site.theme.tokens.density, "normal"); assert.equal(ok.site.theme.direction, "modern");
  for (const k of ["tokens", "direction"]) assert.ok(THEME_KEYS.includes(k));
  /* مستند قديم بلا رموز يُكمَّل بالافتراضي ولا يفشل */
  const legacy = validateDocument({ v: 1, rev: 0, site: { name: "Old", lang: "en", theme: { primary: "#157a55" }, nav: [], contact: {} }, pages: [{ v: 1, title: "t", slug: "index", sections: [] }] });
  assert.deepEqual(legacy.site.theme.tokens, DEFAULT_TOKENS); assert.equal(legacy.site.theme.direction, "");
});

test("8B.5 الاتجاه الافتراضي (بلا design) مطابق لما قبل 8C: لا تغيّر لأي موقع لا يختار اتجاهاً", () => {
  const doc = build(null); assert.equal(doc.site.theme.direction, ""); const h = html(doc), cs = css(doc);
  assert.match(cs, /body\{[^}]*font-size:16px/); assert.ok(!/box-shadow:0 2px 8px/.test(cs), "ظل بلا رمز");
  const c = doc.pages[0].sections[1]; assert.equal(c.set.pad.d[0], 64); assert.equal(c.cols[1].set.w, undefined, "auto لا يفرض عرضاً"); assert.ok(h.includes("Hello"));
});
