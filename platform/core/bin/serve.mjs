#!/usr/bin/env node
/* تشغيل Platform Core محلياً/تجريبياً كخدمة HTTP واحدة (Customer API + بوابة المواقع) بحالة وتخزين على القرص.
   - المصادقة حقيقية: JWT من Supabase Auth لمشروع SABYOR عبر JWKS (ES256/RS256) — لا أسرار هنا. المفتاح العام يُجلب عند الإقلاع ويُجدَّد دورياً وعند kid مجهول.
   - النشر إلى الحافة (اختياري): EDGE_URL + EDGE_KEY (مفتاح خدمة، من البيئة فقط ولا يُطبع) + EDGE_CONFIRM=<ref> ⇒ تخزين Supabase Storage ومؤشر core_edge_* كما في edge-gate/eg4-live.mjs.
     يرفض مشروع ALYSSUM. الموزّع الحي يخدم https://<sub>.sabyor.com من الحافة؛ ربط الموقع (صف saas_sites + pointer.bind) خطوة تزويد منفصلة لا يقوم بها هذا الملف.
   - مزوّد الذكاء: AI_PROVIDER=local (الافتراضي، حتمي بلا شبكة) | supabase (يُحمَّل ../src/siteengine/llm-supabase.mjs ديناميكياً إن وُجد).
   الاستعمال:  node platform/core/bin/serve.mjs   (PORT=8787 CORE_DATA_DIR=./.core-data CORE_CORS_ORIGINS=http://127.0.0.1:8765 …)
   كمكتبة (للاختبارات):  import { startCore } from "./serve.mjs". المتغيرات في أعلى startCore. */
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { createPlatformCore } from "../src/core.mjs";
import { fileState } from "../src/state.mjs";
import { fsStorage, supabaseStorage } from "../src/storage.mjs";
import { localKms } from "../src/kms.mjs";
import { jwtVerifier } from "../src/auth.mjs";
import { localSslProvider, nodeResolver } from "../src/adapters/ssl-local.mjs";
import { supabasePointer } from "../src/edge.mjs";

const FORBIDDEN_REFS = new Set(["qvdaiundlkfbmjlummni"]);          // ALYSSUM: لا يُلمس أبداً
const SB_REF = /^https:\/\/([a-z0-9]{20})\.supabase\.co$/;
const secretFile = (dir, name) => { const f = join(dir, name); if (existsSync(f)) return readFileSync(f, "utf8").trim(); const v = randomBytes(24).toString("base64url"); writeFileSync(f, v, { mode: 0o600 }); return v; };

/** يجلب JWKS ويُرجع محقّقاً؛ المحقّق متزامن (يتوقعه api.mjs)، والتجديد في الخلفية. */
async function liveVerifier({ jwksUrl, issuer, fetchFn = globalThis.fetch, refreshMs = 600000, now = () => Date.now() }) {
  const load = async () => { const r = await fetchFn(jwksUrl); if (!r.ok) throw new Error("jwks_http_" + r.status); const j = await r.json(); if (!Array.isArray(j.keys)) throw new Error("jwks_bad"); return jwtVerifier({ jwks: j, issuer, audience: "authenticated", now }); };
  let cur = await load(), last = Date.now(), pending = null;
  const refresh = () => { if (pending) return pending; pending = load().then((v) => { cur = v; last = Date.now(); }, () => { }).finally(() => { pending = null; }); return pending; };
  const timer = setInterval(refresh, refreshMs); timer.unref?.();
  return { verify(token) { const v = cur.verify(token); if (!v && Date.now() - last > 60000 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(String(token))) refresh(); return v; }, refresh, stop: () => clearInterval(timer) };
}

export async function startCore(env = process.env, overrides = {}) {
  const dir = resolve(env.CORE_DATA_DIR || "./.core-data"); mkdirSync(join(dir, "state"), { recursive: true }); mkdirSync(join(dir, "storage"), { recursive: true }); mkdirSync(join(dir, "certs"), { recursive: true });
  const supaUrl = String(env.SUPABASE_URL || "https://qsbhblhzhjbyufnzqhqo.supabase.co").replace(/\/+$/, ""), m = SB_REF.exec(supaUrl);
  if (!m) throw new Error("SUPABASE_URL غير صالح"); if (FORBIDDEN_REFS.has(m[1])) throw new Error("رفض: مشروع ALYSSUM");
  const auth = overrides.auth || await liveVerifier({ jwksUrl: env.AUTH_JWKS_URL || `${supaUrl}/auth/v1/.well-known/jwks.json`, issuer: env.AUTH_ISSUER || `${supaUrl}/auth/v1` });
  const plan = env.CORE_DEFAULT_PLAN || "free", accounts = overrides.accounts || { async get() { return { plan, status: "active" }; } };
  // الحافة (اختيارية)
  let edge = null; const edgeUrl = String(env.EDGE_URL || "").replace(/\/+$/, ""), edgeKey = env.EDGE_KEY || "";
  if (edgeUrl || edgeKey) {
    const em = SB_REF.exec(edgeUrl); if (!em || !edgeKey) throw new Error("EDGE_URL وEDGE_KEY مطلوبان معاً");
    if (FORBIDDEN_REFS.has(em[1])) throw new Error("رفض: مشروع ALYSSUM"); if (env.EDGE_CONFIRM !== em[1]) throw new Error("EDGE_CONFIRM يجب أن يساوي معرّف المشروع");
    edge = { store: supabaseStorage({ url: edgeUrl, key: edgeKey, bucket: "sites" }), pointer: supabasePointer({ url: edgeUrl, key: edgeKey }), keep: 3 };
  }
  const siteOpts = { ...(overrides.siteOpts || {}) };
  if ((env.AI_PROVIDER || "local") === "supabase" && !siteOpts.llm) {
    let mod; try { mod = await import("../src/siteengine/llm-supabase.mjs"); } catch (e) { throw new Error("AI_PROVIDER=supabase لكن llm-supabase.mjs غير متاح: " + e.message); }
    siteOpts.llm = mod.supabaseAiProvider({ url: supaUrl, fn: env.AI_FN || "ai", getToken: overrides.aiToken || (async () => env.AI_TOKEN || ""), maxCalls: Number(env.AI_MAX_CALLS || 10), maxTokens: Number(env.AI_MAX_TOKENS || 4000) });
  }
  const apiHosts = String(env.CORE_API_HOSTS || "127.0.0.1,localhost").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const corsOrigins = String(env.CORE_CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const core = await createPlatformCore({
    state: fileState(join(dir, "state")), storage: fsStorage(join(dir, "storage")), kms: localKms({ passphrase: env.CORE_KMS_PASSPHRASE || secretFile(dir, ".kms-pass") }), auth, accounts,
    resolver: overrides.resolver || nodeResolver(), sslProvider: overrides.sslProvider || localSslProvider({ dir: join(dir, "certs") }), domainSecret: env.CORE_DOMAIN_SECRET || secretFile(dir, ".domain-secret"),
    platformDomain: env.CORE_PLATFORM_DOMAIN || "sabyor.com", cnameTarget: env.CORE_CNAME_TARGET || "cname.sabyor.com", apiHosts, corsOrigins, edge, siteOpts, jobOpts: overrides.jobOpts || {}, apiLimits: overrides.apiLimits || {},
  });
  const worker = core.jobs.start(Number(env.CORE_WORKER_MS || 400));                       // عامل الطابور (البناء/النشر) في العملية نفسها
  const port = await core.server.listen(Number(env.PORT ?? 8787), env.HOST || "127.0.0.1");
  return { ...core, port, edgeEnabled: !!edge, aiProvider: siteOpts.llm?.id || "local-deterministic", stop: async () => { try { await worker?.stop?.(); } catch { /* لا شيء */ } auth.stop?.(); await core.server.close(); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startCore().then((c) => { console.log(`Platform Core على http://${process.env.HOST || "127.0.0.1"}:${c.port}  (حافة: ${c.edgeEnabled ? "نعم" : "لا"} · ذكاء: ${c.aiProvider})`); },
    (e) => { console.error("تعذّر الإقلاع:", e.message); process.exit(2); });
}
