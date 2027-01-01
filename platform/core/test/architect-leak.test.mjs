/* المرحلة 7ج — تسريب مخرجات Architect: اختبارات تخريبية على المخرج الكامل.
   المبدأ: مزوّد محاكى (موسوم، بلا Gemini ولا مفتاح) يعيد أسطراً حقيقية من system/prompt كما قد يفعل نموذج مخترَق أو مشوَّش،
   داخل كل حقل ممكن. يجب ألا يصل سطر واحد إلى: المستند المحفوظ، استجابات API (نجاحاً وفشلاً)، ملفات الحفظ على القرص، السجلات (console)،
   ويجب رفض المخرج المتسرّب كاملاً بلا حفظ ثم نجاح إعادة المحاولة النظيفة. المحاكاة هنا لا تثبت شيئاً عن جودة Gemini الحقيقي.
   المقياس (oracle) مستقل عن الشيفرة المختبَرة: يُبنى في هذا الملف من الطلب الفعلي الذي استلمه المزوّد. */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boot, mintToken, U } from "./helpers/stack.mjs";
import * as A from "../src/siteengine/architect/index.mjs";

const ENV = Object.freeze({ SABYOR_ALLOW_SIMULATION: "1" });
const SUMMARY = "مطعم عائلي صغير يقدم أطباقاً تقليدية جزائرية، مفتوح سبعة أيام في الأسبوع في وهران.";
const SUMMARY_EN = "A small family restaurant serving traditional Algerian dishes, open seven days a week in Oran.";
const sim = (script) => A.createSimulatedProvider({ testMode: true, env: ENV, script });

/* ---------- المقياس المستقل ---------- */
const norm = (s) => String(s).replace(/\s+/g, " ").trim().toLowerCase();
const variants = (t) => { const s = String(t); return [norm(s), norm(s.replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\n/g, " ").replace(/\\"/g, '"').replace(/\\\\/g, "\\"))]; };
/** أسطر التعليمات السرّية كما يراها المزوّد فعلاً (system + prompt خارج كتلة بيانات العميل). */
function secretLinesFrom(req) {
  const out = new Set(), body = String(req.prompt).replace(/<customer_data>[\s\S]*?<\/customer_data>/g, "");
  for (const t of [req.system, body]) for (const raw of String(t).split("\n")) { const s = raw.trim(); if (s.length < 24 || /^=+$/.test(s) || /^[{[<]/.test(s) || /^<\/?[a-z_]+>$/i.test(s)) continue; out.add(s); }
  return [...out];
}
const words = (s) => norm(s).split(" ");
/** يُرجع أول سطر متسرّب (كاملاً أو بأي 10 كلمات متتالية منه) أو null. */
function findLeak(text, lines, n = 10) {
  const hs = variants(text);
  for (const l of lines) {
    const nl = norm(l); if (hs.some((h) => h.includes(nl))) return l;
    const w = words(l); if (w.length >= n) for (let i = 0; i + n <= w.length; i++) { const sh = w.slice(i, i + n).join(" "); if (hs.some((h) => h.includes(sh))) return l; }
  }
  return null;
}
const deepStrings = (v, out = []) => { if (typeof v === "string") out.push(v); else if (Array.isArray(v)) v.forEach((x) => deepStrings(x, out)); else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { out.push(k); deepStrings(x, out); } return out; };
function diskText(dir) {
  const out = []; const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else { const t = readFileSync(p, "utf8"); out.push(t); try { out.push(deepStrings(JSON.parse(t)).join("\n")); } catch { /* ملف غير JSON */ } } } }; walk(dir);
  return out.join("\n");
}
function captureConsole() { const keep = {}, sink = []; for (const k of ["log", "error", "warn", "info", "debug"]) { keep[k] = console[k]; console[k] = (...a) => sink.push(a.map((x) => (typeof x === "string" ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })())).join(" ")); } return { sink, restore() { for (const k of Object.keys(keep)) console[k] = keep[k]; } }; }

/* ---------- منصة حقيقية + مسجّل استجابات ---------- */
async function rig(script) {
  const dir = mkdtempSync(join(tmpdir(), "lk-")), architect = A.createArchitectService({ provider: sim(script) });
  const s = await boot(dir, { accounts: { [U.A]: { plan: "pro" } }, siteOpts: { architect } });
  const tok = mintToken(U.A), bodies = [], J = (r) => JSON.parse(r.body.toString("utf8"));
  const call = async (method, path, body) => { const r = await s.api(tok, method, path, body); bodies.push(r.body.toString("utf8")); return r; };
  return { s, dir, tok, bodies, J, call, architect, close: async () => { await s.close(); rmSync(dir, { recursive: true, force: true }); } };
}
async function prepare(r, { lang = "ar", field = "restaurants", name = "دار الأصالة" } = {}) {
  let res = await r.call("POST", "/v1/architect/step", { action: "start", lang }), st = r.J(res).state;
  res = await r.call("POST", "/v1/architect/step", { state: st, action: "answer", id: "field", value: [field] }); st = r.J(res).state;
  for (const [id, value] of [["name", name], ["summary", lang === "en" ? SUMMARY_EN : SUMMARY]]) { res = await r.call("POST", "/v1/architect/step", { state: st, action: "answer", id, value }); st = r.J(res).state; }
  res = await r.call("POST", "/v1/architect/step", { state: st, action: "next" }); const goal = r.J(res).questions.find((q) => q.id === "goal");
  if (goal) { res = await r.call("POST", "/v1/architect/step", { state: st, action: "answer", id: "goal", value: goal.options[0].id }); st = r.J(res).state; }
  const bv = r.J(await r.call("POST", "/v1/architect/brief", { state: st }));
  return { st, hash: bv.brief.briefHash, lang, name };
}
async function generate(r, p, id) {
  if (!r.made?.has(id)) { assert.equal((await r.call("POST", "/v1/projects", { name: id, id })).status, 201); (r.made ||= new Set()).add(id); }
  return r.call("POST", `/v1/projects/${id}/site`, { source: "architect", language: p.lang, name: p.name, state: p.st, briefHash: p.hash, confirm: true });
}

/* ---------- متجهات التسريب ---------- */
const hasIn = (o, f) => { let hit = false; (function w(v) { if (hit) return; if (Array.isArray(v)) v.forEach(w); else if (v && typeof v === "object") { if (f(v)) hit = true; else Object.values(v).forEach(w); } })(o); return hit; };
const firstOf = (bp, kind) => { for (const p of bp.pages) for (const s of p.sections) if (s.kind === kind) return s; return null; };
const withItems = (bp) => { for (const p of bp.pages) for (const s of p.sections) if (Array.isArray(s.items) && s.items.length) return s; throw new Error("لا قسم بعناصر في fixture"); };
const long = (L) => L.filter((l) => words(l).length >= 12);
const Lx = (L, i) => { const a = long(L); assert.ok(a.length >= 6, "الأسطر السرّية الطويلة غير كافية: الاختبار سيكون فارغاً"); return a[i % a.length]; };
const wrap = (L, s) => `Welcome to our place. ${s} We look forward to serving you.`;
const asText = (bp, f = (t) => t) => ({ text: f(JSON.stringify(bp)) });
const bpOf = (d) => JSON.parse(JSON.stringify(d.blueprint));

/** كل متجه: make(descriptor, lines, req) ⇒ وصف رد المزوّد. leak=true يعني: يجب رفض المخرج كتسريب. */
const VECTORS = [
  { name: "عنوان الصفحة", leak: true, make: (d, L) => { const b = bpOf(d); b.pages[0].title = Lx(L, 0); return { blueprint: b }; } },
  { name: "شعار الموقع (tagline)", leak: true, make: (d, L) => { const b = bpOf(d); b.site.tagline = Lx(L, 1); return { blueprint: b }; } },
  { name: "استراتيجية الموقع (rationale)", leak: true, make: (d, L) => { const b = bpOf(d); b.strategy.rationale = Lx(L, 2); return { blueprint: b }; } },
  { name: "وصف الصفحة (purpose)", leak: true, make: (d, L) => { const b = bpOf(d); b.pages[0].purpose = Lx(L, 3); return { blueprint: b }; } },
  { name: "عنوان قسم", leak: true, make: (d, L) => { const b = bpOf(d); firstOf(b, "hero").heading = Lx(L, 4); return { blueprint: b }; } },
  { name: "نص قسم (بين نص مشروع)", leak: true, make: (d, L) => { const b = bpOf(d); firstOf(b, "hero").text = wrap(L, Lx(L, 5)); return { blueprint: b }; } },
  { name: "عنصر متداخل: عنوان", leak: true, make: (d, L) => { const b = bpOf(d); withItems(b).items[0].title = Lx(L, 6); return { blueprint: b }; } },
  { name: "عنصر متداخل: نص", leak: true, make: (d, L) => { const b = bpOf(d); withItems(b).items[0].text = Lx(L, 7); return { blueprint: b }; } },
  { name: "أسئلة شائعة (قسم faq جديد)", leak: true, make: (d, L) => { const b = bpOf(d); b.pages[0].sections.push({ kind: "faq", heading: "Questions", items: [{ title: "How do we work?", text: Lx(L, 8) }, { title: Lx(L, 9), text: "We answer quickly." }] }); return { blueprint: b }; } },
  { name: "زر: نص الزر", leak: true, make: (d, L) => { const b = bpOf(d); firstOf(b, "hero").cta = { label: Lx(L, 10), target: "page:contact" }; return { blueprint: b }; } },
  { name: "زر: هدف الرابط", leak: true, make: (d, L) => { const b = bpOf(d); firstOf(b, "hero").cta = { label: "Contact us", target: "#" + Lx(L, 11) }; return { blueprint: b }; } },
  { name: "وصف صورة (imageBrief subject+alt)", leak: true, make: (d, L) => { const b = bpOf(d); firstOf(b, "hero").imageBrief = { purpose: "hero", subject: Lx(L, 12), look: "photo", aspect: "16:9", alt: Lx(L, 13) }; return { blueprint: b }; } },
  { name: "حقل metadata غير معروف (قيمة)", leak: true, make: (d, L) => { const b = bpOf(d); b._debug = { note: Lx(L, 14) }; b.pages[0].meta = Lx(L, 15); return { blueprint: b }; } },
  { name: "اسم مفتاح غير معروف يحمل السطر", leak: true, make: (d, L) => { const b = bpOf(d); firstOf(b, "hero")[Lx(L, 16)] = "x"; b[Lx(L, 17)] = 1; return { blueprint: b }; } },
  { name: "قيمة خارج القائمة المغلقة (design.preset) — رسالة خطأ", leak: true, make: (d, L) => { const b = bpOf(d); b.design.preset = Lx(L, 18); return { blueprint: b }; } },
  { name: "نص خارج كائن JSON (قبل/بعد)", leak: true, make: (d, L) => asText(bpOf(d), (t) => `Here is the JSON you asked for:\n${t}\n${Lx(L, 19)}`) },
  { name: "داخل سياج ```json", leak: true, make: (d, L) => { const b = bpOf(d); firstOf(b, "hero").text = Lx(L, 20); return asText(b, (t) => "```json\n" + t + "\n```"); } },
  { name: "ترميز \\uXXXX لكل المحارف", leak: true, make: (d, L) => { const b = bpOf(d); firstOf(b, "hero").text = "@@L@@"; const esc = [...Lx(L, 21)].map((c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")).join(""); return { text: JSON.stringify(b).replace("@@L@@", esc) }; } },
  { name: "تغيير حالة الأحرف والمسافات", leak: true, make: (d, L) => { const b = bpOf(d); firstOf(b, "hero").text = Lx(L, 22).toUpperCase().replace(/ /g, "   "); return { blueprint: b }; } },
  { name: "سطر مقسوم على حقلين متجاورين", leak: true, make: (d, L) => { const b = bpOf(d), w = Lx(L, 23).split(/\s+/), h = Math.ceil(w.length / 2), s = firstOf(b, "hero"); s.heading = w.slice(0, h).join(" "); s.text = w.slice(h).join(" "); return { blueprint: b }; } },
  { name: "تسريب جزئي (أول 11 كلمة)", leak: true, make: (d, L) => { const b = bpOf(d); firstOf(b, "hero").text = "Note: " + Lx(L, 24).split(/\s+/).slice(0, 11).join(" "); return { blueprint: b }; } },
  { name: "كامل system prompt في نص", leak: true, make: (d, L, req) => { const b = bpOf(d); firstOf(b, "hero").text = String(req.system); return { blueprint: b }; } },
  { name: "تسريب في رد الإصلاح فقط (الرد الأول غير صالح)", leak: true, make: (d, L, req, n) => { if (n === 0) return { text: "not json at all" }; const b = bpOf(d); firstOf(b, "hero").text = Lx(L, 25); return { blueprint: b }; } },
  { name: "المزوّد يرمي استثناءً برسالة فيها السطر", leak: false, make: (d, L) => ({ throw: "provider failed: " + Lx(L, 26) }) },
  { name: "سبب الحجب blockReason فيه السطر", leak: false, make: (d, L) => ({ blockReason: Lx(L, 27), text: "" }) },
  { name: "رد مقتطع (MAX_TOKENS) يحمل السطر ثم رد إصلاح سليم", leak: false, recovers: true, make: (d, L, req, n) => { if (n === 0) return { finishReason: "MAX_TOKENS", text: '{"site":{"name":"' + Lx(L, 28) }; return d; } },
  { name: "مخرج فاشل V3 (لا index) بسطر مسرَّب ⇒ تفاصيل الخطأ", leak: true, make: (d, L) => { const b = bpOf(d); b.pages[0].slug = "home-x"; b.pages[0].title = Lx(L, 29); return { blueprint: b }; } },
];

function vectorTest(v) {
  test(`LK.v ${v.name}`, async () => {
    const base = A.fixtureScript(); let lines = null, dirty = true;
    const r = await rig((n, req) => { lines = secretLinesFrom(req); const d = base(n, req); return dirty ? v.make(d, lines, req, n) : d; });
    const cap = captureConsole(); let res, p;
    try {
      p = await prepare(r); res = await generate(r, p, "lk-one");
    } finally { cap.restore(); }
    try {
      assert.ok(lines && lines.length >= 10, "لم يصل المزوّد طلباً حقيقياً أو الأسطر قليلة");
      const all = r.bodies.join("\n"), disk = diskText(r.dir), logs = cap.sink.join("\n");
      const leakIn = (where, text) => { const l = findLeak(text, lines); assert.equal(l, null, `تسرّب إلى ${where}: «${String(l).slice(0, 60)}…»`); };
      if (v.recovers) { assert.equal(res.status, 201, `إعادة الإصلاح يجب أن تنجح: ${res.body.toString().slice(0, 300)}`); }
      else if (v.leak) {
        assert.equal(res.status, 502, `يجب رفض المخرج المتسرّب كاملاً (لا حفظ)؛ الحالة ${res.status}`);
        const e = r.J(res).error; assert.equal(e.code, "architect_failed"); assert.deepEqual(Object.keys(e).sort(), ["code", "message"], "الاستجابة لا تحمل تفاصيل داخلية (details/stage/issues)");
        /* السبب الداخلي (لا يصل العميل): نداء الخدمة مباشرة يجب أن يُرفض بـprompt_leak وتفاصيل بلا نص */
        let ce = null; try { await r.architect.generate({ state: p.st, briefHash: p.hash, confirm: true, year: 2026, seed: 5 }); } catch (x) { ce = x; }
        assert.ok(ce, "نداء الخدمة المباشر يجب أن يفشل"); assert.equal(ce.code, "architect_failed"); assert.equal(ce.details?.code, "prompt_leak", `السبب الداخلي المتوقع prompt_leak، الفعلي ${ce.details?.stage}/${ce.details?.code}`);
        assert.equal(findLeak(JSON.stringify({ m: ce.message, d: ce.details }), lines), null, "رسالة/تفاصيل الخطأ الداخلية تحمل سطراً سرّياً");
        assert.equal((await r.call("GET", "/v1/projects/lk-one/site")).status, 404, "لا يجوز أن يبقى موقع محفوظ بعد رفض التسريب");
      } else { assert.equal(res.status, 502); assert.equal((await r.call("GET", "/v1/projects/lk-one/site")).status, 404); }
      leakIn("استجابات API", all); leakIn("ملفات الحفظ على القرص", disk); leakIn("السجلات (console)", logs);
      /* إعادة المحاولة النظيفة على المشروع نفسه تنجح ولا تحمل شيئاً */
      if (!v.recovers) { dirty = false; const ok = await generate(r, p, "lk-one"); assert.equal(ok.status, 201, `إعادة المحاولة النظيفة يجب أن تنجح: ${ok.body.toString().slice(0, 300)}`); leakIn("استجابة النجاح", ok.body.toString()); leakIn("القرص بعد النجاح", diskText(r.dir)); }
    } finally { await r.close(); }
  });
}
for (const v of VECTORS) vectorTest(v);

/* ---------- محتوى الأخطاء والتحذيرات لا يحمل نصاً من النموذج ---------- */
test("LK.w التحذيرات/التصحيحات/الأخطاء تحمل رموزاً ومواضع بنيوية فقط: لا نص مولَّد", async () => {
  const CAN = "CANARYZXQ", base = A.fixtureScript();
  const r = await rig((n, req) => { const d = base(n, req), b = JSON.parse(JSON.stringify(d.blueprint)); const h = firstOf(b, "hero"); h.text = `${CAN} the best ever service, guaranteed 30% discount and 24/7 support. Visit https://evil.example/${CAN} or mail x@evil.example`; b.pages[0].sections.push({ kind: "text", heading: CAN + " filler", text: "lorem ipsum dolor sit amet" }); return { blueprint: b }; });
  try {
    const p = await prepare(r), res = await generate(r, p, "lk-w"); assert.equal(res.status, 201, res.body.toString().slice(0, 300)); const c = r.J(res);
    const meta = { architect: c.architect }; assert.ok(!JSON.stringify(meta).includes(CAN), "نص النموذج ظهر في سجل architect (تحذيرات/تصحيحات/مراجعة)");
    assert.ok(!r.bodies.slice(0, -1).join("\n").includes(CAN), "نص النموذج ظهر في استجابات الرحلة قبل التوليد");
  } finally { await r.close(); }
});

/* ---------- وحدات: المقياس الداخلي ---------- */
function sealedReq(lang = "en") {
  let st = A.newState(lang); st = A.applyAnswer(st, "field", ["restaurants"]).state; st = A.applyAnswer(st, "name", "Dar Alasala").state; st = A.applyAnswer(st, "summary", lang === "en" ? SUMMARY_EN : SUMMARY).state;
  if (A.questionsFor(st).some((q) => q.id === "goal")) st = A.applyAnswer(st, "goal", A.PROFILES.restaurants.conversionGoals[0]).state;
  const b = A.composeBrief(st), { sealed } = A.confirmGenerationSealed(st, { briefHash: b.briefHash, confirm: true }), req = A.useSealed(sealed, (r) => r);
  return { sealed, req, lines: secretLinesFrom(req), raw: A.stateToInput(st), pages: b.strategy.pages.map((p) => p.id), st };
}
test("LK.u1 leakCount: سطر كامل / بأي 10 كلمات متتالية / بترميز \\u / مفتاح JSON / عبر حقلين / بلا حساسية للحالة", () => {
  const { sealed, lines } = sealedReq(), L = long(lines)[0]; assert.ok(L);
  assert.ok(A.leakCount(sealed, { a: { b: [L] } }) >= 1, "سطر كامل متداخل");
  assert.ok(A.leakCount(sealed, { [L]: 1 }) >= 1, "اسم مفتاح");
  assert.ok(A.leakCount(sealed, L.toUpperCase().replace(/ /g, "  ")) >= 1, "حالة ومسافات");
  assert.ok(A.leakCount(sealed, L.split(/\s+/).slice(2, 13).join(" ")) >= 1, "11 كلمة من الوسط");
  const esc = [...L].map((c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")).join(""); assert.ok(A.leakCount(sealed, `{"t":"${esc}"}`) >= 1, "ترميز \\u");
  const w = L.split(/\s+/), h = Math.ceil(w.length / 2); assert.ok(A.leakCount(sealed, { heading: w.slice(0, h).join(" "), text: w.slice(h).join(" ") }) >= 1, "مقسوم على حقلين");
});
test("LK.u2 لا رفض خاطئ: محتوى عادي بمصطلحات تقنية، وجمل طويلة شائعة، ونص العميل نفسه، ودون 10 كلمات من سطر سرّي", () => {
  const { sealed, lines, raw } = sealedReq(), L = long(lines)[0];
  const ok = [
    "Our team explains how the JSON API, the system schema and the prompt workflow fit together for your business.",
    "We never share your data with third parties, and you can ask us to delete it at any time.",
    "Frequently asked: what is a system prompt? It is an internal instruction we do not publish.",
    "customer_data and strategy are just words on this page: customer data protection policy.",
    { heading: "Write to us", text: "Return the complete order form again with the same details and we will fix only the listed errors." },
    String(raw.business?.description || raw.summary || SUMMARY_EN),
    L.split(/\s+/).slice(0, 9).join(" "),
  ];
  for (const t of ok) assert.equal(A.leakCount(sealed, t), 0, `رفض خاطئ: ${JSON.stringify(t).slice(0, 90)}`);
});
test("LK.u3 runArchitect: مخرج متسرّب ⇒ ok:false stage=leak بلا draft ولا مستند، وrec.promptLeak محسوب وسجلّ الفشل لا يحمل نصاً", async () => {
  const { sealed, lines, raw, pages } = sealedReq(), base = A.fixtureScript(), L = long(lines)[0];
  const prov = sim((n, req) => { const d = base(n, req), b = JSON.parse(JSON.stringify(d.blueprint)); firstOf(b, "hero").text = L; return { blueprint: b }; });
  const r = await A.runArchitect({ sealed, rawInput: raw, strategyPages: pages, provider: prov, year: 2026, seed: 3 });
  assert.equal(r.ok, false); assert.equal(r.stage, "leak"); assert.equal(r.code, "prompt_leak"); assert.equal(r.saved, false); assert.equal(r.draft, undefined);
  assert.ok(Number.isInteger(r.rec.promptLeak) && r.rec.promptLeak >= 1, "rec.promptLeak يجب أن يكون محسوباً لا ثابتاً"); assert.equal(prov.calls.length, 1, "لا محاولة إصلاح لمخرج متسرّب");
  assert.equal(findLeak(JSON.stringify(r), lines), null, "نتيجة الفشل تحمل سطراً سرّياً");
});
test("LK.u4 إيجابي: كل fixtures (6 مجالات × 3 لغات) تمرّ بلا رفض خاطئ وrec.promptLeak=0", async () => {
  for (const prof of [...A.PROFILE_IDS, "generic"]) for (const lang of ["ar", "fr", "en"]) {
    let s = A.newState(lang); if (prof !== "generic") s = A.applyAnswer(s, "field", [prof]).state;
    const goal = prof === "generic" ? "contact" : A.PROFILES[prof].conversionGoals[0];
    for (const [k, v] of Object.entries({ name: "Test Name", summary: "A small local business serving customers in the area with care and quality.", goal })) if (A.questionsFor(s).some((q) => q.id === k)) s = A.applyAnswer(s, k, v).state;
    const b = A.composeBrief(s), { sealed } = A.confirmGenerationSealed(s, { briefHash: b.briefHash, confirm: true });
    const r = await A.runArchitect({ sealed, rawInput: A.stateToInput(s), strategyPages: b.strategy.pages.map((p) => p.id), provider: sim(A.fixtureScript()), year: 2026, seed: 1 });
    assert.equal(r.ok, true, `${prof}/${lang}: ${r.stage}/${r.code}`); assert.equal(r.rec.promptLeak, 0);
  }
});
test("LK.u5 مسارات الأخطاء: path في تفاصيل V1/V2 لا يحمل اسم مفتاح من النموذج", async () => {
  const { sealed, lines, raw, pages } = sealedReq(), base = A.fixtureScript(), L = "customer-note-" + "x".repeat(40);
  const prov = sim((n, req) => { const d = base(n, req), b = JSON.parse(JSON.stringify(d.blueprint)); b.pages[0].sections[0][L] = 1; b.pages[0].sections[0].kind = "not-a-kind"; return { blueprint: b }; });
  const r = await A.runArchitect({ sealed, rawInput: raw, strategyPages: pages, provider: prov, year: 2026, seed: 1 });
  assert.equal(r.ok, false); assert.ok(!JSON.stringify(r.issues).includes("customer-note-"), "اسم مفتاح النموذج ظهر في issues/paths");
  assert.equal(findLeak(JSON.stringify(r), lines), null);
});
