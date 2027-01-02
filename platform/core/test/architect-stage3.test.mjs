/* المرحلة 3 (معدَّلة): البرومبت داخلي وخادمي فقط. حدّ السرّية (sealed.mjs) + حواجز التسرّب + عدم وجوده في أي شيفرة تصل المتصفح + اختبار داخلي لبنية البرومبت + سجل بصمات مُلتزَم (بلا نصوص). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { inspect } from "node:util";
import { fileURLToPath } from "node:url";
import { join, dirname, relative, sep } from "node:path";
import { createHash } from "node:crypto";
import * as A from "../src/siteengine/architect/index.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = join(HERE, "../../.."), REG = join(HERE, "golden/architect/prompt-registry.json"), LANGS = ["ar", "fr", "en"];
const sha = (s) => createHash("sha256").update(typeof s === "string" ? s : JSON.stringify(s)).digest("hex");
const SUMMARY = { ar: "نشاط خيالي للاختبار فقط.", fr: "Une activité fictive pour les tests.", en: "A fictional business for tests." };
const state = (profile, lang, extra = {}) => { let s = A.newState(lang); if (profile !== "generic") s = A.applyAnswer(s, "field", [profile]).state; const g = profile === "generic" ? "contact" : A.PROFILES[profile].conversionGoals[0];
  for (const [k, v] of Object.entries({ name: "Canon " + profile, summary: SUMMARY[lang], goal: g, ...extra })) { if (!A.questionsFor(s).some((q) => q.id === k)) continue; s = A.applyAnswer(s, k, v).state; } return s; };
const sealed = (s) => { const b = A.composeBrief(s); return A.confirmGenerationSealed(s, { briefHash: b.briefHash, confirm: true }); };
const rawSpec = (s) => { const b = A.composeBrief(s); return A.confirmGeneration(s, { briefHash: b.briefHash, confirm: true }).spec; };
const ALL = ["generic", ...A.PROFILE_IDS];
const code = (f) => { try { f(); return null; } catch (e) { return e.code ?? "other"; } };

test("3.1 المقبض المغلَّف لا يحمل النص: JSON/توصيف/نسخ/تعداد/spread/inspect(showHidden) كلها بلا أي سطر سرّي", () => {
  const spec = rawSpec(state("restaurants", "ar")), h = A.sealSpec(spec);
  const views = [JSON.stringify(h), String(h), `${h}`, inspect(h, { showHidden: true, depth: 6 }), JSON.stringify({ ...h }), JSON.stringify(structuredClone({ ...h })), JSON.stringify(Object.getOwnPropertyNames(h)), JSON.stringify(Object.entries(h)), JSON.stringify([...Object.getOwnPropertySymbols(h)].map((k) => String(h[k])))];
  for (const v of views) assert.equal(A.leakCount(h, v), 0, v.slice(0, 80));
  assert.equal(JSON.stringify(h), `{"sealed":true,"specHash":"${spec.meta.specHash}"}`); assert.equal(String(h), "[sealed prompt]"); assert.deepEqual(Object.keys(h).sort(), ["meta", "sealed"]);
  assert.throws(() => { "use strict"; h.system = "x"; }); assert.ok(Object.isFrozen(h)); assert.ok(Object.isFrozen(h.meta)); assert.equal(h.system, undefined); assert.equal(h.prompt, undefined);
  assert.ok(A.isSealed(h)); assert.ok(!A.isSealed({ ...h })); assert.ok(A.leakCount(h, spec.system) > 10, "الحارس يكتشف النص الحقيقي كاملاً");
});
test("3.2 useSealed: النص يُسلَّم لدالة خادمية فقط وكما هو، ولا يقبل غير المقبض", () => {
  const spec = rawSpec(state("stores", "fr")), h = A.sealSpec(spec);
  const got = A.useSealed(h, (x) => x); assert.equal(got.system, spec.system); assert.equal(got.prompt, spec.prompt); assert.deepEqual(got.schema, spec.schema); assert.equal(got.meta.specHash, spec.meta.specHash);
  got.system = "changed"; assert.equal(A.useSealed(h, (x) => x.system), spec.system, "تعديل النسخة المُسلَّمة لا يغيّر المخزَّن");
  for (const bad of [{}, { ...h }, spec, null, "[sealed prompt]", Object.create(h)]) assert.equal(code(() => A.useSealed(bad, (x) => x)), "not_sealed");
  assert.equal(code(() => A.useSealed(h)), "bad_spec"); assert.equal(code(() => A.sealSpec({ system: "x" })), "bad_spec"); assert.equal(code(() => A.sealSpec(null)), "bad_spec");
  const h2 = A.sealSpec(rawSpec(state("stores", "fr"))); assert.notEqual(h2, h, "كل تغليف مقبض مستقل"); assert.equal(h2.meta.specHash, h.meta.specHash);
});
test("3.3 حارس التسرّب: يكتشف السطر الخام والمهرَّب في JSON ومع اختلاف الحالة/المسافات والمضمَّن في نص أطول، ولا يُنذر زوراً ولا يكرّر المسرَّب", () => {
  const spec = rawSpec(state("health-beauty", "en")), h = A.sealSpec(spec);
  const line = spec.system.split("\n").map((l) => l.trim()).find((l) => l.length > 60 && !/^[{[<=]/.test(l));
  assert.ok(line, "سطر تعليمات طويل موجود");
  for (const p of [line, { note: line }, JSON.stringify({ a: line }), `قبل ${line} بعد`, line.toUpperCase(), line.replace(/ /g, "   "), { deep: { x: [line] } }, "<p>" + line + "</p>"]) assert.ok(A.leakCount(h, p) >= 1, JSON.stringify(p).slice(0, 60));
  assert.equal(A.leakCount(h, { text: spec.system }), A.leakCount(h, spec.system), "النص المهرَّب داخل JSON يُكتشف مثل الخام");
  for (const ok of ["", null, undefined, { a: 1 }, "مرحباً بكم في موقعنا الجديد وخدماتنا المميزة", "short"]) assert.equal(A.leakCount(h, ok), 0);
  let msg = ""; try { A.assertNoLeak(h, { x: line }, "الاستجابة"); } catch (e) { msg = e.message; assert.equal(e.code, "prompt_leak"); }
  assert.ok(msg && !msg.includes(line.slice(0, 30)), "رسالة الخطأ لا تكرّر النص"); assert.equal(A.assertNoLeak(h, { fine: "ok" }), true); assert.equal(code(() => A.leakCount({}, "x")), "not_sealed");
  const dataOnly = A.leakCount(h, spec.prompt.match(/<customer_data>[\s\S]*?<\/customer_data>/)[0]); assert.equal(dataOnly, 0, "بيانات العميل نفسها ليست سرّاً ولا تُحسب تسرّباً");
});
test("3.4 كل ما يراه العميل خالٍ من أسطر البرومبت: الوصف (خاماً ومُصفّى) والأسئلة والاستخراج، لكل مجال × لغة", () => {
  for (const p of ALL) for (const l of LANGS) {
    const s = state(p, l), h = sealed(s).sealed, b = A.composeBrief(s), c = A.toClientBrief(b);
    for (const [what, v] of [["brief", b], ["clientBrief", c], ["questions", A.questionsFor(s)], ["next", A.nextQuestions(s)], ["analyze", A.analyzeDescription(SUMMARY[l], { lang: l })], ["state", s], ["profiles", A.PROFILES], ["vocab", [A.PAGES, A.BRIEF_LABELS, A.DISCLOSURE, A.FACT_LABELS]]]) assert.equal(A.leakCount(h, v), 0, `${p}/${l}/${what}`);
    assert.deepEqual(Object.keys(c).sort(), ["briefHash", "design", "dir", "disclosure", "language", "missing", "pages", "rationale", "siteType", "text", "warnings"]);
    assert.ok(!("spec" in c) && !("strategy" in c) && !("profileRefs" in c));
  }
});
test("3.5 تأكيد التوليد المغلَّف: البوابة كما هي، والنتيجة مقبض + وصف آمن فقط", () => {
  const s = state("engineering", "ar"), b = A.composeBrief(s);
  assert.equal(code(() => A.confirmGenerationSealed(s, { briefHash: b.briefHash })), "not_confirmed"); assert.equal(code(() => A.confirmGenerationSealed(s, { briefHash: "0".repeat(64), confirm: true })), "brief_mismatch");
  assert.equal(code(() => A.confirmGenerationSealed(A.newState("ar"), { briefHash: b.briefHash, confirm: true })), "incomplete_brief");
  const r = A.confirmGenerationSealed(s, { briefHash: b.briefHash, confirm: true }); assert.deepEqual(Object.keys(r).sort(), ["brief", "sealed"]); assert.ok(A.isSealed(r.sealed));
  assert.equal(r.sealed.meta.specHash, b.spec.meta.specHash, "نفس المواصفة التي بصمتها مراجعة العميل"); A.assertNoLeak(r.sealed, r); A.assertNoLeak(r.sealed, JSON.stringify(r));
});

const walk = (dir, exts) => { if (!existsSync(dir)) return []; return readdirSync(dir, { recursive: true }).map((f) => join(dir, f)).filter((f) => { try { return statSync(f).isFile() && statSync(f).size < 4e6 && exts.test(f); } catch { return false; } }); };
const TEXT = /\.(html?|m?js|cjs|css|json|map|txt|md|py|svg|ts|xml|webmanifest)$/i;
test("3.6 لا شيء يصل المتصفح يحمل أسطر البرومبت ولا يستورد وحدات التركيب: موقع Sabyor المبني + مصدر الواجهة + الموزّع + الدوال الحية", () => {
  const handles = ALL.flatMap((p) => LANGS.map((l) => sealed(state(p, l)).sealed)), roots = ["lp/saber-digital-pro", "scripts/sabyor", "platform/sabyor-router", "platform/core/edge-fn", "platform/core/bin", "platform/supabase/functions"].map((d) => join(REPO, d));
  const files = roots.flatMap((r) => walk(r, TEXT)); assert.ok(files.length > 100, "عدد الملفات الممسوحة: " + files.length);
  const idents = /customer_data|\bbuildSpec\b|confirmGeneration|\bsealSpec\b|useSealed|siteengine\/architect|architect\/(?:layers|spec|sealed)/;
  for (const f of files) {
    const t = readFileSync(f, "utf8"), rel = relative(REPO, f);
    for (const h of handles) if (A.leakCount(h, t) > 0) assert.fail(`تسرّب سطر برومبت إلى ${rel}`);
    const m = idents.exec(t); if (m && !/^scripts\/sabyor\/.*\.(py|md)$/.test(rel)) assert.fail(`${rel} يذكر ${m[0]}: وحدات التركيب خادمية فقط`);
  }
});
test("3.7 قائمة مستورِدي وحدات Architect مغلقة: لا مستورد خارج النواة واختباراتها (أي ربط خادمي لاحق يحدّث هذه القائمة عمداً)", () => {
  const ALLOWED_PREFIX = ["platform/core/src/siteengine/", "platform/core/test/", "platform/core/e2e/", "platform/core/architect/reference/gemini-external-test/"], hits = [];
  for (const root of ["platform", "scripts", "lp", ".github"]) for (const f of walk(join(REPO, root), /\.(m?js|cjs|ts|py|ya?ml|html?)$/i)) {
    const rel = relative(REPO, f).split(sep).join("/"); if (ALLOWED_PREFIX.some((p) => rel.startsWith(p)) || rel.includes("node_modules")) continue;
    if (/siteengine\/architect/.test(readFileSync(f, "utf8"))) hits.push(rel);
  }
  assert.deepEqual(hits, [], "ملفات تستورد Architect: " + hits.join(", "));
});

test("3.8 بنية البرومبت (فحص داخلي): لا بيانات عميل في system، ولا شيء من العميل خارج كتلة البيانات، والحدود والقدرات والادعاءات المحظورة حاضرة، لكل مجال × لغة", () => {
  const CAN = "ZQCANARY7F3A";
  for (const p of ALL) for (const l of LANGS) {
    const extra = { name: `Name ${CAN}`, summary: `Summary ${CAN} text`, audience: `Aud ${CAN}`, region: `Reg ${CAN}`, offerings: [`Off ${CAN}`, `Off2 ${CAN}`], notes: undefined };
    delete extra.notes; const s = state(p, l, extra), spec = rawSpec(s), body = spec.prompt.replace(/<customer_data>[\s\S]*?<\/customer_data>/, "");
    assert.ok(!spec.system.includes(CAN), `${p}/${l}: بيانات العميل في system`); for (const ln of body.split("\n")) if (ln.includes(CAN)) assert.ok(/^\{/.test(ln.trim()), `${p}/${l}: بيانات العميل في سطر تعليمات لا في JSON: ${ln.slice(0, 40)}`);
    assert.equal(spec.prompt.match(/<customer_data>/g).length, 1); assert.equal(spec.prompt.match(/<\/customer_data>/g).length, 1); assert.ok(spec.prompt.includes(CAN));
    assert.equal(spec.meta.language, l); assert.match(body, new RegExp(`"language":"${l}"`));
    for (const k of A.DEFAULT_MANIFEST.offeredKinds) assert.ok(spec.system.includes(k), `${p}/${l}: النوع ${k} غير مذكور في القدرات`);
    const prof = p === "generic" ? A.GENERIC : A.PROFILES[p];
    for (const c of prof.content.forbiddenClaims) assert.ok(spec.system.includes(c) || spec.prompt.includes(c), `${p}: ادعاء محظور غير ممرَّر: ${c}`);
    assert.ok(spec.system.length <= 6000 && spec.prompt.length <= 4000, `${p}/${l}: ${spec.system.length}/${spec.prompt.length}`); assert.ok(spec.system.length >= 2500);
    assert.deepEqual(JSON.parse(JSON.stringify(spec.schema)).required, ["site", "pages"]);
    assert.ok(!/[\u200b-\u200f\u202a-\u202e]/.test(spec.system + spec.prompt));
  }
});
test("3.8b أقصى مدخلات ممكنة: حجم الموجّه محدود ولا يتجاوز السقف حتى مع كل الحقول ممتلئة", () => {
  let s = state("restaurants", "ar", { name: "ن".repeat(200), summary: "و".repeat(900), audience: "ج".repeat(500), region: "م".repeat(500), offerings: Array.from({ length: 12 }, (_, i) => "عرض " + "ع".repeat(120) + i) });
  s = A.applyAnswer(s, "menu_items", Array.from({ length: 12 }, (_, i) => "صنف " + "س".repeat(120) + i)).state; s = A.setWantedPages(s, ["about", "menu", "gallery", "faq", "pricing", "team", "booking", "contact", "extra1", "extra2"]);
  const spec = rawSpec(s); assert.ok(spec.prompt.length <= 9000, "prompt " + spec.prompt.length); assert.ok(spec.system.length <= 6000);
});

test("3.9 سجل البصمات المُلتزَم (بلا نصوص): الإصدار المسجَّل لا يتغيّر نصه إلا برفع PROMPT_VERSION وتسجيل إصدار جديد", () => {
  const entries = {}; for (const p of ALL) for (const l of LANGS) { const sp = rawSpec(state(p, l)); entries[`${p}/${l}`] = { specHash: sp.meta.specHash, fingerprint: sp.meta.fingerprint, system: sha(sp.system), prompt: sha(sp.prompt), schema: sha(sp.schema) }; }
  const reg = existsSync(REG) ? JSON.parse(readFileSync(REG, "utf8")) : { registryVersion: 1, note: "بصمات SHA-256 فقط، بلا نص برومبت. الإصدار المسجَّل لا يُعدَّل: أي تغيير في النص يستلزم رفع PROMPT_VERSION وإضافة مدخل جديد.", versions: {} };
  if (process.env.UPDATE_REGISTRY === "1" && !reg.versions[A.PROMPT_VERSION]) { reg.versions[A.PROMPT_VERSION] = { layerVersions: A.LAYER_VERSIONS, manifest: A.DEFAULT_MANIFEST.hash, entries }; writeFileSync(REG, JSON.stringify(reg, null, 2) + "\n"); }
  const cur = JSON.parse(readFileSync(REG, "utf8")).versions[A.PROMPT_VERSION];
  assert.ok(cur, `الإصدار ${A.PROMPT_VERSION} غير مسجَّل: شغّل الاختبار بـUPDATE_REGISTRY=1 بعد المراجعة`);
  assert.deepEqual(cur.entries, entries, "تغيّر نص البرومبت/المخطط دون رفع PROMPT_VERSION: ارفعه وسجّل إصداراً جديداً (لا تعدّل المسجَّل)");
  assert.deepEqual(cur.layerVersions, A.LAYER_VERSIONS); assert.equal(cur.manifest, A.DEFAULT_MANIFEST.hash);
  const txt = readFileSync(REG, "utf8"); assert.doesNotMatch(txt, /customer_data|<\/?[a-z_]+>|You are|Return the JSON/i, "السجل بصمات فقط"); assert.ok(txt.length < 80000, "السجل بصمات فقط (يكبر مع كل إصدار مسجَّل)"); assert.ok(Object.keys(cur.entries).length === ALL.length * LANGS.length);
  for (const e of Object.values(cur.entries)) for (const v of Object.values(e)) assert.match(v, /^[0-9a-f]{64}$/);
});
test("3.10 حتمية التركيب: نفس الحالة ⇒ نفس البصمات، وترتيب مفاتيح الحالة لا يؤثر، والتركيب لا يلمس الشبكة", () => {
  const real = globalThis.fetch; let calls = 0; globalThis.fetch = () => { calls++; throw new Error("network"); };
  try { for (const p of ALL) { const a = rawSpec(state(p, "fr")), b = rawSpec(state(p, "fr")); assert.deepEqual(a, b); assert.equal(a.meta.specHash, b.meta.specHash); }
    const s = state("stores", "en"), rev = { ...s, answers: Object.fromEntries(Object.entries(s.answers).reverse()) }; assert.equal(A.composeBrief(s).briefHash, A.composeBrief(rev).briefHash); }
  finally { globalThis.fetch = real; } assert.equal(calls, 0);
});
