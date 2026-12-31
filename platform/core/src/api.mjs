/* API العميل الداخلي المستقر (/v1): مشاريع، رفع ZIP وتقرير توافق، بناء ونشر (مهام)، إصدارات وتراجع، أسرار، نطاقات، استهلاك، سجلات وصحة.
   دالة نقية: handle({method,path,query,headers,body}) → {status,json}. المصادقة والباقة من حسابات SABYOR (auth.mjs). كل مورد مرتبط بمالكه:
   مشروع غيرك يظهر كأنه غير موجود (404) فلا تعداد ولا تسريب. لا قيمة سرّ تُرجَع أبداً. */
import { randomBytes } from "node:crypto";
import { CoreError } from "./errors.mjs";
import { SITE_RE } from "./hosting.mjs";
import { importProject } from "./importer.mjs";
import { ENVIRONMENTS } from "./vault.mjs";

const METERING_PLAN = { business: "pro" };
const STATUS_BY_CODE = { bad_project: 400, bad_request: 400, bad_json: 400, bad_secret_name: 400, bad_secret_value: 400, bad_env: 400, bad_domain: 400, bad_subdomain: 400, platform_provided: 400, no_upload: 409, job_in_progress: 409, domain_conflict: 409, domain_reserved: 400, not_retryable: 409, project_exists: 409, project_limit: 403, plan_limit: 403, account_suspended: 403, version_missing: 404, no_previous: 409, no_live: 404, job_unknown: 404, domain_unknown: 404, payload_too_large: 413, unsupported_media: 415, media_limit: 409, rate_limited: 429, unauthorized: 401, not_found: 404, site_not_found: 404, rev_conflict: 409, bad_document: 400, bad_op: 400, bad_blueprint: 400, bad_template: 400, bad_url: 400, blocked_host: 400, not_html: 400, page_too_large: 413, too_large: 413, too_many_redirects: 400, fetch_failed: 502, ai_bad_output: 502, architect_failed: 502, architect_not_configured: 503, bad_state: 400, bad_answer: 400, cannot_skip: 400, incomplete_brief: 400, not_confirmed: 400, brief_mismatch: 409, ai_not_configured: 503, reader_not_configured: 503, media_unavailable: 503, unsupported_elements: 409, xml_dtd_forbidden: 400, xml_bad_tag: 400, xml_empty: 400, xml_limits: 400, xml_mismatch: 400, xml_unclosed: 400, xml_too_large: 413, not_wxr: 400, dump_bad_gzip: 400, dump_no_wordpress: 400, dump_parse: 400, dump_rows_limit: 413, dump_too_large: 413, backup_no_content: 400, nothing_found: 404, ssrf_blocked: 400, dns_failed: 400, url_unreachable: 502, import_failed: 422, zip_bad_path: 400, zip_too_large: 413, zip_too_many_entries: 413, timeout: 504, import_approved: 409, import_state: 409, url_import_disabled: 501 };
const j = (status, json) => ({ status, json });
const need = (cond, code, msg, extra) => { if (!cond) throw new CoreError(code, msg, extra); };
const body = (req) => { if (!req.body?.length) return {}; try { const o = JSON.parse(Buffer.from(req.body).toString("utf8")); need(o && typeof o === "object" && !Array.isArray(o), "bad_json", "جسم الطلب يجب أن يكون كائناً"); return o; } catch (e) { if (e instanceof CoreError) throw e; throw new CoreError("bad_json", "JSON غير صالح"); } };

export function createApi({ log = null, state, storage, hosting, jobs, siteRoutes = null, wpRoutes = null, architectRoutes = null, vault, domains, metering, auth, accounts, limits = {}, now = () => Date.now(), projectLimits = { free: 1, starter: 3, pro: 10, business: 25, enterprise: null } }) {
  const L = { maxUploadBytes: 60 * 1024 * 1024, uploadsPerMinute: 6, keepUploads: 5, ...limits };
  const hits = new Map();
  const rate = (owner, key, max) => { const t = now(), arr = (hits.get(owner + key) || []).filter((x) => t - x < 60000); if (arr.length >= max) throw new CoreError("rate_limited", "طلبات كثيرة؛ حاول بعد قليل"); arr.push(t); hits.set(owner + key, arr); };
  const projectOf = async (id, owner) => { need(SITE_RE.test(id), "not_found", "غير موجود"); const p = await state.get("projects", id); if (!p || p.owner !== owner) throw new CoreError("not_found", "غير موجود"); return p; };
  const mplan = (acct) => METERING_PLAN[acct.plan] || acct.plan || "free";
  async function account(sub) { const a = (await accounts.get(sub)) || { plan: "free", status: "active" }; need(a.status !== "suspended" && a.status !== "churned", "account_suspended", "الحساب موقوف"); return a; }
  const pub = (p) => ({ id: p.id, name: p.name, createdAt: p.createdAt, lastUploadId: p.lastUploadId || null });

  async function route(req, who) {
    const { method, path } = req, seg = path.split("/").filter(Boolean); if (seg[0] !== "v1") throw new CoreError("not_found", "غير موجود");
    const acct = await account(who.sub);
    if (seg[1] === "architect" && architectRoutes) return await architectRoutes({ req, who, seg, acct, rate });
    if (seg[1] !== "projects") throw new CoreError("not_found", "غير موجود");
    // --- مجموعة المشاريع
    if (seg.length === 2) {
      if (method === "GET") return j(200, { projects: (await state.list("projects")).map((x) => x.value).filter((p) => p.owner === who.sub).map(pub) });
      if (method === "POST") {
        const b = body(req), name = String(b.name || "").trim().slice(0, 80), id = String(b.id || name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 63);
        need(name && SITE_RE.test(id), "bad_project", "اسم/معرّف مشروع غير صالح (3–63 حرفاً لاتينياً/أرقاماً/شرطات)");
        need(!(await state.get("projects", id)), "project_exists", "المعرّف مستخدم");
        const mine = (await state.list("projects")).filter((x) => x.value.owner === who.sub).length, lim = projectLimits[acct.plan] === undefined ? projectLimits.free : projectLimits[acct.plan];
        need(lim === null || mine < lim, "project_limit", "بلغت حدّ المشاريع في باقتك", { used: mine, limit: lim });
        const p = { id, name, owner: who.sub, createdAt: now() }; await state.put("projects", id, p); return j(201, { project: pub(p) });
      }
      throw new CoreError("not_found", "غير موجود");
    }
    const p = await projectOf(seg[2], who.sub), id = p.id, sub = seg[3];
    if (seg.length === 3) {
      if (method === "GET") { const live = await hosting.live(id); return j(200, { project: pub(p), live, domains: await domains.list(id), usage: await metering.status(id, mplan(acct)) }); }
      throw new CoreError("not_found", "غير موجود");
    }
    if (sub === "wordpress" && wpRoutes) return await wpRoutes({ req, who, p, seg, acct, mplan, rate });
    if (sub === "site" && siteRoutes) return await siteRoutes({ req, who, p, seg, acct, mplan, rate });
    // --- رفع + تقرير توافق (لا بناء ولا أثر على بنية)
    if (sub === "upload" && method === "PUT") {
      rate(who.sub, "upload", L.uploadsPerMinute); need(req.body?.length, "bad_request", "لا ملف"); need(req.body.length <= L.maxUploadBytes, "payload_too_large", "الملف أكبر من الحد");
      const r = importProject(new Uint8Array(req.body)), uploadId = "u" + randomBytes(6).toString("hex"), key = `uploads/${id}/${uploadId}.zip`;
      if (r.ok || r.manifest) await storage.put(key, new Uint8Array(req.body), { contentType: "application/zip" });
      const keep = (await storage.list(`uploads/${id}/`)); if (keep.length > L.keepUploads) await storage.delete(keep.slice(0, keep.length - L.keepUploads));
      const m = r.manifest || null;
      if (r.ok) await state.put("projects", id, { ...p, lastUploadId: uploadId, lastUploadKey: key });
      return j(r.ok ? 201 : 422, { uploadId: r.ok ? uploadId : null, supported: !!r.ok, report: { kind: m?.kind || null, framework: m?.framework || null, runtimes: m?.runtimeNeeds || [], supported: !!m?.supported, build: m?.build ? { needed: !!m.build.needed, outputDir: m.build.outputDir || null } : null, files: m?.files || null, risks: (m?.risks || []).map((x) => ({ level: x.level, code: x.code })), excludedFromPublish: (m?.publishExclude || []).length, secretFilesDropped: r.report?.excluded?.secrets || 0, quarantined: (r.report?.quarantined || []).map((q) => ({ path: q.path, reason: q.reason })), env: m?.env ? { required: m.env.required, public: m.env.public, platform: m.env.platform } : null }, errors: (r.errors || []).map((e) => ({ code: e.code, reason: e.reason, message: e.message })) });
    }
    // --- نشر (مهام)
    if (sub === "deployments" && method === "POST") {
      const b = body(req); const env = b.env || "production"; need(ENVIRONMENTS.includes(env), "bad_env", "بيئة غير معروفة");
      const key = b.uploadId ? `uploads/${id}/${String(b.uploadId).replace(/[^A-Za-z0-9]/g, "")}.zip` : p.lastUploadKey; need(key && (await storage.get(key)), "no_upload", "ارفع ملف المشروع أولاً");
      const job = await jobs.enqueue({ project: id, owner: who.sub, env, uploadKey: key, plan: mplan(acct), subdomain: b.subdomain || null, customDomain: b.customDomain || null, allowDestructive: b.allowDestructive === true });
      return j(202, { job });
    }
    if (sub === "jobs") {
      if (seg.length === 4 && method === "GET") return j(200, { jobs: await jobs.list(id) });
      const job = seg[4] ? await jobs.get(id, seg[4]) : null; need(job, "job_unknown", "مهمة غير موجودة");
      if (seg.length === 5 && method === "GET") return j(200, { job });
      if (seg[5] === "cancel" && method === "POST") return j(200, await jobs.cancel(id, seg[4]));
      if (seg[5] === "retry" && method === "POST") return j(202, { job: await jobs.retry(id, seg[4]) });
    }
    if (sub === "versions" && method === "GET") return j(200, { versions: await hosting.versions(id), live: await hosting.live(id) });
    if (sub === "rollback" && method === "POST") { const b = body(req); const r = await hosting.rollback(id, b.version || null); return j(200, r); }
    if (sub === "health" && method === "GET") { const live = await hosting.live(id); if (!live) return j(200, { live: null, ok: false }); return j(200, { live, ...(await hosting.health(id, live.version)) }); }
    if (sub === "logs" && method === "GET") { const all = await jobs.list(id, { limit: 10 }); return j(200, { jobs: all.map((x) => ({ id: x.id, status: x.status, attempts: x.attempts, createdAt: x.createdAt, stages: x.stages, log: x.log, error: x.result?.error || null })) }); }
    if (sub === "usage" && method === "GET") return j(200, await metering.status(id, mplan(acct)));
    // --- أسرار: كتابة وقائمة أسماء فقط؛ لا قراءة قيم من هنا
    if (sub === "secrets") {
      const env = seg[4] || req.query?.env || "production"; need(ENVIRONMENTS.includes(env), "bad_env", "بيئة غير معروفة");
      if (seg.length <= 5 && method === "GET") return j(200, { env, secrets: await vault.names(id, env) });
      if (seg.length === 6 && method === "PUT") { const b = body(req); await vault.set(id, env, seg[5], b.value, { by: "user:" + who.sub.slice(0, 8) }); return j(200, { ok: true, name: seg[5] }); }
      if (seg.length === 6 && method === "DELETE") { await vault.delete(id, env, seg[5], { by: "user:" + who.sub.slice(0, 8) }); return j(200, { ok: true }); }
    }
    // --- نطاقات
    if (sub === "domains") {
      if (seg.length === 4 && method === "GET") return j(200, { domains: await domains.list(id) });
      if (seg.length === 4 && method === "POST") { const b = body(req); return j(201, await domains.addCustom(id, b.host)); }
      if (seg.length === 6 && seg[5] === "verify" && method === "POST") { const r = await domains.verify(id, decodeURIComponent(seg[4])); return j(200, r.status === "ssl_pending" ? await domains.refreshSsl(id, decodeURIComponent(seg[4])) : r); }
      if (seg.length === 5 && method === "DELETE") { await domains.remove(id, decodeURIComponent(seg[4])); return j(200, { ok: true }); }
    }
    throw new CoreError("not_found", "غير موجود");
  }
  return {
    async handle(req) {
      try {
        const m = /^Bearer ([A-Za-z0-9._-]+)$/.exec(req.headers?.authorization || ""); const who = m ? auth.verify(m[1]) : null; if (!who) return j(401, { error: { code: "unauthorized", message: "تسجيل الدخول مطلوب" } });
        return await route(req, who);
      } catch (e) {
        const code = e.code || "error", st = STATUS_BY_CODE[code] || (e instanceof CoreError ? 400 : 500);
        if (st === 500) { try { (log || console.error)(`[core] internal ${req?.method || ""} ${String(req?.url || "").split("?")[0]} — ${String(e?.stack || e).slice(0, 1500)}`); } catch { /* */ } }   // يُسجَّل في سجل الخادم فقط؛ الاستجابة للعميل لا تتغير
        return j(st, { error: { code: st === 500 ? "internal" : code, message: st === 500 ? "خطأ داخلي" : String(e.message).slice(0, 200), ...(e.used != null ? { used: e.used, limit: e.limit } : {}), ...(e.code === "unsupported_elements" ? { details: { unsupported: e.unsupported, total: e.total, dropped: e.dropped } } : {}) } });
      }
    },
  };
}
