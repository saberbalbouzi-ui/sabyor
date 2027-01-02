/* مخطط الموقع (Blueprint): العقد الصارم بين أي مزوّد ذكاء (أو المزوّد المحلي الحتمي) والمحرّك.
   النموذج لا يُنتج HTML ولا CSS ولا JS أبداً: يُنتج هذا المخطط فقط، ويُنقَّى هنا (مفاتيح مسموحة، أنواع أقسام من قائمة، نصوص بلا وسوم، أطوال محدودة)،
   ثم يحوّله blueprintToDocument إلى SiteDocument بقوالب أقسام ثابتة ⇒ حتى مخرجات خبيثة/مضلَّلة بحقن موجَّه لا تصل إلى الصفحة إلا كنص مُهرَّب. */
import { CoreError } from "../errors.mjs";
import { cleanColor, cleanHref, newDocument, validateDocument, rid } from "./schema.mjs";
import { TOKEN_VALUES, VARIANTS, mix } from "./tokens.mjs";

export const SECTION_KINDS = Object.freeze(["hero", "features", "about", "stats", "faq", "cta", "contact", "list", "text", "gallery", "cards", "steps", "booking", "testimonials", "pricing", "team"]);
export const BP_LIMITS = Object.freeze({ pages: 8, sections: 12, items: 8, text: 600, head: 120 });
export const plain = (v, n) => String(v ?? "").replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
export const slugOf = (s, fb) => { const x = String(s ?? "").toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 40); return x || fb; };

function cleanSection(s) {
  if (!s || typeof s !== "object") return null; const kind = SECTION_KINDS.includes(s.kind) ? s.kind : "text";
  const items = (Array.isArray(s.items) ? s.items : []).slice(0, BP_LIMITS.items).map((i) => (typeof i === "string" ? { title: plain(i, 80), text: "" } : { title: plain(i?.title ?? i?.q, 80), text: plain(i?.text ?? i?.a, 240), icon: [...String(i?.icon ?? "")].slice(0, 2).join(""), meta: plain(i?.meta, 40) })).filter((i) => i.title || i.text);
  const cta = s.cta && typeof s.cta === "object" ? { label: plain(s.cta.label, 40), href: cleanHref(s.cta.href) || "#contact" } : null;
  const image = s.image && typeof s.image === "object" ? { prompt: plain(s.image.prompt, 300), alt: plain(s.image.alt, 120) } : null;
  return { kind, variant: plain(s.variant, 20), heading: plain(s.heading, BP_LIMITS.head), text: plain(s.text, BP_LIMITS.text), items, cta: cta && cta.label ? cta : null, image: image && image.prompt ? image : null };
}
/** بيانات الاتصال حقائق يملكها العميل: لا تُقبل من مخرجات النموذج أبداً، وتُمرَّر هنا من مدخلاته الموثوقة فقط (واتساب/هاتف/بريد، منقّاة). */
export function cleanContact(c) {
  c = c && typeof c === "object" && !Array.isArray(c) ? c : {}; const o = {}, num = (v) => String(v ?? "").replace(/[^\d+]/g, "").slice(0, 20), ok = (v) => v.replace(/\D/g, "").length >= 6;
  const wa = num(c.whatsapp), ph = num(c.phone), em = String(c.email ?? "").trim();
  if (ok(wa)) o.whatsapp = wa; if (ok(ph)) o.phone = ph;
  if (em.length <= 254 && /^[^\s@<>"'`,;]{1,64}@[^\s@<>"'`,;]{1,190}\.[A-Za-z]{2,}$/.test(em)) o.email = em;
  return o;
}
/** ينقّي مخرجات المزوّد. يرمي bad_blueprint إن لم يبقَ ما يُبنى عليه. opts.contact = بيانات اتصال العميل الموثوقة (اختيارية)؛ site.contact القادم من النموذج يُهمَل دائماً. */
export function validateBlueprint(raw, { contact = null } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new CoreError("bad_blueprint", "مخرجات الذكاء ليست مخططاً صالحاً");
  const site = { name: plain(raw.site?.name, 80), tagline: plain(raw.site?.tagline, 160), lang: ["ar", "fr", "en"].includes(raw.site?.lang) ? raw.site.lang : "ar", contact: cleanContact(contact) };
  const theme = { primary: cleanColor(raw.theme?.primary), accent: cleanColor(raw.theme?.accent), dark: cleanColor(raw.theme?.dark) };
  const used = new Set(); let n = 0;
  const pages = (Array.isArray(raw.pages) ? raw.pages : []).slice(0, BP_LIMITS.pages).map((p, i) => {
    let slug = i === 0 ? "index" : slugOf(p?.slug || p?.title, "page-" + i); while (used.has(slug)) slug += "-" + (++n); used.add(slug);
    const sections = (Array.isArray(p?.sections) ? p.sections : []).slice(0, BP_LIMITS.sections).map(cleanSection).filter(Boolean);
    return { slug, title: plain(p?.title, 120) || site.name, desc: plain(p?.desc, 200), sections };
  }).filter((p) => p.sections.length);
  if (!site.name || !pages.length) throw new CoreError("bad_blueprint", "المخطط بلا اسم أو بلا صفحات صالحة");
  return { site, theme, pages };
}
const J = (id, type, set) => ({ id, type, set });
/** قوالب الأقسام الثابتة: النص يدخل كقيمة set فقط (يُهرَّب عند التصريف). */
export function sectionToDoc(s, { rng, dark = "#173f35", images = {}, lang = "ar", design = null }) {
  /* الرموز والمتغيّرات تُجسَّد هنا في خصائص المحرّر الأصلية (fs/rad/pad/gap/shadow/w…)؛ لا شيء منها يعتمد على site.theme عند العرض (8B) */
  const T = { scale: "normal", radius: "soft", density: "normal", shadow: "none", ...(design?.tokens || {}) }, SC = TOKEN_VALUES.scale[T.scale], RAD = TOKEN_VALUES.radius[T.radius], DEN = TOKEN_VALUES.density[T.density], SH = TOKEN_VALUES.shadow[T.shadow];
  const PAL = design?.palette || null, BG = PAL?.bg || "#ffffff", PRI = PAL?.primary || "#157a55", TINT = PAL ? mix(PAL.bg, PAL.primary, 0.1) : "#f3f7f5", GRAD2 = PAL ? mix(dark, PRI, 0.35) : "#2f5d4f";
  const variant = (kind, fb) => (VARIANTS[kind]?.includes(s.variant) ? s.variant : VARIANTS[kind]?.includes(design?.variants?.[kind]) ? design.variants[kind] : fb);
  const id = () => rid(rng), W = [], col = (widgets, set = {}) => ({ id: id(), set, widgets });
  const sec = (set, cols) => ({ id: id(), set: { layout: "boxed", cw: { d: 1140 }, pad: { d: [DEN.pad, 20, DEN.pad, 20], m: [DEN.padM, 16, DEN.padM, 16] }, gap: { d: DEN.gap }, ...set }, cols });
  const h = (text, tag = "h2", extra = {}) => J(id(), "heading", { text, tag, fs: { d: tag === "h1" ? SC.h1 : SC.h2, m: tag === "h1" ? Math.round(SC.h1 * 0.64) : Math.round(SC.h2 * 0.75) }, fw: 800, ta: { d: "center" }, ...extra });
  const p = (text, extra = {}) => J(id(), "text", { html: `<p>${String(text).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])}</p>`, fs: { d: SC.body, m: SC.body - 2 }, ta: { d: "center" }, ...extra });
  const btn = (c, extra = {}) => J(id(), "button", { text: c.label, link: c.href, fs: { d: 18 }, brad: { d: Math.round(RAD * 0.75) }, ta: { d: "center" }, ...extra });
  const img = images[s.image?.prompt] ? J(id(), "image", { src: images[s.image.prompt], alt: s.image.alt || s.heading || "", fit: "cover" }) : null;
  const card = { bg: PAL && !SH ? TINT : "#ffffff", rad: { d: RAD }, pad: { d: [20, 16, 20, 16], m: [16, 12, 16, 12] }, al: { d: "center" }, ...(SH ? { shadow: SH } : {}) };
  /** عرض الأعمدة حسب المتغيّر: نسبة مئوية أصلية في المحرّر (w)؛ auto = بلا فرض (الترتيب الطبيعي). */
  const cw = (kind, n, fb = "auto") => { const v = variant(kind, fb); return v === "grid3" ? { w: 33.33 } : v === "grid2" ? { w: 50 } : v === "list" || v === "stack" ? { w: 100 } : v === "row" ? { w: Math.max(20, Math.floor(100 / Math.max(1, Math.min(n, 4)))) } : {}; };
  const listy = (kind) => ["list", "stack"].includes(variant(kind, "auto")), alS = (kind) => (listy(kind) ? { al: { d: "start" } } : {});
  const head = () => [h(s.heading), ...(s.text ? [p(s.text)] : [])];
  if (s.kind === "gallery") { const list = [...(Array.isArray(s.gallery) ? s.gallery.map((g) => images[g?.prompt]) : []), ...(img ? [images[s.image.prompt]] : [])].filter(Boolean); const gv = variant("gallery", "grid3"), gc = gv === "grid2" ? { d: 2, t: 2, m: 1 } : gv === "wide" ? { d: 2, t: 1, m: 1 } : { d: 3, t: 2, m: 2 }; return sec({}, [col([...head(), J(id(), "gallery", { imgs: list.join("\n"), cols: gc, gap: { d: 10 }, ratio: gv === "wide" ? "16/9" : "4/3", rad: { d: Math.round(RAD * 0.75) } })])]); }
  if (s.kind === "cards") return sec({}, [col(head(), { w: 100 }), ...s.items.map((i) => col([J(id(), "iconbox", { icon: i.icon || "", title: i.title, text: i.text, ...card, ...alS("cards") }), ...(i.meta ? [p(i.meta, { fw: 700, fs: { d: 16 }, ...(listy("cards") ? { ta: { d: "start" } } : {}) })] : [])], cw("cards", s.items.length)))]);
  if (s.kind === "steps") return sec({}, [col(head(), { w: 100 }), ...s.items.map((i, n) => col([J(id(), "iconbox", { icon: String(n + 1), title: i.title, text: i.text, ...card, ...alS("steps") })], cw("steps", s.items.length)))]);
  if (s.kind === "testimonials" || s.kind === "team") return sec({}, [col(head(), { w: 100 }), ...s.items.map((i) => col([J(id(), "testimonial", { img: "", name: i.title, role: i.meta || "", text: i.text, stars: 0, tbg: "#ffffff", rad: { d: RAD } })], cw(s.kind, s.items.length)))]);
  if (s.kind === "pricing") { const L = { ar: ["الباقة", "السعر", "التفاصيل"], fr: ["Formule", "Prix", "Détails"], en: ["Plan", "Price", "Details"] }[lang] || ["Plan", "Price", "Details"], c = (v) => String(v || "").replace(/\|/g, "/").replace(/\n/g, " "); return sec({}, [col([...head(), J(id(), "table", { tbl: [L.join(" | "), ...s.items.map((i) => [c(i.title), c(i.meta) || "—", c(i.text)].join(" | "))].join("\n"), thead: true, tzb: true, thbg: dark, thc: "#ffffff", tbd: "#d9d9d9", tbfs: { d: 16 }, tbal: "start" })])]); }
  if (s.kind === "booking") { const w = [J(id(), "contact", { title: s.heading, desc: s.text })]; if (s.cta) w.push(btn(s.cta)); return sec({}, [col(w)]); }
  if (s.kind === "hero") {
    const hv = variant("hero", "centered"), heroDark = { grad1: dark, grad2: GRAD2, gradAng: 135 };
    if (hv === "split" && img) {          // نص + صورة متجاوران؛ بلا صورة ⇒ يسقط إلى centered صراحةً (لا عمود فارغ)
      const w = [h(s.heading, "h1", { ta: { d: "start" } }), p(s.text, { ta: { d: "start" } })]; if (s.cta) w.push(btn(s.cta, { ta: { d: "start" } }));
      return sec({ bg: TINT, mh: { d: 460, m: 0 }, va: { d: "center" } }, [col(w, { w: 50 }), col([img], { w: 50 })]);
    }
    if (hv === "light") {                 // هادئ: خلفية فاتحة بلا قشرة داكنة؛ نص داكن متمركز وتنفّس واسع (اتجاه soft)
      const w = [h(s.heading, "h1"), p(s.text)]; if (s.cta) w.push(btn(s.cta)); if (img) w.push(img);
      return sec({ bg: TINT, mh: { d: 400, m: 0 }, va: { d: "center" }, pad: { d: [DEN.pad + 24, 20, DEN.pad + 24, 20], m: [DEN.padM + 16, 16, DEN.padM + 16, 16] } }, [col(w)]);
    }
    if (hv === "band") { const w = [h(s.heading, "h1", { color: "#ffffff", fs: { d: Math.round(SC.h1 * 0.8), m: Math.round(SC.h1 * 0.55) } }), p(s.text, { color: "#f1f1f1" })]; if (s.cta) w.push(btn(s.cta)); return sec({ ...heroDark, mh: { d: 260, m: 220 }, va: { d: "center" } }, [col(w)]); }
    const w = [h(s.heading, "h1", { color: "#ffffff" }), p(s.text, { color: "#f1f1f1" })]; if (s.cta) w.push(btn(s.cta)); if (img) w.push(img); return sec({ ...heroDark, mh: { d: 420, m: 320 }, va: { d: "center" } }, [col(w)]);
  }
  if (s.kind === "features" || s.kind === "stats") {
    const cols = s.items.map((i) => col(s.kind === "stats" ? [J(id(), "counter", { n: Number(String(i.title).replace(/[^\d.]/g, "")) || 0, pre: "", suf: /[+%]/.exec(i.title)?.[0] || "", label: i.text || String(i.title).replace(/[\d.+%\s,]/g, "") || "", fs: { d: 48 } })] : [J(id(), "iconbox", { icon: i.icon || "✓", title: i.title, text: i.text, al: { d: listy("features") ? "start" : "center" }, ...(SH ? { shadow: SH, bg: "#ffffff", rad: { d: RAD }, pad: { d: [20, 16, 20, 16], m: [16, 12, 16, 12] } } : {}) })], s.kind === "stats" ? {} : cw("features", s.items.length)));
    return sec({}, [col([h(s.heading), ...(s.text ? [p(s.text)] : [])], { w: 100 }), ...cols]);
  }
  if (s.kind === "faq") return sec({}, [col([h(s.heading), J(id(), "accordion", { items: s.items.map((i) => ({ q: i.title, a: i.text })), first: true })])]);
  if (s.kind === "list") return sec({}, [col([h(s.heading), ...(s.text ? [p(s.text)] : []), J(id(), "bullets", { items: s.items.map((i) => i.title).join("\n"), fs: { d: 18 } })])]);
  if (s.kind === "cta") {
    if (variant("cta", "band") === "card") { const w = [h(s.heading, "h2"), ...(s.text ? [p(s.text)] : [])]; if (s.cta) w.push(btn(s.cta)); return sec({ bg: TINT }, [col(w)]); }
    const w = [h(s.heading, "h2", { color: "#ffffff" }), ...(s.text ? [p(s.text, { color: "#f1f1f1" })] : [])]; if (s.cta) w.push(btn(s.cta)); return sec({ grad1: dark, grad2: GRAD2, gradAng: 135 }, [col(w)]);
  }
  if (s.kind === "contact") return sec({}, [col([J(id(), "anchor", { id: "contact" }), J(id(), "contact", { title: s.heading, desc: s.text })])]);
  const w = [h(s.heading), ...(s.text ? [p(s.text, { ta: { d: "start" } })] : [])]; if (img) w.push(img); return sec({}, [col(w)]);
}
/** مخطط → SiteDocument. images: {prompt → asset://id} (فارغة إن لم يتوفر Media Engine: لا صور مكسورة). */
/** كل صفحة تحمل h1 واحداً بالضبط (SEO وقارئات الشاشة): صفحات بلا قسم hero يرفع أول عنوان فيها إلى h1 */
function ensureH1(sections, title = "", rng = Math.random) {
  const all = []; for (const s of sections) for (const c of s.cols || []) for (const w of c.widgets || []) if (w.type === "heading") all.push(w);
  if (all.some((w) => w.set.tag === "h1")) return sections;
  if (all.length) { all[0].set.tag = "h1"; all[0].set.fs = { d: 40, m: 28 }; return sections; }
  const t = String(title || "").trim(); if (!t || !sections.length) return sections;
  /* صفحة أقسامها كلها نموذج/مرساة بلا أداة عنوان: نُقدّم قسم عنوان h1 بعنوان الصفحة (لا نغيّر شيئاً من أقسامها) */
  return [{ id: rid(rng), set: { layout: "boxed", cw: { d: 1140 }, pad: { d: [48, 20, 0, 20], m: [32, 16, 0, 16] } }, cols: [{ id: rid(rng), set: {}, widgets: [J(rid(rng), "heading", { text: t, tag: "h1", fs: { d: 40, m: 28 }, fw: 800, ta: { d: "center" } })] }] }, ...sections];
}
export function blueprintToDocument(bp, { rng = Math.random, images = {}, design = null } = {}) {
  const pal = design?.palette || {}, dark = pal.dark || bp.theme.dark || "#173f35";
  const theme = { primary: pal.primary || bp.theme.primary, accent: pal.accent || bp.theme.accent, dark: pal.dark || bp.theme.dark, ...(design ? { bg: pal.bg, text: pal.text, tokens: design.tokens, direction: design.direction } : {}) };
  const pages = bp.pages.map((p) => ({ v: 1, title: p.title, slug: p.slug, desc: p.desc, bg: pal.bg || "#ffffff", ff: "", header: true, footer: true, css: "", sections: ensureH1(p.sections.map((s) => sectionToDoc(s, { rng, dark, images, lang: bp.site.lang, design })).filter(Boolean), p.title, rng) }));
  const doc = newDocument({ name: bp.site.name, lang: bp.site.lang, theme, contact: bp.site.contact, pages });
  return validateDocument(doc);
}
