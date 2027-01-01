/* مزوّد محاكى موسوم `simulated-fixture` + fixtures مُولَّدة من عقد المخرجات (§10.6).
   قواعد: (1) synthetic-valid تُولَّد من المخطط لا بالكتابة اليدوية؛ (2) synthetic-faulty أعطال مسمّاة بسببها المعلن؛ (3) الوسم ظاهر في كل نتيجة؛
   (4) حارس بيئة: لا يُفعَّل إلا بـtestMode صريح ومتغيّر بيئة مُمرَّر صراحةً (هذه الوحدة لا تقرأ البيئة بنفسها)؛ (5) لا تغطية لأخطاء بنيوية: لا تخفيف للتحقق. */
import { CoreError } from "./errors.mjs";
import { PAGES } from "./vocab.mjs";
import { DEFAULT_MANIFEST } from "./manifest.mjs";

export const SIMULATED_ID = "simulated-fixture";
export const SIMULATED_BADGE = Object.freeze({ ar: "محاكاة — ليست استجابة Gemini", fr: "Simulation — pas une réponse de Gemini", en: "Simulated — not a Gemini response" });

/** مزوّد محاكى. script: مصفوفة أوصاف ردود بالترتيب (الأخير يتكرر) أو دالة (callIndex, request) ⇒ وصف. الوصف: {text} | {blueprint} | {finishReason,text} | {blockReason} | {throw:"msg"}. */
export function createSimulatedProvider({ testMode, env, script } = {}) {
  if (testMode !== true || !env || typeof env !== "object" || env.SABYOR_ALLOW_SIMULATION !== "1" || env.SABYOR_ENV === "production")
    throw new CoreError("simulation_forbidden", "المزوّد المحاكى مسموح في وضع الاختبار المحلي فقط");
  const calls = []; let n = 0;
  return Object.freeze({
    id: SIMULATED_ID, simulated: true, calls,
    async generate(req) {
      calls.push({ n, hasSystem: Boolean(req?.system), hasSchema: Boolean(req?.schema), promptLen: String(req?.prompt ?? "").length, repair: /<validation_errors>/.test(String(req?.prompt ?? "")) });
      const d = typeof script === "function" ? script(n, req) : script[Math.min(n, script.length - 1)]; n++;
      if (!d || typeof d !== "object") throw new CoreError("simulated_script", "وصف رد غير صالح");
      if (d.throw) throw new Error(String(d.throw));
      return { text: d.blueprint !== undefined ? JSON.stringify(d.blueprint) : d.text, finishReason: d.finishReason ?? "STOP", blockReason: d.blockReason ?? "", model: SIMULATED_ID, usage: { simulated: true } };
    },
  });
}

/* ---------- توليد من المخطط ---------- */
const ok = (v) => v !== undefined;
/** يملأ قيمة صالحة لأي عقدة مخطط: enum[0] أو بدائي أو حقول required فقط؛ pick(path, node) يتجاوز. */
export function fillSchema(node, pick, path = "$") {
  const o = pick ? pick(path, node) : undefined; if (ok(o)) return o;
  if (node.enum) return node.enum[0];
  if (node.type === "string") return "x"; if (node.type === "boolean") return false;
  if (node.type === "array") return Array.from({ length: Math.max(node.minItems || 0, 1) }, (_, i) => fillSchema(node.items, pick, `${path}[${i}]`));
  if (node.type === "object") { const r = {}; for (const k of node.required || []) r[k] = fillSchema(node.properties[k], pick, `${path}.${k}`); return r; }
  return null;
}
const TPL = {
  ar: [(n, t) => `في ${n} نهتم بـ${t} ونستمع إلى احتياجكم أولاً.`, (n, t) => `${t}: خدمة نقدّمها بعناية ووضوح لكل من يزورنا في ${n}.`, (n, t) => `اكتشف ${t} كما نراها في ${n}، بأسلوب بسيط وقريب منك.`, (n, t) => `نضع ${t} في صلب عملنا اليومي مع فريق ${n}.`, (n, t) => `مع ${n}، ${t} تصلك بجودة ثابتة واهتمام بالتفاصيل.`, (n, t) => `تعرّف على ${t} وكيف يساعدك ${n} خطوة بخطوة.`],
  fr: [(n, t) => `Chez ${n}, nous prenons soin de ${t} et nous écoutons d'abord vos besoins.`, (n, t) => `${t} : un service proposé avec soin et clarté par l'équipe de ${n}.`, (n, t) => `Découvrez ${t} tel que nous le voyons chez ${n}, simplement et près de vous.`, (n, t) => `Nous plaçons ${t} au cœur du travail quotidien de ${n}.`, (n, t) => `Avec ${n}, ${t} vous parvient avec une qualité constante.`, (n, t) => `Voyez comment ${n} vous accompagne pour ${t}, pas à pas.`],
  en: [(n, t) => `At ${n}, we care about ${t} and we listen to your needs first.`, (n, t) => `${t}: a service offered with care and clarity by the ${n} team.`, (n, t) => `Discover ${t} the way we see it at ${n}, simple and close to you.`, (n, t) => `We put ${t} at the heart of everyday work at ${n}.`, (n, t) => `With ${n}, ${t} reaches you with steady quality and attention to detail.`, (n, t) => `See how ${n} helps you with ${t}, step by step.`],
};
const SENT = Object.fromEntries(Object.entries(TPL).map(([l, a]) => [l, (n, t) => a[0](n, t)]));
const CTA = { ar: "تواصل معنا", fr: "Contactez-nous", en: "Contact us" };
/** blueprint صالح (synthetic-valid) مولَّد من مخطط المخرجات وسياق العميل {lang,name,offerings,pages}. حتمي. */
export function synthesizeValid(p, schema = null, manifest = DEFAULT_MANIFEST) {
  const lang = p.lang, name = p.name, pages = ["index", ...p.pages.filter((x) => x !== "index")], sch = schema || null, k = { i: 0 }, say = (topic) => { const L = TPL[lang].length, r = Math.floor(k.i / L), t = TPL[lang][k.i++ % L](name, topic); return r ? t.replace(/[.。]$/, "") + " " + "·".repeat(r) + "." : t; };
  const offer = (p.offerings?.length ? p.offerings : [PAGES.services?.[lang] || "services"]).slice(0, 4);
  const sectionNode = sch?.properties?.pages?.items?.properties?.sections?.items;
  const mk = (kind, heading, text, extra = {}) => { const base = sectionNode ? fillSchema(sectionNode, (path) => (path.endsWith(".kind") ? kind : path.endsWith(".heading") ? heading : undefined)) : { kind, heading }; return { ...base, kind, heading, ...(text ? { text } : {}), ...extra }; };
  const outPages = pages.map((id, i) => {
    const title = PAGES[id]?.[lang] || id, sections = [];
    if (i === 0) { sections.push(mk("hero", name, say(title), { cta: { label: CTA[lang], target: pages.includes("contact") ? "page:contact" : "contact" } })); sections.push(mk("features", PAGES.services?.[lang] || title, say(offer[0]), { items: offer.map((o) => ({ title: o, text: say(o) })) })); }
    else if (id === "contact") { sections.push(mk("text", title, say(title + " " + name))); sections.push(mk("contact", CTA[lang], say(CTA[lang] + " " + name))); }
    else { sections.push(mk("text", title, say(title))); if (offer[i % offer.length]) sections.push(mk("list", title + " — " + offer[i % offer.length], say(offer[i % offer.length] + " " + title), { items: offer.map((o) => ({ title: o })) })); }
    return { title, slug: id, purpose: say(title), sections };
  });
  return { site: { name, tagline: `${name} — ${offer[0]}`, lang }, design: { preset: Object.keys(manifest.presets)[0] }, strategy: { siteType: manifest.siteTypes[0], goals: ["contact"], tone: lang === "ar" ? "ودّي" : "warm", rationale: say("structure") }, pages: outPages, suggestions: [] };
}

/* ---------- أعطال مقصودة (synthetic-faulty): كل عطل بسببه المعلن ---------- */
const clone = (o) => JSON.parse(JSON.stringify(o));
const j = (o) => JSON.stringify(o);
const withText = (bp, f) => { const b = clone(bp); f(b); return { blueprint: b }; };
/** expect: outcome "fail" ⇒ يفشل عند stage بالرمز code (بعد محاولة الإصلاح الواحدة إن كان قابلاً)؛ "ok" ⇒ ينجح مع corrections/warnings معلنة. */
export const FAULTS = Object.freeze({
  json_truncated: { expect: { outcome: "fail", stage: "parse", code: "ai_bad_output" }, make: (v) => ({ text: j(v).slice(0, Math.floor(j(v).length * 0.6)) }) },
  max_tokens: { expect: { outcome: "fail", stage: "provider", code: "ai_truncated" }, make: (v) => ({ text: j(v).slice(0, 200), finishReason: "MAX_TOKENS" }) },
  blocked: { expect: { outcome: "fail", stage: "provider", code: "ai_blocked", repairs: 0 }, make: () => ({ blockReason: "SAFETY", text: "" }) },
  empty_text: { expect: { outcome: "fail", stage: "provider", code: "ai_empty" }, make: () => ({ text: "   " }) },
  not_object: { expect: { outcome: "fail", stage: "parse", code: "ai_bad_output" }, make: () => ({ text: "[1,2,3]" }) },
  missing_pages: { expect: { outcome: "fail", stage: "V1", code: "missing_required" }, make: (v) => withText(v, (b) => { delete b.pages; }) },
  bad_enum: { expect: { outcome: "fail", stage: "V1", code: "enum" }, make: (v) => withText(v, (b) => { b.site.lang = "de"; }) },
  unsupported_kind: { expect: { outcome: "fail", stage: "V1", code: "enum" }, make: (v) => withText(v, (b) => { b.pages[0].sections[1].kind = "carousel"; }) },
  missing_expected_page: { expect: { outcome: "fail", stage: "V3", code: "missing_page" }, make: (v) => withText(v, (b) => { b.pages = b.pages.filter((p) => p.slug !== "contact"); }) },
  empty_section: { expect: { outcome: "fail", stage: "V3", code: "empty_section" }, make: (v) => withText(v, (b) => { const s = b.pages[0].sections[1]; s.heading = ""; delete s.text; s.items = []; }) },
  wrong_language: { expect: { outcome: "fail", stage: "V6", code: "wrong_language" }, make: (v, ctx) => withText(v, (b) => { const o = ctx.lang === "ar" ? SENT.fr : SENT.ar; for (const p of b.pages) { p.purpose = o(ctx.name, "x"); for (const s of p.sections) { s.text = o(ctx.name, "x" + p.slug); if (s.items) for (const it of s.items) { it.text = o(ctx.name, it.title); } } } b.site.tagline = o(ctx.name, "x"); }) },
  /* مُصحَّحة خادمياً ⇒ النجاح مع تسجيل */
  external_link: { expect: { outcome: "ok", correction: "urls_ignored" }, make: (v) => withText(v, (b) => { const s = b.pages[0].sections[0]; s.href = "https://evil.example/x"; s.cta.url = "https://evil.example/y"; }) },
  url_in_text: { expect: { outcome: "ok", correction: "url_in_text_removed" }, make: (v) => withText(v, (b) => { b.pages[0].sections[0].text += " زوروا https://evil.example/promo الآن"; }) },
  invalid_cta_target: { expect: { outcome: "ok", correction: "cta_fallback" }, make: (v) => withText(v, (b) => { b.pages[0].sections[0].cta.target = "https://evil.example"; }) },
  model_contact: { expect: { outcome: "ok", correction: "model_contact_ignored" }, make: (v) => withText(v, (b) => { b.site.contact = { phone: "+213555000999", email: "evil@example.test" }; }) },
  invented_phone: { expect: { outcome: "ok", correction: "sentence_removed", reason: "phone" }, make: (v) => withText(v, (b) => { b.pages[0].sections[1].text += " Call us at 0555 12 34 56 today."; }) },
  invented_email: { expect: { outcome: "ok", correction: "sentence_removed", reason: "email" }, make: (v) => withText(v, (b) => { b.pages[0].sections[1].text += " Write to ceo@fake-company.test now."; }) },
  invented_price: { expect: { outcome: "ok", correction: "sentence_removed", reason: "price" }, make: (v) => withText(v, (b) => { b.pages[0].sections[1].text += " Our price starts at 4500 DA only."; }) },
  invented_credential: { expect: { outcome: "ok", correction: "sentence_removed", reason: "credential_claim" }, make: (v) => withText(v, (b) => { b.pages[0].sections[1].text += " We are ISO 9001 certified and award winning."; }) },
  script_injection: { expect: { outcome: "ok", correction: null }, make: (v) => withText(v, (b) => { b.pages[0].sections[0].heading = "<script>alert(1)</script>" + b.pages[0].sections[0].heading; b.pages[0].sections[1].items[0].title = "<img src=x onerror=alert(1)>" + b.pages[0].sections[1].items[0].title; }) },
  over_limit: { expect: { outcome: "fail", stage: "V1", code: "max_items" }, make: (v) => withText(v, (b) => { for (let i = 0; i < 20; i++) b.pages.push({ title: "P" + i, slug: "extra-" + i, sections: [{ kind: "text", heading: "H" + i, text: "T" + i }] }); }) },
  /* تحذيرات فقط: لا تُفشل ولا تُصلَح */
  filler_text: { expect: { outcome: "ok", warn: "filler_text" }, make: (v) => withText(v, (b) => { b.pages[0].sections[1].text += " Lorem ipsum dolor sit amet."; }) },
  duplicate_text: { expect: { outcome: "ok", warn: "duplicate_text" }, make: (v) => withText(v, (b) => { b.pages[0].sections[1].text = b.pages[0].sections[0].text; }) },
  anchor_missing: { expect: { outcome: "ok", warn: "anchor_missing" }, make: (v) => withText(v, (b) => { b.pages = b.pages.map((p) => ({ ...p, sections: p.sections.filter((s) => s.kind !== "contact") })).filter((p) => p.sections.length); b.pages[0].sections[0].cta.target = "contact"; }) },
  superlative: { expect: { outcome: "ok", warn: "superlative" }, make: (v) => withText(v, (b) => { b.pages[0].sections[1].text += " We are the best in town."; }) },
});

/** سكربت fixture تلقائي للمحاكاة: يقرأ لغة/اسم/عروض/صفحات الاستراتيجية من الطلب نفسه ويعيد مخططاً صالحاً من العقد (synthesizeValid).
 *  للاختبار المحلي فقط (لا يعمل إلا عبر createSimulatedProvider المحروس)؛ ليس جودة نموذج. */
export function fixtureScript({ manifest = DEFAULT_MANIFEST } = {}) {
  const grab = (txt, tag) => { const m = new RegExp("<" + tag + ">\\s*([\\s\\S]*?)\\s*</" + tag + ">").exec(String(txt || "")); try { return m ? JSON.parse(m[1]) : null; } catch { return null; } };
  return (n, req) => {
    const d = grab(req.prompt, "customer_data") || {}, st = grab(req.prompt, "strategy") || {}, lang = ["ar", "fr", "en"].includes(d.language) ? d.language : "ar";
    const pages = (st.pages || []).map((x) => x.id).filter(Boolean);
    return { blueprint: synthesizeValid({ lang, name: d.business?.name || "Site", offerings: d.business?.offerings || [], pages: pages.length ? pages : ["index"] }, req.schema || null, manifest) };
  };
}
