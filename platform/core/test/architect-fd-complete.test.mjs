/* From Description — اكتمال التجربة: اتجاه التصميم المتوقع في المراجعة يُختار بالنظام من اتجاهات المجال (D17′) ويُطابَق في الناتج،
   ولكل نموذج موقع عينة كاملة عبر الخدمة الحقيقية بمزوّد محاكى موسوم. لا Gemini ولا مفتاح؛ لا يثبت جودة نموذج حقيقي. */
import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../src/siteengine/architect/index.mjs";
import { PROFILE_IDS, PROFILES } from "../src/siteengine/architect/profiles/index.mjs";
import { pickDesign, resolveDesign, checkDesign, DIRECTION_IDS } from "../src/siteengine/architect/design.mjs";
import { compileSite } from "../src/siteengine/compile.mjs";
import { PRESETS } from "../src/siteengine/architect/manifest.mjs";

const svc = A.createArchitectService({ provider: A.createSimulatedProvider({ testMode: true, env: { SABYOR_ALLOW_SIMULATION: "1" }, script: A.fixtureScript() }) });
const SUMMARY = { ar: "نشاط صغير يقدّم خدماته لزبائن المنطقة بعناية ووضوح منذ سنوات في مدينتنا.", fr: "Petite activité qui sert avec soin et clarté les clients de la région depuis plusieurs années dans notre ville.", en: "A small business serving customers in the region with care and clarity for several years in our city." };
function journey(field, lang, extra = {}) {
  let st = svc.step({ action: "start", lang }).state;
  st = svc.step({ state: st, action: "answer", id: "field", value: [field] }).state;
  for (const [id, value] of [["name", "Atlas " + field], ["summary", SUMMARY[lang]]]) st = svc.step({ state: st, action: "answer", id, value }).state;
  const goal = svc.step({ state: st, action: "next" }).questions.find((q) => q.id === "goal"); if (goal) st = svc.step({ state: st, action: "answer", id: "goal", value: goal.options[0].id }).state;
  for (const [id, value] of Object.entries(extra)) st = svc.step({ state: st, action: "answer", id, value }).state;
  return st;
}

test("FDC.1 pickDesign: لكل مجال × طابع ⇒ اتجاه من قائمة المجال ولوحة تجتاز التباين (لا فشل V8 ممكن)", () => {
  for (const id of PROFILE_IDS) for (const preset of ["", ...Object.keys(PRESETS)]) {
    const d = pickDesign({ allowed: PROFILES[id].design.directions, preset, presets: PRESETS }), r = resolveDesign(d);
    assert.ok(PROFILES[id].design.directions.includes(r.direction), `${id}/${preset}`);
    assert.deepEqual(checkDesign(r), [], `${id}/${preset}`);
    assert.ok(DIRECTION_IDS.includes(r.direction));
  }
  assert.equal(pickDesign({ allowed: [], preset: "", presets: PRESETS }).direction, "modern");
  assert.deepEqual(pickDesign({ allowed: ["classic"], preset: "nope", presets: PRESETS }), { direction: "classic" });
});

test("FDC.2 ملخص المراجعة يعرض الاتجاه ولوحته وأقسام كل صفحة بلغة العميل، بقائمة بيضاء وبلا تسريب", () => {
  for (const lang of ["ar", "fr", "en"]) {
    const { brief } = svc.brief({ state: journey("restaurants", lang) }), d = brief.design;
    assert.ok(d && d.label && d.blurb, lang); assert.ok(PROFILES.restaurants.design.directions.includes(d.direction));
    assert.deepEqual(Object.keys(d).sort(), ["blurb", "density", "direction", "label", "palette", "shape"]);
    assert.deepEqual(Object.keys(d.palette).sort(), ["accent", "bg", "dark", "primary", "text"]);
    for (const c of Object.values(d.palette)) assert.match(c, /^#[0-9a-f]{6}$/i);
    const home = brief.pages.find((p) => p.id === "index"); assert.ok(home.sections.length >= 2); for (const s of home.sections) assert.ok(s.label && s.label !== s.id || /^[a-z]+$/.test(s.label), s.id);
    assert.ok(!/<customer_data>|response_schema|system_prompt/.test(JSON.stringify(brief)));
  }
});

test("FDC.3 الاتجاه جزء من بصمة المراجعة: تغيّر الطابع يغيّر البصمة، وتأكيد بلا مطابقة يُرفض", async () => {
  const a = svc.brief({ state: journey("restaurants", "ar") }).brief, b = svc.brief({ state: journey("restaurants", "ar", { preset: "bold" }) }).brief;
  assert.notEqual(a.briefHash, b.briefHash);
  await assert.rejects(() => svc.generate({ state: journey("restaurants", "ar"), briefHash: b.briefHash, confirm: true, year: 2027 }), (e) => e.code === "brief_mismatch");
});

test("FDC.4 عينة كاملة لكل نموذج موقع (ع/ف/إ): توليد ⇒ اتجاه الناتج = المعروض ⇒ تصريف بلا إسقاط صامت ولا تسريب", async () => {
  const seen = new Set();
  for (const field of [...PROFILE_IDS, "generic"]) for (const lang of ["ar", "fr", "en"]) {
    const st = field === "generic" ? (() => { let s = svc.step({ action: "start", lang }).state; for (const [id, v] of [["name", "Atlas"], ["summary", SUMMARY[lang]]]) s = svc.step({ state: s, action: "answer", id, value: v }).state; const g = svc.step({ state: s, action: "next" }).questions.find((q) => q.id === "goal"); if (g) s = svc.step({ state: s, action: "answer", id: "goal", value: g.options[0].id }).state; return s; })() : journey(field, lang);
    const { brief } = svc.brief({ state: st }), r = await svc.generate({ state: st, briefHash: brief.briefHash, confirm: true, year: 2027 });
    assert.equal(r.ok, true, `${field}/${lang}`); assert.equal(r.needsReview, true); assert.equal(r.draft.designSystem.direction, brief.design.direction, `${field}/${lang}`);
    assert.equal(r.draft.document.site.theme.direction, brief.design.direction); seen.add(field + ":" + brief.design.direction);
    const out = compileSite(r.draft.document, { baseUrl: "https://x.sabyor.com" }); assert.ok(out.files.has("index.html"), `${field}/${lang}`); assert.ok(out.report.pages >= 1 || out.report.files >= 1);
    assert.deepEqual(Object.keys(out.report.unsupported || {}).filter((k) => !k.startsWith("style:")), [], `${field}/${lang}`);
    assert.equal(out.report.budget.measured.jsBytes, 0); assert.deepEqual(out.report.budget.exceeded, [], `${field}/${lang}`);
    assert.ok(!/<customer_data>|response_schema|system_prompt/.test(JSON.stringify(r.draft)), "تسريب");
  }
  const dirs = new Set([...seen].map((x) => x.split(":")[1])); assert.ok(dirs.size >= 4, "تنوع الاتجاهات بين النماذج: " + [...dirs]);
});
