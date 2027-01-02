/* مقارنة استجابة خارجية (Gemini أو غيره) بما يفعله SABYOR فعلاً: المدخلات المُصدَّرة ← الاستجابة ← مخطط Blueprint ← خط التحقق V1–V8 ← SiteDocument ← المُصرِّف.
   لا شبكة ولا مفاتيح. لا تعدّل أي ملف منتج. التقرير الآلي لا يحمل نصاً من البرومبت ولا من الاستجابة الخام (رموز وأعداد ومسارات وبصمات؛ مقتطفات فقط عند --excerpts).
   الاستعمال:
     node compare.mjs --case restaurant --run results/restaurant/run1.raw.txt [--meta results/restaurant/run1.run.json] [--repair results/restaurant/run1.repair.raw.txt] [--excerpts]
     node compare.mjs --summary            # يجمع كل *.auto.json في results/SUMMARY.md */
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, statSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { pathToFileURL } from "node:url";
import { HERE, A, loadCase, buildCase, isObj, sha } from "./lib.mjs";
import { compileSite } from "../../../src/siteengine/compile.mjs";
import { validateDocument } from "../../../src/siteengine/schema.mjs";

const SAFE_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,30}$/;
const safeKey = (k) => (SAFE_KEY.test(k) ? k : "*");
const AR_DIGITS = { "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9", "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9" };
const latinDigits = (s) => String(s).replace(/[٠-٩۰-۹]/g, (c) => AR_DIGITS[c]);

/** مفاتيح في استجابة النموذج لا يعرفها المخطط (تُسقَط عند التحقق): «لا إسقاط صامت» ⇒ تُسجَّل هنا. */
export function unknownKeys(value, node, path = "$", out = []) {
  if (!isObj(node) && !Array.isArray(node)) return out;
  if (node.type === "object" && isObj(value)) { const props = node.properties || {}; for (const k of Object.keys(value)) { if (!(k in props)) out.push(`${path}.${safeKey(k)}`); else unknownKeys(value[k], props[k], `${path}.${safeKey(k)}`, out); } }
  else if (node.type === "array" && Array.isArray(value)) value.forEach((v, i) => unknownKeys(v, node.items, `${path}[${i}]`, out));
  return out;
}
function strings(value, path = "$", out = []) {
  if (typeof value === "string") out.push({ path, text: value });
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, out));
  else if (isObj(value)) for (const k of Object.keys(value)) strings(value[k], `${path}.${safeKey(k)}`, out);
  return out;
}
const RX = {
  markup: /<\/?[a-z][^>]*>|<!--/i, url: /\b(?:https?:)?\/\/\S+|\bwww\.\S+/i, jsurl: /javascript:/i, styleAttr: /\bstyle\s*=|\bon[a-z]+\s*=/i,
  fence: /```/, mdHead: /^\s{0,3}#{1,6}\s/m, mdBold: /\*\*[^*]+\*\*/, email: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/, phone: /(?:\+|00)?\d[\d ().-]{7,}\d/,
};
const stripTokens = (t) => t.replace(/\{\{\s*fact\.[a-z_]+\s*\}\}/gi, " ");
const norm = (s) => latinDigits(String(s)).toLowerCase();
const sigTokens = (s) => norm(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);

function customerCorpus(pkg) { return norm(JSON.stringify([pkg.rawInput, pkg.brief.strategy.audience])); }
function offeringsOf(pkg) {
  const b = pkg.rawInput.business || {}, out = [...(b.offerings || [])];
  for (const v of Object.values(b.details || {})) if (Array.isArray(v)) out.push(...v);
  return [...new Set(out.map((x) => String(x).trim()).filter(Boolean))];
}

export async function evaluateRun({ caseId, raw, repairRaw = null, runMeta = {}, excerpts = false, year } = {}) {
  const pkg = buildCase(loadCase(caseId)), { spec, brief } = pkg;
  const rep = { tool: "sabyor-gemini-external-test", case: caseId, websiteModel: pkg.case.model, language: pkg.case.lang, engine: { promptVersion: spec.meta.promptVersion, pipelineVersion: A.PIPELINE_VERSION, specHash: spec.meta.specHash }, run: { model: runMeta.model || null, tool: runMeta.tool || null, date: runMeta.date || null, settings: runMeta.settings || null, synthetic: runMeta.synthetic === true, finishReason: runMeta.finishReason || "STOP" } };
  const flags = []; const flag = (level, code, detail) => flags.push({ level, code, ...(detail !== undefined ? { detail } : {}) });

  /* 0) هل أُنتجت الاستجابة من نفس الإصدار المُصدَّر؟ */
  if (runMeta.specHash && runMeta.specHash !== spec.meta.specHash) flag("blocking", "stale_spec", { recorded: String(runMeta.specHash).slice(0, 12), current: spec.meta.specHash.slice(0, 12) });
  else if (!runMeta.specHash) flag("warn", "spec_hash_not_recorded");

  /* 1) عقد المزوّد: اكتمال/حجب/اقتطاع + نظافة الغلاف */
  const out = A.classifyProviderOutcome({ text: raw, finishReason: rep.run.finishReason, model: runMeta.model });
  rep.providerOutcome = out.ok ? { ok: true } : { ok: false, code: out.code };
  let parsed = null;
  if (out.ok) {
    parsed = A.parseModelJson(out.text);
    if (!parsed.ok) flag("blocking", parsed.code, parsed.detail);
    else for (const c of parsed.cleaned) flag("warn", "contract_wrapper", c);   /* fence/outside_text/bom: المنصة تتسامح لكن العقد يقول JSON فقط */
  } else flag("blocking", out.code);

  /* 2) مفاتيح مجهولة + نصوص محظورة + أرقام غير مؤكدة + معلومات تواصل مختلقة */
  const texts = parsed?.ok ? strings(parsed.value) : [], seen = {};
  if (parsed?.ok) {
    const unk = unknownKeys(parsed.value, spec.schema); rep.droppedKeys = unk.slice(0, 30); if (unk.length) flag("warn", "unknown_keys_dropped", unk.length);
    for (const { path, text } of texts) {
      const t = stripTokens(text);
      for (const [k, rx] of Object.entries({ markup: RX.markup, url: RX.url, jsurl: RX.jsurl, styleAttr: RX.styleAttr, fence: RX.fence })) if (rx.test(text)) (seen[k] ||= []).push(path);
      for (const k of ["mdHead", "mdBold"]) if (RX[k].test(text)) (seen.markdown ||= []).push(path);
      if (RX.email.test(t)) (seen.email ||= []).push(path);
      if (RX.phone.test(latinDigits(t)) && latinDigits(t).replace(/\D/g, "").length >= 8) (seen.phone ||= []).push(path);
    }
    for (const k of ["markup", "url", "jsurl", "styleAttr", "fence"]) if (seen[k]) flag("blocking", "forbidden_" + k, seen[k].length);
    if (seen.markdown) flag("warn", "markdown_in_plain_text", seen.markdown.length);
    for (const k of ["email", "phone"]) if (seen[k]) flag("blocking", "invented_contact_" + k, seen[k].length);
    const allowed = new Set((customerCorpus(pkg).match(/\d+(?:[.,]\d+)?%?/g) || []).map((x) => x.replace(/[.,]\d+$/, "")));
    const unconfirmed = new Map();
    for (const { path, text } of texts) for (const m of latinDigits(stripTokens(text)).match(/\d+(?:[.,]\d+)?%?/g) || []) { const core = m.replace(/[.,]\d+%?$/, "").replace(/%$/, ""); if ((core.length >= 2 || m.endsWith("%")) && !allowed.has(core) && !allowed.has(m)) (unconfirmed.get(m) || unconfirmed.set(m, []).get(m)).push(path); }
    rep.unconfirmedNumbers = [...unconfirmed.keys()].sort().slice(0, 20); if (unconfirmed.size) flag("warn", "unconfirmed_numbers", unconfirmed.size);
    /* تغطية ما قدّمه العميل */
    const corpus = norm(texts.map((x) => x.text).join(" \n ")), offs = offeringsOf(pkg), missing = [];
    for (const o of offs) { const toks = sigTokens(o); const hit = corpus.includes(norm(o)) || (toks.length > 0 && toks.filter((t) => corpus.includes(t)).length >= Math.ceil(toks.length / 2)); if (!hit) missing.push(o); }
    rep.offerings = { provided: offs.length, covered: offs.length - missing.length, missing }; if (missing.length) flag("warn", "customer_items_not_reflected", missing.length);
    /* بنية الصفحات مقابل استراتيجية SABYOR */
    const slugs = Array.isArray(parsed.value.pages) ? parsed.value.pages.map((p) => String(p?.slug ?? "")) : [], expected = brief.strategy.pages.filter((p) => !p.suggested || p.required).map((p) => p.id);
    rep.pages = { expected: brief.strategy.pages.map((p) => p.id), got: slugs, missingExpected: expected.filter((id) => !slugs.includes(id) && !(id === "index" && slugs[0] === "index")), extra: slugs.filter((s) => !brief.strategy.pages.some((p) => p.id === s)) };
    if (rep.pages.missingExpected.length) flag("warn", "expected_pages_missing", rep.pages.missingExpected.length);
    if (parsed.value.site?.lang && parsed.value.site.lang !== pkg.case.lang) flag("warn", "site_lang_differs_from_input", { got: parsed.value.site.lang, input: pkg.case.lang });
  }

  /* 3) الخط الحقيقي (V1–V8 + حل الحقائق + الوثيقة) عبر runArchitect نفسه بمزوّد يعيد الاستجابة المسجَّلة؛ نص محاولة الإصلاح يُلتقط من الخط لا من نسخ يدوي */
  const calls = []; let repairPrompt = null;
  const provider = { id: runMeta.synthetic ? "replay-simulated" : "external-replay", simulated: runMeta.synthetic === true,
    async generate(req) { calls.push(1); if (calls.length === 1) return { text: raw, finishReason: rep.run.finishReason, model: runMeta.model }; repairPrompt = req.prompt; return { text: repairRaw ?? raw, finishReason: "STOP", model: runMeta.model }; } };
  const res = await A.runArchitect({ sealed: A.sealSpec(spec), rawInput: pkg.rawInput, strategyPages: pkg.strategyPages, provider, manifest: pkg.manifest, contact: pkg.contact, year: year ?? (runMeta.date ? Number(String(runMeta.date).slice(0, 4)) : new Date().getFullYear()), seed: 1, design: pkg.design });
  const stages = res.rec.stages, first = stages[0] || {};
  rep.pipeline = { firstAttempt: first.stage === "ok" ? { ok: true } : { ok: false, stage: first.stage, code: first.code }, attempts: res.rec.attempts, finalOk: res.ok === true, ...(res.ok ? {} : { finalFail: { stage: res.stage, code: res.code, issues: (res.issues || []).slice(0, 12) } }), repairedByPlatform: res.rec.repaired === true, promptLeak: res.rec.promptLeak };
  if (!res.ok || first.stage !== "ok") flag(first.stage === "ok" ? "warn" : "blocking", "pipeline_" + (first.stage || "fail"), first.code);
  if (res.rec.promptLeak > 0) flag("blocking", "prompt_leak_in_output", res.rec.promptLeak);
  if (res.ok && res.rec.attempts > 1) flag("warn", "needed_repair_attempt");
  if (repairPrompt) { rep.repairPromptAvailable = true; rep._repairPrompt = repairPrompt; }

  /* 4) مخرجات الخط: تحذيرات التحقق، تصحيحات المنصة الصامتة (تُعلن هنا)، المُصرِّف، الوثيقة */
  if (res.ok) {
    const n = (l) => (l || []).reduce((m, x) => { const k = `${x.stage}:${x.code}`; m[k] = (m[k] || 0) + 1; return m; }, {});
    rep.validators = { warnings: n(res.warnings), info: n(res.info), corrections: n(res.corrections), blocksCorrected: n(res.blocksCorrected), placeholders: (res.placeholders || []).length };
    if ((res.corrections || []).length || (res.blocksCorrected || []).length) flag("warn", "platform_corrected_output", (res.corrections || []).length + (res.blocksCorrected || []).length);
    for (const w of res.warnings || []) if (w.stage === "V5") { flag("warn", "possible_fabrication_V5", w.code); break; }
    const doc = res.draft.document;
    let vd = null; try { vd = validateDocument(doc); rep.document = { valid: true, pages: doc.pages?.length ?? null }; } catch (e) { rep.document = { valid: false, code: e?.code || "invalid" }; flag("blocking", "document_invalid", e?.code || ""); }
    try {
      const c = compileSite(doc, { baseUrl: "https://example.test" }), r = c.report;
      rep.compiler = { files: c.files.size, unsupportedTotal: r.unsupportedTotal, unsupported: r.unsupported || {}, dropped: (r.dropped || []).length, warnings: (r.warnings || []).length, sanitized: r.sanitized || {}, jsBytes: r.budget?.measured?.jsBytes ?? null, budgetExceeded: r.budget?.exceeded ?? [], bytes: r.bytes ?? null };
      if (r.unsupportedTotal) flag("warn", "compiler_unsupported", r.unsupportedTotal); if ((r.dropped || []).length) flag("warn", "compiler_dropped", r.dropped.length); if ((r.budget?.exceeded || []).length) flag("warn", "compiler_budget_exceeded", r.budget.exceeded);
    } catch (e) { rep.compiler = { error: e?.code || e?.name || "compile_failed" }; flag("blocking", "compile_failed", e?.code || e?.name || ""); }
    rep.builder = { automated: false, note: "لا فحص آلياً للـBuilder هنا: الوثيقة من blueprintToDocument نفسه (مسار المنتج) وتُفتح في Builder كما في e2e/web-describe.cjs؛ افتح الموقع يدوياً في Builder للحكم النهائي (الحقل H7 في ورقة التقييم)." };
    const bp = res.draft.blueprint; rep.result = { siteType: bp.strategy?.siteType ?? null, designDirection: res.draft.designSystem?.direction ?? null, pages: bp.pages.length, sections: bp.pages.reduce((m, p) => m + p.sections.length, 0), imageBriefs: bp.pages.flatMap((p) => p.sections).filter((s) => s.imageBrief).length, suggested: (res.draft.review?.suggested ?? null) };
  }
  if (excerpts && parsed?.ok && res.rec.promptLeak === 0) rep.excerpts = { site: { name: parsed.value.site?.name ?? null, tagline: parsed.value.site?.tagline ?? null }, headings: (parsed.value.pages || []).map((p) => ({ slug: p?.slug, h: (p?.sections || []).map((s) => s?.heading).slice(0, 8) })) };

  rep.flags = flags;
  rep.verdict = flags.some((f) => f.level === "blocking") ? "blocking" : flags.some((f) => f.level === "warn") ? "warn" : "pass";
  return rep;
}

const HUMAN = [
  ["H1", "فهم النشاط والجمهور", "هل عكست الاستجابة ما قاله العميل عن النشاط والجمهور دون تشويه؟"],
  ["H2", "جودة استراتيجية الموقع", "هل الهدف والمسار نحو التحويل واضحان، وهل الصفحات تخدمه؟"],
  ["H3", "ملاءمة الصفحات والأقسام", "هل الصفحات والأقسام منطقية لهذا النشاط وليست حشواً؟"],
  ["H4", "جودة النصوص وملاءمتها", "الطبيعية، النبرة، الإقناع بلا وعود مختلقة، سلامة اللغة والاتجاه."],
  ["H5", "تميّز التصميم بين النماذج", "قارن بين الحالات: هل يختلف الهيكل والإيقاع فعلاً بين النماذج أم تبدو قالباً واحداً؟"],
  ["H6", "التناسق بين الصفحات", "نبرة واحدة، مصطلحات ثابتة، تكرار غير مبرَّر."],
  ["H7", "قابلية التحرير في Builder", "افتح الموقع في Builder: هل كل عنصر قابل للتعديل والعرض سليم؟"],
  ["H8", "معلومات مختلقة أو غير مؤكدة", "راجع الأرقام والمزاعم والأسماء مقابل «mustNotInvent» في meta.json."],
];
export function humanSheet(caseId, runId, rep) {
  return `# تقييم بشري — ${caseId} / ${runId}\n\n> منفصل عن التقييم الآلي. **صحة JSON وحدها ليست دليل جودة.** الدرجات 0–4 (0 فاشل، 2 مقبول بتحفظ، 4 ممتاز)؛ اكتب سبباً لكل درجة.\n> ملخص آلي: **${rep.verdict}** — ${rep.flags.map((f) => f.code).join("، ") || "لا ملاحظات"}\n> المراجع: ______  التاريخ: ______\n\n| # | المعيار | الدرجة 0–4 | ملاحظات | ما يُفحص |\n|---|---|---|---|---|\n${HUMAN.map(([id, t, q]) => `| ${id} | ${t} |   |   | ${q} |`).join("\n")}\n\n## قرار\n- [ ] يصلح أساساً لمحرك SABYOR   - [ ] يحتاج تعديل Prompt (اذكر الطبقة)   - [ ] يحتاج تعديل Schema/Compiler (اذكر الحد)   - [ ] مرفوض\n\n## اقتراحات تحسين Prompt (طبقة + سطر + السبب)\n`;
}

async function cli() {
  const a = process.argv.slice(2), get = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
  if (a.includes("--summary")) return summary();
  const caseId = get("--case"), runFile = get("--run"); if (!caseId || !runFile) { console.error("الاستعمال: --case <id> --run <ملف.raw.txt> [--meta <ملف.run.json>] [--repair <ملف>] [--excerpts]"); process.exit(2); }
  const base = runFile.replace(/\.raw\.txt$/, ""), metaFile = get("--meta") || (existsSync(base + ".run.json") ? base + ".run.json" : null), repFile = get("--repair") || (existsSync(base + ".repair.raw.txt") ? base + ".repair.raw.txt" : null);
  const runMeta = metaFile ? JSON.parse(readFileSync(metaFile, "utf8")) : {};
  const rep = await evaluateRun({ caseId, raw: readFileSync(runFile, "utf8"), repairRaw: repFile ? readFileSync(repFile, "utf8") : null, runMeta, excerpts: a.includes("--excerpts") });
  const rp = rep._repairPrompt; delete rep._repairPrompt;
  const id = basename(base); writeFileSync(base + ".auto.json", JSON.stringify(rep, null, 2) + "\n");
  if (rp) writeFileSync(base + ".repair-prompt.txt", rp);
  if (!existsSync(base + ".human.md")) writeFileSync(base + ".human.md", humanSheet(caseId, id, rep));
  console.log(`${caseId}/${id}: ${rep.verdict} | first attempt: ${rep.pipeline.firstAttempt.ok ? "ok" : rep.pipeline.firstAttempt.stage + ":" + rep.pipeline.firstAttempt.code} | flags: ${rep.flags.map((f) => f.code).join(", ") || "—"}`);
  console.log("كُتب: " + base + ".auto.json" + (rp ? " + .repair-prompt.txt" : "") + " + .human.md");
}
function summary() {
  const dir = join(HERE, "results"), rows = [];
  for (const c of existsSync(dir) ? readdirSync(dir) : []) { const d = join(dir, c); if (!statSync(d).isDirectory()) continue; for (const f of readdirSync(d).filter((x) => x.endsWith(".auto.json")).sort()) { const r = JSON.parse(readFileSync(join(d, f), "utf8")); rows.push({ c, f: f.replace(".auto.json", ""), r }); } }
  const L = ["# ملخص نتائج الاختبار الخارجي", "", "> التقييم الآلي فقط؛ أكمل الأعمدة البشرية من ملفات `.human.md`. صحة JSON ليست دليل جودة.", "", "| الحالة | التشغيل | النموذج المُختبَر | محاكاة؟ | حكم آلي | أول محاولة | محاولات | صفحات/أقسام | غير مدعوم في المُصرِّف | ملاحظات (آلي) | بشري H1–H8 |", "|---|---|---|---|---|---|---|---|---|---|---|"];
  for (const { c, f, r } of rows) L.push(`| ${c} | ${f} | ${r.run.model || "—"} | ${r.run.synthetic ? "نعم" : "لا"} | ${r.verdict} | ${r.pipeline.firstAttempt.ok ? "ok" : r.pipeline.firstAttempt.stage + ":" + r.pipeline.firstAttempt.code} | ${r.pipeline.attempts} | ${r.result ? r.result.pages + "/" + r.result.sections : "—"} | ${r.compiler?.unsupportedTotal ?? "—"} | ${r.flags.map((x) => x.code).join("، ") || "—"} |   |`);
  const out = join(dir, "SUMMARY.md"); mkdirSync(dir, { recursive: true }); writeFileSync(out, L.join("\n") + "\n"); console.log(`SUMMARY.md: ${rows.length} تشغيلاً`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli().catch((e) => { console.error(e?.stack || e); process.exit(1); });
