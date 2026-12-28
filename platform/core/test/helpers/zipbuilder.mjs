/* بنّاء ZIP للاختبار فقط: يدعم تلاعباً متعمَّداً (روابط رمزية، أحجام كاذبة، CRC خاطئ، أسماء خبيثة) لفحص الدفاعات. */
import { deflateRawSync, crc32 } from "node:zlib";
const w16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n & 0xffff); return b; };
const w32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
/** entries: [{name, data(Buffer|string), store?, mode?(unix), flags?, crc?, usize?, csize?, rawData?}] */
export function makeZip(entries) {
  const locals = [], centrals = []; let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8"), data = Buffer.from(e.data ?? "");
    const comp = e.rawData ?? (e.store ? data : deflateRawSync(data));
    const crc = e.crc ?? crc32(data), usize = e.usize ?? data.length, csize = e.csize ?? comp.length, method = e.store ? 0 : 8, flags = (e.flags ?? 0) | 0x800;
    const lh = Buffer.concat([w32(0x04034b50), w16(20), w16(flags), w16(method), w16(0), w16(0x21), w32(crc), w32(csize), w32(usize), w16(name.length), w16(0), name, comp]);
    const mode = e.mode ?? (e.name.endsWith("/") ? 0o040755 : 0o100644);
    const ch = Buffer.concat([w32(0x02014b50), w16((3 << 8) | 20), w16(20), w16(flags), w16(method), w16(0), w16(0x21), w32(crc), w32(csize), w32(usize), w16(name.length), w16(0), w16(0), w16(0), w16(0), w32((mode << 16) >>> 0), w32(off), name]);
    locals.push(lh); centrals.push(ch); off += lh.length;
  }
  const cd = Buffer.concat(centrals), eocd = Buffer.concat([w32(0x06054b50), w16(0), w16(0), w16(entries.length), w16(entries.length), w32(cd.length), w32(off), w16(0)]);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}
export const zipOf = (obj) => makeZip(Object.entries(obj).map(([name, data]) => ({ name, data })));
