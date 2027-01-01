/* Blueprint v3 = v2 + designSystem مغلق (يختاره النظام لا النموذج) + variant لكل قسم + مدقّق V8.
   designSystem: {version, direction, tokens, variants, palette} كله من قوائم مغلقة (design.mjs)؛ أي قيمة خارجها تُرفض بسبب معلن (لا إسقاط صامت).
   نقي: بلا شبكة/وقت/بيئة. التجسيد في خصائص Builder الأصلية يتم في blueprintToDocument (8B/8C). */
import { DEFAULT_MANIFEST } from "./manifest.mjs";
import { DESIGN_VERSION, checkDesign, resolveDesign } from "./design.mjs";
import { VARIANTS } from "../tokens.mjs";

export const BLUEPRINT_VERSION = 3;
const DS_KEYS = ["version", "direction", "tokens", "variants", "palette"];
const clone = (x) => JSON.parse(JSON.stringify(x));

/** يرفع مخطط v2 إلى v3: يُلحق designSystem ويسند variant للأقسام التي تملك متغيّرات ولا variant لها. لا يلمس نصاً ولا عناصر. */
export function composeBlueprintV3(bp, { design }) {
  const { version: _v, ...input } = design || {}, ds = resolveDesign(input), pages = bp.pages.map((p) => ({ ...p, sections: p.sections.map((s) => (VARIANTS[s.kind] && !s.variant && ds.variants[s.kind] ? { ...s, variant: ds.variants[s.kind] } : s)) }));
  return { ...bp, v: BLUEPRINT_VERSION, pages, designSystem: clone(ds) };
}

/** V8: سلامة designSystem والمتغيّرات. block = يمنع الاستمرار (الفشل من النظام لا من النموذج ⇒ لا حلقة إصلاح)، warn = تنبيه. */
export function v8DesignSystem(bp, { manifest = DEFAULT_MANIFEST } = {}) {
  const issues = [], add = (severity, code, where, extra = {}) => issues.push({ stage: "V8", code, severity, where, ...extra });
  const ds = bp?.designSystem;
  if (ds == null) add("block", "missing_design_system", "designSystem");
  else if (typeof ds !== "object" || Array.isArray(ds)) add("block", "bad_design_system", "designSystem");
  else {
    for (const k of Object.keys(ds)) if (!DS_KEYS.includes(k)) add("block", "bad_design_system", `designSystem.${k}`, { reason: "unknown_key" });
    if (!issues.length) {
      const { version, ...input } = ds;
      if (version !== DESIGN_VERSION) add("warn", "design_version_mismatch", "designSystem.version", { have: String(version), want: DESIGN_VERSION });
      let resolved = null; try { resolved = resolveDesign(input); } catch (e) {
        const m = String(e?.message || ""); const code = /اتجاه/.test(m) ? "unknown_direction" : /رموز/.test(m) ? "token_out_of_range" : /متغيّر|متغير/.test(m) ? "unknown_variant" : /لون|سداسي/.test(m) ? "bad_palette" : "bad_design_system";
        add("block", code, "designSystem");
      }
      if (resolved) for (const c of checkDesign(resolved)) add("block", "low_contrast", "designSystem.palette", { pair: c.pair, ratio: c.ratio });
    }
  }
  (bp?.pages || []).forEach((p, pi) => (p.sections || []).forEach((s, si) => {
    const where = `pages[${pi}].sections[${si}]`;
    if (manifest.sectionKinds[s.kind]?.compiles !== true) add("block", "uncompiled_type", where, { kind: String(s.kind) });
    if (s.variant) { if (!VARIANTS[s.kind]) add("block", "variant_not_supported", where, { kind: s.kind }); else if (!VARIANTS[s.kind].includes(s.variant)) add("block", "unknown_variant", where, { kind: s.kind }); }
    if (s.kind === "hero" && s.variant === "split" && !s.imageBrief && !s.image) add("warn", "hero_split_without_image", where);
  }));
  return { issues, blocked: issues.some((x) => x.severity === "block") };
}
