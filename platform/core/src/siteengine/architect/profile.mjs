/* Industry Profile: مرجع إرشادي بإصدار (لا قالب مفروض). بيانات خالصة قابلة للتسلسل JSON؛ إجابة العميل تتغلب دائماً. */
import { CoreError } from "../errors.mjs";
import { cleanText, isObj, has } from "./util.mjs";
import { DEFAULT_MANIFEST, LANGS } from "./manifest.mjs";

const ID = /^[a-z][a-z0-9-]{1,30}$/;
const bad = (m) => { throw new CoreError("bad_profile", m); };
export function validateProfile(raw, manifest = DEFAULT_MANIFEST) {
  if (!isObj(raw)) bad("الـProfile ليس كائناً");
  if (!ID.test(String(raw.id ?? ""))) bad("معرّف Profile غير صالح");
  if (!Number.isInteger(raw.version) || raw.version < 1) bad("إصدار Profile غير صالح");
  const label = {}; for (const l of LANGS) { label[l] = cleanText(raw.label?.[l], 60); if (!label[l]) bad("اسم Profile ناقص باللغة " + l); }
  const list = (v, n, m) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => cleanText(x, m)).filter(Boolean);
  const pages = (Array.isArray(raw.pages) ? raw.pages : []).slice(0, 8).map((p) => {
    if (!isObj(p) || !ID.test(String(p.id ?? ""))) bad("صفحة Profile بمعرّف غير صالح");
    const kinds = list(p.kinds, 12, 20); for (const k of kinds) if (!manifest.offeredKinds.includes(k)) bad(`نوع قسم غير مدعوم في Profile: ${k}`);
    return { id: p.id, required: p.required === true, kinds };
  });
  const needs = list(raw.needs, 6, 20); for (const k of needs) if (!manifest.factKeys.includes(k)) bad(`حقيقة غير معروفة في needs: ${k}`);
  const goals = list(raw.conversionGoals, 6, 30), presets = list(raw.design?.presets, 6, 20); for (const k of presets) if (!has(manifest.presets, k)) bad(`طابع غير معروف: ${k}`);
  const siteTypes = list(raw.siteTypes, 4, 20); for (const k of siteTypes) if (!manifest.siteTypes.includes(k)) bad(`نوع موقع غير معروف: ${k}`);
  return {
    id: raw.id, version: raw.version, label, subtypes: list(raw.subtypes, 12, 40), siteTypes, pages, needs, conversionGoals: goals,
    design: { presets }, content: { tone: cleanText(raw.content?.tone, 60), forbiddenClaims: list(raw.content?.forbiddenClaims, 12, 80) },
  };
}
