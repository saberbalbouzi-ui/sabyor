/* استخراج الإشارات من الوصف الحر: معجمي/نمطي بحت (لا نموذج). النتائج **اقتراحات** تحتاج تأكيد العميل ولا تُطبَّق صامتة.
   كل قيمة مُستخرَجة مقتطعة من النص المنقّى ثم تُنقّى ثانية؛ لا يُفسَّر أي نص كتعليمات. الحد: لا فهم دلالي (يحدث عند التوليد فقط). */
import { cleanContact } from "../blueprint.mjs";
import { cleanText, isObj, sha256 } from "./util.mjs";
import { PROFILES, PROFILE_IDS } from "./profiles/index.mjs";
import { applyAnswer } from "./questionnaire.mjs";

const AR_DIG = /[٠-٩۰-۹]/g;
export const asciiDigits = (s) => String(s).replace(AR_DIG, (c) => String(c.charCodeAt(0) - (c.charCodeAt(0) >= 0x06f0 ? 0x06f0 : 0x0660)));
const AR_MARKS = /[\u064b-\u065f\u0670\u0640]/g;
const normAr = (s) => s.replace(AR_MARKS, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي");
const norm = (s) => normAr(asciiDigits(String(s).normalize("NFKC").toLowerCase()));
const FR_STOP = ["le", "la", "les", "des", "une", "un", "est", "pour", "et", "nous", "vous", "dans", "avec", "du", "au", "aux", "sur", "votre", "notre"], EN_STOP = ["the", "and", "for", "with", "of", "is", "we", "our", "you", "your", "in", "to", "an", "are", "that"];
/** لغة النص: أغلبية الحرف العربي، وإلا مقارنة كلمات التوقف الفرنسية/الإنجليزية؛ عند التعادل تُعاد لغة التلميح. */
export function detectLanguage(text, hint = "en") {
  const s = String(text ?? ""), ar = (s.match(/[\u0600-\u06ff]/g) || []).length, la = (s.match(/[A-Za-zÀ-ÿ]/g) || []).length;
  if (ar + la < 3) return { language: hint, confidence: "low" };
  if (ar >= la) return { language: "ar", confidence: ar > 2 * la ? "high" : "low" };
  const w = norm(s).split(/[^a-zà-ÿ']+/).filter(Boolean), fr = w.filter((x) => FR_STOP.includes(x)).length, en = w.filter((x) => EN_STOP.includes(x)).length;
  if (fr === en) return { language: hint === "fr" ? "fr" : "en", confidence: "low" };
  return { language: fr > en ? "fr" : "en", confidence: Math.abs(fr - en) >= 2 ? "high" : "low" };
}
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function hits(text, words) {
  const n = norm(text), out = [];
  for (const w of words) {
    const k = norm(w); if (!k) continue;
    const ok = /[\u0600-\u06ff]/.test(k) ? new RegExp(`(?<![\\u0600-\\u06ff])[وفبلك]?(?:ال)?${esc(k)}(?:ات|ة|ه|ون|ين|ان|نا|ها|هم|ي)?(?![\\u0600-\\u06ff])`, "u").test(n) : new RegExp(`(?<![\\p{L}\\p{N}])${esc(k)}`, "u").test(n);
    if (ok) out.push(w);
  }
  return out;
}
export function detectFields(text, { max = 2 } = {}) {
  const c = PROFILE_IDS.map((id, order) => { const sg = PROFILES[id].signals, h = [...new Set([...hits(text, sg.ar), ...hits(text, sg.fr), ...hits(text, sg.en)])]; return { profile: id, score: h.length, hits: h.slice(0, 6), order }; }).filter((x) => x.score > 0);
  c.sort((a, b) => b.score - a.score || a.order - b.order);
  return c.slice(0, max).map(({ order, ...x }) => x);
}
const CUE = /(?:نقدّم|نقدم|نوفّر|نوفر|نبيع|نصنع|نختص في|نقوم ب|we offer|we sell|we provide|we make|we specialize in|we specialise in|offering|offers|providing|selling|specializing in|nous proposons|nous vendons|nous offrons|nous fabriquons|nous réalisons|proposant|propose|services?\s*:|produits?\s*:|products?\s*:|خدماتنا\s*:|منتجاتنا\s*:)\s*/iu;
const BULLET = /^\s*(?:[-*•·–—]|\d+[.)])\s+/;
const DET = /^(?:des|les|du|de la|de l'|d'|un|une|le|la|l'|the|a|an|some|our|nos|notre)\s+/iu;
const cleanItem = (x) => cleanText(x.replace(BULLET, "").replace(/^[\s:：\-–—]+/u, "").replace(/[.:!؟?]+$/u, "").trim().replace(DET, ""), 60);
/** عناصر قوائم محتملة: أسطر بنقاط، أو ما بعد عبارة عرض («نقدّم/we offer…») مفصولاً بفواصل/«و»/and/et. */
export function extractOfferings(text) {
  const raw = String(text ?? ""), items = [];
  for (const line of raw.split(/\r?\n/)) if (BULLET.test(line)) items.push(cleanItem(line));
  for (const sentence of raw.split(/[.!؟?\n]+/)) {
    const m = CUE.exec(sentence); if (!m) continue;
    const rest = sentence.slice(m.index + m[0].length);
    for (const part of rest.split(/\s*(?:[,،;؛]|\s+و\s+|\s+and\s+|\s+et\s+)\s*/iu)) { const w = part.trim().split(/\s+/).length; if (w >= 1 && w <= 6) items.push(cleanItem(part)); }
  }
  const seen = new Map(); for (const it of items) if (it.length >= 2 && !seen.has(it.toLowerCase())) seen.set(it.toLowerCase(), it);
  return [...seen.values()].slice(0, 8);
}
const EMAIL = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,80}\.[A-Za-z]{2,12}/g, URL_RE = /(?:https?:\/\/|www\.)[^\s<>"']{3,200}/gi;
const PHONE = /(?<![\d])(?:\+|00)?[\d][\d\s().-]{6,18}[\d](?![\d])/g;
const YEAR_CUE = /(?:منذ|تأسست?\s*(?:سنة|عام|في)?|since|founded\s+in|established\s+in|depuis|fondée?\s+en|créée?\s+en)\s*((?:19|20)\d\d)(?!\d)/giu;
/** بيانات اتصال/سنة داخل النص: اقتراحات فقط (لا تدخل facts قبل القبول). الروابط تُرصَد كتحذير. */
export function extractContacts(text) {
  const s = asciiDigits(String(text ?? "")), out = { phone: [], email: [], founded_year: [], urls: 0 };
  for (const m of s.matchAll(EMAIL)) { const c = cleanContact({ email: m[0] }); if (c.email && !out.email.includes(c.email)) out.email.push(c.email); }
  out.urls = (s.match(URL_RE) || []).length;
  const noMail = s.replace(EMAIL, " ").replace(URL_RE, " ");
  for (const m of noMail.matchAll(PHONE)) { const d = m[0].replace(/\D/g, ""); if (d.length < 8 || d.length > 15) continue; const c = cleanContact({ phone: (/^\s*(?:\+|00)/.test(m[0]) ? "+" : "") + d.replace(/^00/, "")}); if (c.phone && !out.phone.includes(c.phone)) out.phone.push(c.phone); }
  for (const m of s.matchAll(YEAR_CUE)) if (!out.founded_year.includes(m[1])) out.founded_year.push(m[1]);
  out.phone = out.phone.slice(0, 2); out.email = out.email.slice(0, 2); out.founded_year = out.founded_year.slice(0, 1);
  return out;
}
const sid = (kind, v) => `${kind}:${sha256(`${kind}|${v}`).slice(0, 10)}`;
/** كل شيء معاً: اقتراحات بمعرّفات حتمية + تحذيرات. لا تعديل للحالة. */
export function analyzeDescription(text, { lang = "ar" } = {}) {
  const clean = cleanText(text, 600), language = detectLanguage(clean, lang), suggestions = [];
  for (const f of detectFields(clean)) suggestions.push({ id: sid("field", f.profile), kind: "field", value: f.profile, evidence: f.hits, source: "description" });
  for (const o of extractOfferings(clean)) suggestions.push({ id: sid("offering", o.toLowerCase()), kind: "offering", value: o, source: "description" });
  const c = extractContacts(clean);
  for (const p of c.phone) suggestions.push({ id: sid("phone", p), kind: "phone", value: p, source: "description" });
  for (const e of c.email) suggestions.push({ id: sid("email", e), kind: "email", value: e, source: "description" });
  for (const y of c.founded_year) suggestions.push({ id: sid("founded_year", y), kind: "founded_year", value: y, source: "description" });
  const warnings = []; if (c.phone.length || c.email.length) warnings.push("contacts_in_text"); if (c.urls) warnings.push("urls_in_text");
  return { language, suggestions, warnings, truncated: cleanText(text, 100000).length > clean.length };
}
const KIND_TARGET = { phone: "fact_phone", email: "fact_email", founded_year: "fact_founded_year" };
/** قبول اقتراحات بمعرّفاتها (فقط ما يختاره العميل): الحقل ⇒ مجال، عنصر ⇒ يُضاف للقائمة (حتى 8)، حقيقة ⇒ لا تُستبدل إجابة موجودة. */
export function acceptSuggestions(state, ids) {
  if (!isObj(state)) throw new Error("state");
  const sug = analyzeDescription(state.answers?.summary ?? "", { lang: state.lang }).suggestions, want = new Set(Array.isArray(ids) ? ids : []);
  let s = state; const accepted = [], ignored = [];
  for (const g of sug) {
    if (!want.has(g.id)) continue;
    try {
      if (g.kind === "field") { const cur = s.answers.field || []; if (!cur.includes(g.value) && cur.length < 2) s = applyAnswer(s, "field", [...cur, g.value]).state; }
      else if (g.kind === "offering") { const q = "offerings", cur = s.answers[q] || s.answers.menu_items || s.answers.services_list || s.answers.treatments || s.answers.disciplines || s.answers.categories || []; const id = ["menu_items", "services_list", "treatments", "disciplines", "categories"].find((k) => s.profileIds.length && Object.prototype.hasOwnProperty.call(s.answers, k)) || (s.profileIds.length ? null : q); const target = id || offeringsQuestionId(s); s = applyAnswer(s, target, [...(s.answers[target] || []), g.value]).state; }
      else { const target = KIND_TARGET[g.kind]; if (!s.answers[target]) s = applyAnswer(s, target, g.value).state; else { ignored.push(g.id); continue; } }
      accepted.push(g.id);
    } catch { ignored.push(g.id); }
  }
  return { state: s, accepted, ignored };
}
function offeringsQuestionId(s) { const own = { restaurants: "menu_items", "professional-services": "services_list", "health-beauty": "treatments", engineering: "disciplines", stores: "categories" }; for (const p of s.profileIds) if (own[p]) return own[p]; return "offerings"; }
