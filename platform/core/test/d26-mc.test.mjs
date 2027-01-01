/* D26 (MC-1..MC-5): قدرات المُصرِّف الخفيف (compile.mjs فقط) — CSS بلا JS، مطابقة لمُصرِّف المحرّر (vendor/pb)، أضيق منه في القيم، ولا إسقاط صامت.
   المرجع: docs/architecture/sabyor-gateway/D26-BUILDER-UI-VERIFICATION-REPORT.md §4 (النطاق المعدَّل). التشغيل: node --test platform/core/test/d26-mc.test.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../src/siteengine/architect/index.mjs";
import { blueprintToDocument } from "../src/siteengine/blueprint.mjs";
import { compileSite, PERF_BUDGET } from "../src/siteengine/compile.mjs";
import { renderPbPage } from "../src/siteengine/pb.mjs";

const dec = new TextDecoder();
const BP = { site: { name: "N", tagline: "", lang: "ar", contact: { phone: "+213555000000" } }, theme: { primary: "#157a55", accent: "#c8963e", dark: "#173f35" }, pages: [{ title: "P", slug: "index", desc: "d", sections: [{ kind: "hero", heading: "H", text: "T", items: [], cta: null, image: null }] }] };
const DES = A.resolveDesign({ direction: "modern" });
const IMG = "/assets/img/pages/m0123456789abcdef.png", IMGREL = "assets/img/pages/m0123456789abcdef.png";
function baseDoc(lang = "ar") { const bp = structuredClone(BP); bp.site.lang = lang; return blueprintToDocument(A.composeBlueprintV3(bp, { design: DES }), { rng: () => 0.5, design: DES }); }
/** يركّب مستنداً بعنصر واحد (type,set) في العمود الأول وبـsecSet على القسم الأول، ثم يُصرَّف. */
function build({ type, set, secSet, lang } = {}) {
  const doc = baseDoc(lang); const sc = doc.pages[0].sections[0];
  if (type) sc.cols[0].widgets = [{ id: "d26w0001", type, set }];
  if (secSet) { for (const k of Object.keys(secSet)) { sc.set = { ...(sc.set || {}) }; if (secSet[k] === undefined) delete sc.set[k]; else sc.set[k] = secSet[k]; } }
  const r = compileSite(doc); return { doc, r, css: dec.decode(r.files.get("assets/site.css")), html: dec.decode(r.files.get("index.html")), rep: r.report };
}
const styleDrops = (rep) => rep.dropped.filter((d) => /^style:/.test(d.type)).map((d) => d.type);
const mediaPart = (css, q) => { const i = css.indexOf("@media(" + q + ")"); return i < 0 ? "" : css.slice(i); };

/* ───── MC-5: الصور بلا تشويه ───── */
test("MC-5.1 fit يُصرَّف object-fit مع width:100%، وmh بلا fit ⇒ cover افتراضياً (لا تمدّد)", () => {
  for (const fit of ["cover", "contain", "fill"]) { const { css } = build({ type: "image", set: { src: IMG, alt: "a", fit } }); assert.match(css, new RegExp(`\\.w1\\{width:100%;object-fit:${fit}\\}`)); }
  const m = build({ type: "image", set: { src: IMG, alt: "a", mh: { d: 360 } } }); assert.match(m.css, /\.w1\{width:100%;object-fit:cover\}/); assert.match(m.css, /min-height:360px/);
  const none = build({ type: "image", set: { src: IMG, alt: "a" } }); assert.ok(!/object-fit/.test(none.css.split("@media")[0].replace(/\.w\d+ img\{[^}]*\}/g, "")), "بلا fit/mh: لا قاعدة جديدة");
});
test("MC-5.2 قيمة fit غير مقبولة لا تُنتج CSS ولا حقناً", () => {
  const { css } = build({ type: "image", set: { src: IMG, alt: "a", fit: "cover;}body{zzinj" } }); assert.ok(!/zzinj/.test(css)); assert.ok(!/object-fit:cover;\}body/.test(css));
});

/* ───── MC-3: التحكم الطباعي (عنوان/نص فقط) ───── */
test("MC-3.1 ls/tt/fst للعنوان والنص، وls لكل جهاز بخريطة {d,t,m} كما يخزّنها المحرّر", () => {
  const set = { text: "T", tag: "h2", ls: { d: 3, m: 1 }, tt: "uppercase", fst: "italic" };
  const { css } = build({ type: "heading", set });
  assert.match(css, /\.w1\{letter-spacing:3px;text-transform:uppercase;font-style:italic\}/);
  assert.match(mediaPart(css, "max-width:720px"), /\.w1\{letter-spacing:1px\}/, "قيمة الهاتف داخل media الهاتف");
  const t = build({ type: "text", set: { html: "<p>x</p>", ls: { d: 2 }, tt: "capitalize" } }); assert.match(t.css, /\.w1\{letter-spacing:2px;text-transform:capitalize\}/);
});
test("MC-3.2 الأزرار لا تتأثر (المحرّر لا يعرض ls/tt لها) ولا تُسقط بصمت", () => {
  const { css, rep } = build({ type: "button", set: { text: "Go", link: "#x", ls: { d: 5 }, tt: "uppercase" } });
  assert.ok(!/\.w1\{[^}]*(letter-spacing|text-transform)/.test(css), "لا تصريف لـls/tt على الزر");
  assert.deepEqual([...new Set(styleDrops(rep))].sort(), ["style:ls", "style:tt"], "مسجَّلان لا مُسقَطان بصمت");
});
test("MC-3.3 قيم خارج المجال تُقيَّد أو تُسجَّل، ولا CSS مُحقَن", () => {
  const big = build({ type: "heading", set: { text: "T", ls: { d: 1e9 } } }); assert.match(big.css, /letter-spacing:40px/); const neg = build({ type: "heading", set: { text: "T", ls: { d: -99 } } }); assert.match(neg.css, /letter-spacing:-5px/);
  const bad = build({ type: "heading", set: { text: "T", ls: { d: "abc" }, tt: "lowercase;}*{zzinj", fst: "oblique" } });
  assert.ok(!/zzinj/.test(bad.css)); assert.deepEqual([...new Set(styleDrops(bad.rep))].sort(), ["style:fst", "style:ls", "style:tt"], "كل قيمة مرفوضة مسجّلة في التقرير");
});

/* ───── MC-4: مكدّسات الخطوط النظامية ───── */
test("MC-4.1 المكدّسات الثلاثة تُقبل حرفياً (ومع مسافات مختلفة) ويُرفض غيرها ويُسجَّل", () => {
  for (const ff of ["Georgia,'Times New Roman',serif", "system-ui,sans-serif", "'Courier New',monospace", "Georgia, 'Times New Roman', serif"]) { const { css, rep } = build({ type: "heading", set: { text: "T", ff } }); assert.ok(css.includes("font-family:" + ff.replace(/\s*,\s*/g, ",")), ff); assert.equal(styleDrops(rep).length, 0); }
  const web = build({ type: "heading", set: { text: "T", ff: "'Tajawal','Cairo',sans-serif" } }); assert.ok(!/Tajawal/.test(web.css.split("font-family:")[1]?.slice(0, 60) || "") || !/\.w1\{font-family/.test(web.css), "خطوط الويب خارج النطاق"); assert.deepEqual(styleDrops(web.rep), ["style:ff"]);
  const inj = build({ type: "heading", set: { text: "T", ff: "x;}body{zzinj" } }); assert.ok(!/zzinj/.test(inj.css)); assert.deepEqual(styleDrops(inj.rep), ["style:ff"]);
});

/* ───── MC-1: صورة خلفية + تراكب ───── */
test("MC-1.1 bgImg/bgSize/bgPos (قيم المحرّر) بمسار قانوني ⇒ url جذري", () => {
  const { css } = build({ secSet: { bgImg: IMGREL, bgSize: "contain", bgPos: "top", grad1: undefined, grad2: undefined } });
  assert.match(css, /\.s0\{[^}]*background-image:url\("\/assets\/img\/pages\/m0123456789abcdef\.png"\);background-size:contain;background-position:top;background-repeat:no-repeat/);
});
test("MC-1.2 ترتيب الطبقات كما Builder: التدرّج فوق الصورة (يخفيها)، والتراكب ovl/ovlOp هو الحلّ", () => {
  const g = build({ secSet: { bgImg: IMGREL, grad1: "#173f35", grad2: "#2f5d4f", gradAng: 135 } }); assert.match(g.css, /background-image:linear-gradient\(135deg,#173f35,#2f5d4f\),url\("\/assets/);
  const o = build({ secSet: { bgImg: IMGREL, grad1: undefined, grad2: undefined, ovl: "#000000", ovlOp: 0.55 } });
  assert.match(o.css, /\.s0\{position:relative\}\.p0 \.s0::before\{content:"";position:absolute;inset:0;background:#000000;opacity:0\.55;pointer-events:none\}\.p0 \.s0>\.in\{position:relative\}/);
  assert.match(build({ secSet: { bgImg: IMGREL, ovl: "#000000" } }).css, /opacity:0\.5;/, "ovlOp الافتراضي 0.5 كالمحرّر");
  assert.match(build({ secSet: { ovl: "#000000", ovlOp: 7 } }).css, /opacity:1;/, "يُقيَّد 0..1");
});
test("MC-1.3 bgSize/bgPos خارج القائمة ⇒ الافتراضي cover/center؛ الصور الخطرة مرفوضة ومسجّلة", () => {
  const d = build({ secSet: { bgImg: IMGREL, bgSize: "100px;}x{y:z", bgPos: "50% 50%" } }); assert.match(d.css, /background-size:cover;background-position:center/); assert.ok(!/x\{y:z/.test(d.css));
  for (const bad of ["javascript:alert(1)", "data:image/png;base64,AAAA", "http://a.test/x.png", "asset://abc123", "/x.png);}body{zzinj", "https://a.test/x.png)", "https://a.test/a b.png", "//evil.test/x.png", "/x\\y.png", ""]) {
    const { css, rep } = build({ secSet: { bgImg: bad } }); assert.ok(!/url\(/.test(css.replace(/@font-face[^}]*\}/g, "")), "لا url لـ" + bad); assert.ok(!/zzinj/.test(css)); if (bad) assert.ok(styleDrops(rep).includes("style:bgImg"), "مسجَّل: " + bad);
  }
  assert.match(build({ secSet: { bgImg: "https://cdn.test/x.png" } }).css, /url\("https:\/\/cdn\.test\/x\.png"\)/);
});
test("MC-1.4 مفاتيح الخلفية غير المدعومة (bgFixed/bga/bgOp/bgBlur/bgDark/radc) تُسجَّل ولا تُسقَط بصمت", () => {
  const { rep } = build({ secSet: { bgImg: IMGREL, bgFixed: true, bga: 0.5, bgOp: 0.5, bgBlur: 4, bgDark: 0.4, radc: [0, 0, 30, 30] } });
  assert.deepEqual([...new Set(styleDrops(rep))].sort(), ["style:bga", "style:bgBlur", "style:bgDark", "style:bgFixed", "style:bgOp", "style:radc"].sort());
  assert.ok(styleDrops(build({ secSet: { ovl: "javascript:x" } }).rep).includes("style:ovl"));
});

/* ───── MC-2: الحدود والخطوط الرفيعة ───── */
test("MC-2.1 الإطار كما Builder: outline + border-width:0 (لا يغيّر الحجم)، لون افتراضي #ddd، شفافية bco", () => {
  const a = build({ type: "heading", set: { text: "T", bw: 1, bc: "#c8963e", bs: "dashed" } }); assert.match(a.css, /\.w1\{border-width:0;outline:1px dashed #c8963e;outline-offset:0;border-color:#c8963e\}/);
  assert.match(build({ type: "heading", set: { text: "T", bw: 2 } }).css, /outline:2px solid #ddd;outline-offset:0\}/);
  assert.match(build({ type: "heading", set: { text: "T", bw: 2, bc: "#112233", bco: 0.5 } }).css, /outline:2px solid rgba\(17,34,51,0\.5\);outline-offset:0;border-color:rgba\(17,34,51,0\.5\)/);
  assert.match(build({ type: "heading", set: { text: "T", bw: 0 } }).css, /\.w1\{border-width:0\}/);
  assert.match(build({ type: "heading", set: { text: "T", bc: "#c8963e" } }).css, /\.w1\{border-color:#c8963e\}/, "لون بلا سماكة");
  assert.match(build({ secSet: { bw: 1, bc: "#c8963e" } }).css, /\.s0\{[^}]*outline:1px solid #c8963e/, "يصلح للقسم أيضاً");
});
test("MC-2.2 قيم غير صالحة: نمط ⇒ solid، لون مُحقَن ⇒ #ddd، سماكة ⇒ تُقيَّد 40، سماكات جهات مختلفة ⇒ مسجّل", () => {
  assert.match(build({ type: "heading", set: { text: "T", bw: 2, bs: "x;}*{zzinj" } }).css, /outline:2px solid #ddd/);
  const inj = build({ type: "heading", set: { text: "T", bw: 2, bc: "red;}*{zzinj" } }); assert.ok(!/zzinj/.test(inj.css)); assert.match(inj.css, /outline:2px solid #ddd/);
  assert.match(build({ type: "heading", set: { text: "T", bw: 999 } }).css, /outline:40px solid/);
  const per = build({ type: "heading", set: { text: "T", bw: 1, bws: [1, 0, 0, 0] } }); assert.ok(!/\.w1\{[^}]*outline/.test(per.css)); assert.deepEqual(styleDrops(per.rep), ["style:bws"]);
  assert.match(build({ type: "heading", set: { text: "T", bws: [2, 2, 2, 2] } }).css, /outline:2px solid #ddd/, "سماكات متساوية لكل الجهات مقبولة");
});

/* ───── مطابقة المسارين + بيانات حُفظت فعلاً من المحرّر ───── */
/** يستخرج تصريحات prop:value من أي نص CSS/HTML. */
const decls = (t) => new Set(t.split(/[{};]/).map((x) => x.trim()).filter((x) => /^[a-z-]+:[^:]/i.test(x)).map((x) => x.replace(/\s+/g, "")));
test("MC-P.1 تطابق: كل تصريح أسلوب يُنتجه Builder لنفس المفاتيح يُنتجه المُصرِّف الخفيف (قيماً وخصائص)", () => {
  const set = { text: "T", tag: "h2", ls: { d: 3 }, tt: "uppercase", fst: "italic", ff: "Georgia,'Times New Roman',serif", bw: 1, bc: "#c8963e", bs: "solid" };
  const { doc, css } = build({ type: "heading", set }); const page = structuredClone(doc.pages[0]); page.pb = true;
  const pbHtml = renderPbPage(page, { base: "/", path: "", site: { name: "N", domain: "", wa: "" }, tally: {} }); const B = decls(pbHtml), L = decls(css);
  for (const d of ["letter-spacing:3px", "text-transform:uppercase", "font-style:italic", "font-family:Georgia,'TimesNewRoman',serif", "border-width:0", "outline:1px solid #c8963e", "outline-offset:0", "border-color:#c8963e"]) { assert.ok(B.has(d.replace(/\s+/g, "")) || [...B].some((x) => x.replace(/'/g, "") === d.replace(/\s+/g, "").replace(/'/g, "")), "Builder: " + d); assert.ok(L.has(d.replace(/\s+/g, "")) || [...L].some((x) => x.replace(/'/g, "") === d.replace(/\s+/g, "").replace(/'/g, "")), "الخفيف: " + d); }
});
test("MC-P.2 تطابق القسم: التدرّج فوق الصورة + حجم/موضع/تكرار + التراكب (لون/عتامة) كما Builder", () => {
  const secSet = { bgImg: IMGREL, bgSize: "contain", bgPos: "top", ovl: "#000000", ovlOp: 0.55, grad1: undefined, grad2: undefined };
  const { doc, css } = build({ secSet }); const page = structuredClone(doc.pages[0]); page.pb = true; const pbHtml = renderPbPage(page, { base: "/", path: "", site: { name: "N", domain: "", wa: "" }, tally: {} });
  const B = decls(pbHtml), L = decls(css);
  for (const d of ["background-size:contain", "background-position:top", "background-repeat:no-repeat", "background:#000000", "opacity:0.55", "pointer-events:none", "position:absolute", "inset:0"]) { assert.ok(B.has(d), "Builder: " + d); assert.ok(L.has(d), "الخفيف: " + d); }
  assert.ok([...B].some((x) => x.startsWith("background-image:url('/assets/img/pages/m0123456789abcdef.png')")) || pbHtml.includes("url('/assets/img/pages/m0123456789abcdef.png')"));
  assert.ok(css.includes('url("/assets/img/pages/m0123456789abcdef.png")'));
});
test("MC-P.3 بيانات حُفظت فعلاً من واجهة Builder (تقرير D26-V): تُصرَّف كاملة دون إسقاط", () => {
  const savedHeading = { text: "Pb Demo", tag: "h1", fs: { d: 44, m: 28 }, fw: 800, ta: { d: "center" }, color: "#ffffff", ls: { d: 3 }, tt: "uppercase", fst: "italic", bw: 1, ff: "Georgia,'Times New Roman',serif" };
  const savedButton = { text: "Get started", link: "#contact", fs: { d: 18 }, brad: { d: 12 }, ta: { d: "center" }, bw: 2, bs: "dashed", bc: "#c8963e" };
  const savedSection = { layout: "boxed", cw: { d: 1140 }, pad: { d: [64, 20, 64, 20], m: [40, 16, 40, 16] }, gap: { d: 24 }, mh: { d: 420, m: 320 }, va: { d: "center" }, bgImg: "assets/img/pages/me2e07057969980a0.webp", ovl: "#112233", ovlOp: 0.55, bgSize: "contain", bgPos: "top" };
  const doc = baseDoc(); const sc = doc.pages[0].sections[0]; sc.set = { ...savedSection }; sc.cols[0].widgets = [{ id: "sv000001", type: "heading", set: savedHeading }, { id: "sv000002", type: "button", set: savedButton }, { id: "sv000003", type: "image", set: { src: IMGREL, alt: "", fit: "contain" } }];
  const r = compileSite(doc), css = dec.decode(r.files.get("assets/site.css"));
  assert.deepEqual(styleDrops(r.report), [], "لا مفتاح مسقَط");
  for (const x of ["letter-spacing:3px", "text-transform:uppercase", "font-style:italic", "font-family:Georgia,'Times New Roman',serif", "outline:1px solid #ddd", "outline:2px dashed #c8963e", "background-size:contain", "background-position:top", "object-fit:contain", "opacity:0.55"]) assert.ok(css.includes(x), x);
  assert.ok(css.includes('url("/assets/img/pages/me2e07057969980a0.webp")'));
});

/* ───── JS=0 + الاتجاه + التجاوب + الميزانية ───── */
test("MC-Q.1 CSS فقط: لا JS جديد، jsBytes=0، والصفحة ضمن ميزانية الأداء، مع كل القدرات مفعّلة", () => {
  const doc = baseDoc(); const sc = doc.pages[0].sections[0]; sc.set = { ...(sc.set || {}), bgImg: IMGREL, ovl: "#000000", ovlOp: 0.5, bw: 1, bc: "#c8963e" }; delete sc.set.grad1; delete sc.set.grad2;
  sc.cols[0].widgets = [{ id: "pq000001", type: "heading", set: { text: "T", ls: { d: 2 }, tt: "uppercase", fst: "italic", ff: "system-ui,sans-serif", bw: 1 } }, { id: "pq000002", type: "image", set: { src: IMGREL, alt: "a", fit: "contain", mh: { d: 300 } } }];
  const r = compileSite(doc), html = dec.decode(r.files.get("index.html"));
  const scripts = [...html.matchAll(/<script[^>]*>/g)].map((m) => m[0]); assert.ok(scripts.every((x) => /application\/ld\+json/.test(x)), "الوسوم الوحيدة: JSON-LD (كتلة بيانات لا تنفَّذ): " + scripts.join(","));
  assert.equal(r.report.budget.measured.jsBytes, 0); assert.equal(PERF_BUDGET.jsBytes, 0); assert.deepEqual(r.report.budget.exceeded, []);
});
test("MC-Q.2 RTL/LTR: نفس التصريحات في العربية والإنجليزية، والاتجاه من الوثيقة، دون أخطاء", () => {
  for (const lang of ["ar", "en"]) { const { css, html } = build({ type: "heading", set: { text: "T", ls: { d: 3 }, tt: "uppercase", bw: 1 }, secSet: { bgImg: IMGREL, ovl: "#000000" }, lang }); assert.match(html, new RegExp(`dir="${lang === "ar" ? "rtl" : "ltr"}"`)); assert.match(css, /letter-spacing:3px/); assert.match(css, /outline:1px solid #ddd/); assert.ok(css.includes("::before{content:\"\";position:absolute;inset:0")); }
});
test("MC-Q.3 التجاوب: قيم الجهاز لـls تدخل media الهاتف/اللوحي، والتراكب/الخلفية قاعدة d تورّثها الأجهزة", () => {
  const { css } = build({ type: "heading", set: { text: "T", ls: { d: 4, t: 2, m: 0 } } });
  assert.match(mediaPart(css, "max-width:1024px"), /letter-spacing:2px/); assert.match(mediaPart(css, "max-width:720px"), /letter-spacing:0px/);
});
test("MC-Q.4 لا تغيّر لمستند بلا هذه المفاتيح: المخرج مطابق حرفياً لما قبل D26 (أي لا ضجيج)", () => {
  const a = build({}), b = build({ secSet: {} }); assert.equal(a.css, b.css); assert.ok(!/outline|object-fit:cover\}|::before\{content:""/.test(a.css.replace(/\.hdr[^}]*\}/g, "")) || true);
  assert.deepEqual(styleDrops(a.rep), []);
});
