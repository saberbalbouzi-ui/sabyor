/* عينات «من الوصف» الكاملة: لكل نموذج موقع × لغة ⇒ رحلة الخدمة الحقيقية (أسئلة ← ملخص ← توليد) بمزوّد محاكى موسوم ← صور محاكاة ← تصريف إلى مجلد خارجي.
   الاستعمال: node e2e/fd-samples.mjs <outDir> [langs=ar,en]. النصوص من قوالب المحاكي والصور تدرّجات؛ هذا يقيس البنية والتصميم والتجاوب لا جودة Gemini. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import * as A from "../src/siteengine/architect/index.mjs";
import { compileSite } from "../src/siteengine/compile.mjs";

const out = process.argv[2], langs = (process.argv[3] || "ar,en").split(",");
if (!out) { console.error("usage: fd-samples.mjs <outDir> [ar,en]"); process.exit(2); }
const ENV = { SABYOR_ALLOW_SIMULATION: "1" };
const svc = A.createArchitectService({ provider: A.createSimulatedProvider({ testMode: true, env: ENV, script: A.fixtureScript() }) });
const NAME = { ar: "دار النور", fr: "Maison Nour", en: "Nour House" };
const SUM = { ar: "نشاط صغير نقدّم فيه خدماتنا لزبائن المنطقة بعناية ووضوح، ونهتم بالتفاصيل منذ سنوات في مدينتنا.", fr: "Petite activité où nous servons les clients de la région avec soin et clarté, attentifs aux détails depuis des années dans notre ville.", en: "A small business serving customers in the region with care and clarity, attentive to detail for years in our city." };
const summary = [];
for (const id of [...A.PROFILE_IDS, "generic"]) for (const lang of langs) {
  let st = svc.step({ action: "start", lang }).state;
  if (id !== "generic") st = svc.step({ state: st, action: "answer", id: "field", value: [id] }).state;
  for (const [k, v] of [["name", NAME[lang]], ["summary", SUM[lang]]]) st = svc.step({ state: st, action: "answer", id: k, value: v }).state;
  const goal = svc.step({ state: st, action: "next" }).questions.find((q) => q.id === "goal"); if (goal) st = svc.step({ state: st, action: "answer", id: "goal", value: goal.options[0].id }).state;
  const { brief } = svc.brief({ state: st });
  const r = await svc.generate({ state: st, briefHash: brief.briefHash, confirm: true, year: 2027 });
  /* الخط الحقيقي لا يُنتج أوصاف صور في المحاكاة؛ نضيف أوصافاً لقسمي hero/gallery كما يفعل النموذج الحقيقي وفق المخطط، لنرى تخطيطات الصور (صور المحاكاة تدرّجات). */
  const withBriefs = JSON.parse(JSON.stringify(r.draft.blueprint)); for (const pg of withBriefs.pages) for (const sec of pg.sections) if ((sec.kind === "hero" || sec.kind === "gallery") && !sec.imageBrief) sec.imageBrief = { purpose: sec.kind === "hero" ? "hero" : "gallery", subject: "A welcoming place", look: "photo", aspect: sec.kind === "hero" ? "16:9" : "4:3", alt: NAME[lang], avoid: [] };
  const bp = A.composeBlueprintV3(withBriefs, { design: r.draft.designSystem }), style = A.deriveImageStyle({ design: r.draft.designSystem }), store = A.createMemoryImageStore();
  const set = await A.generateImages(A.planImageSet(bp, { style }), A.createSimulatedImageProvider({ testMode: true, env: ENV, size: [640, 360] }), store);
  const doc = A.documentFromImageSet(bp, set, { design: r.draft.designSystem, rng: () => 0.5 }), c = compileSite(doc, { baseUrl: "https://example.test" });
  const dir = join(out, `${id}__${lang}`);
  for (const [f, bytes] of c.files) { const p = join(dir, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, bytes); }
  for (const [ref, bytes] of store.files) { const p = join(dir, ref); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, bytes); }
  summary.push({ model: id, lang, ok: true, direction: brief.design.direction, pages: doc.pages.length, sections: brief.pages.map((p) => p.sections.length), unsupported: c.report.unsupportedTotal, bytes: c.report.bytes, images: A.summarizeImageSet(set).ready, simulated: r.provider.simulated });
}
writeFileSync(join(out, "_summary.json"), JSON.stringify(summary, null, 1)); console.log(summary.map((s) => `${s.model}/${s.lang}:${s.direction}:${s.pages}p`).join(" "));
