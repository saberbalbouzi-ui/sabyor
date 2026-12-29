/* مُصرِّف «مطوّر الصفحات» على الخادم: يشغّل شيفرة المحرّر نفسها (platform/core/vendor/pb/pagebuilder.js، نسخة حرفية) داخل سياق node:vm معزول،
   فيكون HTML المنشور مطابقاً لما يصدّره المحرّر بالضبط لكل أنواعه (43 نوعاً) بدل مُصرِّف موازٍ ناقص.
   الفرق الوحيد عن المتصفح: cleanHtml تستعمل DOMParser في المحرّر، فتُستبدل هنا بمنقٍّ نصي محافظ (serverClean) يُنقّي حتى حدود أشدّ.
   السياق بلا شبكة ولا ملفات ولا require ولا process: لا يرى إلا ما نمرّره (Date/Math/JSON…) فلا يمكن لبيانات الصفحة أن تصل إلى الخادم. */
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { CoreError } from "../errors.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), VENDOR = join(HERE, "../../vendor/pb");
let cached = null;

/** منقٍّ نصي: يحذف script/style/iframe/object/embed/link/meta/form مع محتواها، وأي on*= وروابط javascript:، ويحوّل div بلا خصائص إلى p، ويقصّ الفقرات الفارغة الأخيرة. */
export function serverClean(html) {
  let s = String(html ?? "");
  for (const t of ["script", "style", "iframe", "object", "embed", "form"]) s = s.replace(new RegExp(`<${t}\\b[\\s\\S]*?<\\/${t}\\s*>`, "gi"), "").replace(new RegExp(`<\\/?${t}\\b[^>]*>`, "gi"), "");
  s = s.replace(/<\/?(?:link|meta|base)\b[^>]*>/gi, "");
  s = s.replace(/<([a-z][\w:-]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>`=]+))?)*)\s*(\/?)>/gi, (m, tag, attrs, sl) => {
    const keep = []; attrs.replace(/\s+([^\s"'<>\/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'<>`=]+))?/g, (_, n, v) => {
      if (/^on/i.test(n)) return ""; const val = v === undefined ? null : v.replace(/^["']|["']$/g, "");
      if (/^(href|src|xlink:href|action|formaction)$/i.test(n) && val !== null && /^[\s\u0000-\u001f]*(javascript|vbscript|data:text\/html)/i.test(val.replace(/&#?\w+;?/g, (e) => { try { return e === "&colon;" ? ":" : e; } catch { return e; } }).replace(/[\u0000-\u0020]+/g, ""))) return "";
      keep.push(val === null ? n : `${n}="${val.replace(/"/g, "&quot;")}"`); return ""; });
    return `<${tag}${keep.length ? " " + keep.join(" ") : ""}${sl ? " /" : ""}>`;
  });
  s = s.replace(/<div>([\s\S]*?)<\/div>/gi, "<p>$1</p>");
  const EMPTY_TAIL = /(?:<p>\s*(?:<br\s*\/?>)?\s*<\/p>\s*)+$/i;      // أسطر فارغة زائدة في النهاية (تُبقى فقرة واحدة على الأقل)
  const t = s.replace(EMPTY_TAIL, ""); if (t.trim()) s = t;
  return s;
}

/** الكود النشِط في أي نص داخل الصفحة (عنصر HTML مخصص، CSS، نص): <script>، معالجات on*=، javascript:/vbscript:. تُحذف قبل التصريف ويُعدّ ما حُذف (يظهر في تقرير النشر).
 *  السبب: موقع العميل يُخدَم من نطاق منصتنا، والمُصرِّف الثابت لم يسمح قط بتنفيذ كود من المستند؛ سكربت المحرّر الخاص بالتصريف (الحركات والعدّادات…) يولّده المُصرِّف لا المستند. */
export function stripActive(str, tally = { n: 0 }) {
  let s = String(str), before = s;
  s = s.replace(/<\s*script\b[\s\S]*?<\s*\/\s*script\s*>/gi, () => (tally.n++, "")).replace(/<\s*\/?\s*script\b[^>]*>/gi, () => (tally.n++, ""));
  for (let i = 0; i < 6; i++) { const t = s.replace(/(<[a-z][^>]*?)[\s\/]+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, (m, a) => (tally.n++, a)); if (t === s) break; s = t; }
  s = s.replace(/(?:java|vb)script\s*:/gi, () => (tally.n++, "blocked:")).replace(/<\s*meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, () => (tally.n++, ""));
  return s === before ? before : s;
}
const ACTIVE = /<\s*\/?\s*script|(?:java|vb)script\s*:|<[a-z][^>]*[\s\/]on[a-z]+\s*=|http-equiv\s*=\s*["']?refresh/i;
/** ينظّف كل نص في الصفحة (عميقاً) من الكود النشِط ويُرجع نسخة جديدة وعدد ما حُذف. */
export function sanitizePbPage(page) {
  const tally = { n: 0 }, walk = (v) => { if (typeof v === "string") return ACTIVE.test(v) ? stripActive(v, tally) : v; if (Array.isArray(v)) return v.map(walk); if (v && typeof v === "object") { const o = {}; for (const k of Object.keys(v)) o[k] = walk(v[k]); return o; } return v; };
  return { page: walk(page), removed: tally.n };
}

function build() {
  const src = readFileSync(join(VENDOR, "pagebuilder.js"), "utf8"), HEAD = "const cleanHtml = html => {\n    const d = new DOMParser()";
  if (!src.includes(HEAD)) throw new CoreError("pb_vendor_changed", "تغيّر cleanHtml في نسخة المحرّر؛ حدّث نقطة الاستبدال في pb.mjs");
  const code = src.replace(HEAD, "const cleanHtml = html => { return __serverClean(html); const d = new DOMParser()") + "\n;globalThis.__PB = PB;";
  const sb = { __serverClean: serverClean, console: { log() {}, warn() {}, error() {} }, Date, Math, JSON, String, Number, Boolean, Array, Object, RegExp, Set, Map, WeakMap, Symbol, Error, TypeError, RangeError, Promise, parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent, encodeURI, decodeURI, escape, unescape, Intl, setTimeout: undefined };
  sb.globalThis = sb; vm.createContext(sb, { codeGeneration: { strings: false, wasm: false } });
  vm.runInContext(code, sb, { filename: "pagebuilder.js", timeout: 5000 });
  return sb.__PB;
}
export const pbRuntime = () => (cached ||= build());

/** يصرِّف صفحة بصيغة المحرّر إلى مستند HTML كامل. ctx: {base, site:{name,domain,wa}, path}. يرمي CoreError("pb_render_failed") عند أي خلل. */
export function renderPbPage(page, ctx = {}) {
  const PB = pbRuntime();
  try { const { page: clean, removed } = sanitizePbPage(page); const p = PB.migrate(clean); const html = PB.fullHtml(p, { base: "", edit: false, demo: false, products: [], meta: {}, ...ctx }); if (ctx.tally) ctx.tally.removed = (ctx.tally.removed || 0) + removed; return html; }
  catch (e) { throw new CoreError("pb_render_failed", "تعذّر تصريف صفحة المحرّر", { page: String(page?.slug || ""), reason: String(e?.message || e).slice(0, 200) }); }
}
