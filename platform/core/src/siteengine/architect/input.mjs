/* مدخلات العميل المنقّاة (حدّ الثقة): كل نص حر يمرّ هنا قبل أن يدخل أي طبقة؛ قيم الحقائق تُفصل عن الموجّه (لا تُرسَل للنموذج). */
import { CoreError } from "../errors.mjs";
import { cleanColor } from "../schema.mjs";
import { cleanContact } from "../blueprint.mjs";
import { cleanText, isObj, has } from "./util.mjs";
import { DEFAULT_MANIFEST } from "./manifest.mjs";

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
export function normalizeInput(raw, manifest = DEFAULT_MANIFEST) {
  if (!isObj(raw)) throw new CoreError("bad_input", "مدخلات الاستبيان غير صالحة");
  const b = isObj(raw.business) ? raw.business : {}, lang = manifest.langs.includes(raw.lang) ? raw.lang : "ar";
  const list = (v, n, m) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => cleanText(x, m)).filter(Boolean);
  const name = cleanText(b.name, 80);
  if (!name) throw new CoreError("bad_input", "اسم النشاط مطلوب");
  const st = isObj(raw.style) ? raw.style : {}, colors = {};
  for (const k of ["primary", "accent", "dark"]) { const c = cleanColor(st.colors?.[k]); if (c) colors[k] = c; }
  const f = isObj(raw.facts) ? raw.facts : {}, contact = cleanContact(f);
  const facts = { ...contact, address: cleanText(f.address, 160), hours: cleanText(f.hours, 120), founded_year: /^\d{4}$/.test(String(f.founded_year ?? "")) ? String(f.founded_year) : "" };
  for (const k of Object.keys(facts)) if (!facts[k]) delete facts[k];
  const det = isObj(b.details) ? b.details : {}, details = {};
  for (const k of Object.keys(det).sort().slice(0, 8)) { if (!/^[a-z][a-z0-9_]{1,30}$/.test(k) || k in Object.prototype || k === "prototype") continue; const v = Array.isArray(det[k]) ? det[k].slice(0, 6).map((x) => cleanText(x, 60)).filter(Boolean).join(", ") : cleanText(det[k], 200); if (v) details[k] = v; }
  const data = {
    language: lang,
    business: { name, field: cleanText(b.field, 40), subtype: cleanText(b.subtype, 40), summary: cleanText(b.summary, 600), offerings: list(b.offerings, 8, 80), audience: cleanText(b.audience, 200), region: cleanText(b.region, 120), goal: cleanText(b.goal, 60), ...(Object.keys(details).length ? { details } : {}) },
    style: { preset: typeof st.preset === "string" && has(manifest.presets, st.preset) ? st.preset : "", colors },
    pages: { wanted: (Array.isArray(raw.pages?.wanted) ? raw.pages.wanted : []).slice(0, 8).map((x) => String(x ?? "").toLowerCase().trim()).filter((x) => SLUG.test(x)) },
    materials: { hasLogo: raw.materials?.hasLogo === true, hasImages: raw.materials?.hasImages === true },
    notes: cleanText(raw.notes, 600),
  };
  return { data, facts, availableFacts: manifest.factKeys.filter((k) => facts[k]), missingFacts: manifest.factKeys.filter((k) => !facts[k]) };
}
