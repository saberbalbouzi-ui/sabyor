/* كاتب ZIP حقيقي (deflate + CRC32) لتمرير المشروع المستورد إلى خط الأنابيب الموجود كأنه رفع عادي. لا يكتب على القرص. UTF-8، ملفات عادية فقط. */
import { deflateRawSync, crc32 } from "node:zlib";
import { CoreError } from "../errors.mjs";
const w16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n & 0xffff); return b; };
const w32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
/** files: Map<string,Uint8Array|string> | Object. يعيد Uint8Array. */
export function toZip(files) {
  const entries = (files instanceof Map ? [...files] : Object.entries(files)).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));   // ترتيب ثابت ⇒ مخرج حتمي
  if (entries.length > 65000) throw new CoreError("zip_too_many_entries", "ملفات كثيرة لحزمة واحدة");
  const locals = [], centrals = []; let off = 0;
  for (const [path, data0] of entries) {
    const name = Buffer.from(String(path), "utf8"), data = Buffer.from(typeof data0 === "string" ? Buffer.from(data0, "utf8") : data0);
    if (!name.length || name.length > 60000) throw new CoreError("zip_bad_path", "اسم ملف غير صالح");
    const store = data.length < 64, comp = store ? data : deflateRawSync(data), crc = crc32(data), method = store ? 0 : 8, flags = 0x800;
    if (data.length >= 0xffffffff || off >= 0xfffffff0) throw new CoreError("zip_too_large", "حزمة أكبر من حدّ ZIP");
    const lh = Buffer.concat([w32(0x04034b50), w16(20), w16(flags), w16(method), w16(0), w16(0x21), w32(crc), w32(comp.length), w32(data.length), w16(name.length), w16(0), name, comp]);
    const ch = Buffer.concat([w32(0x02014b50), w16((3 << 8) | 20), w16(20), w16(flags), w16(method), w16(0), w16(0x21), w32(crc), w32(comp.length), w32(data.length), w16(name.length), w16(0), w16(0), w16(0), w16(0), w32((0o100644 << 16) >>> 0), w32(off), name]);
    locals.push(lh); centrals.push(ch); off += lh.length;
  }
  const cd = Buffer.concat(centrals), eocd = Buffer.concat([w32(0x06054b50), w16(0), w16(0), w16(entries.length), w16(entries.length), w32(cd.length), w32(off), w16(0)]);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}
