/* V1: مدقّق مخطط JSON صغير (المجموعة المحدودة التي يستعملها buildOutputSchema فقط): type/properties/required/enum/items/minItems/maxItems.
   لا $ref ولا oneOf ولا additionalProperties (المخطط نفسه لا يستعملها). حقول زائدة غير معلنة تُسمَح هنا ويتولاها validateBlueprintV2 (يُسقطها ويسجّلها).
   النتيجة: قائمة مشاكل {path, code, expected?}؛ لا استثناءات، ولا مقارنة نصية. */
import { isObj } from "./util.mjs";

const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
export function checkSchema(value, schema, path = "$", out = []) {
  const t = schema.type, got = typeOf(value);
  if (t && got !== t && !(t === "object" && isObj(value))) { out.push({ path, code: "type", expected: t, got }); return out; }
  if (schema.enum && !schema.enum.includes(value)) out.push({ path, code: "enum" });
  if (t === "object") {
    for (const k of schema.required || []) if (!Object.prototype.hasOwnProperty.call(value, k) || value[k] === undefined || value[k] === null) out.push({ path: `${path}.${k}`, code: "missing_required" });
    for (const [k, sub] of Object.entries(schema.properties || {})) if (Object.prototype.hasOwnProperty.call(value, k) && value[k] !== undefined && value[k] !== null) checkSchema(value[k], sub, `${path}.${k}`, out);
  }
  if (t === "array") {
    if (schema.minItems != null && value.length < schema.minItems) out.push({ path, code: "min_items" });
    if (schema.maxItems != null && value.length > schema.maxItems) out.push({ path, code: "max_items" });
    if (schema.items) value.slice(0, 64).forEach((x, i) => checkSchema(x, schema.items, `${path}[${i}]`, out));
  }
  return out;
}
