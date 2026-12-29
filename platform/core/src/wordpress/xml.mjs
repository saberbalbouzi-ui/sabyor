/* قارئ XML صلب بلا تبعيات لملفات WXR وخرائط الموقع. لا يحلّ كيانات خارجية ولا يوسّع كيانات مخصّصة أبداً (XXE / Billion Laughs مستحيلان):
   أي <!ENTITY أو DOCTYPE بمجموعة داخلية يُرفَض. حدود صريحة: عمق، عدد عقد، حجم. التحليل تكراري (بلا recursion) فلا تجاوز مكدّس.
   الناتج: عقدة {name, attrs, children, text}؛ text هو النص المباشر المجمَّع (CDATA يُدمج). */
import { CoreError } from "../errors.mjs";

export const XML_LIMITS = Object.freeze({ maxBytes: 200 * 1024 * 1024, maxDepth: 128, maxNodes: 3_000_000, maxAttrs: 64 });
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export function decodeEntities(s) {
  if (s.indexOf("&") < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g, (m, g) => {
    if (g[0] !== "#") return ENT[g];
    const cp = g[1] === "x" || g[1] === "X" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
    if (!Number.isFinite(cp) || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) || (cp < 32 && cp !== 9 && cp !== 10 && cp !== 13) || cp === 0xfffe || cp === 0xffff) return "";
    return String.fromCodePoint(cp);
  });
}
const ATTR_RE = /([^\s=\/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

export function parseXml(input, limits = {}) {
  const L = { ...XML_LIMITS, ...limits };
  let s = typeof input === "string" ? input : new TextDecoder("utf-8").decode(input);
  if (s.length > L.maxBytes) throw new CoreError("xml_too_large", "ملف XML أكبر من الحد", { limit: L.maxBytes });
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  if (/<!ENTITY/i.test(s) || /<!DOCTYPE[^>\[]*\[/i.test(s)) throw new CoreError("xml_dtd_forbidden", "تعريفات DTD/ENTITY ممنوعة (حماية XXE)");
  const root = { name: "#root", attrs: {}, children: [], text: "" }, stack = [root]; let i = 0, nodes = 0; const n = s.length;
  while (i < n) {
    const lt = s.indexOf("<", i);
    const cur = stack[stack.length - 1];
    if (lt < 0) { if (stack.length > 1) throw new CoreError("xml_unclosed", "XML غير مكتمل"); break; }
    if (lt > i && stack.length > 1) { const t = s.slice(i, lt); if (t.trim() || cur.children.length === 0) cur.text += decodeEntities(t); }
    i = lt;
    if (s.startsWith("<!--", i)) { const e = s.indexOf("-->", i + 4); if (e < 0) throw new CoreError("xml_unclosed", "تعليق غير مغلق"); i = e + 3; continue; }
    if (s.startsWith("<![CDATA[", i)) { const e = s.indexOf("]]>", i + 9); if (e < 0) throw new CoreError("xml_unclosed", "CDATA غير مغلق"); if (stack.length > 1) cur.text += s.slice(i + 9, e); i = e + 3; continue; }
    if (s.startsWith("<?", i)) { const e = s.indexOf("?>", i + 2); if (e < 0) throw new CoreError("xml_unclosed", "PI غير مغلق"); i = e + 2; continue; }
    if (s.startsWith("<!", i)) { const e = s.indexOf(">", i + 2); if (e < 0) throw new CoreError("xml_unclosed", "DOCTYPE غير مغلق"); i = e + 1; continue; }
    if (s[i + 1] === "/") {
      const e = s.indexOf(">", i + 2); if (e < 0) throw new CoreError("xml_unclosed", "وسم إغلاق ناقص");
      const name = s.slice(i + 2, e).trim();
      if (stack.length < 2 || stack[stack.length - 1].name !== name) throw new CoreError("xml_mismatch", `وسم إغلاق غير متطابق: ${name.slice(0, 40)}`);
      stack.pop(); i = e + 1; continue;
    }
    // وسم فتح: البحث عن '>' مع احترام علامات الاقتباس داخل السمات
    let j = i + 1, q = null; while (j < n) { const c = s[j]; if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === ">") break; j++; }
    if (j >= n) throw new CoreError("xml_unclosed", "وسم فتح غير مغلق");
    let inner = s.slice(i + 1, j), self = false; if (inner.endsWith("/")) { self = true; inner = inner.slice(0, -1); }
    const sp = inner.search(/[\s]/), name = (sp < 0 ? inner : inner.slice(0, sp)).trim();
    if (!name || /[<"'=]/.test(name)) throw new CoreError("xml_bad_tag", "اسم وسم غير صالح");
    const attrs = {}; if (sp >= 0) { let c = 0; ATTR_RE.lastIndex = 0; let m; const rest = inner.slice(sp); while ((m = ATTR_RE.exec(rest))) { if (++c > L.maxAttrs) throw new CoreError("xml_limits", "سمات كثيرة"); attrs[m[1]] = decodeEntities(m[2] ?? m[3] ?? ""); } }
    if (++nodes > L.maxNodes) throw new CoreError("xml_limits", "عدد العقد يفوق الحد");
    const node = { name, attrs, children: [], text: "" }; cur.children.push(node);
    if (!self) { if (stack.length > L.maxDepth) throw new CoreError("xml_limits", "عمق XML يفوق الحد"); stack.push(node); }
    i = j + 1;
  }
  if (stack.length !== 1) throw new CoreError("xml_unclosed", "XML غير مكتمل");
  const top = root.children[0]; if (!top) throw new CoreError("xml_empty", "ملف XML فارغ");
  return top;
}
export const kids = (node, name) => (node ? node.children.filter((c) => c.name === name) : []);
export const first = (node, name) => (node ? node.children.find((c) => c.name === name) || null : null);
export const txt = (node, name, d = "") => { const c = first(node, name); return c ? c.text : d; };
