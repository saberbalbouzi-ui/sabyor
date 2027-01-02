/* حزمة اختبار Gemini الخارجية — وحدة مشتركة. تبني المواصفة من Prompt Engine الفعلي نفسه (questionnaire ← composeBrief ← confirmGeneration ← buildSpec)
   بالمسار ذاته الذي تستعمله الخدمة في الإنتاج؛ لا نسخ يدوي ولا نص مكتوب هنا. استعمال داخلي فقط: ناتجها يحمل البرومبت السرّي. */
import { readFileSync, readdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as A from "../../../src/siteengine/architect/index.mjs";

export const HERE = dirname(fileURLToPath(import.meta.url));
export { A };
export const FORMAT = 1;
export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export function loadCases() {
  return readdirSync(join(HERE, "test-cases")).filter((f) => /^\d\d-[a-z0-9-]+\.json$/.test(f)).sort()
    .map((f) => ({ file: f, ...JSON.parse(readFileSync(join(HERE, "test-cases", f), "utf8")) }));
}
export const loadCase = (id) => { const c = loadCases().find((x) => x.id === id); if (!c) throw new Error("حالة غير معروفة: " + id); return c; };

/** حالة الاستبيان من إجابات الحالة عبر applyAnswer الحقيقي (أي إجابة مرفوضة ترمي خطأ: الحالة يجب أن تكون صالحة كما يدخلها العميل). */
export function stateFromCase(c) {
  let s = A.newState(c.lang);
  for (const [id, v] of Object.entries(c.answers)) {
    const r = A.applyAnswer(s, id, v); s = r.state;
    if (r.issues?.length) throw new Error(`حالة ${c.id}: إجابة «${id}» ${JSON.stringify(r.issues)}`);
  }
  if (c.wantedPages?.length) s = A.setWantedPages(s, c.wantedPages);
  return A.canonState(s);
}

const contactOf = (f) => ({ phone: f?.phone, whatsapp: f?.whatsapp, email: f?.email });
/** المسار نفسه الذي تسلكه A.createArchitectService().generate قبل استدعاء المزوّد. */
export function buildCase(c, { manifest = A.DEFAULT_MANIFEST } = {}) {
  const state = stateFromCase(c), brief = A.composeBrief(state, { manifest });
  const { spec } = A.confirmGeneration(state, { briefHash: brief.briefHash, confirm: true }, { manifest });
  const rawInput = A.stateToInput(state);
  return { case: c, state, brief, spec, rawInput, manifest, strategyPages: brief.strategy.pages.map((p) => p.id), contact: contactOf(rawInput.facts), design: brief.design };
}
export const sha = (t) => A.sha256(typeof t === "string" ? t : A.stable(t));

export const GENERATION_SETTINGS = Object.freeze({
  note: "لا يوجد بعد مزوّد Gemini حقيقي لـArchitect (المرحلة الأخيرة). القيم أدناه إمّا موروثة من مزوّد الذكاء الحالي في المحرك القديم (llm.mjs) أو مقترحة للتجربة الخارجية؛ لا شيء منها قرار منتج.",
  inherited: { source: "platform/core/src/siteengine/llm.mjs aiProxyProvider", responseMimeType: "application/json", temperature: 0.7, maxOutputTokens: 8192 },
  proposedForExternalTest: { responseMimeType: "application/json", responseSchema: "schema.json (مجموعة كلمات JSON Schema محدودة؛ قد يحتاج تكييفاً لصيغة Gemini — لم يُتحقَّق منه مع Gemini حقيقي)", temperature: "جرّب 0.4 و0.7 و1.0 وسجّل القيمة", topP: "الافتراضي", maxOutputTokens: "8192 أولاً؛ الاقتطاع MAX_TOKENS يُرفض في المنصة (D11) فسجّله إن حدث", systemInstruction: "محتوى system.txt كاملاً", userMessage: "محتوى prompt.txt كاملاً" },
  retryPolicy: "المنصة تسمح بمحاولة إصلاح واحدة فقط بعد فشل التحقق (MAX_REPAIRS=1): تُعاد نفس الرسالة + <validation_errors>. تُنتج أداة المقارنة نص محاولة الإصلاح الفعلي عند الفشل.",
});

export function engineInfo(pkg) {
  const { spec, brief, manifest } = pkg;
  return { pipelineVersion: A.PIPELINE_VERSION, promptVersion: A.PROMPT_VERSION, layerVersions: { ...A.LAYER_VERSIONS }, briefVersion: A.BRIEF_VERSION, manifest: { version: manifest.version, hash: manifest.hash },
    profile: spec.meta.profile, designVersion: A.DESIGN_VERSION, maxRepairs: A.MAX_REPAIRS };
}
export function caseMeta(pkg) {
  const { case: c, spec, brief } = pkg;
  return {
    tool: "sabyor-gemini-external-test", format: FORMAT, case: c.id, label: c.label, websiteModel: c.model, language: c.lang, fictionalData: c.fictional === true,
    engine: engineInfo(pkg),
    strategy: { pages: brief.strategy.pages.map((p) => ({ id: p.id, sections: p.sections, suggested: p.suggested })), siteType: brief.strategy.siteType, goals: brief.strategy.goals },
    design: { direction: brief.design.direction, ...(brief.design.palette ? { palette: brief.design.palette } : {}) },
    hashes: { system: sha(spec.system), prompt: sha(spec.prompt), schema: sha(spec.schema), specHash: spec.meta.specHash, fingerprint: spec.meta.fingerprint, inputHash: spec.meta.inputHash, briefHash: brief.briefHash },
    sizes: { systemChars: spec.system.length, promptChars: spec.prompt.length, schemaBytes: JSON.stringify(spec.schema).length },
    generationSettings: GENERATION_SETTINGS,
    expectations: c.expectations || {},
  };
}
export function gitSource() {
  const run = (a) => { try { return execSync("git " + a, { cwd: HERE, stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return "unknown"; } };
  return { commit: run("rev-parse HEAD"), dirty: run("status --porcelain -- ../../../src").length > 0 };
}
