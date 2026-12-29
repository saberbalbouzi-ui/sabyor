/* كاتب ZIP صغير (deflate) بلا اعتماديات: يحوّل ملفات الموقع المُصرَّفة إلى حزمة تقبلها importProject نفسها.
   الترتيب أبجدي والتاريخ ثابت ⇒ المخرج حتمي لنفس المدخلات (يسهّل المقارنة بين النشرات). */
import { deflateRawSync, crc32 } from "node:zlib";
const w16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n & 0xffff); return b; };
const w32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
/** files: Map<string, Uint8Array|string> أو كائن {path: data} */
export function buildZip(files) {
  const ent = files instanceof Map ? [...files] : Object.entries(files);
  ent.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const locals = [], centrals = []; let off = 0;
  for (const [path, d] of ent) {
    const name = Buffer.from(String(path), "utf8"), data = Buffer.from(typeof d === "string" ? d : d), comp = deflateRawSync(data), crc = crc32(data);
    const lh = Buffer.concat([w32(0x04034b50), w16(20), w16(0x800), w16(8), w16(0), w16(0x21), w32(crc), w32(comp.length), w32(data.length), w16(name.length), w16(0), name, comp]);
    const ch = Buffer.concat([w32(0x02014b50), w16((3 << 8) | 20), w16(20), w16(0x800), w16(8), w16(0), w16(0x21), w32(crc), w32(comp.length), w32(data.length), w16(name.length), w16(0), w16(0), w16(0), w16(0), w32(0o100644 << 16), w32(off), name]);
    locals.push(lh); centrals.push(ch); off += lh.length;
  }
  const cd = Buffer.concat(centrals), eocd = Buffer.concat([w32(0x06054b50), w16(0), w16(0), w16(ent.length), w16(ent.length), w32(cd.length), w32(off), w16(0)]);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}
