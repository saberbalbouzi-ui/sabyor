/* المُنسِّق: ZIP → اكتشاف → فحص → حدود → اختيار بيئات → أسرار → بناء معزول → قاعدة+هجرات → دوال → نشر ثابت (يُفعَّل بعد فحص الصحة) → نطاق → صحة → حي.
   قاعدة السلامة: لا أثر على أي بنية قبل نجاح الاستيراد والفحص والحدود والبناء؛ وإن لزم سرّ ناقص لا يُفعَّل شيء ويُبلَّغ بـ needs_secrets. */
import { importProject } from "./importer.mjs";
import { buildProject } from "./build.mjs";
import { CoreError } from "./errors.mjs";
import { SITE_RE } from "./hosting.mjs";
import { makeRedactor } from "./redact.mjs";

const NEED_ORDER = ["database", "serverless", "node-container", "static"];
export function createPipeline({ state, registry, vault, metering, domains, services, hosting, functions, media = null, buildOpts = {}, now = () => Date.now() }) {
  const dec = new TextDecoder();
  const run = async ({ project, env = "production", zip, plan = "free", subdomain = null, customDomain = null, allowDestructive = false, compat = false, signal = null, onStage = null, runId = null }) => {
    const stages = [], t0 = now(); let ctx = {};
    const emit = (x) => { try { onStage?.(x); } catch { /* */ } };
    const stage = async (name, fn) => { const s = now(); if (signal?.aborted) throw new CoreError("cancelled", "أُلغيت العملية"); emit({ name, status: "running" }); try { const r = await fn(); const ent = { name, status: r?.status || "ok", ms: now() - s, ...(r?.detail ? { detail: r.detail } : {}) }; stages.push(ent); emit(ent); return r; } catch (e) { stages.push({ name, status: "failed", ms: now() - s, error: { code: e.code || "error", message: String(e.message).slice(0, 240) } }); throw e; } };
    const done = (status, extra = {}) => { const rep = { ok: status === "live", status, project, env, stages, ms: now() - t0, ...extra }; return state.put("deployments", `${project}:${env}:${t0}`, { status, at: t0, stages: stages.map((s) => ({ name: s.name, status: s.status })), ...extra.summary }).then(() => rep); };
    const stop = (status, extra) => done(status, extra);
    if (!SITE_RE.test(project)) return stop("failed", { error: { code: "bad_project", message: "معرّف مشروع غير صالح" } });
    try {
      // 1) استيراد + اكتشاف + فحص أمني (لا أثر)
      const imp = await stage("import", async () => { const r = importProject(zip); const containerOk = !r.ok && r.manifest && r.errors.length > 0 && r.errors.every((e) => e.reason === "needs_container_runtime") && !!registry.get("node-container"); if (containerOk) { r.ok = true; r.manifest.supported = true; r.manifest.kind = "server"; } if (!r.ok) { const unsupported = r.errors.some((e) => e.code === "unsupported_project"); throw Object.assign(new CoreError(unsupported ? "unsupported_project" : r.errors[0].code, r.errors.map((e) => e.message).join(" | ")), { errors: r.errors, report: r.report }); } return { detail: { kind: r.manifest.kind, framework: r.manifest.framework, files: r.manifest.files.count }, ...r }; });
      const { manifest, files } = imp; ctx = { project, env, manifest, files };
      await stage("scan", async () => { const high = manifest.risks.filter((r) => r.level === "high"); return { status: high.length ? "warning" : "ok", detail: { risks: manifest.risks.map((r) => ({ level: r.level, code: r.code })), excludedFromPublish: manifest.publishExclude.length } }; });
      // 2) حدود الباقة
      await stage("limits", async () => { for (const [metric, add] of [["deployments", 1], ["storage_bytes", manifest.files.bytes]]) { const c = await metering.check(project, plan, metric, add); if (!c.allowed) throw new CoreError("plan_limit", `تجاوز حدّ الباقة (${metric})`, { metric, used: c.used, limit: c.limit }); } });
      // 3) اختيار بيئات التشغيل (قبل أي بناء)
      const runtimes = await stage("runtime_select", async () => { const sel = registry.select(manifest); return { selected: sel, detail: { runtimes: sel.map((r) => r.id) } }; }).then((r) => r.selected.sort((a, b) => NEED_ORDER.indexOf(a.id) - NEED_ORDER.indexOf(b.id)));
      // 4) أسرار
      const sp = services.plan(manifest);
      const req = await stage("secrets", async () => { const r = await vault.requirements(project, env, manifest, { generate: true }); const needsServer = runtimes.some((x) => x.id === "serverless") || sp.database; const blocking = r.publicMissing.length > 0 || (needsServer && r.customerMustProvide.length > 0); return { status: blocking ? "needs_secrets" : "ok", detail: { generated: r.generated.length, publicMissing: r.publicMissing, customerMustProvide: r.customerMustProvide.map((x) => x.name) }, req: r }; });
      if (req.status === "needs_secrets") return stop("needs_secrets", { needs: { publicMissing: req.req.publicMissing, customerMustProvide: req.req.customerMustProvide }, services: sp });
      // 5) بناء معزول (بلا أي بنية)
      const platformEnv = services.platformEnv(project), bres = await vault.resolveForBuild(project, env, manifest, platformEnv);
      const build = await stage("build", async () => { const b = await buildProject({ files, manifest, env: bres.env, secretValues: bres.secretValues, signal, onLog: (l) => emit({ name: "build", log: { phase: l.phase, code: l.code, ms: l.ms } }), ...buildOpts }); if (!b.ok) throw Object.assign(new CoreError(b.error?.code || "build_failed", b.error?.message || "فشل البناء"), { logTail: (b.logs || []).slice(-15) }); return { detail: { executed: b.executed, outputFiles: b.outputFiles.size, ms: b.ms }, b }; }).then((r) => r.b);
      // مراجع الوسائط: تُحلّ عبر Media Engine الموجود فقط (لا تخزين وسائط هنا). بلا محقّق → فشل صريح بدل نشر مراجع مكسورة.
      if ([...build.outputFiles].some(([p, u]) => /\.(html?|css|js|json|svg|mjs)$/i.test(p) && dec.decode(u).includes("asset://"))) await stage("media", async () => { if (!media) throw new CoreError("media_unresolved", "الموقع يحوي مراجع asset:// ولا Media Engine مُوصَّل للحلّ"); const r = await media.materialize(build.outputFiles, { project }); build.outputFiles = r.files; return { detail: { refs: r.refs } }; });
      ctx = { ...ctx, build, siteId: project, platform: platformEnv, compat, allowDestructive };
      if (build.executed) await metering.record(project, "build_minutes", Math.max(0.01, build.ms / 60000), { id: runId ? runId + ":build" : null });
      // 6) خطط البيئات قبل أي نشر
      const plans = await stage("plan", async () => { const out = []; for (const rt of runtimes) { const p = rt.plan(manifest, build, ctx); if (!p.ok) throw new CoreError("plan_failed", `${rt.id}: ${p.error?.message || "خطة غير صالحة"}`); out.push([rt, p]); } return { detail: { plans: out.map(([r]) => r.id) }, out }; }).then((r) => r.out);
      // 7) نشر بترتيب البيئات: القاعدة+الهجرات ← الدوال ← الثابت (يُفعَّل بعد فحص صحته). أي رفض/فشل قبل الثابت لا يُفعِّل موقعاً.
      let version = null, fnReport = null;
      for (const [rt, p] of plans) {
        const r = await stage("deploy:" + rt.id, async () => { const d = await rt.deploy(ctx, p); if (rt.id === "serverless") { fnReport = d; if (!d.ok) return { status: d.functions.some((f) => f.status === "waiting_secrets") ? "needs_secrets" : "failed", detail: { functions: d.functions }, d }; } else if (!d.ok) throw new CoreError(d.error?.code || "deploy_failed", d.error?.message || "فشل النشر"); else if (rt.id === "static") version = d.version; return { detail: rt.id === "static" ? { version: d.version, deduped: d.deduped, files: d.files } : rt.id === "database" ? { schema: d.schema, applied: d.applied, notes: d.notes.map((n) => n.code) } : rt.id === "serverless" ? { functions: d.functions.map((f) => ({ name: f.name, status: f.status })) } : { runtime: rt.id }, d }; });
        if (r.status === "needs_secrets") return stop("needs_secrets", { needs: { functions: fnReport.functions.filter((f) => f.missing).map((f) => ({ name: f.name, missing: f.missing })) }, services: sp });
        if (r.status === "failed") return stop("failed", { error: { code: "function_deploy_failed", message: "فشل نشر دالة" } });
      }
      // 9) نطاق
      let url = null, dom = null;
      if (subdomain || customDomain) await stage("domain", async () => { dom = {}; if (subdomain) { const a = await domains.allocateSubdomain(project, subdomain); dom.subdomain = a.host; url = "https://" + a.host; } if (customDomain) dom.custom = await domains.addCustom(project, customDomain); return { detail: { subdomain: dom.subdomain, custom: dom.custom ? { host: dom.custom.host, status: dom.custom.status } : undefined } }; });
      // 10) فحص صحة بعد النشر
      const hc = await stage("health", async () => { const checks = []; for (const [rt] of plans) { const h = await rt.health(ctx, { version }); checks.push({ runtime: rt.id, ok: !!h.ok }); if (rt.id === "database" && h.bytes != null) await metering.record(project, "db_bytes", h.bytes, { id: runId ? runId + ":db" : null }); } const ok = checks.every((c) => c.ok); if (!ok) throw new CoreError("unhealthy", "فشل فحص الصحة بعد النشر"); return { detail: { checks } }; });
      // 11) قياس
      await metering.record(project, "deployments", 1, { id: runId ? runId + ":deploy" : null }); await metering.record(project, "storage_bytes", manifest.files.bytes, { id: runId ? runId + ":storage" : null });
      return done("live", { url, version, domains: dom, services: sp, summary: { version, url } });
    } catch (e) {
      const unsupported = e.code === "unsupported_project" || e.code === "unsupported_runtime";
      return stop(e.code === "cancelled" ? "cancelled" : unsupported ? "unsupported" : "failed", { error: { code: e.code || "error", message: makeRedactor([])(String(e.message)).slice(0, 300), ...(e.missing ? { missing: e.missing } : {}), ...(e.logTail ? { logTail: e.logTail } : {}), ...(e.errors ? { reasons: e.errors.map((x) => x.reason || x.code) } : {}) } });
    }
  };
  return { run };
}
