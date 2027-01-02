/* تصدير آلي من Prompt Engine: exports/<case>/{system.txt,prompt.txt,schema.json,meta.json} + الملفات العلوية (الحالة الافتراضية = الأولى) + meta.json فهرسي.
   --check: يقارن ما على القرص بإعادة التوليد ويفشل عند أي انحراف (لا يكتب). بلا شبكة ولا مفاتيح ولا تعديل لأي ملف منتج. */
import { writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { HERE, loadCases, buildCase, caseMeta, engineInfo, gitSource, sha, FORMAT } from "./lib.mjs";

const CHECK = process.argv.includes("--check"), oi = process.argv.indexOf("--out"), OUT = oi > 0 ? process.argv[oi + 1] : HERE;
const pkgs = loadCases().map((c) => buildCase(c));
const schemaHash = new Set(pkgs.map((p) => sha(p.spec.schema)));
if (schemaHash.size !== 1) { console.error("المخطط يختلف بين الحالات (غير متوقع)"); process.exit(2); }
const files = new Map(), put = (rel, text) => files.set(rel, text);
const jsonText = (v) => JSON.stringify(v, null, 2) + "\n";
for (const p of pkgs) {
  const d = `exports/${p.case.id}/`;
  put(d + "system.txt", p.spec.system); put(d + "prompt.txt", p.spec.prompt); put(d + "schema.json", jsonText(p.spec.schema)); put(d + "meta.json", jsonText(caseMeta(p)));
}
const def = pkgs[0];
put("system.txt", def.spec.system); put("prompt.txt", def.spec.prompt); put("schema.json", jsonText(def.spec.schema));
const indexMeta = (source) => ({ tool: "sabyor-gemini-external-test", format: FORMAT, defaultCase: def.case.id, note: "system.txt وprompt.txt في هذا المجلد = الحالة الافتراضية؛ كل الحالات في exports/<case>/.", engine: engineInfo(def), schemaSha256: [...schemaHash][0],
  cases: pkgs.map((p) => ({ id: p.case.id, websiteModel: p.case.model, language: p.case.lang, ...caseMeta(p).hashes })), ...(source ? { source } : {}) });
put("meta.json", jsonText(indexMeta(CHECK ? null : gitSource())));

if (CHECK) {
  let drift = 0;
  for (const [rel, text] of files) {
    const f = join(OUT, rel); let disk = existsSync(f) ? readFileSync(f, "utf8") : null;
    if (rel === "meta.json" && disk) { const o = JSON.parse(disk); delete o.source; disk = jsonText(o); }
    if (disk !== text) { drift++; console.error("انحراف: " + rel); }
  }
  console.log(drift ? `✗ ${drift} ملف منحرف عن Prompt Engine` : `✓ ${files.size} ملفاً مطابقاً للمحرك الحالي`); process.exit(drift ? 1 : 0);
}
for (const [rel, text] of files) { const f = join(OUT, rel); mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, text); }
console.log(`صُدّر ${files.size} ملفاً من ${pkgs.length} حالات | promptVersion ${pkgs[0].spec.meta.promptVersion} | schema ${[...schemaHash][0].slice(0, 12)}`);
for (const p of pkgs) console.log(`  ${p.case.id.padEnd(13)} ${p.case.model.padEnd(11)} ${p.case.lang}  ${p.brief.design.direction.padEnd(9)} system ${p.spec.system.length}  prompt ${p.spec.prompt.length}  spec ${p.spec.meta.specHash.slice(0, 10)}`);
