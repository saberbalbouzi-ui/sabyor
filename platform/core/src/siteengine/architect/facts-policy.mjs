/* سياسة الحقائق F/M/S وحلّها في الخادم. F = حقيقة يملكها العميل (لا تمرّ عبر النموذج)، M = صياغة النموذج، S = اقتراح موسوم.
   النموذج يكتب {{fact.<key>}} فقط؛ هنا تُستبدل القيم من إجابات العميل، وما لم يُقدَّم يصير عنصراً نائباً ويُدرَج في المراجعة. */
import { DEFAULT_MANIFEST } from "./manifest.mjs";
import { FACT_LABELS, FACT_PLACEHOLDER_PREFIX } from "./vocab.mjs";
import { isObj } from "./util.mjs";

export const FACT_CLASSES = Object.freeze({
  F: "fact: owned by the customer; never created by the model; resolved server-side",
  M: "marketing wording: written by the model from customer-provided content",
  S: "suggestion: not provided by the customer; always flagged for review",
});
const REF = /\{\{\s*fact\.([a-z_]{1,30})\s*\}\}/g, ANY_REF = /\{\{[^}]{0,80}\}\}/g;
export const placeholderFor = (key, lang = "ar") => `[${FACT_PLACEHOLDER_PREFIX[lang] || FACT_PLACEHOLDER_PREFIX.ar} ${FACT_LABELS[key]?.[lang] || key}]`;
const SENT = /(?<=[.!?؟۔\n])\s+/u;
/** يحلّ مراجع حقائق في نص واحد. onMissing: "placeholder" (افتراضي) أو "drop-sentence". */
export function resolveFactRefs(text, facts, { lang = "ar", onMissing = "placeholder", factKeys = DEFAULT_MANIFEST.factKeys } = {}) {
  const resolved = [], missing = []; let s = String(text ?? "");
  const hasMissing = (frag) => [...frag.matchAll(REF)].some((m) => !isObj(facts) || !facts[m[1]] || !factKeys.includes(m[1]));
  if (onMissing === "drop-sentence") s = s.split(SENT).filter((frag) => { if (!hasMissing(frag)) return true; for (const m of frag.matchAll(REF)) if (!facts?.[m[1]]) missing.push(m[1]); return false; }).join(" ");
  s = s.replace(REF, (m, k) => { if (factKeys.includes(k) && facts && facts[k]) { resolved.push(k); return String(facts[k]); } missing.push(k); return placeholderFor(k, lang); });
  s = s.replace(ANY_REF, "").replace(/\s{2,}/g, " ").trim();
  return { text: s, resolved, missing };
}
const textFields = (bp) => {
  const out = [["site.tagline", (v) => (bp.site.tagline = v), bp.site.tagline]];
  bp.pages.forEach((p, i) => { out.push([`pages[${i}].title`, (v) => (p.title = v), p.title], [`pages[${i}].desc`, (v) => (p.desc = v), p.desc]);
    p.sections.forEach((s, j) => { const at = `pages[${i}].sections[${j}]`; out.push([`${at}.heading`, (v) => (s.heading = v), s.heading], [`${at}.text`, (v) => (s.text = v), s.text]);
      if (s.cta) out.push([`${at}.cta.label`, (v) => (s.cta.label = v), s.cta.label]);
      s.items.forEach((it, k) => out.push([`${at}.items[${k}].title`, (v) => (it.title = v), it.title], [`${at}.items[${k}].text`, (v) => (it.text = v), it.text], [`${at}.items[${k}].meta`, (v) => (it.meta = v), it.meta])); }); });
  return out;
};
/** يحلّ كل مراجع الحقائق في Blueprint v2 (نسخة جديدة)، ويعيد سجل الحلّ والنواقص. لا يبقى أي {{ }} في الناتج. */
export function resolveBlueprintFacts(blueprint, facts, opts = {}) {
  const bp = structuredClone(blueprint), lang = opts.lang || bp.site.lang || "ar", resolved = [], placeholders = [];
  for (const [where, set, val] of textFields(bp)) {
    if (!/\{\{/.test(String(val ?? ""))) continue;
    const r = resolveFactRefs(val, facts, { ...opts, lang }); set(r.text);
    for (const k of r.resolved) resolved.push({ key: k, where }); for (const k of r.missing) placeholders.push({ key: k, where });
  }
  return { blueprint: bp, resolved, placeholders };
}
/** تصنيف كل عقدة نصية: S إن وُسمت suggested، F إن حملت مرجع حقيقة، وإلا M (قبل الحلّ). */
export function provenanceMap(blueprint) {
  const out = [], cls = (node, text) => (node.suggested ? "S" : /\{\{\s*fact\./.test(String(text ?? "")) ? "F" : "M");
  blueprint.pages.forEach((p, i) => p.sections.forEach((s, j) => { const at = `pages[${i}].sections[${j}]`; out.push({ where: at, class: cls(s, `${s.heading} ${s.text}`) }); s.items.forEach((it, k) => out.push({ where: `${at}.items[${k}]`, class: cls(it, `${it.title} ${it.text}`) })); }));
  return out;
}
/** تقرير «يحتاج مراجعتك»: اقتراحات (S) + حقائق ناقصة + تحذيرات من المصادقة؛ لا يُخفي شيئاً. */
export function reviewReport({ blueprint, report, placeholders }) {
  const items = [];
  blueprint.pages.forEach((p, i) => p.sections.forEach((s, j) => { const at = `pages[${i}].sections[${j}]`; if (s.suggested) items.push({ class: "S", where: at, kind: "section" }); s.items.forEach((it, k) => { if (it.suggested) items.push({ class: "S", where: `${at}.items[${k}]`, kind: "item" }); }); }));
  for (const p of placeholders || []) items.push({ class: "F-missing", where: p.where, key: p.key });
  const warn = []; if (report?.modelContactIgnored) warn.push("model_contact_ignored"); if (report?.urlsIgnored) warn.push("urls_ignored"); if (report?.unknownFactRefs) warn.push("unknown_fact_refs"); if (report?.imageSlots?.length) warn.push("images_pending");
  return { counts: { S: items.filter((x) => x.class === "S").length, missingFacts: items.filter((x) => x.class === "F-missing").length }, items, warnings: warn };
}
