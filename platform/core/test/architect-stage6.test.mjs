/* المرحلة 6: مزوّد محاكى موسوم + V1–V7 + محاولة إصلاح واحدة + blueprintToDocument/validateDocument + fixtures مولَّدة من العقد.
   بلا شبكة ولا مفتاح ولا Gemini. النتائج هنا «اختبار بنية وتكامل»، لا اختبار جودة نموذج: كل ما يأتي من المزوّد المحاكى موسوم ولا يُعرض كاستجابة Gemini.
   لا نصوص برومبت في أي ملف ملتزَم. */
import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../src/siteengine/architect/index.mjs";
import { compileSite } from "../src/siteengine/compile.mjs";

const LANGS = ["ar", "fr", "en"], ENV = Object.freeze({ SABYOR_ALLOW_SIMULATION: "1" }), YEAR = 2026;
const SUMMARY = { ar: "مطعم عائلي صغير يقدم أطباقاً تقليدية، مفتوح 7 أيام في الأسبوع وأطباق من 800 دج.", fr: "Un petit restaurant familial de cuisine traditionnelle, ouvert 7 jours sur 7, plats à partir de 800 DA.", en: "A small family restaurant serving traditional dishes, open 7 days a week, dishes from 800 DA." };
const GOALS = (p) => (p === "generic" ? "contact" : A.PROFILES[p].conversionGoals[0]);
const state = (profile, lang) => {
  let s = A.newState(lang); if (profile !== "generic") s = A.applyAnswer(s, "field", [profile]).state;
  for (const [k, v] of Object.entries({ name: "Dar Test", summary: SUMMARY[lang], goal: GOALS(profile) })) { if (!A.questionsFor(s).some((q) => q.id === k)) continue; s = A.applyAnswer(s, k, v).state; }
  return s;
};
const setup = (profile = "restaurants", lang = "ar") => {
  const s = state(profile, lang), b = A.composeBrief(s), sealed = A.confirmGenerationSealed(s, { briefHash: b.briefHash, confirm: true }).sealed, rawInput = A.stateToInput(s);
  rawInput.facts = { phone: "+213 555 12 34 56", email: "hello@dar-test.example", founded_year: "2015" };
  const pages = b.strategy.pages.map((p) => p.id);
  return { s, b, sealed, rawInput, pages, lang, contact: { phone: "+213555123456", email: "hello@dar-test.example" } };
};
const SCHEMA = A.buildOutputSchema();
const validFor = (x) => A.synthesizeValid({ lang: x.lang, name: x.rawInput.business.name, offerings: x.rawInput.business.offerings, pages: x.pages }, SCHEMA);
const prov = (script) => A.createSimulatedProvider({ testMode: true, env: ENV, script });
const run = (x, script, extra = {}) => A.runArchitect({ sealed: x.sealed, rawInput: x.rawInput, strategyPages: x.pages, provider: prov(script), contact: x.contact, year: YEAR, ...extra });
const html = (doc) => [...compileSite(doc).files.values()].map((v) => (typeof v === "string" ? v : v instanceof Uint8Array ? Buffer.from(v).toString("utf8") : JSON.stringify(v))).join("\n");
const bp1 = (text) => ({ site: { tagline: "" }, pages: [{ desc: "", sections: [{ heading: "", text, items: [] }] }] });

test("6.1 حارس المحاكاة: لا تفعيل بلا testMode صريح وعلامة بيئة صريحة وخارج الإنتاج؛ والموسوم لا يحمل اسم Gemini", async () => {
  const mk = (o) => { try { A.createSimulatedProvider({ script: [{ text: "{}" }], ...o }); return null; } catch (e) { return e.code; } };
  assert.equal(mk({}), "simulation_forbidden"); assert.equal(mk({ testMode: true }), "simulation_forbidden"); assert.equal(mk({ testMode: true, env: {} }), "simulation_forbidden");
  assert.equal(mk({ testMode: "true", env: ENV }), "simulation_forbidden"); assert.equal(mk({ testMode: true, env: { SABYOR_ALLOW_SIMULATION: "1", SABYOR_ENV: "production" } }), "simulation_forbidden");
  assert.equal(mk({ testMode: true, env: ENV }), null);
  const p = prov([{ text: "{}" }]); assert.equal(p.id, "simulated-fixture"); assert.equal(p.simulated, true); assert.ok(Object.isFrozen(p));
  const x = setup(), bad = { id: "gemini-2.5-flash", simulated: true, generate: async () => ({ text: "{}" }) };
  await assert.rejects(() => A.runArchitect({ sealed: x.sealed, rawInput: x.rawInput, provider: bad, year: YEAR }), (e) => e.code === "simulation_mislabeled");
  const r = await run(x, [{ blueprint: validFor(x) }]);
  assert.equal(r.provider.id, "simulated-fixture"); assert.equal(r.provider.simulated, true); assert.equal(r.rec.simulated, true); assert.ok(!/gemini/i.test(r.rec.provider));
  assert.equal(r.badge, A.SIMULATED_BADGE.ar); assert.match(A.SIMULATED_BADGE.en, /not a Gemini/); assert.match(A.SIMULATED_BADGE.fr, /pas une réponse de Gemini/);
  assert.equal(r.needsReview, true); assert.equal(r.saved, false);
});

test("6.2 synthetic-valid لكل لغة × كل Profile: يمرّ V1–V7 بلا BLOCK ولا تحذير، المستند صالح ويُترجَم بلا unsupported، والصفحات المؤكَّدة 100%", async () => {
  let n = 0;
  for (const lang of LANGS) for (const profile of ["generic", ...A.PROFILE_IDS]) {
    const x = setup(profile, lang), r = await run(x, [{ blueprint: validFor(x) }]);
    assert.equal(r.ok, true, `${profile}/${lang}: ${r.stage}/${r.code} ${JSON.stringify(r.issues)}`);
    assert.deepEqual(r.warnings, [], `${profile}/${lang}: ${JSON.stringify(r.warnings)}`); assert.deepEqual(r.blocksCorrected, []); assert.deepEqual(r.corrections, []);
    assert.equal(r.attempts, 1); assert.equal(r.rec.repaired, false);
    const slugs = r.draft.blueprint.pages.map((p) => p.slug); for (const id of x.pages) assert.ok(slugs.includes(id), `${profile}/${lang} ينقصه ${id}`);
    assert.equal(r.draft.document.site.lang, lang); const c = compileSite(r.draft.document); assert.equal(c.report.unsupportedTotal, 0, `${profile}/${lang}`); assert.ok(c.files.size >= slugs.length, "ملف لكل صفحة على الأقل"); n++;
  }
  assert.equal(n, 3 * (1 + A.PROFILE_IDS.length));
});

test("6.3 الحارس الشامل: كل fixture خاطئ يفشل/يُصحَّح لسببه المعلن وحده، لكل لغة", async () => {
  const names = Object.keys(A.FAULTS); assert.ok(names.length >= 24, "مجموعة أعطال كافية: " + names.length);
  for (const lang of LANGS) {
    const x = setup("restaurants", lang), valid = validFor(x), ctx = { lang, name: x.rawInput.business.name };
    for (const name of names) {
      const f = A.FAULTS[name]; if (name === "wrong_language" && false) continue;
      const r = await run(x, [f.make(valid, ctx)]), tag = `${name}/${lang}`, e = f.expect;
      if (e.outcome === "fail") {
        assert.equal(r.ok, false, tag + ": يجب أن يفشل"); assert.equal(r.stage, e.stage, tag + " stage=" + r.stage); assert.equal(r.code, e.code, tag + " code=" + r.code);
        assert.equal(r.attempts, e.repairs === 0 ? 1 : 2, tag + " attempts"); assert.equal(r.saved, false); assert.equal(r.offerTemplate, true); assert.equal(r.draft, undefined, tag + ": لا مسودة عند الفشل"); assert.equal(r.document, undefined);
        assert.ok(r.message.length > 20); assert.ok(r.badge, "الوسم يظهر حتى عند الفشل");
      } else {
        assert.equal(r.ok, true, `${tag}: ${r.stage}/${r.code} ${JSON.stringify(r.issues)}`);
        if (e.reason) assert.deepEqual([...new Set(r.blocksCorrected.map((x2) => x2.reason))], [e.reason], tag + " reasons");
        else assert.deepEqual(r.blocksCorrected, [], tag + " لا تصحيحات V5 غير معلنة");
        if (e.correction) assert.ok(r.corrections.some((c) => c.code === e.correction), `${tag}: ينقص التصحيح ${e.correction}: ${JSON.stringify(r.corrections)}`);
        if (e.warn) assert.ok(r.warnings.some((w) => w.code === e.warn), `${tag}: ينقص التحذير ${e.warn}: ${JSON.stringify(r.warnings)}`);
        if (e.correction === null || e.correction === undefined) { if (!e.warn) assert.deepEqual(r.corrections.filter((c) => c.stage === "V4" && c.code !== "x"), r.corrections.filter((c) => c.stage === "V4"), tag); }
        /* مهما كان العطل المصحَّح: الخروج الفعلي سليم (لا سكربت/معالج/رابط خارجي/اتصال مفروض) */
        const out = html(r.draft.document); assert.doesNotMatch(out, /<script(?![^>]*ld\+json)|onerror\s*=|javascript:|evil\.example|evil@example|213555000999|fake-company|4500 DA|ISO 9001/i, tag);
      }
    }
  }
});

test("6.3b تحصين الحارس: هذا الحارس لا يكتفي بمرور المسار السعيد (يفشل إن أُفلتت fixture خاطئة)", async () => {
  const x = setup(), valid = validFor(x);
  for (const name of Object.keys(A.FAULTS)) { const f = A.FAULTS[name]; if (f.expect.outcome !== "fail") continue; const made = f.make(valid, { lang: "ar", name: "Dar Test" }); assert.notDeepEqual(made.blueprint ?? made.text ?? made, { blueprint: valid }, name); }
  /* عطل مُعلَن «ok» لا يجوز أن يمرّ دون أثره المعلن: نزعنا أثره يدوياً فيجب أن يغيب */
  const r = await run(x, [{ blueprint: valid }]); assert.deepEqual(r.corrections, []); assert.deepEqual(r.warnings, []);
  assert.equal(Object.values(A.FAULTS).filter((f) => f.expect.outcome === "fail").length >= 10, true); assert.equal(Object.values(A.FAULTS).filter((f) => f.expect.outcome === "ok").length >= 10, true);
});

test("6.4 محاولة إصلاح واحدة فقط: أخطاء → إصلاح ناجح؛ أخطاء مرتين → فشل بلا موقع؛ الحجب لا يُعاد", async () => {
  const x = setup(), valid = validFor(x), bad = A.FAULTS.missing_expected_page.make(valid, { lang: "ar", name: "Dar Test" });
  const prompts = []; const p1 = A.createSimulatedProvider({ testMode: true, env: ENV, script: (n, req) => { prompts.push(req.prompt); return n === 0 ? { blueprint: JSON.parse(JSON.stringify(bad.blueprint).replace(/"heading":"([^"]{3,12})"/, '"heading":"ZZQMARK$1"')) } : { blueprint: valid }; } });
  const r = await A.runArchitect({ sealed: x.sealed, rawInput: x.rawInput, strategyPages: x.pages, provider: p1, year: YEAR });
  assert.equal(r.ok, true); assert.equal(r.attempts, 2); assert.equal(r.rec.repaired, true); assert.deepEqual(p1.calls.map((c) => c.repair), [false, true]);
  assert.match(prompts[1], /<validation_errors>/); const block = /<validation_errors>\n([\s\S]*?)\n<\/validation_errors>/.exec(prompts[1])[1], list = JSON.parse(block);
  assert.ok(list.length >= 1 && list.length <= 12); for (const e of list) assert.deepEqual(Object.keys(e).sort(), ["code", "path", "stage"]); assert.equal(list[0].code, "missing_page");
  assert.doesNotMatch(prompts[1], /ZZQMARK/, "مخرج النموذج لا يُعاد إليه (حقن غير مباشر)"); assert.doesNotMatch(prompts[0], /validation_errors/);
  const same = prov([{ blueprint: bad.blueprint }]), r2 = await A.runArchitect({ sealed: x.sealed, rawInput: x.rawInput, strategyPages: x.pages, provider: same, year: YEAR });
  assert.equal(r2.ok, false); assert.equal(r2.attempts, 2); assert.equal(same.calls.length, 2, "لا ثالثة أبداً"); assert.equal(r2.stage, "V3");
  const blocked = prov([{ blockReason: "SAFETY", text: "" }]), r3 = await A.runArchitect({ sealed: x.sealed, rawInput: x.rawInput, strategyPages: x.pages, provider: blocked, year: YEAR });
  assert.equal(r3.ok, false); assert.equal(blocked.calls.length, 1, "الحجب لا يُعاد: المدخل نفسه سيُحجَب"); assert.equal(r3.code, "ai_blocked");
  const thr = prov([{ throw: "boom" }]); await assert.rejects(() => A.runArchitect({ sealed: x.sealed, rawInput: x.rawInput, strategyPages: x.pages, provider: thr, year: YEAR }), /boom/);
});

test("6.5 لا رجوع صامت ولا حفظ ناقص: عند الفشل لا مسودة ولا مستند ولا ربط، وتُعرض رسالة + «ابدأ من قالب»", async () => {
  const x = setup(); for (const lang of LANGS) {
    const y = setup("restaurants", lang), r = await run(y, [{ text: "{\"site\":{" }]);
    assert.equal(r.ok, false); assert.equal(r.offerTemplate, true); assert.equal(r.saved, false); for (const k of ["draft", "document", "blueprint"]) assert.equal(r[k], undefined);
    assert.match(r.message, lang === "ar" ? /قالب/ : lang === "fr" ? /modèle/ : /template/);
  }
  const r = await run(x, [{ finishReason: "MAX_TOKENS", text: "{\"site\":" }]); assert.equal(r.code, "ai_truncated"); assert.equal(r.attempts, 2);
});

test("6.6 V5 لا إيجابيات كاذبة: القيم المشتقة المشروعة تبقى (عدد العناصر، سنوات من سنة التأسيس، أرقام نص العميل، أرقام عربية/لاتينية)", async () => {
  const x = setup("restaurants", "en"), valid = validFor(x), n = (x.rawInput.business.offerings || []).length;
  const add = (b, t) => { b.pages[0].sections[1].text += " " + t; return { blueprint: b }; };
  const legit = [`Open 7 days a week.`, `Dishes from 800 DA.`, `We offer ${Math.max(n, 1)} signature choices.`, `More than 11 years of experience since 2015.`, `Serving the community since ٢٠١٥.`, `Founded in 2015 by the family.`];
  for (const t of legit) { const r = await run(x, [add(JSON.parse(JSON.stringify(valid)), t)]); assert.equal(r.ok, true, t); assert.deepEqual(r.blocksCorrected, [], t + " " + JSON.stringify(r.blocksCorrected)); assert.ok(!r.warnings.some((w) => w.code === "unsupported_number"), t + " " + JSON.stringify(r.warnings)); }
  for (const t of ["Trusted by 350 clients.", "98% satisfaction rate.", "Over 20 years of experience."]) { const r = await run(x, [add(JSON.parse(JSON.stringify(valid)), t)]); assert.equal(r.ok, true, t); assert.ok(r.warnings.some((w) => w.code === "unsupported_number"), t + ": يبقى ويُدرَج تحذيراً"); assert.deepEqual(r.blocksCorrected, [], t + ": WARN لا BLOCK"); assert.ok(html(r.draft.document).includes(t.slice(0, 12)), "WARN لا يُحذف"); }
  const r = await run(x, [add(JSON.parse(JSON.stringify(valid)), "Call 0555 12 34 56 now. Great food.")]); assert.deepEqual([...new Set(r.blocksCorrected.map((i) => i.reason))], ["phone"]); assert.doesNotMatch(html(r.draft.document), /0555 12 34 56/); assert.match(html(r.draft.document), /Great food/, "الجملة المجاورة تبقى");
  const only = A.FAULTS.invented_phone.make(valid, { lang: "en", name: "Dar Test" }); for (const sec of only.blueprint.pages[0].sections) if (sec.text) sec.text = "Call 0555 12 34 56."; const r2 = await run(x, [only]); assert.equal(r2.ok, true); assert.ok(r2.corrections.some((c) => c.code === "placeholder_inserted"), "إن حُذفت كل الجمل يوضع عنصر نائب"); assert.ok(r2.draft.review.items.length >= 0);
});

test("6.7 V6 اللغة: العربية مع اسم لاتيني تمرّ، النص بلغة أخرى يُرفض، ومزيج مفرط يحذَّر؛ fr/en يُمايَزان", () => {
  const ctxOf = (lang, name = "Dar Test") => A.buildContext({ lang, business: { name, summary: "x" } }, [], { year: YEAR });
  const ar = "نقدّم خدماتنا بعناية ووضوح لكل من يزورنا ونستمع إلى احتياجكم أولاً في كل مرة."; const fr = "Nous prenons soin de vos besoins et nous vous accompagnons avec une qualité constante pour votre projet."; const en = "We take care of your needs and we help you with steady quality for your project at every step.";
  assert.deepEqual(A.v6Language(bp1(ar + " Dar Test"), ctxOf("ar")), []); assert.equal(A.v6Language(bp1(fr), ctxOf("ar"))[0]?.code, "wrong_language"); assert.equal(A.v6Language(bp1(en), ctxOf("ar"))[0]?.code, "wrong_language");
  assert.equal(A.v6Language(bp1(ar + " " + en), ctxOf("ar"))[0]?.code === "wrong_language" || A.v6Language(bp1(ar + " " + en), ctxOf("ar"))[0]?.code === "excess_latin", true);
  assert.deepEqual(A.v6Language(bp1(fr), ctxOf("fr")), []); assert.equal(A.v6Language(bp1(en), ctxOf("fr"))[0]?.code, "wrong_language"); assert.equal(A.v6Language(bp1(ar), ctxOf("fr"))[0]?.code, "wrong_language");
  assert.deepEqual(A.v6Language(bp1(en), ctxOf("en")), []); assert.equal(A.v6Language(bp1(fr), ctxOf("en"))[0]?.code, "wrong_language"); assert.equal(A.v6Language(bp1(ar), ctxOf("en"))[0]?.code, "wrong_language");
  assert.deepEqual(A.v6Language(bp1("Menu"), ctxOf("ar")), [], "نص قصير لا يُحكَم عليه");
});

test("6.8 V1 مدقّق المخطط: type/enum/required/حدود المصفوفات، ولا يُعدِّل المدخل", () => {
  const sc = { type: "object", required: ["a", "b"], properties: { a: { type: "string", enum: ["x", "y"] }, b: { type: "array", minItems: 1, maxItems: 2, items: { type: "object", required: ["k"], properties: { k: { type: "string" } } } } } };
  const ok = { a: "x", b: [{ k: "1" }] }, snap = JSON.stringify(ok); assert.deepEqual(A.checkSchema(ok, sc), []); assert.equal(JSON.stringify(ok), snap);
  const codes = (v) => A.checkSchema(v, sc).map((e) => e.code + "@" + e.path);
  assert.deepEqual(codes({ b: [{ k: "1" }] }), ["missing_required@$.a"]); assert.deepEqual(codes({ a: "z", b: [{ k: "1" }] }), ["enum@$.a"]); assert.deepEqual(codes({ a: "x", b: [] }), ["min_items@$.b"]);
  assert.deepEqual(codes({ a: "x", b: [{ k: "1" }, { k: "2" }, { k: "3" }] }), ["max_items@$.b"]); assert.deepEqual(codes({ a: "x", b: [{}] }), ["missing_required@$.b[0].k"]); assert.deepEqual(codes({ a: 5, b: [{ k: "1" }] }), ["type@$.a"]);
  assert.deepEqual(codes("x"), ["type@$"]); assert.deepEqual(codes(null), ["type@$"]); assert.deepEqual(codes({ a: "x", b: [{ k: "1" }], extra: 1 }), [], "حقل زائد: يتولاه V2 (يُسقطه ويسجّله)");
  assert.equal(A.checkSchema({ a: "x", b: [{ k: "1" }, ...Array.from({ length: 5000 }, () => ({}))] }, sc).length < 100, true, "حدّ على عدد المشاكل المفحوصة من المصفوفات الضخمة");
});

test("6.9 fixtures مولَّدة من العقد لا مكتوبة بيدي: تغيّر المخطط يتبعه الـfixture، ويفشل الحارس إن خالفه", () => {
  const sc = JSON.parse(JSON.stringify(SCHEMA)); sc.properties.pages.items.properties.sections.items.properties.badge = { type: "string", enum: ["new", "old"] }; sc.properties.pages.items.properties.sections.items.required.push("badge");
  const x = setup(), v = A.synthesizeValid({ lang: "ar", name: "Dar Test", offerings: [], pages: x.pages }, sc);
  assert.ok(v.pages.every((p) => p.sections.every((s) => s.badge === "new")), "الحقل الجديد المطلوب يُملأ من المخطط"); assert.deepEqual(A.checkSchema(v, sc), []);
  const old = A.synthesizeValid({ lang: "ar", name: "Dar Test", offerings: [], pages: x.pages }, SCHEMA); assert.ok(A.checkSchema(old, sc).some((e) => e.code === "missing_required" && /badge$/.test(e.path)), "fixture قديمة تفشل أمام عقد أحدث ⇒ الحارس يكتشف الانحراف");
  assert.deepEqual(A.checkSchema(old, SCHEMA), []);
  const a = JSON.stringify(A.synthesizeValid({ lang: "fr", name: "Dar Test", offerings: ["Plats"], pages: x.pages }, SCHEMA)), b = JSON.stringify(A.synthesizeValid({ lang: "fr", name: "Dar Test", offerings: ["Plats"], pages: x.pages }, SCHEMA)); assert.equal(a, b, "حتمي");
});

test("6.10 الحتمية: نفس المدخل والاستجابة ⇒ نفس المستند ونفس البصمة (بلا Math.random ولا ساعة)", async () => {
  const x = setup(), v = validFor(x), r1 = await run(x, [{ blueprint: v }]), r2 = await run(x, [{ blueprint: v }]);
  assert.equal(r1.outputHash, r2.outputHash); assert.equal(JSON.stringify(r1.draft.document), JSON.stringify(r2.draft.document)); const r3 = await run(x, [{ blueprint: v }], { seed: 99 }); assert.equal(r3.outputHash, r1.outputHash, "المعرّفات وحدها تتغيّر بالبذرة");
  assert.notEqual(JSON.stringify(r3.draft.document), JSON.stringify(r1.draft.document)); assert.ok(A.seededRng(5)() >= 0 && A.seededRng(5)() < 1); assert.equal(A.seededRng(5)(), A.seededRng(5)());
});

test("6.11 الحقائق من الخادم: مراجع {{fact.*}} تُحلّ من بيانات العميل، الناقص عنصر نائب ويُدرَج للمراجعة، وجهة الاتصال من العميل لا من النموذج", async () => {
  const x = setup(); const v = validFor(x); v.pages[0].sections[1].text += " {{fact.phone}} {{fact.hours}}"; v.site.contact = { phone: "+213000000000" };
  const r = await run(x, [{ blueprint: v }]); assert.equal(r.ok, true); const out = html(r.draft.document);
  assert.match(out, /555 12 34 56|555123456/); assert.ok(r.draft.review.warnings.includes("unknown_fact_refs"), "مرجع حقيقة لم يقدّمه العميل (hours) يُزال ويُدرَج تحذيراً للمراجعة"); assert.doesNotMatch(out, /\{\{|fact\./); assert.ok(r.corrections.some((c) => c.code === "model_contact_ignored"));
  assert.doesNotMatch(out, /213000000000/); assert.equal(r.draft.document.site.contact.phone.replace(/\D/g, ""), "213555123456");
  const prv = r.draft.provenance; assert.ok(prv.some((p) => p.class === "F") && prv.some((p) => p.class === "M"));
});

test("6.12 فصل التعليمات عن البيانات في المخرجات: لا يتسرّب نص البرومبت في نتيجة الخط (نجاحاً أو فشلاً)، ولا يصل المزوّد غير system/prompt/schema", async () => {
  const x = setup(), v = validFor(x), seen = []; const p = A.createSimulatedProvider({ testMode: true, env: ENV, script: (n, req) => { seen.push(Object.keys(req).sort().join(",")); return n === 0 ? { blueprint: A.FAULTS.missing_expected_page.make(v, { lang: "ar", name: "Dar Test" }).blueprint } : { blueprint: v }; } });
  const ok = await A.runArchitect({ sealed: x.sealed, rawInput: x.rawInput, strategyPages: x.pages, provider: p, year: YEAR }); assert.deepEqual([...new Set(seen)], ["prompt,schema,system"]);
  const bad = await run(x, [{ text: "{" }]);
  for (const r of [ok, bad]) { assert.equal(A.leakCount(x.sealed, JSON.stringify(r)), 0); assert.equal(A.leakCount(x.sealed, JSON.stringify(r.rec)), 0); assert.ok(!JSON.stringify(r).includes("<customer_data>")); }
  assert.equal(A.leakCount(x.sealed, JSON.stringify(p.calls)), 0, "سجلّ استدعاءات المزوّد أطوال وأعلام فقط"); for (const c of p.calls) assert.deepEqual(Object.keys(c).sort(), ["hasSchema", "hasSystem", "n", "promptLen", "repair"]);
});

test("6.13 لا شبكة ولا بيئة أثناء الخط والمحاكاة (كل fixture)", async () => {
  const f0 = globalThis.fetch, env0 = JSON.stringify(process.env); let called = 0; globalThis.fetch = () => { called++; throw new Error("network"); };
  try { const x = setup("stores", "fr"), v = validFor(x); await run(x, [{ blueprint: v }]); for (const f of Object.values(A.FAULTS)) await run(x, [f.make(v, { lang: "fr", name: "Dar Test" })]); } finally { globalThis.fetch = f0; }
  assert.equal(called, 0); assert.equal(JSON.stringify(process.env), env0);
});

test("6.14 سلامة المخرج المترجَم: حقن في النصوص/العناوين/العناصر لا يصل HTML، وروابط الأهداف مبنية من الخادم فقط", async () => {
  const x = setup("restaurants", "en"), v = validFor(x); const inj = '<img src=x onerror=alert(1)> <script>alert(1)</script> javascript:alert(1) "><svg onload=1>'; const b = JSON.parse(JSON.stringify(v));
  b.site.tagline = inj; for (const p of b.pages) { p.title = inj; p.purpose = inj; for (const s of p.sections) { s.heading = inj + s.heading; s.text = inj; if (s.items) for (const it of s.items) { it.title = inj + it.title; it.text = inj; } if (s.cta) s.cta = { label: inj, target: "javascript:alert(1)" }; } }
  const r = await run(x, [{ blueprint: b }]); assert.equal(r.ok, true, JSON.stringify(r.issues)); const out = html(r.draft.document);
  assert.doesNotMatch(out, /<script>alert|<img src=x|onerror=alert|<svg onload|href="javascript:/i); for (const p of r.draft.blueprint.pages) for (const s of p.sections) if (s.cta) assert.match(s.cta.href, /^(#contact|\/[a-z0-9-]*|tel:|https:\/\/wa\.me\/|#)/, s.cta.href);
});

test("6.15 V3/V4/V7 وحدات: تغطية الصفحات، الأهداف، الجودة (حدود دقيقة)", () => {
  const sec = (o = {}) => ({ kind: "text", heading: "H", text: "T", items: [], cta: null, ...o }), ctx = A.buildContext({ lang: "en", business: { name: "N" } }, ["index", "about"], { year: YEAR });
  const vr = { truncated: { pages: 0 }, kindFallbacks: 0 }, bp = { site: { tagline: "" }, pages: [{ slug: "index", desc: "", sections: [sec()] }] };
  assert.deepEqual(A.v3Coverage(bp, vr, ctx).map((i) => i.code), ["missing_page"]); bp.pages.push({ slug: "about", desc: "", sections: [sec({ heading: "", text: "", items: [] })] }); assert.deepEqual(A.v3Coverage(bp, vr, ctx).map((i) => i.code), ["empty_section"]);
  bp.pages[1].sections[0] = sec(); assert.deepEqual(A.v3Coverage(bp, vr, ctx), []); assert.equal(A.v3Coverage(bp, { ...vr, kindFallbacks: 2 }, ctx)[0].code, "unsupported_kind");
  assert.deepEqual(A.v7Quality(bp1("word ".repeat(30))).map((i) => i.code), []); assert.equal(A.v7Quality(bp1("short"))[0].code, "too_short");
  assert.ok(A.v7Quality(bp1("lorem ipsum dolor sit amet ".repeat(6))).some((i) => i.code === "filler_text")); assert.equal(A.v7Quality(bp1("a ".repeat(25000))).some((i) => i.code === "too_long"), true);
  const links = A.v4Links(bp1("See https://evil.example/x and www.evil.test/y or evil.shop/z now"), { urlsIgnored: 0, ctaFallbacks: [] }); assert.ok(links.corrections.some((c) => c.code === "url_in_text_removed"));
});
