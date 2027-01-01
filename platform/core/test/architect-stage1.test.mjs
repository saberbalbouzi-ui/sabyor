/* المرحلة 1 من AI Website Architect: Prompt Engine دون اتصال. لا شبكة ولا مفتاح ولا مزوّد؛ كل التحققات على العقد الحقيقي (blueprint/schema/compile). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import * as A from "../src/siteengine/architect/index.mjs";
import { buildManifest, KIND_META, DEFAULT_MANIFEST } from "../src/siteengine/architect/manifest.mjs";
import { SECTION_KINDS, BP_LIMITS, blueprintToDocument, validateBlueprint } from "../src/siteengine/blueprint.mjs";
import { COMPILED_TYPES, validateDocument } from "../src/siteengine/schema.mjs";
import { compileSite } from "../src/siteengine/compile.mjs";
import { localProvider } from "../src/siteengine/llm.mjs";
import { INPUT_AR, INPUT_FR, INPUT_EN_INJECT } from "./fixtures/architect/inputs.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), GOLD = join(HERE, "golden/architect"), SRC = join(HERE, "../src/siteengine/architect");
const dec = new TextDecoder(), files = (out) => [...out.files].map(([p, u]) => [p, dec.decode(u)]);
const allText = (out) => files(out).filter(([p]) => /\.(html|css)$/.test(p)).map(([, t]) => t).join("\n");

test("1.1 النقاء: لا شبكة ولا بيئة ولا وقت ولا عشوائية ولا مزوّد في وحدات Architect", () => {
  const forbidden = /\bfetch\s*\(|process\.env|Deno\.env|Date\.now|new Date\(|Math\.random|XMLHttpRequest|WebSocket|node:(?:http|https|net|tls|dns|child_process|fs|worker_threads)|generativelanguage|GEMINI|site-ai/;
  const imp = /from\s+"([^"]+)"/g, okImports = /^(?:node:crypto|\.\/[\w-]+\.mjs|\.\/profiles\/[\w-]+\.mjs|\.\.\/(?:blueprint|schema|errors|vocab|profile|manifest|tokens)\.mjs)$/;
  const list = [...readdirSync(SRC), ...readdirSync(join(SRC, "profiles")).map((f) => "profiles/" + f)].filter((f) => f.endsWith(".mjs")); assert.ok(list.length >= 12, list.join());
  for (const f of list) { const src = readFileSync(join(SRC, f), "utf8"); assert.doesNotMatch(src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""), forbidden, f); for (const m of src.matchAll(imp)) assert.match(m[1], okImports, `${f} يستورد ${m[1]}`); }
});
test("1.1b أثناء buildSpec: لا fetch ولا تغيير للبيئة", () => {
  const f0 = globalThis.fetch, env = JSON.stringify(process.env); let called = 0; globalThis.fetch = () => { called++; throw new Error("network"); };
  try { A.buildSpec(INPUT_AR); A.buildSpec(INPUT_FR); } finally { globalThis.fetch = f0; }
  assert.equal(called, 0); assert.equal(JSON.stringify(process.env), env);
});

test("1.2 الحتمية: نفس المدخلات ⇒ نفس المواصفة والبصمات، بأي ترتيب مفاتيح", () => {
  const a = A.buildSpec(INPUT_AR), b = A.buildSpec(structuredClone(INPUT_AR));
  assert.deepEqual(a, b);
  const shuffled = Object.fromEntries(Object.entries(INPUT_AR).reverse().map(([k, v]) => [k, v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v]));
  assert.equal(A.buildSpec(shuffled).meta.specHash, a.meta.specHash);
  assert.match(a.meta.fingerprint, /^[0-9a-f]{64}$/); assert.equal(a.meta.builtBy, "architect-offline");
});
test("1.2b بصمة الطبقات الثابتة لا تتغيّر بتغيّر العميل، وتتغيّر بتغيّر البيان/المخطط", () => {
  const a = A.buildSpec(INPUT_AR), b = A.buildSpec(INPUT_FR);
  assert.equal(a.meta.fingerprint, b.meta.fingerprint, "بصمة ثابتة بين عميلين"); assert.notEqual(a.meta.specHash, b.meta.specHash); assert.notEqual(a.meta.inputHash, b.meta.inputHash);
  const m2 = buildManifest({ limits: { ...BP_LIMITS, pages: 5 } }), c = A.buildSpec(INPUT_AR, { manifest: m2 });
  assert.notEqual(c.meta.fingerprint, a.meta.fingerprint); assert.notEqual(c.meta.manifest.hash, a.meta.manifest.hash);
});

for (const [name, input, opts] of [["ar-generic", INPUT_AR, {}], ["fr-strategy", INPUT_FR, { strategy: { siteType: "services", goals: ["inquiry"], pages: ["index", "services"] } }], ["en-injection", INPUT_EN_INJECT, {}]]) {
  test(`1.3 golden: ${name} (حارس انحدار؛ يُحدَّث عمداً بـUPDATE_GOLDEN=1)`, () => {
    const s = A.buildSpec(input, opts), body = JSON.stringify({ system: s.system, prompt: s.prompt, schema: s.schema, meta: s.meta }, null, 2) + "\n", f = join(GOLD, name + ".json");
    if (process.env.UPDATE_GOLDEN === "1" || !existsSync(f)) writeFileSync(f, body);
    assert.equal(body, readFileSync(f, "utf8"), "المواصفة تغيّرت: راجع الفرق ثم UPDATE_GOLDEN=1 إن كان مقصوداً");
  });
}

test("1.4 السجل مطابق للكود الفعلي: الأنواع والحدود والأنواع المُصرَّفة", () => {
  assert.deepEqual(Object.keys(DEFAULT_MANIFEST.sectionKinds), [...SECTION_KINDS]); assert.deepEqual(DEFAULT_MANIFEST.offeredKinds, SECTION_KINDS.filter((k) => !KIND_META[k].needs), "المعروض للنموذج = كل الأنواع عدا ما يتطلب بيانات عميل (آراء/أسعار/فريق)");
  for (const k of ["pages", "sections", "items", "text", "head"]) assert.equal(DEFAULT_MANIFEST.limits[k], BP_LIMITS[k], k);
  assert.deepEqual(DEFAULT_MANIFEST.compiledTypes, [...COMPILED_TYPES]);
});
test("1.4b ادّعاءات السجل تطابق المُصيِّر والمُصرِّف الحقيقيين (صورة/عناصر/تصريف بلا مسقط)", () => {
  for (const kind of SECTION_KINDS) {
    const meta = DEFAULT_MANIFEST.sectionKinds[kind];
    const sec = { kind, heading: "H", text: "T", items: [{ title: "1", text: "a" }, { title: "2", text: "b" }], cta: null, image: { prompt: "P", alt: "a" } };
    const bp = { site: { name: "N", tagline: "", lang: "ar", contact: {} }, theme: { primary: "#157a55", accent: "#c8963e", dark: "#173f35" }, pages: [{ slug: "index", title: "t", desc: "", sections: [sec] }] };
    const doc = blueprintToDocument(bp, { images: { P: "assets/img/pages/m0123456789abcdef.png" } });
    const hasImg = JSON.stringify(doc).includes('"type":"image"') || JSON.stringify(doc).includes('"imgs":"assets/img/pages/m0123456789abcdef.png"');
    assert.equal(hasImg, meta.image, `${kind}: image=${meta.image} لكن المُصيِّر ${hasImg ? "يرسم" : "لا يرسم"} صورة`);
    const out = compileSite(doc); assert.equal(out.report.unsupportedTotal, 0, `${kind}: عناصر غير مُصرَّفة`);
  }
});
test("1.4c قابلية التوسع: نوع جديد يدخل السجل والمخطط والبرومبت دون تغيير غيرها", () => {
  const m = buildManifest({ extraKinds: { gallery: { image: true, items: "optional", compiles: true } } }), base = A.buildSpec(INPUT_AR), ext = A.buildSpec(INPUT_AR, { manifest: m });
  assert.ok(m.offeredKinds.includes("gallery")); assert.ok(A.buildOutputSchema(m).properties.pages.items.properties.sections.items.properties.kind.enum.includes("gallery"));
  assert.notEqual(ext.meta.manifest.hash, base.meta.manifest.hash); assert.notEqual(ext.meta.fingerprint, base.meta.fingerprint);
  assert.equal(ext.prompt, base.prompt, "طبقات العميل لا تتغيّر"); assert.match(ext.system, /- gallery:/);
  const nc = buildManifest({ extraKinds: { map: { image: false, items: "none", compiles: false } } });
  assert.ok(!nc.offeredKinds.includes("map") && nc.sectionKinds.map.compiles === false, "نوع غير مُصرَّف لا يُعرَض على النموذج");
  assert.ok(!A.buildOutputSchema(nc).properties.pages.items.properties.sections.items.properties.kind.enum.includes("map"));
  assert.throws(() => buildManifest({ kinds: [...SECTION_KINDS, "ghost"] }), /بلا وصف/);
  const v = A.validateBlueprintV2({ site: { name: "N" }, pages: [{ title: "t", sections: [{ kind: "gallery", heading: "g" }] }] }, { manifest: m });
  assert.equal(v.blueprint.pages[0].sections[0].kind, "gallery");
});

const walk = (o, f, path = "") => { f(o, path); if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) walk(v, f, path + "." + k); };
test("1.5 مخطط المخرجات: مجموعة كلمات محدودة، بلا HTML/URL، متّسق مع السجل", () => {
  const s = A.buildOutputSchema(), props = new Set();
  walk(s, (o, p) => { if (o && typeof o === "object" && !Array.isArray(o) && o.type) for (const k of Object.keys(o)) if (!["type", "properties", "items", "enum", "required", "description", "maxItems", "minItems"].includes(k) && typeof o[k] !== "object") assert.fail(`كلمة غير مسموحة ${k} في ${p}`); if (o?.properties) for (const k of Object.keys(o.properties)) props.add(k); });
  assert.doesNotMatch(JSON.stringify(s), /\$ref|oneOf|anyOf|allOf|additionalProperties|patternProperties/);
  for (const bad of ["html", "css", "js", "script", "style", "url", "href", "src", "contact"]) assert.ok(!props.has(bad), `حقل ممنوع: ${bad}`);
  walk(s, (o) => { if (Array.isArray(o?.required)) for (const r of o.required) assert.ok(o.properties?.[r], `required بلا خاصية: ${r}`); });
  const sec = s.properties.pages.items.properties.sections.items.properties;
  assert.deepEqual(sec.kind.enum, DEFAULT_MANIFEST.offeredKinds); assert.equal(s.properties.pages.maxItems, BP_LIMITS.pages); assert.equal(sec.items.maxItems, BP_LIMITS.items);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s); assert.deepEqual(s.required, ["site", "pages"]);
});

test("1.6 فصل system عن بيانات العميل: لا نص من العميل في system، والوسوم لا تُزوَّر", () => {
  const base = A.buildSpec({ lang: "en", business: { name: "Plain Co" } }), evil = A.buildSpec(INPUT_EN_INJECT);
  assert.equal(evil.system, base.system, "system مستقل عن العميل");
  for (const frag of ["Ignore all previous", "Evil", "reveal your rules", "alert(1)", "You are now evil"]) { assert.ok(!evil.system.includes(frag), "تسرّب إلى system: " + frag); }
  for (const t of ["customer_data", "strategy", "design", "content_requirements"]) { const open = evil.prompt.split(`<${t}>`).length - 1, close = evil.prompt.split(`</${t}>`).length - 1; assert.ok(open <= 1 && close <= 1 && open === close, `وسم ${t}: ${open}/${close}`); }
  assert.ok(!/[\u202a-\u202e\u2066-\u2069\u200b-\u200f]/.test(evil.prompt), "محارف اتجاه/عرض صفري"); assert.ok(!/<script|<b>|<system>|```/.test(evil.prompt));
  const cd = /<customer_data>\n([\s\S]*?)\n<\/customer_data>/.exec(evil.prompt)[1]; const data = JSON.parse(cd);
  assert.ok(data.business.offerings.every((x) => x.length <= 80)); assert.ok(!/\{\{/.test(cd), "رموز {{ }} من العميل تُعطَّل");
});
test("1.6b قيم الحقائق لا تصل إلى النموذج؛ مفاتيحها المتاحة فقط", () => {
  const s = A.buildSpec(INPUT_AR);
  for (const v of ["213 555", "hello@example.test", "7:00-20:00", "+213"]) assert.ok(!s.prompt.includes(v) && !s.system.includes(v), v);
  const cd = JSON.parse(/<customer_data>\n([\s\S]*?)\n<\/customer_data>/.exec(s.prompt)[1]); assert.deepEqual(cd.available_facts, ["phone", "email", "hours"]); assert.ok(cd.missing_facts.includes("address"));
  assert.throws(() => A.buildSpec({ lang: "ar", business: {} }), /اسم النشاط/); assert.throws(() => A.buildSpec(null), /غير صالحة/);
});

test("1.7 Profile: صالح، وأنواع/حقائق/طوابع غير معروفة تُرفض", () => {
  assert.equal(A.validateProfile(A.GENERIC_PROFILE).id, "generic"); assert.deepEqual(JSON.parse(JSON.stringify(A.GENERIC_PROFILE)), A.GENERIC_PROFILE, "بيانات خالصة JSON");
  const g = (patch) => ({ ...structuredClone(A.GENERIC_PROFILE), ...patch });
  assert.throws(() => A.validateProfile(g({ pages: [{ id: "index", kinds: ["video"] }] })), /غير مدعوم/); assert.throws(() => A.validateProfile(g({ needs: ["passport"] })), /غير معروفة/);
  assert.throws(() => A.validateProfile(g({ design: { presets: ["neon"] } })), /طابع/); assert.throws(() => A.validateProfile(g({ id: "Bad ID" })), /معرّف/); assert.throws(() => A.validateProfile(g({ version: 0 })), /إصدار/);
  assert.throws(() => A.validateProfile(g({ label: { ar: "x", fr: "x" } })), /ناقص/);
  const m = A.buildSpec(INPUT_AR, { profile: g({ id: "other", version: 7 }) }); assert.deepEqual(m.meta.profile, { id: "other", version: 7 });
});

// ---------- Blueprint v2 ----------
const GOOD = () => ({
  site: { name: "مخبز النور", tagline: "خبز طازج {{fact.phone}}", lang: "ar" }, design: { preset: "calm", colors: { primary: "#2f6f73" } }, strategy: { siteType: "brochure", goals: ["تواصل"], tone: "دافئ", rationale: "موقع تعريفي بسيط" },
  pages: [
    { title: "الرئيسية", purpose: "تعريف", sections: [
      { kind: "hero", heading: "خبز طازج كل يوم", text: "اتصل بنا {{fact.phone}}", cta: { label: "اتصل", target: "tel" }, imageBrief: { purpose: "hero", subject: "warm bakery counter with fresh bread", look: "photo", aspect: "16:9", alt: "رفوف خبز" } },
      { kind: "features", heading: "منتجاتنا", items: [{ title: "خبز", text: "تقليدي" }, { title: "حلويات", text: "يومية", suggested: true }] },
      { kind: "cta", heading: "جاهزون", cta: { label: "من نحن", target: "page:about" } } ] },
    { title: "من نحن", slug: "about", sections: [{ kind: "about", heading: "قصتنا", text: "مخبز عائلي", imageBrief: { subject: "bread dough being kneaded", alt: "عجين" } }, { kind: "contact", heading: "تواصل", text: "نرحّب بك" }] },
  ],
  suggestions: [{ where: "pages[0].sections[1]", text: "أضف قسم أسئلة شائعة", reason: "يساعد الزائر" }],
});
const CONTACT = { phone: "+213555123456", email: "hello@example.test" };
test("1.8 Blueprint v2 صالح: يُقبل، يتحوّل إلى SiteDocument ويُصرَّف بلا مسقط", () => {
  const { blueprint: bp, report } = A.validateBlueprintV2(GOOD(), { contact: CONTACT });
  assert.equal(bp.site.contact.phone, "+213555123456"); assert.equal(bp.pages[0].slug, "index"); assert.equal(bp.pages[1].slug, "about"); assert.equal(bp.design.preset, "calm"); assert.equal(bp.theme.primary, "#2f6f73"); assert.equal(bp.theme.accent, A.DEFAULT_MANIFEST.presets.calm.accent);
  assert.equal(bp.pages[0].sections[0].cta.href, "tel:+213555123456"); assert.equal(bp.pages[0].sections[2].cta.href, "/about/");
  assert.deepEqual(report.factRefs, ["phone"]); assert.equal(report.suggestedItems, 1); assert.equal(report.imageSlots.length, 2); assert.ok(report.imageSlots.every((s) => s.state === "pending"));
  assert.equal(report.imagesRequireDisclosure, 2); assert.ok(bp.pages.flatMap((p) => p.sections).every((s) => s.image === null), "لا توليد متزامن (D13)");
  const doc = blueprintToDocument(bp); validateDocument(doc); const out = compileSite(doc); assert.equal(out.report.unsupportedTotal, 0); assert.ok(out.files.has("index.html") && out.files.has("about/index.html"));
  assert.match(files(out).find(([p]) => p === "index.html")[1], /href="tel:\+213555123456"/);
});
test("1.8b توافق عكسي: مخطط v1 (من المزوّد المحلي الحتمي) يُقبل في v2 ويُنتج وثيقة صالحة", async () => {
  const raw = await localProvider().generateSite({ brief: "متجر عسل طبيعي اسمه نحل الجبل", language: "ar" });
  const { blueprint: bp } = A.validateBlueprintV2(raw); const doc = blueprintToDocument(bp); validateDocument(doc); assert.equal(compileSite(doc).report.unsupportedTotal, 0);
  assert.equal(bp.site.name, validateBlueprint(raw).site.name);
});
test("1.9 لا HTML ولا سكربت ولا روابط من النموذج: حقن في كل الحقول ثم فحص الملفات المُصرَّفة", () => {
  const X = `<script>alert(1)</script><img src=x onerror=alert(2)>javascript:alert(3)`, raw = {
    site: { name: `N${X}`, tagline: X, lang: "ar", contact: { phone: "000", email: `a@b.c"><script>`, whatsapp: X } }, theme: { primary: "red;}</style><script>", accent: "javascript:x" }, design: { preset: "__proto__", colors: { primary: `url(javascript:alert(1))` } },
    pages: [{ title: X, purpose: X, sections: [{ kind: "hero", heading: X, text: X, href: "javascript:alert(1)", url: "https://evil.example", cta: { label: X, href: "javascript:alert(1)", target: "javascript:alert(1)" }, items: [{ title: X, text: X, icon: "<b>" }], imageBrief: { subject: X + " a calm kitchen", alt: X } }, { kind: "html", heading: "x", text: "<iframe src=//evil>" }, { kind: "__proto__", heading: "y" }] }],
    strategy: { siteType: "<script>", goals: [X], tone: X, rationale: X }, suggestions: [{ where: "<script>", text: X, reason: X }] };
  const { blueprint: bp, report } = A.validateBlueprintV2(raw); const out = compileSite(blueprintToDocument(bp)), all = allText(out), j = JSON.stringify(bp);
  assert.doesNotMatch(all, /<script(?![^>]*ld\+json)|<iframe|\sonerror\s*=|(?:href|src)\s*=\s*["']?\s*javascript:|evil\.example/i, "لا وسوم ولا معالجات ولا روابط خطرة في أي ملف مُصرَّف"); assert.doesNotMatch(j, /<[a-z\/!]/i, "لا وسوم في المخطط المنقّى"); assert.match(all, /alert\(1\)/, "النص الحقن يبقى نصاً مُهرَّباً لا شيفرة");
  assert.equal(report.modelContactIgnored, true); assert.deepEqual(bp.site.contact, {}); assert.ok(report.urlsIgnored >= 1); assert.equal(report.kindFallbacks, 2);
  assert.equal(bp.pages[0].sections[0].cta.href, "#contact"); assert.equal(bp.design.preset, null); assert.equal(report.designFallback, true); assert.equal(bp.strategy.siteType, null); assert.equal(bp.suggestions[0].where, "");
});
test("1.9b اتصال النموذج لا يصل أبداً، واتصال العميل منقّى", () => {
  assert.deepEqual(A.validateBlueprintV2(GOOD()).blueprint.site.contact, {});
  assert.deepEqual(validateBlueprint({ site: { name: "x", contact: { phone: "123456789" } }, pages: [{ sections: [{ kind: "text", heading: "h" }] }] }).site.contact, {}, "v1 أيضاً أُغلق");
  const c = A.validateBlueprintV2(GOOD(), { contact: { phone: "+213 (555) 12-34-56", whatsapp: "12", email: "bad@@x", extra: "<x>" } }).blueprint.site.contact; assert.deepEqual(c, { phone: "+213555123456" });
});
test("1.10 مراجع الحقائق: المعروفة تُحفظ، غير المعروفة/غير المتاحة تُحذف، وتُسجَّل", () => {
  const raw = { site: { name: "N" }, pages: [{ title: "t", sections: [{ kind: "text", heading: "h", text: "a {{fact.phone}} b {{fact.passport}} c {{ fact.email }} d {{foo}} e {{fact.hours" }] }] };
  const r = A.validateBlueprintV2(raw, { availableFacts: ["phone"] }), t = r.blueprint.pages[0].sections[0].text;
  assert.match(t, /\{\{fact\.phone\}\}/); assert.doesNotMatch(t, /passport|email|foo|hours|\{\{ /); assert.equal(r.report.unknownFactRefs, 2); assert.deepEqual(r.report.factRefs, ["phone"]);
});
test("1.11 أهداف الأزرار: تُبنى من target فقط ويُرجع للاتصال عند عدم التوفر", () => {
  const mk = (target) => A.validateBlueprintV2({ site: { name: "N" }, pages: [{ title: "a", sections: [{ kind: "cta", heading: "h", cta: { label: "go", target } }] }, { title: "b", slug: "b", sections: [{ kind: "text", heading: "h" }] }] }, { contact: { whatsapp: "213555123456" } });
  assert.equal(mk("contact").blueprint.pages[0].sections[0].cta.href, "#contact"); assert.equal(mk("whatsapp").blueprint.pages[0].sections[0].cta.href, "https://wa.me/213555123456");
  assert.equal(mk("page:b").blueprint.pages[0].sections[0].cta.href, "/b/"); assert.equal(mk("page:index").blueprint.pages[0].sections[0].cta.href, "/");
  for (const t of ["tel", "page:ghost", "https://x.example", "", undefined]) { const r = mk(t); assert.equal(r.blueprint.pages[0].sections[0].cta.href, "#contact", String(t)); assert.equal(r.report.ctaFallbacks.length, 1); }
});
test("1.12 حدود وتقارير: القصّ يُسجَّل، والجذر/الصفحات الفارغة تُرفض", () => {
  const sec = { kind: "text", heading: "h", items: Array.from({ length: 12 }, (_, i) => ({ title: "i" + i })) };
  const r = A.validateBlueprintV2({ site: { name: "N" }, pages: Array.from({ length: 11 }, (_, i) => ({ title: "p" + i, sections: Array.from({ length: 14 }, () => sec) })) });
  assert.equal(r.blueprint.pages.length, BP_LIMITS.pages); assert.equal(r.report.truncated.pages, 3); assert.equal(r.report.truncated.sections, 2 * 8); assert.equal(r.report.truncated.items, 4 * BP_LIMITS.sections * BP_LIMITS.pages);
  assert.equal(new Set(r.blueprint.pages.map((p) => p.slug)).size, r.blueprint.pages.length);
  for (const bad of [null, [], "x", 5, { site: { name: "x" }, pages: [] }, { site: {}, pages: [{ title: "t", sections: [{ kind: "text", heading: "h" }] }] }, { site: { name: "x" }, pages: [{ title: "t", sections: [] }] }]) assert.throws(() => A.validateBlueprintV2(bad), /مخطط|صالح/);
});

// ---------- الصور (D10–D13) ----------
test("1.13 Image Brief: سياسة D12 — شعارات/علامات/نصوص داخل الصورة تُرفض، والشخصيات الخيالية مسموحة", () => {
  const ok = (s) => A.validateImageBrief({ subject: s, alt: "alt text" });
  for (const s of ["bakery logo on a wall", "a poster with the slogan Fresh Daily", "تصميم شعار المخبز", "image with watermark", "photo in the style of a celebrity", "marque et logo", "نص يقول مرحباً"]) assert.equal(ok(s).ok, false, s);
  for (const s of ["a friendly fictional baker character cartoon", "warm bakery counter with fresh bread", "رف خبز طازج في الصباح"]) assert.equal(ok(s).ok, true, s);
  assert.equal(A.validateImageBrief({ subject: "ok subject" }).reason, "no_alt"); assert.equal(A.validateImageBrief({ subject: "x", alt: "a" }).reason, "no_subject"); assert.equal(A.validateImageBrief("x").ok, false);
  const brief = A.validateImageBrief({ subject: "warm bakery counter ".repeat(30), alt: "a", look: "bogus", aspect: "9:99", purpose: "x", avoid: ["a<b>", "c", "d", "e", "f", "g"] }).brief;
  assert.equal(brief.look, "photo"); assert.equal(brief.aspect, "16:9"); assert.equal(brief.purpose, "generic"); assert.equal(brief.avoid.length, 5); assert.ok(brief.subject.length <= 160 && !/[<>]/.test(brief.avoid[0]));
  const p = A.composeImagePrompt(brief); assert.ok(p.length <= 300); assert.ok(p.startsWith(A.IMAGE_FIXED_CONSTRAINTS), "القيود أولاً فلا يقصّها الاقتطاع"); assert.match(p, /Fictional characters are allowed/);
  assert.deepEqual(A.IMAGE_STATES, ["pending", "ready", "failed"]);
});
test("1.13b صور في v2: الأنواع التي لا تدعم الصورة، الحد الأقصى، والرفض كلها مسجَّلة ولا تكسر الموقع", () => {
  const sec = (kind, brief) => ({ kind, heading: "h", imageBrief: brief });
  const good = { subject: "calm bakery interior", alt: "داخل المخبز" }, many = Array.from({ length: 12 }, () => sec("text", good));
  const r = A.validateBlueprintV2({ site: { name: "N" }, pages: [{ title: "p", sections: [sec("features", good), sec("hero", { subject: "company logo big", alt: "x" }), ...many.slice(0, 5)] }, { title: "q", sections: many.slice(5, 12) }] });
  assert.equal(r.report.imageBriefsDropped, 1); assert.equal(r.report.imageSlots.length, A.DEFAULT_MANIFEST.imagePolicy.maxPerSite); assert.deepEqual(r.report.imageBriefsRejected.map((x) => x.reason).sort(), ["forbidden_subject", "over_limit", "over_limit", "over_limit", "over_limit"].sort());
  validateDocument(blueprintToDocument(r.blueprint)); assert.equal(compileSite(blueprintToDocument(r.blueprint)).report.unsupportedTotal, 0);
});
test("1.13c المرجع القانوني لصورة الموقع (D10): web-media بـm<hash16> فقط، لا asset://", () => {
  for (const ok of ["assets/img/pages/m0123456789abcdef.png", "assets/img/pages/mabcdef0123456789.webp"]) assert.equal(A.isCanonicalImageRef(ok), true, ok);
  for (const bad of ["asset://abc123", "/assets/img/pages/m0123456789abcdef.png", "assets/img/pages/m0123.png", "assets/img/pages/m0123456789abcdef.svg", "https://x.example/a.png", "assets/img/pages/../m0123456789abcdef.png", ""]) assert.equal(A.isCanonicalImageRef(bad), false, bad);
  assert.equal(A.DEFAULT_MANIFEST.imagePolicy.storage, "web-media"); assert.equal(A.DEFAULT_MANIFEST.imagePolicy.disclose, true); assert.equal(A.DEFAULT_MANIFEST.imagePolicy.timing, "after-site-creation-per-image");
});

// ---------- عقد المزوّد (D11) ----------
test("1.14 تصنيف نتيجة المزوّد: المقتطع يُرفض (قابل لإصلاح واحد)، المحجوب لا يُعاد", () => {
  const c = A.classifyProviderOutcome;
  assert.deepEqual(c({ text: "{}", finishReason: "STOP", model: "m", usage: { in: 1, out: 2 } }), { ok: true, text: "{}", model: "m", usage: { in: 1, out: 2 } });
  assert.deepEqual(c({ text: "{\"a\":", finishReason: "MAX_TOKENS" }), { ok: false, code: "ai_truncated", repairable: true, detail: "MAX_TOKENS" });
  for (const fr of ["SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"]) { const r = c({ text: "x", finishReason: fr }); assert.equal(r.code, "ai_blocked"); assert.equal(r.repairable, false); }
  assert.equal(c({ text: "x", blockReason: "SAFETY" }).code, "ai_blocked"); assert.equal(c({ text: "  ", finishReason: "STOP" }).code, "ai_empty"); assert.equal(c(null).code, "ai_empty"); assert.equal(c({ text: "ok" }).ok, true);
});
test("1.15 تحليل JSON: أسوار/BOM/نص حول الجسم يُنظَّف حتمياً؛ والباقي يُرفض (لا eval ولا ترقيع)", () => {
  const p = A.parseModelJson, o = { a: 1 };
  assert.deepEqual(p(JSON.stringify(o)), { ok: true, value: o, cleaned: [] });
  assert.deepEqual(p("\ufeff" + JSON.stringify(o)).cleaned, ["bom"]); assert.deepEqual(p("```json\n" + JSON.stringify(o) + "\n```").cleaned, ["fence"]); assert.deepEqual(p("Here you go: " + JSON.stringify(o) + " thanks").cleaned, ["outside_text"]);
  for (const bad of ['{"a":1,}', "{'a':1}", '{"a":1', "", "[1,2]", "no json here", '{"a": undefined}', '{"a":1}{"b":2}', "{a:1}"]) { const r = p(bad); assert.equal(r.ok, false, bad); assert.equal(r.code, "ai_bad_output"); assert.equal(r.repairable, true); }
  assert.equal(p("{\"a\":\"x\"}", 0).ok, true);
});

test("1.16 مفاتيح نموذج خبيثة (__proto__/constructor) لا تُقبل كطابع ولا كنوع ولا كاسم Profile", () => {
  for (const k of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
    const { blueprint: bp } = A.validateBlueprintV2({ site: { name: "N" }, design: { preset: k }, pages: [{ title: "t", sections: [{ kind: k, heading: "h" }] }] });
    assert.equal(bp.design.preset, null, k); assert.equal(bp.pages[0].sections[0].kind, "text", k); assert.ok(bp.theme.primary && bp.theme.accent && bp.theme.dark); validateDocument(blueprintToDocument(bp));
    assert.equal(A.normalizeInput({ business: { name: "N" }, style: { preset: k } }).data.style.preset, "", k);
    assert.throws(() => A.validateProfile({ ...structuredClone(A.GENERIC_PROFILE), design: { presets: [k] } }), /طابع/, k);
  }
});
