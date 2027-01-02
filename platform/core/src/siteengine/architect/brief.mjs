/* Brief Composer: الوصف المنظَّم (حتمي، بلا نموذج) + briefHash + بوابة التوليد. الوصف دالة في الحالة فقط؛ تعديله = تعديل الإجابات ⇒ بصمة جديدة.
   briefHash يغطي نص الوصف **و**specHash (كل ما سيُرسَل للنموذج: system/prompt/schema)، فلا يمرّ توليد على نص لم يُعرَض. */
import { timingSafeEqual } from "node:crypto";
import { CoreError } from "../errors.mjs";
import { cleanText, sha256, stable } from "./util.mjs";
import { DEFAULT_MANIFEST } from "./manifest.mjs";
import { BRIEF_LABELS as L, DISCLOSURE, DIR, GOALS, PRESET_LABELS, FACT_LABELS, PAGES } from "./vocab.mjs";
import { resolveProfiles, mergeProfiles } from "./profiles/index.mjs";
import { normalizeInput } from "./input.mjs";
import { stateToInput, REQUIRED_IDS, nextQuestions, assertState } from "./questionnaire.mjs";
import { analyzeDescription } from "./extract.mjs";
import { draftStrategy, toPromptStrategy } from "./strategy.mjs";
import { buildSpec } from "./spec.mjs";
import { pickDesign, resolveDesign } from "./design.mjs";

export const BRIEF_VERSION = 1;
const DEFAULT_NEEDS = ["phone", "email"];
export function profileFor(state) { const list = resolveProfiles(state.profileIds); return { list, profile: mergeProfiles(list) }; }
const nl = "\n";

export function composeBrief(state, { manifest = DEFAULT_MANIFEST } = {}) {
  assertState(state);
  const left = REQUIRED_IDS.filter((id) => !state.answers?.[id]);
  if (left.length) throw new CoreError("incomplete_brief", "معلومات ضرورية ناقصة: " + left.join(", "));
  const { list, profile } = profileFor(state), norm = normalizeInput(stateToInput(state), manifest), lang = norm.data.language, d = norm.data, b = d.business;
  const strategy = draftStrategy(norm, profile, manifest), spec = buildSpec(stateToInput(state), { profile, manifest, strategy: toPromptStrategy(strategy) });
  const w = (x) => x[lang], none = w(L.none), fieldNames = state.profileIds.length ? list.map((p) => p.label[lang]).join(" + ") : none;
  const sub = state.answers.subtype ? `، ${state.answers.subtype}` : "";
  const lines = [], add = (label, value) => lines.push(`${w(label)}: ${value || none}`);
  lines.push(`# ${w(L.title)}`);
  add(L.activity, b.name); add(L.field, fieldNames + (sub && state.profileIds.length ? sub : "")); add(L.offers, b.offerings.join(lang === "ar" ? "، " : ", "));
  add(L.audience, b.audience); add(L.region, b.region); add(L.goal, GOALS[b.goal]?.[lang] || b.goal);
  add(L.style, d.style.preset ? PRESET_LABELS[d.style.preset][lang] : (profile.content.toneLabel[lang] || none));
  add(L.siteType, strategy.siteTypeLabel);
  lines.push(`${w(L.pages)}:`); for (const p of strategy.pages) lines.push(`- ${p.title} (${w(p.origin === "confirmed" ? L.confirmed : p.required ? L.core : L.suggested)})`);
  const detailEntries = Object.entries(b.details || {});
  if (detailEntries.length) { lines.push(`${w(L.details)}:`); for (const [k, v] of detailEntries) { const q = list.flatMap((p) => p.questions).find((x) => x.id === k); lines.push(`- ${q ? q.label[lang] : k} ${v}`); } }
  const availableLabels = norm.availableFacts.map((k) => FACT_LABELS[k][lang]);
  add(L.available, availableLabels.join(lang === "ar" ? "، " : ", "));
  const needs = [...new Set([...(state.profileIds.length ? profile.needs : DEFAULT_NEEDS)])], missingFacts = needs.filter((k) => !norm.availableFacts.includes(k));
  const missing = missingFacts.map((k) => ({ id: "fact:" + k, kind: "fact", label: FACT_LABELS[k][lang] }));
  if (!b.offerings.length) missing.push({ id: "offerings", kind: "content", label: w(L.offers) });
  if (!b.audience) missing.push({ id: "audience", kind: "content", label: w(L.audience) });
  if (!b.region) missing.push({ id: "region", kind: "content", label: w(L.region) });
  add(L.missing, missing.map((m) => m.label).join(lang === "ar" ? "، " : ", "));
  lines.push(`${w(L.words)}:`, `"${b.summary}"`);
  const text = lines.join(nl), warnings = analyzeDescription(b.summary, { lang }).warnings;
  const design = pickDesign({ allowed: profile.design.directions, preset: d.style.preset || "", presets: manifest.presets }), dsn = resolveDesign(design);
  const briefHash = sha256(stable({ briefVersion: BRIEF_VERSION, text, specHash: spec.meta.specHash, design: { direction: dsn.direction, palette: dsn.palette } }));
  return { text, language: lang, dir: DIR[lang], strategy, missing, warnings, disclosure: DISCLOSURE[lang], briefHash, design, spec: { meta: spec.meta }, profileRefs: spec.meta.profile };
}
/** مقارنة بصمتين بزمن ثابت. */
export function sameHash(a, b) { const x = Buffer.from(String(a ?? ""), "utf8"), y = Buffer.from(String(b ?? ""), "utf8"); return x.length === y.length && timingSafeEqual(x, y); }
/** بوابة التوليد: لا مواصفة تُسلَّم دون confirm===true وبصمة مطابقة لإعادة الحساب من الحالة الحالية. */
export function confirmGeneration(state, { briefHash, confirm } = {}, { manifest = DEFAULT_MANIFEST } = {}) {
  if (confirm !== true) throw new CoreError("not_confirmed", "لم تؤكد الموافقة على الوصف");
  const brief = composeBrief(state, { manifest });
  if (!sameHash(brief.briefHash, briefHash)) throw new CoreError("brief_mismatch", "تغيّر الوصف بعد مراجعتك؛ راجعه من جديد");
  const { profile } = profileFor(state), input = stateToInput(state);
  const spec = buildSpec(input, { profile, manifest, strategy: toPromptStrategy(brief.strategy) });
  return { spec, brief };
}
export { nextQuestions };
