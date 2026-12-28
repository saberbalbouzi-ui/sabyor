/* ماسح SQL خفيف: يفصل الشيفرة عن النصوص/التعليقات/الأجسام المقتبسة بالدولار، ثم يقسّم إلى جمل، ويعيد كتابة public. ← schema.
   ليس محلّل SQL كاملاً؛ هو للتحليل الوقائي وتجاوز الشائع. العزل الحقيقي يأتي من صلاحيات Postgres (دور المشروع)، لا من هذا الماسح. */
export function tokenize(sql) {
  const parts = []; let i = 0, code = "";
  const flush = () => { if (code) { parts.push({ t: "code", s: code }); code = ""; } };
  while (i < sql.length) {
    const c = sql[i], n = sql[i + 1];
    if (c === "-" && n === "-") { flush(); let j = sql.indexOf("\n", i); if (j < 0) j = sql.length; parts.push({ t: "comment", s: sql.slice(i, j) }); i = j; continue; }
    if (c === "/" && n === "*") { flush(); let depth = 1, j = i + 2; while (j < sql.length && depth) { if (sql[j] === "/" && sql[j + 1] === "*") { depth++; j += 2; } else if (sql[j] === "*" && sql[j + 1] === "/") { depth--; j += 2; } else j++; } parts.push({ t: "comment", s: sql.slice(i, j) }); i = j; continue; }
    if (c === "'") { flush(); const esc = /^[eE]$/.test(sql[i - 1] || "") && !/[A-Za-z0-9_$]/.test(sql[i - 2] || ""); let j = i + 1; while (j < sql.length) { if (esc && sql[j] === "\\") j += 2; else if (sql[j] === "'" && sql[j + 1] === "'") j += 2; else if (sql[j] === "'") { j++; break; } else j++; } parts.push({ t: "string", s: sql.slice(i, j) }); i = j; continue; }
    if (c === '"') { flush(); let j = i + 1; while (j < sql.length) { if (sql[j] === '"' && sql[j + 1] === '"') j += 2; else if (sql[j] === '"') { j++; break; } else j++; } parts.push({ t: "ident", s: sql.slice(i, j) }); i = j; continue; }
    if (c === "$") { const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 64)); if (m && !/[A-Za-z0-9_]/.test(sql[i - 1] || "")) { flush(); const tag = m[0], end = sql.indexOf(tag, i + tag.length); const j = end < 0 ? sql.length : end + tag.length; parts.push({ t: "dollar", s: sql.slice(i, j), tag }); i = j; continue; } }
    code += c; i++;
  }
  flush(); return parts;
}
/** جمل منفصلة بـ; (خارج النصوص). كل جملة: {text, code} حيث code = الشيفرة فقط بحروف صغيرة ومسافات مطبَّعة. */
export function splitStatements(sql) {
  const out = []; let text = "", code = "";
  const push = () => { const c = code.replace(/\s+/g, " ").trim(); if (c || text.trim()) out.push({ text: text.trim(), code: c.toLowerCase() }); text = ""; code = ""; };
  for (const p of tokenize(sql)) {
    if (p.t === "code") { let s = p.s; for (let k = s.indexOf(";"); k >= 0; k = s.indexOf(";")) { text += s.slice(0, k + 1); code += s.slice(0, k); s = s.slice(k + 1); push(); } text += s; code += s; }
    else { text += p.s; if (p.t === "string") code += " ''"; else if (p.t === "ident") code += " " + p.s.slice(1, -1).toLowerCase(); else if (p.t === "dollar") code += " $body$"; }
  }
  push(); return out.filter((s) => s.code || s.text);
}
/** يعيد كتابة public.X ← schema.X في الشيفرة وأجسام الدالات (لا داخل النصوص المقتبسة بـ'). */
export function rewritePublic(sql, schema) {
  const re = (s) => s.replace(/(^|[^A-Za-z0-9_$."])public\s*\.(?=\s*[A-Za-z_"])/gi, `$1${schema}.`).replace(/(^|[^A-Za-z0-9_$."])"public"\s*\./gi, `$1${schema}.`);
  return tokenize(sql).map((p) => (p.t === "code" ? re(p.s) : p.t === "dollar" ? p.tag + re(p.s.slice(p.tag.length, p.s.length - (p.s.endsWith(p.tag) && p.s.length >= 2 * p.tag.length ? p.tag.length : 0))) + (p.s.endsWith(p.tag) && p.s.length >= 2 * p.tag.length ? p.tag : "") : p.s)).join("");
}
