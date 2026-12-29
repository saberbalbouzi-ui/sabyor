/* قارئ تفريغ MySQL/MariaDB (mysqldump/phpMyAdmin/Duplicator) للجداول اللازمة فقط. لا ينفّذ SQL إطلاقاً: يفكّ أسطر CREATE TABLE وINSERT نصّياً.
   لا يقرأ جدول المستخدمين إطلاقاً (خصوصية: لا كلمات مرور/بريد). كل الجداول الأخرى تُتجاهل دون فكّ قيمها. الأخطاء تُحصى ولا تُسكَت. */
import { gunzipSync } from "node:zlib";
import { CoreError } from "../errors.mjs";

export const DUMP_LIMITS = Object.freeze({ maxBytes: 400 * 1024 * 1024, maxRows: 2_000_000 });
const WANT = ["posts", "postmeta", "terms", "term_taxonomy", "term_relationships", "options", "comments"];
const ESC = { 0: "\0", b: "\b", n: "\n", r: "\r", t: "\t", Z: "\x1a" };

export function decodeDump(bytes, limits = {}) {
  const L = { ...DUMP_LIMITS, ...limits }; let u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8[0] === 0x1f && u8[1] === 0x8b) { try { u8 = new Uint8Array(gunzipSync(u8, { maxOutputLength: L.maxBytes })); } catch (e) { throw new CoreError("dump_bad_gzip", "ملف .gz تالف أو أكبر من الحد"); } }
  if (u8.length > L.maxBytes) throw new CoreError("dump_too_large", "تفريغ قاعدة البيانات أكبر من الحد", { limit: L.maxBytes });
  return new TextDecoder("utf-8").decode(u8);
}

/** يقرأ قيم صف ‎(..),(..)‎ ابتداءً من idx (يشير إلى '(' أو ما قبلها). يعيد {rows, end} */
function parseTuples(s, idx, maxRows, onRow) {
  let i = idx, n = s.length, rows = 0;
  while (i < n) {
    while (i < n && s[i] !== "(" && s[i] !== ";") i++;
    if (i >= n || s[i] === ";") break;
    i++; const vals = [];
    for (;;) {
      while (i < n && (s[i] === " " || s[i] === "\t")) i++;
      const c = s[i];
      if (c === "'") {
        i++; let buf = "", start = i;
        for (;;) {
          const q = s.indexOf("'", i), b = s.indexOf("\\", i);
          if (q < 0) throw new CoreError("dump_parse", "نص غير مغلق في التفريغ");
          if (b >= 0 && b < q) { buf += s.slice(start, b); const ch = s[b + 1]; buf += ESC[ch] !== undefined ? ESC[ch] : ch; i = b + 2; start = i; continue; }
          if (s[q + 1] === "'") { buf += s.slice(start, q + 1); i = q + 2; start = i; continue; }
          buf += s.slice(start, q); i = q + 1; break;
        }
        vals.push(buf);
      } else if (c === "N" && s.startsWith("NULL", i)) { vals.push(null); i += 4; }
      else if (c === "0" && s[i + 1] === "x") { let j = i + 2; while (/[0-9a-fA-F]/.test(s[j] || "")) j++; const hex = s.slice(i + 2, j); try { vals.push(Buffer.from(hex.length % 2 ? "0" + hex : hex, "hex").toString("utf8")); } catch { vals.push(""); } i = j; }
      else if (c === "_") { const m = /^_[a-z0-9]+\s*/i.exec(s.slice(i, i + 24)); i += m ? m[0].length : 1; continue; }
      else { let j = i; while (j < n && s[j] !== "," && s[j] !== ")") j++; vals.push(s.slice(i, j).trim()); i = j; }
      while (i < n && (s[i] === " " || s[i] === "\t")) i++;
      if (s[i] === ",") { i++; continue; }
      if (s[i] === ")") { i++; break; }
      throw new CoreError("dump_parse", "صف تفريغ غير صالح");
    }
    onRow(vals); if (++rows > maxRows) throw new CoreError("dump_rows_limit", "عدد الصفوف يفوق الحد");
    while (i < n && (s[i] === " " || s[i] === "\t" || s[i] === "\n" || s[i] === "\r")) i++;
    if (s[i] === ",") { i++; continue; } break;
  }
  return i;
}

/** @returns {{prefix:string, tables:Object<string,Object[]>, stats:{statements:number, rows:number, skippedTables:number, errors:number}}} */
export function parseDump(text, limits = {}) {
  const L = { ...DUMP_LIMITS, ...limits }; const cols = new Map(), tablesRaw = new Map(), stats = { statements: 0, rows: 0, skippedTables: 0, errors: 0, errorSamples: [] };
  let pos = 0; const n = text.length, relevant = (name) => { for (const w of WANT) if (name.endsWith("_" + w) || name === w) return w; return null; };
  // 1) prefix: الجدول الذي ينتهي بـ_posts ويحوي post_content (لا نمط متعدد المواقع — يُبلَّغ)
  const createRe = /CREATE TABLE (?:IF NOT EXISTS )?`([^`]+)`\s*\(([\s\S]*?)\n\)\s*(?:ENGINE|;|DEFAULT)/g; let m;
  while ((m = createRe.exec(text))) { const cl = []; for (const line of m[2].split("\n")) { const c = /^\s*`([^`]+)`/.exec(line); if (c) cl.push(c[1]); } cols.set(m[1], cl); }
  let prefix = null; for (const [t, cl] of cols) if (t.endsWith("_posts") && cl.includes("post_content") && cl.includes("post_type")) { prefix = t.slice(0, -"posts".length); break; }
  const multisite = [...cols.keys()].some((t) => /_\d+_posts$/.test(t));
  // 2) INSERT سطراً سطراً (mysqldump يضع كل INSERT في سطر واحد)
  while (pos < n) {
    let e = text.indexOf("\n", pos); if (e < 0) e = n;
    if (text.charCodeAt(pos) === 73 /* I */ && text.startsWith("INSERT ", pos)) {
      const head = /^INSERT (?:IGNORE )?INTO `([^`]+)`\s*(\([^)]*\))?\s*VALUES\s*/i.exec(text.slice(pos, pos + 4096));
      if (head) {
        const tname = head[1], logical = prefix && tname.startsWith(prefix) ? relevant(tname.slice(prefix.length)) : null;
        if (logical && tname === prefix + logical) {
          stats.statements++;
          const colList = head[2] ? head[2].slice(1, -1).split(",").map((x) => x.trim().replace(/`/g, "")) : cols.get(tname) || null;
          if (!colList) { stats.errors++; if (stats.errorSamples.length < 3) stats.errorSamples.push(`no columns for ${logical}`); }
          else {
            let end = e; // قد يمتد INSERT لعدة أسطر إن كانت القيم تحوي سطراً جديداً حرفياً: نمدّ حتى ";" في نهاية سطر
            while (end < n && !text.slice(Math.max(pos, end - 4), end).trimEnd().endsWith(";")) { const nx = text.indexOf("\n", end + 1); end = nx < 0 ? n : nx; if (end - pos > 80 * 1024 * 1024) break; }
            const arr = tablesRaw.get(logical) || []; tablesRaw.set(logical, arr);
            try { parseTuples(text.slice(pos + head[0].length, end), 0, L.maxRows - stats.rows, (vals) => { const o = {}; for (let k = 0; k < colList.length; k++) o[colList[k]] = vals[k] ?? null; arr.push(o); stats.rows++; }); }
            catch (err) { stats.errors++; if (stats.errorSamples.length < 3) stats.errorSamples.push(String(err.message).slice(0, 80)); }
            e = end;
          }
        } else stats.skippedTables++;
      }
    }
    pos = e + 1;
  }
  return { prefix, multisite, tables: Object.fromEntries(WANT.map((w) => [w, tablesRaw.get(w) || []])), stats };
}

/** PHP unserialize مصغّر: مصفوفات/نصوص/أعداد/منطقي/NULL فقط. الكائنات تُرفَض (لا تنفيذ، لا مفعّلات). */
export function phpUnserialize(str, maxDepth = 12) {
  const s = String(str ?? ""), buf = Buffer.from(s, "utf8"); let p = 0;
  const readUntil = (ch) => { const e = buf.indexOf(ch, p); if (e < 0) throw new Error("bad"); const v = buf.toString("utf8", p, e); p = e + 1; return v; };
  const val = (d) => {
    if (d > maxDepth) throw new Error("depth");
    const t = String.fromCharCode(buf[p]); p += 2;
    if (t === "N") return null;
    if (t === "b") return readUntil(0x3b) === "1";
    if (t === "i") return parseInt(readUntil(0x3b), 10);
    if (t === "d") return parseFloat(readUntil(0x3b));
    if (t === "s") { const len = parseInt(readUntil(0x3a), 10); p += 1; const v = buf.toString("utf8", p, p + len); p += len + 2; return v; }
    if (t === "a") { const cnt = parseInt(readUntil(0x3a), 10); p += 1; const o = {}; for (let k = 0; k < cnt; k++) { const key = val(d + 1), v = val(d + 1); o[key] = v; } p += 1; return o; }
    throw new Error("unsupported");
  };
  try { return val(0); } catch { return null; }
}
export const phpStrings = (str) => [...String(str ?? "").matchAll(/s:\d+:"([^"]*)";/g)].map((m) => m[1]);
