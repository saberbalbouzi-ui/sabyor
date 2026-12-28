/* قارئ ZIP آمن بلا تبعيات. لا يستخرج شيئاً إلى القرص: يعيد خريطة {مسار → بايتات} بعد كل الفحوص.
   الدفاعات: قنبلة الضغط (حدود معلنة + حدود فعلية أثناء الفك)، نسبة الضغط، عدد الإدخالات، تجاوز المسار، الروابط الرمزية،
   التشفير، ZIP64 (غير مدعوم صراحةً)، تكرار الأسماء، تطابق CRC، تضارب الترويسة المحلية مع المركزية. */
import { inflateRawSync, crc32 } from "node:zlib";
import { CoreError } from "./errors.mjs";

export const ZIP_LIMITS = Object.freeze({
  maxZipBytes: 100 * 1024 * 1024,        // حجم الملف المضغوط نفسه
  maxEntries: 5000,                       // إدخالات مُستخرَجة
  maxHardEntries: 100000,                 // أي إدخالات (حتى المتجاهَلة) — يمنع تضخيم الفهرس
  maxFileBytes: 50 * 1024 * 1024,         // ملف واحد بعد الفك
  maxTotalBytes: 300 * 1024 * 1024,       // المجموع بعد الفك
  maxRatio: 200,                          // نسبة ضغط مسموحة لكل ملف (بعد حدّ أدنى للحجم)
  maxPathLen: 240, maxSegmentLen: 120,
});
export const IGNORED_PREFIXES = ["node_modules/", ".git/", "__MACOSX/", ".svn/", ".hg/"];
const IGNORED_NAMES = new Set([".DS_Store", "Thumbs.db"]);

/** يطبّع اسم إدخال ZIP إلى مسار نسبي آمن، أو يرمي. */
export function safeEntryPath(raw, lim = ZIP_LIMITS) {
  let n = String(raw);
  if (n.includes("\0")) throw new CoreError("zip_bad_path", "اسم ملف يحوي NUL");
  if (/[\u0000-\u001f\u007f]/.test(n)) throw new CoreError("zip_bad_path", "اسم ملف بأحرف تحكّم");
  n = n.replace(/\\/g, "/");
  if (n.startsWith("/") || /^[a-zA-Z]:/.test(n)) throw new CoreError("zip_path_traversal", "مسار مطلق داخل الأرشيف", { path: n.slice(0, 80) });
  const segs = n.split("/");
  const isDir = n.endsWith("/");
  const out = [];
  for (const s of segs) {
    if (s === "" || s === ".") continue;
    if (s === "..") throw new CoreError("zip_path_traversal", "محاولة تجاوز المسار (..)", { path: n.slice(0, 80) });
    if (s.length > lim.maxSegmentLen) throw new CoreError("zip_bad_path", "جزء مسار أطول من المسموح");
    out.push(s);
  }
  const p = out.join("/");
  if (p.length > lim.maxPathLen) throw new CoreError("zip_bad_path", "مسار أطول من المسموح");
  return { path: p, isDir };
}

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

function findEocd(b) {
  const min = Math.max(0, b.length - 22 - 65535);
  for (let i = b.length - 22; i >= min; i--) if (u32(b, i) === 0x06054b50) return i;
  throw new CoreError("zip_invalid", "ليس ملف ZIP صالحاً (لا سجل نهاية)");
}

/** يقرأ الفهرس المركزي فقط (بلا فك) ويعيد وصف الإدخالات. */
export function listZip(bytes, limits = {}) {
  const lim = { ...ZIP_LIMITS, ...limits };
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length > lim.maxZipBytes) throw new CoreError("zip_too_large", "الأرشيف أكبر من الحد المسموح", { limit: lim.maxZipBytes });
  if (b.length < 22) throw new CoreError("zip_invalid", "ملف أصغر من أن يكون ZIP");
  const e = findEocd(b);
  const disk = u16(b, e + 4), cdDisk = u16(b, e + 6), total = u16(b, e + 10), cdSize = u32(b, e + 12), cdOff = u32(b, e + 16);
  if (disk !== 0 || cdDisk !== 0) throw new CoreError("zip_unsupported", "أرشيف متعدّد الأجزاء غير مدعوم");
  if (total === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) throw new CoreError("zip_unsupported", "ZIP64 غير مدعوم");
  if (cdOff + cdSize > e) throw new CoreError("zip_invalid", "فهرس مركزي خارج الحدود");
  if (total > lim.maxHardEntries) throw new CoreError("zip_too_many_entries", "عدد إدخالات يفوق الحد", { limit: lim.maxHardEntries });
  const out = []; let p = cdOff;
  for (let i = 0; i < total; i++) {
    if (p + 46 > cdOff + cdSize || u32(b, p) !== 0x02014b50) throw new CoreError("zip_invalid", "فهرس مركزي تالف");
    const madeBy = u16(b, p + 4), flags = u16(b, p + 8), method = u16(b, p + 10), crc = u32(b, p + 16), csize = u32(b, p + 20), usize = u32(b, p + 24);
    const nlen = u16(b, p + 28), xlen = u16(b, p + 30), clen = u16(b, p + 32), ext = u32(b, p + 38), lho = u32(b, p + 42);
    if (p + 46 + nlen + xlen + clen > cdOff + cdSize) throw new CoreError("zip_invalid", "إدخال خارج الفهرس");
    const rawName = Buffer.from(b.subarray(p + 46, p + 46 + nlen)).toString((flags & 0x800) ? "utf8" : "latin1");
    const unixMode = (madeBy >> 8) === 3 ? (ext >>> 16) : 0;
    out.push({ rawName, flags, method, crc, csize, usize, lho, unixMode, symlink: (unixMode & 0xf000) === 0xa000, special: ![0, 0x8000, 0x4000, 0xa000].includes(unixMode & 0xf000) });
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

/** يفك الأرشيف بعد كل الفحوص. يعيد {files: Map(path→Uint8Array), skipped:{ignored,dirs}, totalBytes}. */
export function readZip(bytes, limits = {}) {
  const lim = { ...ZIP_LIMITS, ...limits };
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const entries = listZip(b, lim);
  const files = new Map(), seen = new Set();
  let total = 0, ignored = 0, dirs = 0, count = 0;
  for (const en of entries) {
    const { path, isDir } = safeEntryPath(en.rawName, lim);
    if (isDir || (en.unixMode & 0xf000) === 0x4000) { dirs++; continue; }
    if (en.symlink) throw new CoreError("zip_symlink", "رابط رمزي داخل الأرشيف مرفوض", { path });
    if (en.special) throw new CoreError("zip_special_file", "ملف خاص (جهاز/أنبوب) مرفوض", { path });
    if (en.flags & 1) throw new CoreError("zip_encrypted", "أرشيف مشفّر غير مدعوم", { path });
    if (!path) continue;
    const key = path.toLowerCase();
    if (seen.has(key)) throw new CoreError("zip_duplicate", "اسمان متطابقان داخل الأرشيف", { path });
    seen.add(key);
    const base = path.slice(path.lastIndexOf("/") + 1);
    if (IGNORED_NAMES.has(base) || IGNORED_PREFIXES.some((x) => (path + "/").startsWith(x) || path.includes("/" + x))) { ignored++; continue; }   // لا يُفكّ ولا يُحسب في الحجم
    if (en.csize === 0xffffffff || en.usize === 0xffffffff) throw new CoreError("zip_unsupported", "ZIP64 غير مدعوم", { path });
    if (++count > lim.maxEntries) throw new CoreError("zip_too_many_entries", "عدد الملفات يفوق الحد", { limit: lim.maxEntries });
    if (en.usize > lim.maxFileBytes) throw new CoreError("zip_file_too_large", "ملف أكبر من الحد", { path, limit: lim.maxFileBytes });
    if (en.usize > 65536 && en.csize > 0 && en.usize / en.csize > lim.maxRatio) throw new CoreError("zip_bomb", "نسبة ضغط مشبوهة", { path });
    if (total + en.usize > lim.maxTotalBytes) throw new CoreError("zip_bomb", "المجموع بعد الفك يفوق الحد", { limit: lim.maxTotalBytes });
    if (en.method !== 0 && en.method !== 8) throw new CoreError("zip_unsupported", "طريقة ضغط غير مدعومة", { path });
    const o = en.lho;
    if (o + 30 > b.length || u32(b, o) !== 0x04034b50) throw new CoreError("zip_invalid", "ترويسة محلية تالفة", { path });
    const nlen = u16(b, o + 26), xlen = u16(b, o + 28), start = o + 30 + nlen + xlen;
    if (Buffer.from(b.subarray(o + 30, o + 30 + nlen)).toString((en.flags & 0x800) ? "utf8" : "latin1") !== en.rawName) throw new CoreError("zip_invalid", "اسم الترويسة المحلية يخالف الفهرس", { path });
    if (start + en.csize > b.length) throw new CoreError("zip_invalid", "بيانات خارج حدود الملف", { path });
    const raw = b.subarray(start, start + en.csize);
    let data;
    if (en.method === 0) {
      if (en.csize !== en.usize) throw new CoreError("zip_invalid", "حجم مخزَّن غير متطابق", { path });
      data = raw;
    } else {
      try { data = inflateRawSync(raw, { maxOutputLength: Math.min(en.usize, lim.maxFileBytes) + 1 }); }
      catch (e) { throw new CoreError(/larger than|maxOutputLength|Cannot create a Buffer/i.test(String(e?.message)) ? "zip_bomb" : "zip_invalid", "تعذّر فك الملف (تالف أو أكبر من المعلَن)", { path }); }
    }
    if (data.length !== en.usize) throw new CoreError("zip_invalid", "الحجم الفعلي يخالف المعلَن", { path });
    if ((crc32(data) >>> 0) !== en.crc) throw new CoreError("zip_crc", "فشل فحص CRC (ملف تالف أو متلاعَب به)", { path });
    total += data.length;
    files.set(path, new Uint8Array(data.buffer, data.byteOffset, data.length));
  }
  return { files, skipped: { ignored, dirs }, totalBytes: total, entries: entries.length };
}
