/* مسار الصور المحلي (8E): رمز أسلوب موحّد للموقع + مواضع صور بحالات pending/ready/failed + ربط صور العميل + توليد عبر مزوّد مُمرَّر + إعادة توليد صورة واحدة.
   نقي: لا شبكة ولا مفتاح ولا قراءة بيئة؛ المزوّد والمخزن يُمرَّران (الحقيقيان لاحقاً في المرحلة 9). لا يُعرَض أي مرجع لصورة غير جاهزة (لا صور مكسورة).
   D10 التخزين web-media بمرجع قانوني m<hash16>؛ D11-D13: سياسة المحتوى والتوقيت والحالات كما في image-brief.mjs. */
import { CoreError } from "../errors.mjs";
import { createHash } from "node:crypto";
import { IMAGE_FIXED_CONSTRAINTS, IMAGE_STATES, IMAGE_STYLES, isCanonicalImageRef, validateImageBrief } from "./image-brief.mjs";
import { IMAGE_POLICY } from "./manifest.mjs";
import { blueprintToDocument } from "../blueprint.mjs";

export const IMAGE_SET_VERSION = 1;
export const GALLERY_DEFAULT_COUNT = 4, MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const VARIATIONS = Object.freeze(["wide view", "close-up detail", "other angle", "atmosphere"]);
/** اتجاه التصميم ⇒ أسلوب صور موحّد للموقع كله (يتغلّب على look المختلف الذي يقترحه النموذج لكل صورة ليبقى الموقع متناسقاً). */
const STYLE_BY_DIRECTION = Object.freeze({
  classic: { look: "photo", mood: "natural light, calm" }, editorial: { look: "photo", mood: "soft contrast, airy" },
  modern: { look: "minimal", mood: "clean, bright" }, soft: { look: "illustration", mood: "gentle, warm tones" }, bold: { look: "abstract", mood: "high contrast, vivid" },
});
const bad = (code, m) => { throw new CoreError(code, m); };
const hex = (v) => (/^#[0-9a-f]{6}$/i.test(String(v ?? "")) ? String(v).toLowerCase() : null);

export function deriveImageStyle({ design = null, palette = null } = {}) {
  const d = STYLE_BY_DIRECTION[design?.direction] || STYLE_BY_DIRECTION.classic, pal = design?.palette || palette || {};
  return Object.freeze({ version: 1, look: d.look, mood: d.mood, palette: [hex(pal.primary), hex(pal.accent)].filter(Boolean) });
}
/** موجّه الموضع ≤300: القيود الثابتة أولاً ثم الموضوع (يُقصّ هو أولاً) ثم رمز الأسلوب (mood+palette) ثم look/aspect؛ فلا يقصّ الاقتطاع الأسلوب الموحّد. */
export function composeSlotPrompt(brief, style, variation = "", max = 300) {
  const head = IMAGE_FIXED_CONSTRAINTS, seg = ` Mood: ${style.mood}.${style.palette?.length ? " Palette: " + style.palette.join(" ") + "." : ""}`, tail = ` Look: ${style.look}. Aspect ratio ${brief.aspect}.`;
  const room = Math.max(0, max - head.length - seg.length - tail.length - 2);
  let subj = `${brief.subject}${variation ? ", " + variation : ""}`; if (subj.length > room) { subj = subj.slice(0, room); const sp = subj.lastIndexOf(" "); if (sp > room * 0.6) subj = subj.slice(0, sp); }
  return `${head} ${subj.trim()}.${seg}${tail}`.slice(0, max);
}

/** يبني مجموعة مواضع الصور من مخطط Architect (imageBrief لكل قسم يدعم صورة). معرض الصور يتفرّع إلى عدة مواضع (الحد الكلي IMAGE_POLICY.maxPerSite). */
export function planImageSet(blueprint, { style, galleryCount = GALLERY_DEFAULT_COUNT, max = IMAGE_POLICY.maxPerSite } = {}) {
  if (!style || !IMAGE_STYLES.includes(style.look)) bad("bad_image_style", "أسلوب صور غير صالح");
  const slots = {}, order = [], skipped = []; let n = 0;
  (blueprint?.pages || []).forEach((pg, pi) => (pg.sections || []).forEach((s, si) => {
    if (!s.imageBrief) return; const v = validateImageBrief(s.imageBrief); if (!v.ok) return;
    const where = `pages[${pi}].sections[${si}]`, count = s.kind === "gallery" ? Math.max(1, Math.min(8, galleryCount)) : 1;
    for (let k = 0; k < count; k++) {
      const id = count > 1 ? `${where}#${k + 1}` : where;
      if (n >= max) { skipped.push({ id, reason: "over_limit" }); continue; }
      const variation = count > 1 ? VARIATIONS[k % VARIATIONS.length] : "";
      slots[id] = Object.freeze({ id, where, page: pg.slug, kind: s.kind, purpose: v.brief.purpose, brief: v.brief, alt: v.brief.alt, prompt: composeSlotPrompt(v.brief, style, variation), state: "pending", source: "generated", ref: null, error: null, attempts: 0 });
      order.push(id); n++;
    }
  }));
  return Object.freeze({ v: IMAGE_SET_VERSION, style, max, order, slots: Object.freeze(slots), skipped });
}
const withSlot = (set, id, patch) => Object.freeze({ ...set, slots: Object.freeze({ ...set.slots, [id]: Object.freeze({ ...set.slots[id], ...patch }) }) });

/** ربط صور العميل: مرجع قانوني فقط (لا روابط خارجية). الأولوية لموضع بالغرض نفسه ثم أول موضع متاح؛ الموضع المربوط جاهز فوراً بلا توليد ولا تكلفة. */
export function bindClientImages(set, images) {
  let cur = set; const unbound = [];
  for (const im of Array.isArray(images) ? images : []) {
    if (!isCanonicalImageRef(im?.ref)) bad("bad_image_ref", "صورة العميل يجب أن تكون مرجعاً قانونياً من مخزن الوسائط (لا روابط خارجية)");
    const free = cur.order.filter((id) => cur.slots[id].state === "pending" && cur.slots[id].source === "generated");
    const id = free.find((x) => im.purpose && cur.slots[x].purpose === im.purpose) || free[0];
    if (!id) { unbound.push(im.ref); continue; }
    cur = withSlot(cur, id, { state: "ready", source: "client", ref: im.ref, alt: String(im.alt || cur.slots[id].alt).slice(0, 120), error: null });
  }
  return Object.freeze({ ...cur, unbound });
}

const MAGIC = { "image/png": [0x89, 0x50, 0x4e, 0x47], "image/jpeg": [0xff, 0xd8, 0xff], "image/gif": [0x47, 0x49, 0x46, 0x38] }, EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
const isImage = (b, mime) => (b instanceof Uint8Array) && b.length > 8 && b.length <= MAX_IMAGE_BYTES && EXT[mime] && (mime === "image/webp" ? (b[0] === 0x52 && b[8] === 0x57) : MAGIC[mime].every((x, i) => b[i] === x));
/** مخزن ذاكرة محلي (الاختبار/المحاكاة): مرجع قانوني من بصمة المحتوى؛ نفس البايتات ⇒ نفس المرجع. */
export function createMemoryImageStore() {
  const files = new Map(), puts = [];
  return { files, puts, async put(bytes, { mime }) { const ref = `assets/img/pages/m${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.${EXT[mime]}`; puts.push(ref); files.set(ref, bytes); return { ref }; } };
}
async function produce(slot, provider, store) {
  let r; try { r = await provider.generate({ prompt: slot.prompt, aspect: slot.brief.aspect, slot: slot.id }); } catch (e) { return { error: String(e?.code || "provider_error").slice(0, 40) }; }
  if (!r || r.blockReason) return { error: "provider_blocked" };
  if (!isImage(r.bytes, r.mime)) return { error: "bad_image" };
  let put; try { put = await store.put(r.bytes, { mime: r.mime }); } catch { return { error: "storage_failed" }; }
  return isCanonicalImageRef(put?.ref) ? { ref: put.ref } : { error: "bad_ref" };
}
/** يولّد الصور المعلّقة (أو `only`) واحدة واحدة؛ فشل صورة لا يُسقط البقية ولا يرمي: تصير failed بسبب معلن. */
export async function generateImages(set, provider, store, { only = null } = {}) {
  if (!provider?.generate || !store?.put) bad("bad_image_deps", "مزوّد صور ومخزن مطلوبان");
  let cur = set;
  for (const id of cur.order) {
    const s = cur.slots[id]; if (only && !only.includes(id)) continue; if (s.state === "ready" || s.source === "client") continue;
    const r = await produce(s, provider, store);
    cur = withSlot(cur, id, r.ref ? { state: "ready", ref: r.ref, error: null, attempts: s.attempts + 1 } : { state: "failed", error: r.error, attempts: s.attempts + 1 });
  }
  return cur;
}
/** إعادة توليد صورة واحدة فقط: غيرها لا يُلمس (نفس الكائنات والمراجع، ولا استدعاء مزوّد/مخزن لها). فشل الإعادة يُبقي الصورة السابقة جاهزة. صورة العميل محميّة. */
export async function regenerateImage(set, id, provider, store, { subject = null } = {}) {
  const s = set.slots[id]; if (!s) bad("unknown_slot", "موضع صورة غير معروف");
  if (s.source === "client") bad("client_image_protected", "صورة العميل لا تُستبدَل بتوليد");
  const slot = subject ? { ...s, prompt: composeSlotPrompt({ ...s.brief, subject: String(subject).slice(0, 160) }, set.style) } : s, r = await produce(slot, provider, store);
  if (r.ref) return withSlot(set, id, { state: "ready", ref: r.ref, error: null, attempts: s.attempts + 1, prompt: slot.prompt });
  return withSlot(set, id, s.ref ? { lastError: r.error, attempts: s.attempts + 1 } : { state: "failed", error: r.error, attempts: s.attempts + 1 });
}

export const readySlots = (set) => set.order.map((id) => set.slots[id]).filter((s) => s.state === "ready" && isCanonicalImageRef(s.ref));
/** يُطبَّق على المخطط: الجاهزة فقط تصل المستند (لا مرجع معلّق/فاشل ⇒ لا صور مكسورة)، ويُعاد المستند عبر blueprintToDocument الحقيقي. */
export function documentFromImageSet(blueprint, set, { rng, design = null } = {}) {
  const images = {}, ok = new Map(readySlots(set).map((s) => [s.id, s]));
  const pages = blueprint.pages.map((pg, pi) => ({ ...pg, sections: pg.sections.map((s, si) => {
    const where = `pages[${pi}].sections[${si}]`;
    if (s.kind === "gallery") { const list = set.order.filter((id) => set.slots[id].where === where && ok.has(id)); for (const id of list) images[id] = ok.get(id).ref; return { ...s, gallery: list.map((id) => ({ prompt: id, alt: ok.get(id).alt })) }; }
    if (ok.has(where)) { images[where] = ok.get(where).ref; return { ...s, image: { prompt: where, alt: ok.get(where).alt } }; }
    return s;
  }) }));
  return blueprintToDocument({ ...blueprint, pages }, { rng, images, design });
}
/** ملخص للواجهة/الإفصاح (D12): المولَّد يُفصَح عنه، وصور العميل لا. */
export function summarizeImageSet(set) {
  const by = { pending: 0, ready: 0, failed: 0 }, slots = set.order.map((id) => set.slots[id]); for (const s of slots) by[s.state]++;
  const generated = slots.filter((s) => s.state === "ready" && s.source === "generated").length;
  return { total: slots.length, ...by, generated, client: slots.filter((s) => s.source === "client").length, disclosureRequired: generated > 0, states: IMAGE_STATES, skipped: set.skipped.length, unbound: (set.unbound || []).length };
}
