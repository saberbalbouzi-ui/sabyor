/* يولّد مواقع عيّنة لكل اتجاه تصميم (8C/8G) في مجلد خارجي لمقارنتها بصرياً: node e2e/design-samples.mjs <outDir> [lang] [modelId]
   لا شبكة ولا مفتاح: مخطط ثابت بقيم عيّنة (ليس ناتج نموذج) ⇒ يُستعمل لفحص التصميم لا لقياس جودة Gemini. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { blueprintToDocument } from "../src/siteengine/blueprint.mjs";
import { compileSite } from "../src/siteengine/compile.mjs";
import { resolveDesign, DIRECTION_IDS } from "../src/siteengine/architect/design.mjs";

const out = process.argv[2], lang = process.argv[3] || "ar";
if (!out) { console.error("usage: design-samples.mjs <outDir> [lang]"); process.exit(2); }
const T = { ar: { name: "دار النور", h: "مكان يشبه بيتك", s: "نقدّم لك تجربة هادئة ونظيفة بتفاصيل تهتم بها.", go: "احجز الآن", c: "ما نقدّمه", st: "كيف نعمل", g: "من مكاننا", q: "آراء العملاء", f: "ابدأ اليوم", i: (n) => ["الخدمة الأولى", "الخدمة الثانية", "الخدمة الثالثة", "الخدمة الرابعة"][n], d: "وصف قصير يوضّح ما ستحصل عليه بلا تعقيد." }, en: { name: "Dar Nour", h: "A place that feels like home", s: "A calm, clean experience with details you care about.", go: "Book now", c: "What we offer", st: "How we work", g: "Our place", q: "What clients say", f: "Start today", i: (n) => ["First service", "Second service", "Third service", "Fourth service"][n], d: "A short description of what you get, without the noise." } }[lang] || null;
const items = (n, meta) => Array.from({ length: n }, (_, k) => ({ title: T.i(k % 4), text: T.d, icon: "", meta: meta ? meta + " " + (k + 1) : "" }));
const sections = [
  { kind: "hero", heading: T.h, text: T.s, items: [], cta: { label: T.go, href: "#c" }, image: { prompt: "P", alt: T.name } },
  { kind: "cards", heading: T.c, text: T.s, items: items(4, ""), cta: null, image: null },
  { kind: "steps", heading: T.st, text: "", items: items(3), cta: null, image: null },
  { kind: "gallery", heading: T.g, text: "", items: [], cta: null, image: { prompt: "P", alt: T.name } },
  { kind: "testimonials", heading: T.q, text: "", items: items(3, "—"), cta: null, image: null },
  { kind: "cta", heading: T.f, text: T.s, items: [], cta: { label: T.go, href: "#c" }, image: null },
];
export const IMG = "assets/img/pages/m0123456789abcdef.png";
for (const dir of ["base", ...DIRECTION_IDS]) {
  const design = dir === "base" ? null : resolveDesign({ direction: dir });
  const doc = blueprintToDocument({ site: { name: T.name, tagline: "", lang, contact: { phone: "+213555123456" } }, theme: { primary: "#157a55", accent: "#c8963e", dark: "#173f35" }, pages: [{ slug: "index", title: T.name, desc: T.s, sections }] }, { images: { P: IMG }, design, rng: () => 0.5 });
  const r = compileSite(doc, { baseUrl: "https://x.sabyor.com" });
  for (const [f, b] of r.files) { const p = join(out, dir, f); mkdirSync(join(p, ".."), { recursive: true }); writeFileSync(p, b); }
  console.log(dir, "unsupported:", r.report.unsupportedTotal, "budget:", JSON.stringify(r.report.budget.measured));
}
