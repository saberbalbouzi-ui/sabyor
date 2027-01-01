/* المرحلة 8D — ستة نماذج مواقع جديدة (سياحة، فندق، عقارات، تعليم، شركات، معرض أعمال).
   بلا شبكة/مفتاح. اختبارات بنية واستخراج وتكامل مع المحاكى الموسوم؛ التقييم البصري/التحريري للنماذج فئة H (8G). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import * as A from "../src/siteengine/architect/index.mjs";
import { MODEL_CAPABILITIES, MODEL_UNCONNECTED } from "../src/siteengine/architect/vocab.mjs";
import { DIRECTION_IDS } from "../src/siteengine/architect/design.mjs";
import { compileSite } from "../src/siteengine/compile.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), G = (n) => join(HERE, "golden/architect", n), LANGS = ["ar", "fr", "en"];
const NEW = ["travel", "hotel", "real-estate", "education", "corporate", "portfolio"];
const ENV = Object.freeze({ SABYOR_ALLOW_SIMULATION: "1" });
const CLAIM_WORD = { "online-booking": /online booking/i, "online-payment": /online payment/i, "live-availability": /availability/i, "listing-search": /listing search/i, "user-accounts": /(accounts?|portal)/i, "course-enrollment": /online enrollment/i, "cms-blog": /blog/i };
const state = (id, lang) => { let s = A.newState(lang); s = A.applyAnswer(s, "field", [id]).state; for (const [k, v] of Object.entries({ name: "Nour Test", summary: "A small fictional business for tests.", goal: A.PROFILES[id].conversionGoals[0] })) if (A.questionsFor(s).some((q) => q.id === k)) s = A.applyAnswer(s, k, v).state; return s; };
const DESC = {
  travel: { ar: "نحن وكالة أسفار صغيرة ننظم رحلات سياحية وعمرة ونساعد في التأشيرة.", fr: "Nous sommes une agence de voyages qui organise des circuits touristiques et des séjours.", en: "We are a small travel agency offering guided tours and holiday packages." },
  hotel: { ar: "نملك فندقاً صغيراً وبيت ضيافة فيه غرف وأجنحة عائلية.", fr: "Nous gérons une maison d'hôtes avec des chambres et des suites familiales.", en: "We run a small guesthouse and hotel with family suites." },
  "real-estate": { ar: "وكالة عقارية نبيع ونؤجر الشقق والأراضي.", fr: "Agence immobilière : vente appartement, location et terrain.", en: "A real estate agency selling apartments and land plots." },
  education: { ar: "مركز تدريب يقدم دروس دعم ودورات تدريبية للتلاميذ.", fr: "Centre de formation avec des cours de soutien et cours de langues.", en: "A training center offering tutoring and language school courses." },
  corporate: { ar: "شركة صناعية ومصنع للتوريد واللوجستيك وخدمات الشركات.", fr: "Usine et entreprise industrielle : logistique, import export et sous-traitance.", en: "An industrial company and factory doing logistics and freight for b2b services." },
  portfolio: { ar: "أنا مصوّر ومصمم جرافيك مستقل وهذا معرض أعمال.", fr: "Je suis photographe et graphiste freelance, voici mon portfolio.", en: "I am a freelance photographer and graphic designer; this is my portfolio." },
};

test("8D.1 كل نموذج جديد: Profile صالح وثلاثي اللغات، صفحات ≤8 (D19)، ≥2 اتجاه تصميم، وmodel مغلق بلا تناقض", () => {
  assert.deepEqual(NEW.filter((id) => !A.PROFILE_IDS.includes(id)), []);
  for (const id of NEW) {
    const p = A.PROFILES[id];
    assert.ok(p.pages.length >= 5 && p.pages.length <= 8, `${id} pages=${p.pages.length}`); assert.ok(p.design.directions.length >= 2 && p.design.directions.every((d) => DIRECTION_IDS.includes(d)));
    assert.ok(p.model && p.model.capabilities.length >= 3 && p.model.unconnected.length >= 2, id + " model");
    assert.ok(p.model.capabilities.every((c) => MODEL_CAPABILITIES.includes(c)) && p.model.unconnected.every((c) => MODEL_UNCONNECTED.includes(c)));
    assert.deepEqual(p.model.capabilities.filter((c) => p.model.unconnected.includes(c)), [], id + " تناقض");
    for (const l of LANGS) assert.ok(p.signals[l].length >= 8 && p.label[l] && p.content.toneLabel[l], `${id}/${l}`);
  }
});

test("8D.2 D18: كل خدمة غير موصولة تُحظَر صراحةً في forbiddenClaims وتصل إلى موجّه النموذج (لا ادّعاء بخدمة غير موجودة)", () => {
  for (const id of NEW) {
    const p = A.PROFILES[id];
    for (const u of p.model.unconnected) assert.ok(p.content.forbiddenClaims.some((c) => CLAIM_WORD[u].test(c) && /not supported/i.test(c)), `${id}: ${u} غير محظورة صراحةً`);
    for (const l of LANGS) { const s = state(id, l), sp = A.buildSpec(A.stateToInput(s), { profile: p }); for (const c of p.content.forbiddenClaims) assert.ok((sp.system + sp.prompt).includes(c), `${id}/${l}: المحظور لا يصل الموجّه: ${c}`); }
  }
});

test("8D.3 النماذج متمايزة فعلاً لا إعادة تلوين: مجموعات صفحات/أقسام واتجاهات وأسئلة متباينة بين كل زوج", () => {
  const sig = (id) => JSON.stringify(A.PROFILES[id].pages.map((p) => [p.id, [...p.kinds].sort()]).sort());
  for (let i = 0; i < NEW.length; i++) for (let j = i + 1; j < NEW.length; j++) {
    const a = A.PROFILES[NEW[i]], b = A.PROFILES[NEW[j]];
    assert.notEqual(sig(NEW[i]), sig(NEW[j]), `${a.id}~${b.id} صفحات متطابقة`);
    assert.notEqual(JSON.stringify([...a.design.directions].sort()), JSON.stringify([...b.design.directions].sort()), `${a.id}~${b.id} اتجاهات متطابقة`);
    assert.ok(a.questions.filter((q) => !b.questions.some((x) => x.id === q.id)).length >= 2, `${a.id}~${b.id} أسئلة متطابقة تقريباً`);
  }
});

test("8D.4 الاستخراج من وصف حر بالثلاث لغات يضع النموذج الصحيح أولاً بأقوى دليل (اقتراح لا قرار)", () => {
  for (const id of NEW) for (const l of LANGS) {
    const r = A.analyzeDescription(DESC[id][l], { lang: l }), f = r.suggestions.filter((x) => x.kind === "field");
    assert.equal(f[0]?.value, id, `${id}/${l}: ${JSON.stringify(f.map((x) => x.value))}`);
    for (const o of f.slice(1)) assert.ok(o.evidence.length < f[0].evidence.length, `${id}/${l}: ${o.value} بدليل لا يقلّ عن النموذج الصحيح`); /* غيره اقتراح أضعف فقط، والعميل يقرّر */
    assert.ok(f.every((x) => ["restaurants", "professional-services", "health-beauty", "engineering", "stores", ...NEW].includes(x.value)));
  }
});

test("8D.5 نظام أسئلة متكيّف لكل نموذج: أسئلته تظهر له وحده ولا تتسرب للعام أو لغيره", () => {
  const generic = new Set(A.questionsFor(A.newState("ar")).map((q) => q.id));
  for (const id of NEW) {
    const mine = A.questionsFor(state(id, "ar")).map((q) => q.id);
    for (const q of A.PROFILES[id].questions) { assert.ok(mine.includes(q.id) || q.when, `${id}.${q.id} غير ظاهر`); if (!["client_types", "has_work_images"].includes(q.id)) assert.ok(!generic.has(q.id), `${id}.${q.id} في العام`); }
  }
});

test("8D.6 golden لكل نموذج: الصفحات والأقسام المقترحة وأسئلته وبصمة الموجّه (بلا نص برومبت)", () => {
  for (const id of NEW) {
    const out = {}; for (const l of LANGS) {
      const s = state(id, l), b = A.composeBrief(s), sp = A.buildSpec(A.stateToInput(s), { profile: A.PROFILES[id] });
      out[l] = { pages: b.strategy.pages.map((p) => [p.id, p.kinds]), questions: A.questionsFor(s).map((q) => q.id), fingerprint: sp.meta.fingerprint };
    }
    const body = JSON.stringify({ profile: id, version: A.PROFILES[id].version, promptVersion: A.PROMPT_VERSION, out }, null, 2) + "\n", f = G(`model-${id}.json`);
    if (process.env.UPDATE_GOLDEN === "1" || !existsSync(f)) writeFileSync(f, body);
    assert.equal(body, readFileSync(f, "utf8"), `golden ${id} تغيّر: UPDATE_GOLDEN=1 بعد المراجعة`);
  }
});

test("8D.7 اكتمال الصفحات: كل صفحة مطلوبة مقترحة، والتشغيل الكامل عبر المحاكى الموسوم يمرّ V1–V7 ويُصرَّف بلا عنصر غير مُصرَّف وبصفحة لكل مقترح", async () => {
  const SCHEMA = A.buildOutputSchema(), YEAR = 2026;
  for (const id of NEW) for (const l of LANGS) {
    const s = state(id, l), b = A.composeBrief(s), ids = b.strategy.pages.map((p) => p.id);
    for (const p of A.PROFILES[id].pages.filter((x) => x.required)) assert.ok(ids.includes(p.id), `${id}: ناقصة ${p.id}`); assert.ok(ids.length <= 8);
    const sealed = A.confirmGenerationSealed(s, { briefHash: b.briefHash, confirm: true }).sealed, raw = A.stateToInput(s);
    raw.facts = { phone: "+213 555 12 34 56", email: "hello@nour-test.example", founded_year: "2015" };
    const valid = A.synthesizeValid({ lang: l, name: raw.business.name, offerings: raw.business.offerings, pages: ids }, SCHEMA);
    const provider = A.createSimulatedProvider({ testMode: true, env: ENV, script: [{ blueprint: valid }] });
    const out = await A.runArchitect({ sealed, rawInput: raw, strategyPages: ids, provider, contact: { phone: "+213555123456", email: "hello@nour-test.example" }, year: YEAR });
    assert.ok(out.ok && out.needsReview && !out.saved, `${id}/${l}: ${JSON.stringify(out).slice(0, 200)}`); const doc = out.draft.document;
    assert.equal(doc.pages.length, ids.length); const c = compileSite(doc); assert.equal(c.report.unsupportedTotal, 0, `${id}/${l}`);
  }
});
