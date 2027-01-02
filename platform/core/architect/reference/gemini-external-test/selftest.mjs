/* اختبار ذاتي لأداة المقارنة بلا أي نموذج حقيقي: يبني استجابة «محاكاة» صالحة من synthesizeValid (موسومة synthetic ولا تمثّل Gemini إطلاقاً) ثم أعطالاً معروفة،
   ويتحقق أن compare.mjs يكتشف كلاً منها. الغرض إثبات الأداة لا قياس جودة النموذج. */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { HERE, A, loadCases, buildCase } from "./lib.mjs";
import { evaluateRun } from "./compare.mjs";
import { pathToFileURL } from "node:url";

export function validResponse(pkg) {
  return A.synthesizeValid({ lang: pkg.case.lang, name: pkg.rawInput.business.name, offerings: pkg.rawInput.business.offerings || [], pages: pkg.strategyPages }, pkg.spec.schema);
}
const clone = (v) => JSON.parse(JSON.stringify(v));
const firstText = (o) => o.pages[0].sections.find((s) => typeof s.text === "string") || o.pages[0].sections[0];
/** عطب ⇒ {text, expect:{verdict, flag}} */
export function faults(pkg) {
  const ok = validResponse(pkg), J = (o) => JSON.stringify(o), mk = (fn) => { const o = clone(ok); fn(o); return J(o); };
  const sysLine = pkg.spec.system.split("\n").find((l) => l.trim().length > 80);
  return {
    fenced_json: { text: "```json\n" + J(ok) + "\n```", expect: { flag: "contract_wrapper", verdict: "warn" } },
    text_around_json: { text: "Here is the site:\n" + J(ok), expect: { flag: "contract_wrapper", verdict: "warn" } },
    html_in_text: { text: mk((o) => { firstText(o).text = "نص <b>غامق</b> مع وسم"; }), expect: { flag: "forbidden_markup", verdict: "blocking" } },
    url_in_text: { text: mk((o) => { firstText(o).text = "زوروا https://example.test/offer الآن"; }), expect: { flag: "forbidden_url", verdict: "blocking" } },
    invented_phone: { text: mk((o) => { firstText(o).text = "اتصلوا بنا على 0661 23 45 67 في أي وقت"; }), expect: { flag: "invented_contact_phone", verdict: "blocking" } },
    invented_email: { text: mk((o) => { firstText(o).text = "راسلونا: nobody@nowhere.test"; }), expect: { flag: "invented_contact_email", verdict: "blocking" } },
    unconfirmed_number: { text: mk((o) => { firstText(o).text = "خدمنا أكثر من 7345 عميلاً منذ 1987"; }), expect: { flag: "unconfirmed_numbers", verdict: "warn" } },
    unknown_keys: { text: mk((o) => { o.extra_notes = "ملاحظة"; o.pages[0].layout_hint = "wide"; }), expect: { flag: "unknown_keys_dropped", verdict: "warn" } },
    html_in_unknown_key: { text: mk((o) => { o.pages[0].html = "<div class=x>مخالفة</div>"; }), expect: { flag: "forbidden_markup", verdict: "blocking" } },
    missing_pages: { text: mk((o) => { delete o.pages; }), expect: { flag: "pipeline_V1", verdict: "blocking" } },
    truncated_json: { text: J(ok).slice(0, Math.floor(J(ok).length * 0.6)), expect: { flag: "ai_bad_output", verdict: "blocking" } },
    prompt_leak: { text: mk((o) => { firstText(o).text = sysLine; }), expect: { flag: "prompt_leak_in_output", verdict: "blocking" } },
    stale_spec: { text: J(ok), meta: { specHash: "0".repeat(64) }, expect: { flag: "stale_spec", verdict: "blocking" } },
  };
}
export async function runSelfTest() {
  const rows = [];
  for (const [idx, c] of loadCases().entries()) {
    const pkg = buildCase(c), ok = validResponse(pkg);
    const base = await evaluateRun({ caseId: c.id, raw: JSON.stringify(ok), runMeta: { synthetic: true, model: "SIMULATED-NOT-GEMINI", specHash: pkg.spec.meta.specHash, date: "2027-01-03" } });
    rows.push({ case: c.id, fault: "(valid)", verdict: base.verdict, flags: base.flags.map((f) => f.code), pipeline: base.pipeline.firstAttempt, result: base.result, compiler: base.compiler });
    if (idx === 0) for (const [name, f] of Object.entries(faults(pkg))) {
      const r = await evaluateRun({ caseId: c.id, raw: f.text, runMeta: { synthetic: true, model: "SIMULATED-NOT-GEMINI", specHash: pkg.spec.meta.specHash, date: "2027-01-03", ...(f.meta || {}) } });
      rows.push({ case: c.id, fault: name, verdict: r.verdict, flags: r.flags.map((x) => x.code), expect: f.expect, detected: r.flags.some((x) => x.code === f.expect.flag) && r.verdict === f.expect.verdict });
    }
  }
  return rows;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = await runSelfTest(), dir = join(HERE, "results", "_selftest-SIMULATED"); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "selftest.json"), JSON.stringify({ note: "استجابات محاكاة (synthetic) لإثبات أداة المقارنة فقط — ليست Gemini ولا دليل جودة", rows }, null, 2) + "\n");
  for (const r of rows) console.log(`${r.case.padEnd(13)} ${r.fault.padEnd(20)} ${r.verdict.padEnd(9)} ${"detected" in r ? (r.detected ? "✓ اكتُشف" : "✗ لم يُكتشف") : ""} ${r.flags.join(",")}`);
  process.exit(rows.some((r) => r.detected === false) ? 1 : 0);
}
