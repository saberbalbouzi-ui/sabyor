/* مدقّقات المرحلة 6: V3 تغطية، V4 روابط/أهداف، V5 اختلاق (BLOCK/WARN/INFO)، V6 لغة، V7 جودة. كلها نقية بلا شبكة ولا وقت (السنة تُمرَّر).
   تعمل على مخرج validateBlueprintV2 (قبل حلّ مراجع الحقائق: قيم الحقائق لا تُفحص كاختلاق لأنها من العميل).
   سياسة V5 (§6.3): مقارنة مُطبَّعة واعية بالاشتقاق: ما ورد في أي موضع من نص العميل أو اشتُقّ منه مشروعاً (عدد العناصر، سنوات من سنة التأسيس) لا يُحجَب. */
import { asciiDigits } from "./extract.mjs";
import { isObj } from "./util.mjs";

const PLACEHOLDER = { ar: "[أضف التفاصيل]", fr: "[Ajoutez les détails]", en: "[Add details]" };
const SENT = /(?<=[.!?؟۔\n])\s+/u;
const ref = /\{\{\s*fact\.[a-z_]{1,30}\s*\}\}/g;
const norm = (s) => asciiDigits(String(s ?? "").normalize("NFKC")).toLowerCase();

/** كل العقد النصية في المخطط بمواضعها مع دالة ضبط (لتصحيح خادمي في مكانه). */
export function textNodes(bp) {
  const out = [], add = (where, get, set) => { const v = get(); if (typeof v === "string" && v) out.push({ where, text: v, set }); };
  add("site.tagline", () => bp.site.tagline, (v) => (bp.site.tagline = v));
  bp.pages.forEach((p, i) => {
    add(`pages[${i}].desc`, () => p.desc, (v) => (p.desc = v));
    p.sections.forEach((s, j) => {
      const at = `pages[${i}].sections[${j}]`;
      add(`${at}.heading`, () => s.heading, (v) => (s.heading = v)); add(`${at}.text`, () => s.text, (v) => (s.text = v));
      if (s.cta) add(`${at}.cta.label`, () => s.cta.label, (v) => (s.cta.label = v));
      s.items.forEach((it, k) => { add(`${at}.items[${k}].title`, () => it.title, (v) => (it.title = v)); add(`${at}.items[${k}].text`, () => it.text, (v) => (it.text = v)); });
    });
  });
  return out;
}

/** سياق التحقق من مدخلات العميل (الخادم فقط): النص الحر، الأرقام والكلمات المسموحة، الصفحات المؤكَّدة، سنة التأسيس. */
export function buildContext(rawInput, strategyPages = [], { year } = {}) {
  const b = isObj(rawInput?.business) ? rawInput.business : {}, f = isObj(rawInput?.facts) ? rawInput.facts : {};
  const free = [b.name, b.summary, b.audience, b.region, b.goal, rawInput?.notes, ...(Array.isArray(b.offerings) ? b.offerings : []), ...Object.values(isObj(b.details) ? b.details : {}).flat()].filter((x) => typeof x === "string").join(" \n ");
  const text = norm(free), numbers = new Set(text.match(/\d+(?:[.,]\d+)?/g) || []);
  const offers = Array.isArray(b.offerings) ? b.offerings.length : 0; if (offers) numbers.add(String(offers));
  const fy = /^\d{4}$/.test(String(f.founded_year ?? "")) ? Number(f.founded_year) : 0;
  if (fy) { numbers.add(String(fy)); if (Number.isInteger(year)) { const d = year - fy; for (const k of [d - 1, d, d + 1]) if (k > 0) numbers.add(String(k)); } }
  return { lang: ["ar", "fr", "en"].includes(rawInput?.lang) ? rawInput.lang : "ar", name: String(b.name ?? ""), customerText: text, numbers, expectedPages: strategyPages.map((p) => (typeof p === "string" ? p : p.id)).filter(Boolean), offers, year: Number.isInteger(year) ? year : 0 };
}

/* ---------- V3: تغطية ---------- */
export function v3Coverage(bp, vr, ctx) {
  const issues = [], slugs = bp.pages.map((p) => p.slug);
  ctx.expectedPages.forEach((id) => { const hit = id === "index" ? slugs.includes("index") : slugs.includes(id); if (!hit) issues.push({ code: "missing_page", severity: "block", where: `page:${id}` }); });
  if (!slugs.includes("index")) issues.push({ code: "no_index", severity: "block", where: "pages[0]" });
  if (vr.kindFallbacks > 0) issues.push({ code: "unsupported_kind", severity: "block", where: "sections", count: vr.kindFallbacks });
  bp.pages.forEach((p, i) => p.sections.forEach((s, j) => { if (!s.heading && !s.text && !s.items.length && !s.cta) issues.push({ code: "empty_section", severity: "block", where: `pages[${i}].sections[${j}]` }); }));
  return issues;
}

/* ---------- V4: روابط وأهداف (تصحيح خادمي + تسجيل) ---------- */
const URLRX = /(?:https?:\/\/|www\.)[^\s)،,]+|\b[a-z0-9-]+\.(?:com|net|org|dz|fr|io|info|shop|store)\b[^\s)،,]*/gi;
export function v4Links(bp, vr) {
  const corrections = [], issues = [];
  if (vr.urlsIgnored) corrections.push({ code: "urls_ignored", count: vr.urlsIgnored });
  if (vr.modelContactIgnored) corrections.push({ code: "model_contact_ignored" });
  for (const c of vr.ctaFallbacks || []) corrections.push({ code: "cta_fallback", where: c.where });
  for (const n of textNodes(bp)) if (URLRX.test(n.text)) { URLRX.lastIndex = 0; n.set(n.text.replace(URLRX, " ").replace(/\s{2,}/g, " ").trim()); corrections.push({ code: "url_in_text_removed", where: n.where }); } else URLRX.lastIndex = 0;
  const hasContact = bp.pages.some((p) => p.sections.some((s) => s.kind === "contact"));
  if (!hasContact && bp.pages.some((p) => p.sections.some((s) => s.cta?.href === "#contact"))) issues.push({ code: "anchor_missing", severity: "warn", where: "#contact" });
  return { corrections, issues };
}

/* ---------- V5: الاختلاق ---------- */
const CRED = /(?:معتمد|معتمدة|مرخّص|مرخص|مرخصة|حاصل على|شهادة|شهادات|جائزة|جوائز|مضمون|مضمونة|نتائج مضمونة|يشفي|يعالج|\biso\b|certifi|licen[cs]|accredit|award|agréé|agree|certifié|garanti|guarantee|cure[sd]?\b|guéri|label rouge)/iu;
const SUPER = /(?:الأول|الأفضل|رقم\s?1|#\s?1|number\s?one|best\s+in|\bleader\b|le\s+meilleur|la\s+meilleure|n°\s?1|numéro\s?1|الرائد|الوحيد)/iu;
const CURRENCY = /(?:\d[\d.,\s]*\s?(?:da|dzd|دج|د\.ج|دينار|€|eur|euros?|\$|usd|dollars?|dh|mad)(?![a-z])|(?:€|\$)\s?\d)/iu;
const PHONE = /(?:\+?\d[\d\s().-]{6,}\d)/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PCT_OR_YEAR = /(?:\b\d{1,3}(?:[.,]\d+)?\s?%|\b(?:19|20)\d{2}\b|\b\d{1,5}\+?\s?(?:years?|ans|ann[eé]es?|سنة|سنوات|عاما|عاماً|clients?|عميل|عملاء|projets?|projects?|مشروع|مشاريع)\b)/giu;
const digitsOf = (s) => (s.match(/\d/g) || []).length;
export function v5Fabrication(bp, ctx) {
  const issues = [], corrections = [], ph = PLACEHOLDER[ctx.lang] || PLACEHOLDER.ar;
  for (const n of textNodes(bp)) {
    const keep = []; let removed = 0;
    for (const s of n.text.split(SENT)) {
      const ns = norm(s.replace(ref, " ")), reasons = [];
      if (EMAIL.test(ns)) reasons.push("email");
      const pm = ns.match(PHONE); if (pm && digitsOf(pm[0]) >= 7 && !ctx.customerText.includes(pm[0].replace(/\s+/g, " ").trim())) reasons.push("phone");
      if (CURRENCY.test(ns)) { const nums = ns.match(/\d+(?:[.,]\d+)?/g) || []; if (!nums.length || nums.some((x) => !ctx.numbers.has(x))) reasons.push("price"); }
      const cm = CRED.exec(ns); if (cm && !ctx.customerText.includes(cm[0].trim())) reasons.push("credential_claim");
      if (reasons.length) { removed++; issues.push({ code: "fabrication_block", severity: "block-corrected", where: n.where, reason: reasons[0] }); } else keep.push(s);
    }
    let cur = n.text;
    if (removed) { const nt = keep.join(" ").replace(/\s{2,}/g, " ").trim(); cur = nt || ph; n.set(cur); corrections.push({ code: "sentence_removed", where: n.where, count: removed }); if (!nt) corrections.push({ code: "placeholder_inserted", where: n.where }); }
    const after = norm(cur.replace(ref, " "));
    const sm = SUPER.exec(after); if (sm && !ctx.customerText.includes(sm[0].trim())) issues.push({ code: "superlative", severity: "warn", where: n.where });
    for (const m of after.matchAll(PCT_OR_YEAR)) { const nums = m[0].match(/\d+(?:[.,]\d+)?/g) || []; if (nums.length && nums.every((x) => ctx.numbers.has(x))) issues.push({ code: "derived_number", severity: "info", where: n.where, value: m[0].trim() }); else issues.push({ code: "unsupported_number", severity: "warn", where: n.where, value: m[0].trim() }); }
  }
  return { issues, corrections };
}

/* ---------- V6: اللغة ---------- */
const FR = new Set("le la les des du de et pour vous nous un une est dans avec sur au aux votre vos notre nos à en que qui ce cette sont ou".split(" ")), EN = new Set("the and for with your our is are to of in on a an we you this that at from by".split(" "));
export function v6Language(bp, ctx) {
  const name = norm(ctx.name), skip = new Set(name.split(/\s+/).filter((w) => w.length > 2));
  const txt = textNodes(bp).map((n) => n.text.replace(ref, " ")).join(" \n ").normalize("NFKC"); const words = (txt.toLowerCase().match(/[\p{L}]+/gu) || []).filter((w) => !skip.has(w));
  if (words.length < 6) return [];
  const ar = (txt.match(/[\u0600-\u06ff]/g) || []).length, lat = (txt.replace(new RegExp(name.split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") || "$^", "gi"), "").match(/[A-Za-z\u00c0-\u017f]/g) || []).length;
  const issues = [];
  if (ctx.lang === "ar") { const share = ar / Math.max(1, ar + lat); if (share < 0.7) issues.push({ code: "wrong_language", severity: "block", where: "site", expected: "ar", arShare: +share.toFixed(2) }); else if (share < 0.9) issues.push({ code: "excess_latin", severity: "warn", where: "site", arShare: +share.toFixed(2) }); return issues; }
  const total = ar + lat; if (total && lat / total < 0.9) return [{ code: "wrong_language", severity: "block", where: "site", expected: ctx.lang }];
  const fr = words.filter((w) => FR.has(w)).length, en = words.filter((w) => EN.has(w)).length, mine = ctx.lang === "fr" ? fr : en, other = ctx.lang === "fr" ? en : fr;
  if (mine + other >= 4 && mine < other * 2) issues.push({ code: "wrong_language", severity: "block", where: "site", expected: ctx.lang });
  return issues;
}

/* ---------- V7: جودة (تحذيرات) ---------- */
const FILLER = /(?:lorem ipsum|\[insert|your text here|texte ici|نص تجريبي|\btbd\b|\btodo\b|xxx|coming soon|placeholder text)/i;
export function v7Quality(bp) {
  const issues = [], seen = new Map(); let total = 0;
  for (const n of textNodes(bp)) {
    total += n.text.length; const k = norm(n.text).replace(/\s+/g, " ").trim();
    if (FILLER.test(n.text)) issues.push({ code: "filler_text", severity: "warn", where: n.where });
    if (k.length >= 40) { if (seen.has(k)) issues.push({ code: "duplicate_text", severity: "warn", where: n.where, first: seen.get(k) }); else seen.set(k, n.where); }
  }
  if (total < 120) issues.push({ code: "too_short", severity: "warn", where: "site", chars: total });
  if (total > 40000) issues.push({ code: "too_long", severity: "warn", where: "site", chars: total });
  return issues;
}
