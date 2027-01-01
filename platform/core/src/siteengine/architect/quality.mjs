/* qualityReport: تقرير جودة صادق بثلاث فئات.
   A = فحوص آلية أُجريت فعلاً (تنجح/تفشل/لم تُشغَّل)، H = مراجعة بشرية مطلوبة (لا يحكم بها الكود)، P = قياسات ما بعد النشر (CWV/Lighthouse…) لم تُجرَ.
   الحالة الوحيدة الممكنة عند النجاح: draft-ready-for-review ("مسودة جاهزة للمراجعة")؛ لا يصف الموقع أبداً بأنه ممتاز/احترافي. نقي: المُدخلات تُمرَّر (تقرير المُصرِّف، ملخص الصور، مشكلات المدققات). */
const H_ITEMS = Object.freeze(["visual-composition", "typography-and-rhythm", "copy-tone-and-accuracy", "image-relevance-and-style", "brand-fit", "mobile-feel"]);
const P_ITEMS = Object.freeze(["core-web-vitals", "lighthouse-audit", "real-device-check", "image-delivery", "indexing-and-social-previews"]);
export const QUALITY_STATUSES = Object.freeze(["draft-ready-for-review", "needs-fixes"]);
const NOTE = Object.freeze({ ar: "فحوص آلية فقط؛ جودة التصميم والنص تحتاج مراجعة بشرية، والأداء يُقاس بعد النشر.", fr: "Contrôles automatiques uniquement ; la qualité du design et du texte demande une relecture humaine, et la performance se mesure après publication.", en: "Automated checks only; design and copy quality need human review, and performance is measured after publishing." });

export function buildQualityReport({ blueprint, v8 = null, compile = null, images = null, issues = [], simulated = false, lang = "ar" } = {}) {
  const passed = [], failed = [], notRun = [], ck = (id, ok, where) => (ok ? passed.push(id) : failed.push(where ? { id, where } : { id })), skip = (id) => notRun.push(id);
  ck("blueprint-present", Boolean(blueprint?.pages?.length));
  if (v8) { const b = (c) => v8.issues.filter((x) => x.severity === "block" && x.code === c); ck("design-system-closed", !v8.issues.some((x) => x.severity === "block" && ["bad_design_system", "missing_design_system", "unknown_direction", "token_out_of_range", "unknown_variant", "variant_not_supported", "bad_palette"].includes(x.code))); ck("contrast-aa", b("low_contrast").length === 0, b("low_contrast")[0]?.where); ck("section-types-compiled", b("uncompiled_type").length === 0, b("uncompiled_type")[0]?.where); }
  else { skip("design-system-closed"); skip("contrast-aa"); skip("section-types-compiled"); }
  ck("no-fabrication-block", !issues.some((x) => x.stage === "V5" && x.severity === "block"));
  if (compile) {
    ck("compiled-without-dropped-elements", compile.unsupportedTotal === 0); ck("one-h1-per-page", compile.a11y?.pagesWithoutH1 === 0); ck("images-have-alt", (compile.a11y?.imagesNoAlt ?? 0) - (compile.a11y?.galleryImages ?? 0) === 0); ck("no-empty-galleries", compile.a11y?.emptyGalleries === 0);
    if (compile.budget) ck("within-provisional-size-budget", (compile.budget.exceeded || []).length === 0); else skip("within-provisional-size-budget");
  } else for (const id of ["compiled-without-dropped-elements", "one-h1-per-page", "images-have-alt", "no-empty-galleries", "within-provisional-size-budget"]) skip(id);
  if (images) { ck("no-failed-images", images.failed === 0); ck("images-disclosed-when-generated", !images.generated || images.disclosureRequired === true); } else { skip("no-failed-images"); skip("images-disclosed-when-generated"); }
  const limits = []; if ((compile?.a11y?.galleryImages ?? 0) > 0) limits.push({ id: "gallery-images-without-alt", count: compile.a11y.galleryImages, note: "Builder gallery widget has no per-image alt field; images render as decorative until the widget gains one" });
  const status = failed.length || v8?.blocked ? "needs-fixes" : "draft-ready-for-review";
  return { v: 1, status, simulated: Boolean(simulated), note: NOTE[lang] || NOTE.ar, A: { passed, failed, notRun, limits }, H: { needsReview: H_ITEMS.map((id) => ({ id, state: "needs-human-review" })) }, P: { pendingPostPublish: P_ITEMS.map((id) => ({ id, state: "not-measured" })), budgetProvisional: true } };
}
