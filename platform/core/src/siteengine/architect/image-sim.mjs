/* مزوّد صور محاكى موسوم `simulated-image-fixture`: يولّد PNG صالحاً حتمياً (تدرّج لوني من بصمة الموجّه) بلا شبكة ولا مفتاح.
   ليس صورة من نموذج حقيقي ولا دليلاً على جودة أي توليد: للاختبار المحلي فقط، وبحارس بيئة كمزوّد النص المحاكى (testMode + علامة صريحة + خارج الإنتاج). */
import { createHash } from "node:crypto";
import { CoreError } from "../errors.mjs";

export const SIM_IMAGE_ID = "simulated-image-fixture";
export const SIM_IMAGE_BADGE = Object.freeze({ ar: "محاكاة — ليست صورة مولَّدة بنموذج", fr: "Simulation — pas une image générée par un modèle", en: "Simulated — not a model-generated image" });
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const u32 = (n) => Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const cat = (...a) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const chunk = (type, data) => { const t = Uint8Array.from(type, (c) => c.charCodeAt(0)), body = cat(t, data); return cat(u32(data.length), body, u32(crc32(body))); };
/** PNG RGB بكتل deflate «مخزَّنة» (بلا ضغط) ⇒ بلا zlib؛ الحجم الخام ≤ 4MB (حارس). */
export function encodePng(w, h, pixel) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || h * (1 + w * 3) > 4 * 1024 * 1024) throw new CoreError("sim_image_size", "أبعاد PNG المحاكى خارج الحد");
  const raw = new Uint8Array(h * (1 + w * 3)); let p = 0;
  for (let y = 0; y < h; y++) { raw[p++] = 0; for (let x = 0; x < w; x++) { const [r, g, b] = pixel(x, y); raw[p++] = r; raw[p++] = g; raw[p++] = b; } }
  let a = 1, b2 = 0; for (const x of raw) { a = (a + x) % 65521; b2 = (b2 + a) % 65521; }
  const blocks = [Uint8Array.of(0x78, 0x01)];
  for (let o = 0; o < raw.length; o += 65535) { const n = Math.min(65535, raw.length - o), last = o + n >= raw.length ? 1 : 0; blocks.push(Uint8Array.of(last, n & 255, n >> 8, ~n & 255, (~n >> 8) & 255), raw.subarray(o, o + n)); }
  blocks.push(u32(((b2 << 16) | a) >>> 0));
  return cat(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), chunk("IHDR", cat(u32(w), u32(h), Uint8Array.of(8, 2, 0, 0, 0))), chunk("IDAT", cat(...blocks)), chunk("IEND", new Uint8Array(0)));
}
/** script: مصفوفة أوصاف بالترتيب (الأخير يتكرر) أو دالة (callIndex, req): {ok:true} | {throw:"code"} | {blockReason} | {bytes,mime} (لاختبار مخرجات تالفة). */
export function createSimulatedImageProvider({ testMode, env, script = [{ ok: true }], size = [24, 24] } = {}) {
  if (testMode !== true || !env || typeof env !== "object" || env.SABYOR_ALLOW_SIMULATION !== "1" || env.SABYOR_ENV === "production") throw new CoreError("simulation_forbidden", "مزوّد الصور المحاكى مسموح في وضع الاختبار المحلي فقط");
  const calls = []; let n = 0;
  return Object.freeze({
    id: SIM_IMAGE_ID, simulated: true, calls,
    async generate(req) {
      calls.push({ n, slot: req?.slot, promptLen: String(req?.prompt ?? "").length, aspect: req?.aspect });
      const d = typeof script === "function" ? script(n, req) : script[Math.min(n, script.length - 1)]; n++;
      if (d?.throw) throw new CoreError(String(d.throw), "simulated");
      if (d?.blockReason) return { blockReason: String(d.blockReason), model: SIM_IMAGE_ID };
      if (d?.bytes) return { bytes: d.bytes, mime: d.mime || "image/png", model: SIM_IMAGE_ID };
      const h = createHash("sha256").update(String(req?.prompt ?? "") + "|" + n).digest(), c1 = [h[0], h[1], h[2]], c2 = [h[3], h[4], h[5]];
      return { bytes: encodePng(size[0], size[1], (x, y) => c1.map((v, i) => Math.round(v + (c2[i] - v) * ((x / size[0] + y / size[1]) / 2)))), mime: "image/png", model: SIM_IMAGE_ID };
    },
  });
}
