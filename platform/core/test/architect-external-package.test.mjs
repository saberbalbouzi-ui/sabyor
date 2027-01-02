/* حزمة اختبار Gemini الخارجية: تطابق التصدير مع ما يرسله المحرك فعلاً، حتمية، سلامة الحالات، واكتشاف الأداة لكل عطب معروف. لا شبكة ولا مفاتيح. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { A, loadCases, buildCase, stateFromCase, HERE, sha } from "../architect/reference/gemini-external-test/lib.mjs";
import { evaluateRun, humanSheet } from "../architect/reference/gemini-external-test/compare.mjs";
import { validResponse, faults } from "../architect/reference/gemini-external-test/selftest.mjs";

const cases = loadCases();
test("EXT.1 الحالات: ≥5 نماذج مطلوبة، بيانات خيالية فقط، اتجاهات تصميم متنوعة", () => {
  assert.ok(cases.length >= 5);
  for (const m of ["restaurants", "stores", "hotel", "real-estate", "engineering"]) assert.ok(cases.some((c) => c.model === m), "ينقص نموذج " + m);
  assert.ok(new Set(cases.map((c) => c.lang)).size === 3, "ع/ف/إ");
  for (const c of cases) {
    assert.equal(c.fictional, true, c.id);
    const blob = JSON.stringify(c.answers); for (const m of blob.match(/[\w.+-]+@[\w.-]+/g) || []) assert.match(m, /\.example\.test$/, "بريد غير خيالي في " + c.id);
    for (const m of blob.match(/(?:\+213 ?|0)5\d{2}[ \d]{6,}/g) || []) assert.match(m.replace(/^\+213 ?/, "0").replace(/\s/g, ""), /^05500000\d\d$/, "هاتف غير خيالي في " + c.id);
  }
  assert.ok(new Set(cases.map((c) => buildCase(c).brief.design.direction)).size >= 4);
});
test("EXT.2 التصدير حتمي ويطابق مخطط المحرك وبصمات المواصفة", () => {
  for (const c of cases) { const a = buildCase(c), b = buildCase(c); assert.equal(a.spec.system, b.spec.system); assert.equal(a.spec.prompt, b.spec.prompt); assert.equal(a.spec.meta.specHash, b.spec.meta.specHash);
    assert.equal(a.spec.meta.specHash, sha({ system: a.spec.system, prompt: a.spec.prompt, schema: a.spec.schema })); assert.deepEqual(a.spec.schema, A.buildOutputSchema(A.DEFAULT_MANIFEST)); assert.equal(a.spec.meta.promptVersion, A.PROMPT_VERSION); }
});
test("EXT.3 تطابق حرفي: ما يستلمه المزوّد من A.createArchitectService().generate هو نفسه ما يُصدَّر", async () => {
  for (const c of cases) {
    const pkg = buildCase(c); let got = null;
    const provider = { id: "parity-capture", simulated: true, async generate(req) { got = { system: req.system, prompt: req.prompt, schema: req.schema }; return { text: JSON.stringify(validResponse(pkg)), finishReason: "STOP" }; } };
    const svc = A.createArchitectService({ provider }), st = stateFromCase(c), { brief } = svc.brief({ state: st });
    const r = await svc.generate({ state: st, briefHash: brief.briefHash, confirm: true, year: 2027 });
    assert.ok(r.ok, c.id); assert.equal(got.system, pkg.spec.system, c.id + " system"); assert.equal(got.prompt, pkg.spec.prompt, c.id + " prompt"); assert.deepEqual(got.schema, pkg.spec.schema, c.id + " schema");
    assert.equal(r.specHash, pkg.spec.meta.specHash, c.id + " specHash"); assert.equal(brief.design.direction, pkg.brief.design.direction);
  }
});
test("EXT.4 export.mjs: كتابة ثم --check نظيف، وأي تعديل يُكشَف؛ الفهرس يحمل الإصدارات والبصمات", () => {
  const out = mkdtempSync(join(tmpdir(), "ext-pkg-")), run = (...a) => execFileSync(process.execPath, [join(HERE, "export.mjs"), ...a, "--out", out], { encoding: "utf8" });
  try {
    run(); assert.match(run("--check"), /✓/);
    const idx = JSON.parse(readFileSync(join(out, "meta.json"), "utf8")); assert.equal(idx.engine.promptVersion, A.PROMPT_VERSION); assert.equal(idx.cases.length, cases.length); for (const k of ["system", "prompt", "schema", "specHash"]) assert.match(idx.cases[0][k], /^[0-9a-f]{64}$/);
    const per = JSON.parse(readFileSync(join(out, "exports", cases[0].id, "meta.json"), "utf8")); assert.equal(per.websiteModel, cases[0].model); assert.ok(per.generationSettings.retryPolicy); assert.ok(per.design.direction);
    assert.equal(readFileSync(join(out, "system.txt"), "utf8"), buildCase(cases[0]).spec.system);
    execFileSync(process.execPath, ["-e", `require("fs").appendFileSync(${JSON.stringify(join(out, "exports", cases[0].id, "prompt.txt"))}, " ")`]);
    assert.throws(() => run("--check"), /./);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
test("EXT.5 أداة المقارنة: استجابة صالحة تمرّ، وكل عطب معروف يُكتشف بالعلم والحكم المتوقعين", async () => {
  const pkg = buildCase(cases[2]);   /* hotel */
  const ok = await evaluateRun({ caseId: pkg.case.id, raw: JSON.stringify(validResponse(pkg)), runMeta: { synthetic: true, specHash: pkg.spec.meta.specHash, date: "2027-01-03" } });
  assert.equal(ok.pipeline.firstAttempt.ok, true); assert.equal(ok.verdict, "pass", JSON.stringify(ok.flags)); assert.equal(ok.compiler.jsBytes, 0); assert.equal(ok.compiler.unsupportedTotal, 0); assert.equal(ok.document.valid, true);
  for (const [name, f] of Object.entries(faults(pkg))) {
    const r = await evaluateRun({ caseId: pkg.case.id, raw: f.text, runMeta: { synthetic: true, specHash: pkg.spec.meta.specHash, date: "2027-01-03", ...(f.meta || {}) } });
    assert.ok(r.flags.some((x) => x.code === f.expect.flag), `${name}: لم يُرفع ${f.expect.flag} (${r.flags.map((x) => x.code)})`); assert.equal(r.verdict, f.expect.verdict, name);
  }
});
test("EXT.6 التقارير الآلية لا تحمل أي سطر من البرومبت، ونص محاولة الإصلاح يُلتقط من الخط الحقيقي", async () => {
  const pkg = buildCase(cases[0]), sealed = A.sealSpec(pkg.spec);
  for (const name of ["prompt_leak", "missing_pages", "html_in_text"]) {
    const f = faults(pkg)[name], r = await evaluateRun({ caseId: pkg.case.id, raw: f.text, runMeta: { synthetic: true, specHash: pkg.spec.meta.specHash, date: "2027-01-03" }, excerpts: true });
    const rp = r._repairPrompt; delete r._repairPrompt;
    assert.equal(A.leakCount(sealed, r), 0, name + ": تسريب في التقرير الآلي");
    if (name === "missing_pages") { assert.ok(rp.startsWith(pkg.spec.prompt)); assert.match(rp, /<validation_errors>/); assert.ok(r.repairPromptAvailable); }
    if (name === "prompt_leak") assert.equal(rp ?? null, null);   /* التسريب لا يُعاد ولا يُصحَّح */
  }
  assert.match(humanSheet("x", "r", { verdict: "warn", flags: [] }), /H8/);
});
test("EXT.7 تقارير الاستجابة الحقيقية لا تُعتبر محاكاة إلا بإعلان صريح", async () => {
  const pkg = buildCase(cases[0]), raw = JSON.stringify(validResponse(pkg));
  const real = await evaluateRun({ caseId: pkg.case.id, raw, runMeta: { model: "external-model", specHash: pkg.spec.meta.specHash, date: "2027-01-03" } });
  const sim = await evaluateRun({ caseId: pkg.case.id, raw, runMeta: { synthetic: true, specHash: pkg.spec.meta.specHash, date: "2027-01-03" } });
  assert.equal(real.run.synthetic, false); assert.equal(sim.run.synthetic, true);
  const noHash = await evaluateRun({ caseId: pkg.case.id, raw, runMeta: {} }); assert.ok(noHash.flags.some((x) => x.code === "spec_hash_not_recorded"));
});
