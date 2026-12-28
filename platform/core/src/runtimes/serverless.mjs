/* بيئة serverless بعقد Runtime: دوال Supabase/Deno الطرفية. غلاف رقيق على محرّك الدوال. */
import { prepareFunctions } from "../functions.mjs";
export function serverlessRuntime({ functions, files = () => new Map() }) {
  return {
    id: "serverless", version: 1, handles: ["serverless"],
    plan(manifest, build, ctx = {}) { const p = prepareFunctions(ctx.files ?? files(), manifest, { project: ctx.project }); if (!p.functions.length && p.errors.length) return { ok: false, error: { code: "no_valid_functions", message: "لا دوال صالحة", errors: p.errors } }; return { ok: true, functions: p.functions.length, errors: p.errors, prepared: p }; },
    async deploy(ctx, plan) { return functions.deploy(ctx.project, ctx.env, plan.prepared, { platform: ctx.platform || {} }); },
    handle(ctx, _dep, req) { return functions.invoke(ctx.project, ctx.env, req); },
    health(ctx) { return functions.health(ctx.project, ctx.env); },
  };
}
