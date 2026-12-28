/* بيئة التشغيل الثابتة: غلاف رقيق على محرّك الاستضافة بعقد Runtime الموحّد. */
export function staticRuntime({ hosting }) {
  return {
    id: "static", version: 1, handles: ["static"],
    plan(manifest, build) {
      const files = build?.outputFiles; if (!files?.size) return { ok: false, error: { code: "no_output", message: "لا مخرجات للنشر" } };
      return { ok: true, warnings: files.has("index.html") ? [] : ["لا index.html"], files: files.size };
    },
    async deploy(ctx, plan) { return hosting.deploy({ site: ctx.siteId, files: ctx.build.outputFiles, manifest: ctx.manifest, mirrorToRoot: !!ctx.compat }); },
    handle(ctx, _dep, req) { return hosting.serve(ctx.siteId, req); },
    health(ctx, dep) { return hosting.health(ctx.siteId, dep.version); },
    rollback(ctx, to) { return hosting.rollback(ctx.siteId, to); },
  };
}
