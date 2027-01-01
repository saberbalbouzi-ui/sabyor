/* مخطط الموقع (Blueprint): العقد الصارم بين أي مزوّد ذكاء (أو المزوّد المحلي الحتمي) والمحرّك.
   النموذج لا يُنتج HTML ولا CSS ولا JS أبداً: يُنتج هذا المخطط فقط، ويُنقَّى هنا (مفاتيح مسموحة، أنواع أقسام من قائمة، نصوص بلا وسوم، أطوال محدودة)،
   ثم يحوّله blueprintToDocument إلى SiteDocument بقوالب أقسام ثابتة ⇒ حتى مخرجات خبيثة/مضلَّلة بحقن موجَّه لا تصل إلى الصفحة إلا كنص مُهرَّب. */
import { CoreError } from "../errors.mjs";
import { cleanColor, cleanHref, newDocument, validateDocument, rid } from "./schema.mjs";

export const SECTION_KINDS = Object.freeze(["hero", "features", "about", "stats", "faq", "cta", "contact", "list", "text", "gallery", "cards", "steps", "booking", "testimonials", "pricing", "team"]);
export const BP_LIMITS = Object.freeze({ pages: 8, sections: 12, items: 8, text: 600, head: 120 });
export const plain = (v, n) => String(v ?? "").replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
export const slugOf = (s, fb) => { const x = String(s ?? "").toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 40); return x || fb; };

function cleanSection(s) {
  if (!s || typeof s !== "object") return null; const kind = SECTION_KINDS.includes(s.kind) ? s.kind : "text";
  const items = (Array.isArray(s.items) ? s.items : []).slice(0, BP_LIMITS.items).map((i) => (typeof i === "string" ? { title: plain(i, 80), text: "" } : { title: plain(i?.title ?? i?.q, 80), text: plain(i?.text ?? i?.a, 240), icon: [...String(i?.icon ?? "")].slice(0, 2).join(""), meta: plain(i?.meta, 40) })).filter((i) => i.title || i.text);
  const cta = s.cta && typeof s.cta === "object" ? { label: plain(s.cta.label, 40), href: cleanHref(s.cta.href) || "#contact" } : null;
  const image = s.image && typeof s.image === "object" ? { prompt: plain(s.image.prompt, 300), alt: plain(s.image.alt, 120) } : null;
  return { kind, heading: plain(s.heading, BP_LIMITS.head), text: plain(s.text, BP_LIMITS.text), items, cta: cta && cta.label ? cta : null, image: image && image.prompt ? image : null };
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
export function sectionToDoc(s, { rng, dark = "#173f35", images = {}, lang = "ar" }) {
  const id = () => rid(rng), W = [], col = (widgets, set = {}) => ({ id: id(), set, widgets });
  const sec = (set, cols) => ({ id: id(), set: { layout: "boxed", cw: { d: 1140 }, pad: { d: [64, 20, 64, 20], m: [40, 16, 40, 16] }, gap: { d: 24 }, ...set }, cols });
  const h = (text, tag = "h2", extra = {}) => J(id(), "heading", { text, tag, fs: { d: tag === "h1" ? 44 : 32, m: tag === "h1" ? 28 : 24 }, fw: 800, ta: { d: "center" }, ...extra });
  const p = (text, extra = {}) => J(id(), "text", { html: `<p>${String(text).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])}</p>`, fs: { d: 18, m: 16 }, ta: { d: "center" }, ...extra });
  const btn = (c) => J(id(), "button", { text: c.label, link: c.href, fs: { d: 18 }, brad: { d: 12 }, ta: { d: "center" } });
  const img = images[s.image?.prompt] ? J(id(), "image", { src: images[s.image.prompt], alt: s.image.alt || s.heading || "" }) : null;
  const card = { bg: "#ffffff", rad: { d: 16 }, pad: { d: [20, 16, 20, 16], m: [16, 12, 16, 12] }, al: { d: "center" } };
  const head = () => [h(s.heading), ...(s.text ? [p(s.text)] : [])];
  if (s.kind === "gallery") { const list = img ? [images[s.image.prompt]] : []; return sec({}, [col([...head(), J(id(), "gallery", { imgs: list.join("\n"), cols: { d: 3, t: 2, m: 2 }, gap: { d: 10 }, ratio: "4/3", rad: { d: 12 } })])]); }
  if (s.kind === "cards") return sec({}, [col(head(), { w: 100 }), ...s.items.map((i) => col([J(id(), "iconbox", { icon: i.icon || "", title: i.title, text: i.text, ...card }), ...(i.meta ? [p(i.meta, { fw: 700, fs: { d: 16 } })] : [])]))]);
  if (s.kind === "steps") return sec({}, [col(head(), { w: 100 }), ...s.items.map((i, n) => col([J(id(), "iconbox", { icon: String(n + 1), title: i.title, text: i.text, ...card })]))]);
  if (s.kind === "testimonials" || s.kind === "team") return sec({}, [col(head(), { w: 100 }), ...s.items.map((i) => col([J(id(), "testimonial", { img: "", name: i.title, role: i.meta || "", text: i.text, stars: 0, tbg: "#ffffff", rad: { d: 16 } })]))]);
  if (s.kind === "pricing") { const L = { ar: ["الباقة", "السعر", "التفاصيل"], fr: ["Formule", "Prix", "Détails"], en: ["Plan", "Price", "Details"] }[lang] || ["Plan", "Price", "Details"], c = (v) => String(v || "").replace(/\|/g, "/").replace(/\n/g, " "); return sec({}, [col([...head(), J(id(), "table", { tbl: [L.join(" | "), ...s.items.map((i) => [c(i.title), c(i.meta) || "—", c(i.text)].join(" | "))].join("\n"), thead: true, tzb: true, thbg: dark, thc: "#ffffff", tbd: "#d9d9d9", tbfs: { d: 16 }, tbal: "start" })])]); }
  if (s.kind === "booking") { const w = [J(id(), "contact", { title: s.heading, desc: s.text })]; if (s.cta) w.push(btn(s.cta)); return sec({}, [col(w)]); }
  if (s.kind === "hero") { const w = [h(s.heading, "h1", { color: "#ffffff" }), p(s.text, { color: "#f1f1f1" })]; if (s.cta) w.push(btn(s.cta)); if (img) w.push(img); return sec({ grad1: dark, grad2: "#2f5d4f", gradAng: 135, mh: { d: 420, m: 320 }, va: { d: "center" } }, [col(w)]); }
  if (s.kind === "features" || s.kind === "stats") {
    const cols = s.items.map((i) => col(s.kind === "stats" ? [J(id(), "counter", { n: Number(String(i.title).replace(/[^\d.]/g, "")) || 0, pre: "", suf: /[+%]/.exec(i.title)?.[0] || "", label: i.text || String(i.title).replace(/[\d.+%\s,]/g, "") || "", fs: { d: 48 } })] : [J(id(), "iconbox", { icon: i.icon || "✓", title: i.title, text: i.text, al: { d: "center" } })]));
    return sec({}, [col([h(s.heading), ...(s.text ? [p(s.text)] : [])], { w: 100 }), ...cols]);
  }
  if (s.kind === "faq") return sec({}, [col([h(s.heading), J(id(), "accordion", { items: s.items.map((i) => ({ q: i.title, a: i.text })), first: true })])]);
  if (s.kind === "list") return sec({}, [col([h(s.heading), ...(s.text ? [p(s.text)] : []), J(id(), "bullets", { items: s.items.map((i) => i.title).join("\n"), fs: { d: 18 } })])]);
  if (s.kind === "cta") { const w = [h(s.heading, "h2", { color: "#ffffff" }), ...(s.text ? [p(s.text, { color: "#f1f1f1" })] : [])]; if (s.cta) w.push(btn(s.cta)); return sec({ grad1: dark, grad2: "#2f5d4f", gradAng: 135 }, [col(w)]); }
  if (s.kind === "contact") return sec({}, [col([J(id(), "anchor", { id: "contact" }), J(id(), "contact", { title: s.heading, desc: s.text })])]);
  const w = [h(s.heading), ...(s.text ? [p(s.text, { ta: { d: "start" } })] : [])]; if (img) w.push(img); return sec({}, [col(w)]);
}
/** مخطط → SiteDocument. images: {prompt → asset://id} (فارغة إن لم يتوفر Media Engine: لا صور مكسورة). */
/** كل صفحة تحمل h1 واحداً بالضبط (SEO وقارئات الشاشة): صفحات بلا قسم hero يرفع أول عنوان فيها إلى h1 */
function ensureH1(sections) {
  const all = []; for (const s of sections) for (const c of s.cols || []) for (const w of c.widgets || []) if (w.type === "heading") all.push(w);
  if (!all.length || all.some((w) => w.set.tag === "h1")) return sections;
  all[0].set.tag = "h1"; all[0].set.fs = { d: 40, m: 28 }; return sections;
}
export function blueprintToDocument(bp, { rng = Math.random, images = {} } = {}) {
  const dark = bp.theme.dark || "#173f35";
  const pages = bp.pages.map((p) => ({ v: 1, title: p.title, slug: p.slug, desc: p.desc, bg: "#ffffff", ff: "", header: true, footer: true, css: "", sections: ensureH1(p.sections.map((s) => sectionToDoc(s, { rng, dark, images, lang: bp.site.lang })).filter(Boolean)) }));
  const doc = newDocument({ name: bp.site.name, lang: bp.site.lang, theme: { primary: bp.theme.primary, accent: bp.theme.accent, dark: bp.theme.dark }, contact: bp.site.contact, pages });
  return validateDocument(doc);
}
