/* مراجع الحقائق: النموذج يكتب {{fact.<key>}} ولا يكتب القيمة. هنا يُكشف الرمز ويُنقّى (مفتاح غير معروف يُحذف)؛ حلّ القيم من إجابات العميل في الخادم (المرحلة 2). */
import { FACT_KEYS } from "./manifest.mjs";

const REF = /\{\{\s*fact\.([A-Za-z0-9_]{1,30})\s*\}\}/g;
export function scanFactRefs(text, allowed = FACT_KEYS) {
  const refs = [], unknown = [], keep = []; let out = String(text ?? "");
  out = out.replace(REF, (m, k) => { k = k.toLowerCase(); if (allowed.includes(k)) { refs.push(k); keep.push(`{{fact.${k}}}`); return `\u0001${keep.length - 1}\u0002`; } unknown.push(k); return ""; });
  out = out.replace(/\{\{[^}\u0001]{0,80}\}{0,2}/g, "").replace(/\}\}/g, "").replace(/\s{2,}/g, " ").trim();
  out = out.replace(/\u0001(\d+)\u0002/g, (m, i) => keep[Number(i)]);
  return { text: out, refs, unknown };
}
