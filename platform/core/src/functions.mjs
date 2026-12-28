/* محرّك الدوال بلا خادم: اكتشاف دوال Supabase/Deno الطرفية، تجهيزها (حزمة + فحص ساكن + ربط بيئة)، نشرها بإصدارات، توجيه /api/<name>، مراقبة.
   المدعوم فقط: دوال بنمط supabase/functions/<name>/index.(ts|js|mjs) تستعمل Deno.serve. لا خادم Node طويل التشغيل (يحتاج Container Runtime لاحقاً).
   النشر الفعلي عبر محوّل (deployer) حقن: supabaseFunctionsDeployer (Management API) أو محلي للاختبار؛ لا ينشر هذا الملف شيئاً بنفسه. */
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { CoreError } from "./errors.mjs";
import { runSandboxed, detectSandbox, BUILD_LIMITS } from "./build.mjs";
import { makeRedactor } from "./redact.mjs";

export const FN_LIMITS = Object.freeze({ maxBytes: 2 * 1024 * 1024, maxFiles: 200, timeoutMs: 15000, maxBody: 1024 * 1024 });
const NAME_RE = /^[a-z][a-z0-9-]{0,40}$/, dec = new TextDecoder();
const sha = (parts) => { const h = createHash("sha256"); for (const [p, u] of parts) { h.update(p + "\0"); h.update(u); h.update("\n"); } return h.digest("hex"); };
const RISKY = [["deno_command", /\bDeno\.(Command|run)\b/], ["child_process", /\bchild_process\b/], ["eval", /\beval\s*\(/], ["new_function", /\bnew\s+Function\s*\(/], ["fs_access", /\bDeno\.(readFile|writeFile|readTextFile|writeTextFile|openSync|open|remove|mkdir)\b/]];

export function parseVerifyJwt(toml) {
  const out = {}; let cur = null;
  for (const ln of (toml || "").split("\n")) { const h = ln.match(/^\s*\[functions\.([A-Za-z0-9_-]+)\]/); if (h) { cur = h[1]; continue; } if (/^\s*\[/.test(ln)) { cur = null; continue; } const v = cur && ln.match(/^\s*verify_jwt\s*=\s*(true|false)/); if (v) out[cur] = v[1] === "true"; }
  return out;
}
export const slugFor = (project, name) => `p${createHash("sha256").update(project).digest("hex").slice(0, 8)}-${name}`.slice(0, 63);

/** يجهّز دوال البيان من ملفات المشروع المستورَدة. لا تنفيذ. */
export function prepareFunctions(files, manifest, { limits = {}, project } = {}) {
  const lim = { ...FN_LIMITS, ...limits }, out = [], errors = [];
  const jwt = parseVerifyJwt(files.has("supabase/config.toml") ? dec.decode(files.get("supabase/config.toml")) : "");
  const shared = [...files].filter(([p]) => p.startsWith("supabase/functions/_shared/"));
  for (const name of manifest.supabase?.functions ?? []) {
    if (!NAME_RE.test(name)) { errors.push({ name, code: "bad_function_name", message: "اسم دالة غير صالح (أحرف صغيرة وأرقام و-)" }); continue; }
    const own = [...files].filter(([p]) => p.startsWith(`supabase/functions/${name}/`)), all = [...own, ...shared];
    const entry = ["index.ts", "index.js", "index.mjs"].map((e) => `supabase/functions/${name}/${e}`).find((p) => files.has(p));
    if (!entry) { errors.push({ name, code: "no_entry", message: "لا index.ts/js/mjs" }); continue; }
    const bytes = all.reduce((a, [, u]) => a + u.length, 0);
    if (all.length > lim.maxFiles || bytes > lim.maxBytes) { errors.push({ name, code: "function_too_large", message: "حزمة الدالة تفوق الحد" }); continue; }
    const envNames = new Set(), warnings = [];
    for (const [p, u] of all) { if (!/\.(ts|js|mjs|json)$/.test(p)) continue; const t = dec.decode(u); for (const m of t.matchAll(/Deno\.env\.get\(\s*["']([A-Z_][A-Z0-9_]*)["']\s*\)/g)) envNames.add(m[1]); for (const [k, re] of RISKY) if (re.test(t)) warnings.push({ code: k, path: p }); if (/from\s+["'](?:\.\.\/){2,}/.test(t)) warnings.push({ code: "imports_outside_function", path: p }); }
    const verifyJwt = jwt[name] ?? true; if (!verifyJwt) warnings.push({ code: "public_function", message: "verify_jwt=false: الدالة مفتوحة للعموم" });
    out.push({ name, slug: project ? slugFor(project, name) : null, entry, files: all.map(([path, bytes]) => ({ path, bytes })), sha256: sha(all), size: bytes, verifyJwt, envNames: [...envNames].sort(), warnings });
  }
  return { functions: out, errors };
}

export function createFunctionsEngine({ state, deployer, vault, metering, invoker, now = () => Date.now(), limits = {} }) {
  const lim = { ...FN_LIMITS, ...limits };
  const recKey = (project, env, name) => `${project}:${env}:${name}`;
  const api = {
    async deploy(project, env, prepared, { platform = {} } = {}) {
      const report = [];
      for (const fn of prepared.functions) {
        const key = recKey(project, env, fn.name), cur = await state.get("functions", key), runtime = await vault.resolveForRuntime(project, env, fn.envNames, platform);
        if (runtime.missing.length) { await state.put("functions", key, { ...(cur || {}), name: fn.name, status: "waiting_secrets", missing: runtime.missing, version: cur?.version || 0 }); report.push({ name: fn.name, status: "waiting_secrets", missing: runtime.missing }); continue; }
        if (cur?.status === "deployed" && cur.sha256 === fn.sha256 && cur.verifyJwt === fn.verifyJwt) { report.push({ name: fn.name, status: "unchanged", version: cur.version }); continue; }
        try {
          await deployer.deploy({ slug: fn.slug, name: fn.name, entry: fn.entry, files: fn.files, verifyJwt: fn.verifyJwt, env: runtime.env });
          const rec = { name: fn.name, slug: fn.slug, status: "deployed", version: (cur?.version || 0) + 1, sha256: fn.sha256, verifyJwt: fn.verifyJwt, envNames: fn.envNames, deployedAt: now(), previousVersion: cur?.version ?? null };
          await state.put("functions", key, rec); await state.put("function-versions", `${key}:${rec.version}`, { sha256: fn.sha256, deployedAt: rec.deployedAt }); report.push({ name: fn.name, status: "deployed", version: rec.version, warnings: fn.warnings });
        } catch (e) { await state.put("functions", key, { ...(cur || {}), name: fn.name, status: cur?.status === "deployed" ? "deployed" : "failed", lastError: makeRedactor(runtime.secretValues)(String(e.message)).slice(0, 200) }); report.push({ name: fn.name, status: "failed", error: makeRedactor(runtime.secretValues)(String(e.message)).slice(0, 200) }); }
      }
      return { ok: report.every((r) => r.status === "deployed" || r.status === "unchanged"), functions: report, errors: prepared.errors };
    },
    async list(project, env) { return (await state.list("functions", `${project}:${env}:`)).map((x) => x.value); },
    /** /api/<name>[/...] → سجل الدالة النشطة أو null. */
    async route(project, env, path) { const [pp, ...qs] = String(path).split("?"); const m = pp.match(/^\/api\/([a-z][a-z0-9-]{0,40})(\/.*)?$/); if (!m) return null; const rec = await state.get("functions", recKey(project, env, m[1])); return rec?.status === "deployed" ? { fn: rec, subpath: (m[2] || "/") + (qs.length ? "?" + qs.join("?") : "") } : null; },
    async invoke(project, env, req) {
      const r = await api.route(project, env, req.path); if (!r) return { status: 404, headers: { "content-type": "text/plain" }, body: new TextEncoder().encode("not found") };
      if (req.body && req.body.length > lim.maxBody) return { status: 413, headers: { "content-type": "text/plain" }, body: new TextEncoder().encode("payload too large") };
      const t0 = now(); let res;
      try { res = await Promise.race([invoker.invoke({ slug: r.fn.slug, name: r.fn.name, project, env, method: req.method, path: r.subpath, headers: req.headers || {}, body: req.body || new Uint8Array(0) }), new Promise((_, rej) => setTimeout(() => rej(new CoreError("function_timeout", "انتهت مهلة الدالة")), lim.timeoutMs))]); }
      catch (e) { res = { status: e.code === "function_timeout" ? 504 : 502, headers: { "content-type": "text/plain" }, body: new TextEncoder().encode(e.code === "function_timeout" ? "function timeout" : "function error") }; }
      if (metering) { await metering.record(project, "function_invocations", 1); if (res.status >= 500) await metering.record(project, "function_errors", 1); }
      return { ...res, ms: now() - t0 };
    },
    async health(project, env) { const l = await api.list(project, env); return { ok: l.every((f) => f.status === "deployed"), functions: l.map((f) => ({ name: f.name, status: f.status, version: f.version })) }; },
  };
  return api;
}

/** نشر عبر Supabase Management API (multipart). يُستعمل فقط بقرار نشر إنتاجي مُصرَّح؛ مُختبَر أمام خادم محاكٍ. */
export function supabaseFunctionsDeployer({ projectRef, token, fetchFn = globalThis.fetch, base = "https://api.supabase.com" }) {
  return { async deploy({ slug, entry, files, verifyJwt }) {
    const fd = new FormData(); fd.append("metadata", JSON.stringify({ name: slug, entrypoint_path: entry.split("/").pop(), verify_jwt: verifyJwt }));
    for (const f of files) fd.append("file", new Blob([f.bytes]), f.path.replace(/^supabase\/functions\/[^/]+\//, ""));
    const r = await fetchFn(`${base}/v1/projects/${projectRef}/functions/deploy?slug=${encodeURIComponent(slug)}`, { method: "POST", headers: { Authorization: "Bearer " + token }, body: fd });
    if (!r.ok) throw new CoreError("function_deploy_failed", "فشل نشر الدالة", { status: r.status });
  } };
}

/** منفّذ محلي معزول (صندوق بلا شبكة وبيئة نظيفة) لاختبار الدوال دون أي خدمة خارجية. */
export function localFunctionRunner({ sandbox = detectSandbox(), workRoot = tmpdir(), timeoutMs = 10000 } = {}) {
  const store = new Map();
  const RUNNER = `import{pathToFileURL}from"node:url";import fs from"node:fs";
const rq=JSON.parse(fs.readFileSync("/mnt/w/.req.json","utf8"));let handler=null;
globalThis.Deno={serve:(a,b)=>{handler=typeof a==="function"?a:b},env:{get:k=>process.env[k]}};
await import(pathToFileURL("/mnt/w/"+rq.entry).href);
if(!handler){console.log("\\n@@RESP@@"+JSON.stringify({status:500,headers:[],body:""}));process.exit(0)}
const body=rq.body?Buffer.from(rq.body,"base64"):undefined;
const res=await handler(new Request("http://fn.local"+rq.path,{method:rq.method,headers:rq.headers,body:["GET","HEAD"].includes(rq.method)?undefined:body}));
const out=Buffer.from(await res.arrayBuffer()).toString("base64");
console.log("\\n@@RESP@@"+JSON.stringify({status:res.status,headers:[...res.headers],body:out}));process.exit(0);`;
  return {
    deployer: { async deploy({ slug, entry, files, env }) { store.set(slug, { entry, files, env }); } },
    invoker: { async invoke({ slug, method, path, headers, body }) {
      const d = store.get(slug); if (!d) return { status: 404, headers: {}, body: new Uint8Array(0) };
      if (!sandbox.available) throw new CoreError("sandbox_unavailable", "الصندوق غير متاح");
      const base = mkdtempSync(join(workRoot, "sbx-fn-")), w = join(base, "w");
      try {
        mkdirSync(w, { recursive: true }); for (const f of d.files) { const p = join(w, f.path); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.bytes); }
        writeFileSync(join(w, ".runner.mjs"), RUNNER); writeFileSync(join(w, ".req.json"), JSON.stringify({ entry: d.entry, method, path, headers, body: Buffer.from(body).toString("base64") }));
        const r = await runSandboxed({ cwd: w, argv: ["node", "/mnt/w/.runner.mjs"], env: d.env, network: false, timeoutMs, limits: BUILD_LIMITS, redact: makeRedactor(Object.values(d.env)) });
        const m = r.output.match(/@@RESP@@(.*)$/s); if (!m || r.code !== 0) throw new CoreError("function_crashed", "الدالة انتهت بخطأ", { code: r.code });
        const j = JSON.parse(m[1]); return { status: j.status, headers: Object.fromEntries(j.headers), body: new Uint8Array(Buffer.from(j.body, "base64")) };
      } finally { rmSync(base, { recursive: true, force: true }); }
    } },
  };
}
