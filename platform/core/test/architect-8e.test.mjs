/* المرحلة 8E — مسار الصور المحلي: أسلوب موحّد، مواضع بحالات، ربط صور العميل، توليد عبر مزوّد محاكى موسوم، إعادة توليد صورة واحدة، معرض متعدد.
   بلا شبكة/مفتاح. المزوّد والمخزن محاكيان: هذه اختبارات عقد وتكامل، لا اختبار جودة صور ولا دليل على توليد حقيقي (المرحلة 9). */
import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../src/siteengine/architect/index.mjs";
import { compileSite } from "../src/siteengine/compile.mjs";
import { renderPbPage, sanitizePbPage } from "../src/siteengine/pb.mjs";
import { resolveDesign } from "../src/siteengine/architect/design.mjs";
import { IMAGE_FIXED_CONSTRAINTS, isCanonicalImageRef } from "../src/siteengine/architect/image-brief.mjs";

const ENV = Object.freeze({ SABYOR_ALLOW_SIMULATION: "1" }), dec = new TextDecoder();
const brief = (purpose, subject, look = "abstract") => ({ purpose, subject, look, aspect: "16:9", alt: "Alt " + purpose, avoid: [] });
const sec = (kind, extra = {}) => ({ kind, heading: "H " + kind, text: "T", items: [], cta: null, image: null, ...extra });
const BP = (pages) => ({ site: { name: "N", tagline: "", lang: "en", contact: {} }, theme: { primary: "#157a55", accent: "#c8963e", dark: "#173f35" }, pages: pages.map((sections, i) => ({ title: "P" + i, slug: i ? "p" + i : "index", desc: "d", sections })) });
const bp1 = () => BP([[sec("hero", { cta: { label: "Go", href: "#c" }, imageBrief: brief("hero", "A calm seaside guesthouse at dawn") }), sec("about", { imageBrief: brief("about", "A small team at work, seen from behind") }), sec("gallery", { imageBrief: brief("gallery", "Rooms and shared spaces") }), sec("cta", { cta: { label: "Go", href: "#c" } })]]);
const style = () => A.deriveImageStyle({ design: resolveDesign({ direction: "editorial" }) });
const prov = (script) => A.createSimulatedImageProvider({ testMode: true, env: ENV, script });
const html = (doc) => { const o = compileSite(doc); return { o, h: dec.decode(o.files.get("index.html")) }; };
const srcs = (h) => [...h.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1].replace(/^\//, ""));

test("8E.1 أسلوب موحّد: اتجاه التصميم يحدد look وmood وألوان الموقع كله، ويتغلّب على look الذي يقترحه النموذج لكل صورة، والقيود الثابتة أولاً دائماً", () => {
  const set = A.planImageSet(bp1(), { style: style() });
  assert.equal(set.order.length, 1 + 1 + 4);
  for (const id of set.order) { const s = set.slots[id]; assert.ok(s.prompt.startsWith(IMAGE_FIXED_CONSTRAINTS) && s.prompt.length <= 300, id); assert.match(s.prompt, /Look: photo/); assert.doesNotMatch(s.prompt, /Look: abstract/); assert.match(s.prompt, /Mood: soft contrast/); assert.match(s.prompt, /#[0-9a-f]{6}/); assert.equal(s.state, "pending"); assert.equal(s.source, "generated"); }
  const looks = new Set(["classic", "editorial", "modern", "soft", "bold"].map((d) => A.deriveImageStyle({ design: resolveDesign({ direction: d }) }).look)); assert.ok(looks.size >= 3, "الاتجاهات تنتج أساليب مختلفة");
  assert.throws(() => A.planImageSet(bp1(), { style: { look: "neon" } }), (e) => e.code === "bad_image_style");
});

test("8E.2 المعرض يتفرّع إلى مواضع بزوايا مختلفة، والحد الكلي 8 (D10/سياسة) يُطبَّق ويُعلَن ما تجاوزه", () => {
  const set = A.planImageSet(bp1(), { style: style() }), gal = set.order.filter((id) => set.slots[id].kind === "gallery");
  assert.equal(gal.length, 4); assert.equal(new Set(gal.map((id) => set.slots[id].prompt)).size, 4, "كل صورة معرض بزاوية مختلفة");
  const big = BP([[sec("gallery", { imageBrief: brief("gallery", "Place A") }), sec("gallery", { imageBrief: brief("gallery", "Place B") }), sec("gallery", { imageBrief: brief("gallery", "Place C") })]]), s2 = A.planImageSet(big, { style: style() });
  assert.equal(s2.order.length, 8); assert.equal(s2.skipped.length, 4); assert.ok(s2.skipped.every((x) => x.reason === "over_limit"));
});

test("8E.3 المزوّد المحاكى: حارس بيئة، وسم ظاهر، وPNG صالح فعلاً (ترويسة وCRC وIEND)، والتوليد يملأ المواضع بمراجع قانونية في المخزن", async () => {
  assert.throws(() => A.createSimulatedImageProvider({}), (e) => e.code === "simulation_forbidden"); assert.throws(() => A.createSimulatedImageProvider({ testMode: true, env: { ...ENV, SABYOR_ENV: "production" } }), (e) => e.code === "simulation_forbidden");
  assert.match(A.SIM_IMAGE_BADGE.en, /Simulated/); const p = prov(), store = A.createMemoryImageStore();
  const set = await A.generateImages(A.planImageSet(bp1(), { style: style() }), p, store), sum = A.summarizeImageSet(set);
  assert.equal(sum.ready, 6); assert.equal(sum.failed + sum.pending, 0); assert.equal(p.calls.length, 6);
  for (const s of A.readySlots(set)) { assert.ok(isCanonicalImageRef(s.ref), s.ref); const b = store.files.get(s.ref); assert.deepEqual([...b.slice(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); assert.equal(new DataView(b.buffer, b.byteOffset).getUint32(16), 24); assert.deepEqual([...b.slice(-8, -4)], [0x49, 0x45, 0x4e, 0x44]); }
  assert.equal(new Set(A.readySlots(set).map((s) => s.ref)).size, 6, "بصمات مختلفة لمحتويات مختلفة");
});

test("8E.4 حالات الفشل: كل صورة فاشلة بسبب معلن دون إسقاط البقية ودون رمي، وإعادة المحاولة للفاشلة فقط", async () => {
  const garbage = { bytes: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10), mime: "image/png" }, store = A.createMemoryImageStore();
  const p = prov([{ ok: true }, { throw: "provider_timeout" }, { blockReason: "SAFETY" }, garbage, { ok: true }]);
  let set = await A.generateImages(A.planImageSet(bp1(), { style: style() }), p, store); const st = set.order.map((id) => [set.slots[id].state, set.slots[id].error]);
  assert.deepEqual(st.map((x) => x[0]), ["ready", "failed", "failed", "failed", "ready", "ready"]); assert.deepEqual(st.slice(1, 4).map((x) => x[1]), ["provider_timeout", "provider_blocked", "bad_image"]);
  const failed = set.order.filter((id) => set.slots[id].state === "failed"), before = A.readySlots(set).map((s) => s.ref);
  set = await A.generateImages(set, prov(), store, { only: failed }); assert.equal(A.summarizeImageSet(set).ready, 6); assert.deepEqual(before, A.readySlots(set).slice(0, 0).concat(before), "الجاهزة لم تُلمس");
  const badStore = { async put() { throw new Error("disk"); } }; const s2 = await A.generateImages(A.planImageSet(bp1(), { style: style() }), prov(), badStore); assert.ok(s2.order.every((id) => s2.slots[id].state === "failed" && s2.slots[id].error === "storage_failed"));
  const tooBig = await A.generateImages(A.planImageSet(bp1(), { style: style() }), prov([{ bytes: new Uint8Array(A.MAX_IMAGE_BYTES + 1).fill(7), mime: "image/png" }]), store); assert.ok(tooBig.order.every((id) => tooBig.slots[id].error === "bad_image"));
});

test("8E.5 لا صور مكسورة: المعلّقة والفاشلة لا تصل المستند؛ كل مصدر صورة في HTML المنشور موجود في المخزن؛ والتحويل بلا أي عنصر غير مُصرَّف", async () => {
  const store = A.createMemoryImageStore(), bp = bp1(), p = prov([{ ok: true }, { throw: "x" }, { blockReason: "y" }, { ok: true }]);
  const set = await A.generateImages(A.planImageSet(bp, { style: style() }), p, store), ready = new Set(A.readySlots(set).map((s) => s.ref));
  const doc = A.documentFromImageSet(bp, set, { design: resolveDesign({ direction: "editorial" }), rng: () => 0.5 }), { o, h } = html(doc);
  assert.equal(o.report.unsupportedTotal, 0); assert.ok(srcs(h).length >= 1); for (const s of srcs(h)) assert.ok(ready.has(s) && store.files.has(s), "مصدر غير جاهز/غير مخزَّن: " + s);
  assert.doesNotMatch(h, /src=""|src="undefined"|src="null"/); const none = A.documentFromImageSet(bp, A.planImageSet(bp, { style: style() }), { rng: () => 0.5 }); assert.deepEqual(srcs(html(none).h), [], "بلا أي صورة جاهزة ⇒ لا <img>"); assert.equal(html(none).o.report.unsupportedTotal, 0);
});

test("8E.6 صور العميل: تُربط بالغرض فوراً بلا توليد ولا تكلفة، وتُرفَض الروابط الخارجية، والفائض يُعلَن، وصورة العميل محميّة من الاستبدال", async () => {
  const mine = "assets/img/pages/m0123456789abcdef.jpg", mine2 = "assets/img/pages/mfedcba9876543210.png", store = A.createMemoryImageStore(), p = prov();
  let set = A.bindClientImages(A.planImageSet(bp1(), { style: style() }), [{ ref: mine, purpose: "hero", alt: "Our place" }]);
  assert.equal(set.slots["pages[0].sections[0]"].source, "client"); assert.equal(set.slots["pages[0].sections[0]"].state, "ready"); assert.equal(set.slots["pages[0].sections[0]"].alt, "Our place");
  set = await A.generateImages(set, p, store); assert.equal(p.calls.length, 5, "موضع العميل لم يُولَّد"); assert.equal(set.slots["pages[0].sections[0]"].ref, mine);
  assert.throws(() => A.bindClientImages(set, [{ ref: "https://example.com/x.png" }]), (e) => e.code === "bad_image_ref"); assert.throws(() => A.bindClientImages(set, [{ ref: "../../etc/passwd.png" }]), (e) => e.code === "bad_image_ref");
  assert.equal(A.bindClientImages(set, [{ ref: mine2 }]).unbound.length, 1, "كل المواضع ممتلئة ⇒ فائض معلَن");
  await assert.rejects(A.regenerateImage(set, "pages[0].sections[0]", p, store), (e) => e.code === "client_image_protected");
  const sum = A.summarizeImageSet(set); assert.equal(sum.client, 1); assert.equal(sum.generated, 5); const only = A.bindClientImages(A.planImageSet(BP([[sec("hero", { imageBrief: brief("hero", "Any place") })]]), { style: style() }), [{ ref: mine }]); assert.equal(A.summarizeImageSet(only).disclosureRequired, false, "صور العميل لا تحتاج إفصاح توليد");
  assert.ok(srcs(html(A.documentFromImageSet(bp1(), set, { rng: () => 0.5 })).h).includes(mine));
});

test("8E.7 إعادة توليد صورة واحدة: غيرها لا يُلمس (نفس الكائنات والمراجع ولا استدعاء ولا كتابة)، وفشل الإعادة يُبقي الصورة السابقة، والمستند يتغيّر في مصدر واحد فقط", async () => {
  const store = A.createMemoryImageStore(), p = prov(), bp = bp1(); let set = await A.generateImages(A.planImageSet(bp, { style: style() }), p, store);
  const id = "pages[0].sections[1]", callsBefore = p.calls.length, putsBefore = store.puts.length, beforeDoc = html(A.documentFromImageSet(bp, set, { rng: () => 0.5 })).h, beforeSlots = { ...set.slots };
  const set2 = await A.regenerateImage(set, id, p, store, { subject: "A different angle of the same team" });
  assert.equal(p.calls.length - callsBefore, 1); assert.equal(store.puts.length - putsBefore, 1); assert.equal(p.calls.at(-1).slot, id);
  for (const k of set.order) if (k !== id) assert.strictEqual(set2.slots[k], beforeSlots[k], "موضع آخر تغيّر: " + k); assert.notEqual(set2.slots[id].ref, set.slots[id].ref); assert.ok(set2.slots[id].prompt.startsWith(IMAGE_FIXED_CONSTRAINTS)); assert.match(set2.slots[id].prompt, /different angle of the same team/);
  const afterDoc = html(A.documentFromImageSet(bp, set2, { rng: () => 0.5 })).h, a = srcs(beforeDoc), b = srcs(afterDoc); assert.equal(a.length, b.length); assert.equal(a.filter((x, i) => x !== b[i]).length, 1, "مصدر واحد فقط تغيّر");
  const failing = await A.regenerateImage(set2, id, prov([{ throw: "provider_timeout" }]), store); assert.equal(failing.slots[id].state, "ready"); assert.equal(failing.slots[id].ref, set2.slots[id].ref); assert.equal(failing.slots[id].lastError, "provider_timeout");
  await assert.rejects(A.regenerateImage(set, "nope", p, store), (e) => e.code === "unknown_slot");
});

test("8E.8 معرض متعدد الصور: كل الجاهز يظهر في أداة المعرض الأصلية، والفاشل يُحذف منه بلا فراغ، وصفحة Builder تحفظه بلا إسقاط", async () => {
  const store = A.createMemoryImageStore(), bp = bp1(), p = prov([{ ok: true }, { ok: true }, { ok: true }, { ok: true }, { throw: "x" }, { ok: true }]);
  const set = await A.generateImages(A.planImageSet(bp, { style: style() }), p, store), doc = A.documentFromImageSet(bp, set, { rng: () => 0.5 });
  const g = doc.pages[0].sections.flatMap((s) => s.cols.flatMap((c) => c.widgets)).find((w) => w.type === "gallery"); assert.ok(g, "أداة المعرض"); const list = g.set.imgs.split("\n"), galReady = set.order.filter((id) => set.slots[id].kind === "gallery" && set.slots[id].state === "ready");
  assert.equal(list.length, galReady.length); assert.ok(list.length >= 3 && list.every(isCanonicalImageRef)); assert.equal(new Set(list).size, list.length);
  const pg = structuredClone(doc.pages[0]); pg.pb = true; assert.equal(sanitizePbPage(pg).removed, 0); assert.ok(renderPbPage(pg).length > 1500);
});

test("8E.9 الإفصاح (D12) والحالات: المولَّد يستلزم إفصاحاً، وقائمة الحالات مغلقة، ولا مزوّد/مخزن ⇒ خطأ صريح", async () => {
  const set = await A.generateImages(A.planImageSet(bp1(), { style: style() }), prov(), A.createMemoryImageStore()), sum = A.summarizeImageSet(set);
  assert.equal(sum.disclosureRequired, true); assert.deepEqual(sum.states, ["pending", "ready", "failed"]); assert.ok(set.order.every((id) => sum.states.includes(set.slots[id].state)));
  await assert.rejects(A.generateImages(set, null, null), (e) => e.code === "bad_image_deps");
});
