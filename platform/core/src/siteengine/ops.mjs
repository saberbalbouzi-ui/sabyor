/* عمليات التحرير (patch ops) على SiteDocument: تحريرية بحتة، بلا تنفيذ كود. كل عملية تُطبَّق على نسخة، ثم يُعاد التحقق من المستند كاملاً (validateDocument)
   فلا يمكن لأي تسلسل عمليات أن يُنتج مستنداً غير صالح أو يتجاوز الحدود. أهداف العمليات تُحدَّد بمعرّفات (page=slug، section/widget=id) لا بالمواضع،
   فتبقى العمليات صحيحة بعد إعادة الترتيب. set_widget يقبل مفاتيح set فقط من قائمة بيضاء. */
import { CoreError } from "../errors.mjs";
import { clone, LIMITS, rid, validateDocument, THEME_KEYS } from "./schema.mjs";
import { badTokens } from "./tokens.mjs";

const SET_KEYS = new Set(["text", "html", "code", "tag", "src", "alt", "link", "items", "icon", "title", "desc", "n", "pre", "suf", "label", "fs", "fw", "ta", "lh", "color", "bg", "bgc", "brad", "rad", "pad", "bpad", "mh", "w", "h", "first", "mk", "name", "role", "stars", "tbg", "img", "imgs", "cols", "gap", "ratio", "tbl", "thead", "tzb", "thbg", "thc", "tbd", "tbfs", "tbal"]);
const fail = (m, extra) => { throw new CoreError("bad_op", m, extra); };
const page = (d, slug) => d.pages.find((p) => p.slug === slug) || fail("صفحة غير موجودة", { page: slug });
const loc = (d, op) => { const pg = page(d, op.page); for (const [si, s] of pg.sections.entries()) { if (op.section && s.id !== op.section) continue; for (const c of s.cols) for (const [wi, w] of c.widgets.entries()) if (w.id === op.widget) return { pg, s, c, w, wi, si }; } return fail("عنصر غير موجود", { widget: op.widget }); };
const secIdx = (pg, id) => { const i = pg.sections.findIndex((s) => s.id === id); return i < 0 ? fail("قسم غير موجود", { section: id }) : i; };
const pickSet = (set) => { const o = {}; for (const [k, v] of Object.entries(set || {})) { if (!SET_KEYS.has(k)) fail("مفتاح غير مسموح في set", { key: k }); o[k] = v; } return o; };

export const OPS = Object.freeze({
  set_meta(d, o) { const pg = page(d, o.page); for (const k of ["title", "desc", "seoTitle"]) if (o[k] !== undefined) pg[k] = String(o[k]); },
  set_site(d, o) { if (o.name !== undefined) d.site.name = String(o.name); if (o.lang !== undefined) d.site.lang = o.lang; if (o.theme) { if (typeof o.theme !== "object" || Array.isArray(o.theme)) fail("theme غير صالح"); const unk = Object.keys(o.theme).filter((k) => !THEME_KEYS.includes(k)), bt = badTokens(o.theme.tokens); if (unk.length || bt.length) fail("مفاتيح/قيم theme غير معروفة: تُرفَض بدل إسقاطها بصمت", { keys: unk.slice(0, 8), tokens: bt.slice(0, 8) }); d.site.theme = { ...d.site.theme, ...o.theme, ...(o.theme.tokens ? { tokens: { ...d.site.theme.tokens, ...o.theme.tokens } } : {}) }; } if (o.contact) d.site.contact = { ...d.site.contact, ...o.contact }; if (o.nav) d.site.nav = o.nav; },
  add_page(d, o) { if (d.pages.length >= LIMITS.pages) fail("صفحات أكثر من الحد"); d.pages.push({ v: 1, title: String(o.title || "صفحة"), slug: String(o.slug), desc: String(o.desc || ""), bg: "#ffffff", ff: "", header: true, footer: true, css: "", sections: Array.isArray(o.sections) ? o.sections : [] }); },
  remove_page(d, o) { if (d.pages.length <= 1) fail("لا يمكن حذف الصفحة الوحيدة"); const i = d.pages.findIndex((p) => p.slug === o.page); if (i < 0) fail("صفحة غير موجودة"); if (o.page === "index") fail("لا يمكن حذف الصفحة الرئيسية"); d.pages.splice(i, 1); },
  add_section(d, o, ctx) { const pg = page(d, o.page); const s = o.section ? clone(o.section) : { id: rid(ctx.rng), set: { layout: "boxed" }, cols: [{ id: rid(ctx.rng), set: {}, widgets: [] }] }; const at = Number.isInteger(o.index) ? Math.max(0, Math.min(pg.sections.length, o.index)) : pg.sections.length; pg.sections.splice(at, 0, s); },
  remove_section(d, o) { const pg = page(d, o.page); pg.sections.splice(secIdx(pg, o.section), 1); },
  move_section(d, o) { const pg = page(d, o.page), i = secIdx(pg, o.section), [s] = pg.sections.splice(i, 1); pg.sections.splice(Math.max(0, Math.min(pg.sections.length, Number(o.to) | 0)), 0, s); },
  add_widget(d, o, ctx) { const pg = page(d, o.page), s = pg.sections[secIdx(pg, o.section)]; const c = s.cols[Math.max(0, Math.min(s.cols.length - 1, Number(o.col) | 0))] || fail("لا أعمدة"); const w = { id: rid(ctx.rng), type: String(o.type), set: pickSet(o.set) }; const at = Number.isInteger(o.index) ? Math.max(0, Math.min(c.widgets.length, o.index)) : c.widgets.length; c.widgets.splice(at, 0, w); },
  remove_widget(d, o) { const l = loc(d, o); l.c.widgets.splice(l.wi, 1); },
  set_widget(d, o) { const l = loc(d, o); Object.assign(l.w.set, pickSet(o.set)); },
  set_text(d, o) { const l = loc(d, o); if (l.w.type === "heading") l.w.set.text = String(o.text); else if (l.w.type === "text") l.w.set.html = `<p>${String(o.text).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])}</p>`; else fail("set_text يدعم heading وtext فقط", { type: l.w.type }); },
  /** صفحة كاملة من محرّر الصفحات (الحفظ من المحرّر): تُستبدل بصيغتها الكاملة وتُوسَم pb فتُصرَّف بمُصرِّف المحرّر نفسه. المعرّف والرابط من العملية لا من الجسم. */
  replace_page(d, o) { const i = d.pages.findIndex((p) => p.slug === o.page); if (i < 0) fail("صفحة غير موجودة", { page: o.page }); if (!o.with || typeof o.with !== "object" || Array.isArray(o.with)) fail("جسم الصفحة مطلوب"); const w = clone(o.with); w.slug = o.page; w.pb = true; d.pages[i] = w; },
  replace_section(d, o) { const pg = page(d, o.page), i = secIdx(pg, o.section); pg.sections[i] = o.with; },
});
/** يطبّق قائمة عمليات على نسخة ويُرجع مستنداً جديداً صالحاً. أول عملية فاشلة تُسقط الدفعة كلها (ذرّية). */
export function applyOps(doc, ops, { rng = Math.random } = {}) {
  if (!Array.isArray(ops) || !ops.length) fail("لا عمليات");
  if (ops.length > LIMITS.ops) fail("عمليات أكثر من الحد", { limit: LIMITS.ops });
  const d = clone(doc);
  ops.forEach((o, i) => { const fn = o && typeof o === "object" && Object.hasOwn(OPS, o.op) ? OPS[o.op] : null; if (!fn) fail("عملية غير معروفة", { index: i, op: String(o?.op).slice(0, 30) }); try { fn(d, o, { rng }); } catch (e) { if (e instanceof CoreError) { e.index = i; } throw e; } });
  return validateDocument(d);
}
