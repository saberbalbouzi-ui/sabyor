/* طابور مهام البناء/النشر: حالات دائمة (في state)، حجز بإيجار (lease) مع نبض، استئناف بعد توقف العامل، إعادة محاولة بتأخير أسّي للأعطال العابرة فقط،
   إلغاء (يقتل مجموعة عمليات الصندوق ويُنظّف)، سجل مراحل وتقدّم لكل مهمة. العامل يعمل خارج عملية API ولا يشغّل شيفرة العميل إلا داخل الصندوق.
   الحالات: queued → running → succeeded | failed | needs_secrets | unsupported | cancelled. لا مهمة تنتهي بحالة وسيطة بعد استئناف الإيجار. */
import { randomBytes } from "node:crypto";
import { CoreError } from "./errors.mjs";

export const JOB_STATES = Object.freeze(["queued", "running", "succeeded", "failed", "needs_secrets", "unsupported", "cancelled"]);
const TERMINAL = new Set(["succeeded", "failed", "needs_secrets", "unsupported", "cancelled"]);
/** أعطال عابرة تستحق إعادة المحاولة تلقائياً؛ غيرها (بناء فاشل، رفض أمني، حد باقة...) نهائي ولا يُعاد عبثاً. */
export const TRANSIENT = new Set(["storage_error", "install_timeout", "egress_setup_failed", "state_error", "lease_lost", "edge_publish_failed"]);
const pid = (p) => { if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(String(p))) throw new CoreError("bad_project", "معرّف مشروع غير صالح"); return p; };
const jid = (j) => { if (!/^j[0-9a-f]{16}$/.test(String(j))) throw new CoreError("bad_job", "معرّف مهمة غير صالح"); return j; };

export function createJobs({ state, storage, pipeline, now = () => Date.now(), leaseMs = 30000, heartbeatMs = 5000, maxAttempts = 3, backoffMs = 2000, workerId = "w" + randomBytes(3).toString("hex"), maxLogEntries = 400 }) {
  const jns = (p) => `jobs:${pid(p)}`;
  const running = new Map();                                         // jobId → AbortController (هذه العملية فقط)
  const getJob = async (p, id) => state.get(jns(p), jid(id));
  const save = (j) => state.put(jns(j.project), j.id, j);
  const idxKey = (j) => `${String(j.notBefore || j.createdAt).padStart(14, "0")}-${j.id}`;
  const enqueueIdx = (j) => state.put("jobqueue", idxKey(j), { project: j.project, id: j.id });
  const api = {
    /** يضيف مهمة نشر. uploadKey: مفتاح الـZIP في التخزين (يُحفظ قبل الإدراج). plan: من حساب المالك خادمياً لا من العميل. */
    async enqueue({ project, owner, env = "production", uploadKey, plan = "free", subdomain = null, customDomain = null, allowDestructive = false, compat = false }) {
      pid(project); if (!uploadKey) throw new CoreError("no_upload", "لا ملف مرفوع");
      const open = (await state.list(jns(project))).map((x) => x.value).find((j) => !TERMINAL.has(j.status));
      if (open) throw new CoreError("job_in_progress", "توجد مهمة جارية لهذا المشروع", { jobId: open.id, status: open.status });
      const j = { id: "j" + randomBytes(8).toString("hex"), project, owner, env, uploadKey, plan, subdomain, customDomain, allowDestructive, compat, status: "queued", attempts: 0, createdAt: now(), notBefore: null, stages: [], log: [], result: null, cancelRequested: false };
      await save(j); await enqueueIdx(j); return api.view(j);
    },
    view(j) { const { uploadKey, owner, ...pub } = j; return pub; },
    async get(project, id) { const j = await getJob(project, id); return j ? api.view(j) : null; },
    async list(project, { limit = 50 } = {}) { return (await state.list(jns(project))).map((x) => api.view(x.value)).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit); },
    /** إلغاء: في الطابور → فوراً؛ جارٍ → علم + قتل الصندوق (محلياً) أو يلتقطه العامل عند النبض. نهائي → لا شيء. */
    async cancel(project, id) {
      const j = await getJob(project, id); if (!j) throw new CoreError("job_unknown", "مهمة غير موجودة");
      if (TERMINAL.has(j.status)) return { status: j.status, changed: false };
      if (j.status === "queued") { await save({ ...j, status: "cancelled", finishedAt: now(), log: [...j.log, { at: now(), msg: "أُلغيت قبل البدء" }] }); await state.delete("jobqueue", idxKey(j)); return { status: "cancelled", changed: true }; }
      await save({ ...j, cancelRequested: true }); running.get(j.id)?.abort(); return { status: "running", changed: true, cancelRequested: true };
    },
    /** إعادة محاولة يدوية لمهمة فاشلة/ملغاة/تنتظر أسراراً. يُعاد من البداية (المراحل متكافئة: لا شيء يُفعَّل قبل نجاح الفحص الصحي). */
    async retry(project, id) {
      const j = await getJob(project, id); if (!j) throw new CoreError("job_unknown", "مهمة غير موجودة");
      if (!["failed", "cancelled", "needs_secrets"].includes(j.status)) throw new CoreError("not_retryable", "لا يمكن إعادة محاولة هذه الحالة", { status: j.status });
      const open = (await state.list(jns(project))).map((x) => x.value).find((x) => x.id !== j.id && !TERMINAL.has(x.status)); if (open) throw new CoreError("job_in_progress", "توجد مهمة جارية", { jobId: open.id });
      const n = { ...j, status: "queued", cancelRequested: false, notBefore: null, finishedAt: null, result: null, stages: [], log: [...j.log, { at: now(), msg: "إعادة محاولة يدوية" }] };
      await save(n); await enqueueIdx(n); return api.view(n);
    },
    /** يحجز مهمة: الأقدم الجاهزة في الطابور، أو مهمة جارية انتهى إيجارها (عامل مات) ← استئناف من البداية. */
    async claim() {
      const t = now();
      for (const { key, value: q } of await state.list("jobqueue")) {
        const j = await getJob(q.project, q.id);
        if (!j || j.status !== "queued") { await state.delete("jobqueue", key); continue; }
        if (j.notBefore && j.notBefore > t) continue;
        return api._take(j, key);
      }
      for (const { value: r } of await state.list("jobrun")) {
        if (r.leaseUntil > t) continue;
        const j = await getJob(r.project, r.id); if (!j || j.status !== "running") { await state.delete("jobrun", r.id); continue; }
        if (j.attempts >= maxAttempts) {                                  // عامل يموت في كل مرة (حلقة سم): فشل نهائي بدل استئناف أبدي
          await save({ ...j, status: "failed", finishedAt: t, result: { ok: false, error: { code: "worker_died", message: "توقّف العامل أثناء التنفيذ مراراً؛ أعد المحاولة يدوياً" } }, log: [...j.log, { at: t, msg: "فشل نهائي: انقطع العامل " + j.attempts + " مرات" }] });
          await state.delete("jobrun", r.id); continue;
        }
        return api._take({ ...j, log: [...j.log, { at: t, msg: "استُؤنفت بعد انقطاع العامل (انتهى الإيجار)" }] }, null);
      }
      return null;
    },
    async _take(j, qkey) {
      const tok = workerId + ":" + randomBytes(3).toString("hex"), t = now();
      const nj = { ...j, status: "running", attempts: j.attempts + 1, startedAt: t, stages: [], claimToken: tok };
      await save(nj); await state.put("jobrun", nj.id, { project: nj.project, id: nj.id, token: tok, leaseUntil: t + leaseMs });
      if (qkey) await state.delete("jobqueue", qkey);
      const back = await getJob(nj.project, nj.id); if (back.claimToken !== tok) return null;      // سباق عاملين: الخاسر ينسحب
      return nj;
    },
    /** ينفّذ مهمة محجوزة حتى نهايتها. */
    async execute(j) {
      const ctl = new AbortController(); running.set(j.id, ctl);
      let cur = j, dirty = false, saving = Promise.resolve();
      const mut = (fn) => { cur = fn(cur); dirty = true; saving = saving.then(() => save(cur)).catch(() => {}); };
      const hb = setInterval(async () => {
        try { const fresh = await getJob(j.project, j.id); if (!fresh || fresh.claimToken !== j.claimToken) return ctl.abort("lease_lost"); if (fresh.cancelRequested) ctl.abort("cancel"); await state.put("jobrun", j.id, { project: j.project, id: j.id, token: j.claimToken, leaseUntil: now() + leaseMs }); } catch { /* */ }
      }, heartbeatMs); hb.unref?.();
      const onStage = (x) => mut((c) => { if (x.log) return { ...c, log: [...c.log, { at: now(), stage: x.name, ...x.log }].slice(-maxLogEntries) }; const stages = c.stages.filter((s) => s.name !== x.name); stages.push({ name: x.name, status: x.status, ...(x.ms != null ? { ms: x.ms } : {}), ...(x.detail ? { detail: x.detail } : {}), ...(x.error ? { error: x.error } : {}) }); return { ...c, stages }; });
      let out;
      try {
        const zipObj = await storage.get(j.uploadKey);
        if (!zipObj) throw new CoreError("upload_missing", "ملف الرفع غير موجود");
        out = await pipeline.run({ project: j.project, env: j.env, zip: zipObj.bytes, plan: j.plan, subdomain: j.subdomain, customDomain: j.customDomain, allowDestructive: j.allowDestructive, compat: j.compat, signal: ctl.signal, onStage, runId: j.id });
      } catch (e) { out = { status: "failed", error: { code: e.code || "error", message: String(e.message).slice(0, 200) } }; }
      finally { clearInterval(hb); running.delete(j.id); }
      await saving;
      const fresh = (await getJob(j.project, j.id)) || cur;
      if (fresh.claimToken !== j.claimToken) return { status: "lease_lost" };                   // مهمة سُلِّمت لعامل آخر: لا نكتب فوقها
      const cancelled = out.status === "cancelled" || ctl.signal.reason === "cancel";
      let status = cancelled ? "cancelled" : out.status === "live" ? "succeeded" : out.status === "needs_secrets" ? "needs_secrets" : out.status === "unsupported" ? "unsupported" : "failed";
      const transient = status === "failed" && TRANSIENT.has(out.error?.code) && fresh.attempts < maxAttempts;
      const result = { status: out.status, url: out.url || null, version: out.version || null, error: out.error || null, needs: out.needs || null, services: out.services || null, ms: out.ms };
      const fin = { ...fresh, stages: out.stages ? out.stages.map((s) => ({ name: s.name, status: s.status, ...(s.ms != null ? { ms: s.ms } : {}), ...(s.detail ? { detail: s.detail } : {}), ...(s.error ? { error: s.error } : {}) })) : fresh.stages, result, finishedAt: now() };
      if (transient) { const delay = backoffMs * 2 ** (fresh.attempts - 1); const n = { ...fin, status: "queued", notBefore: now() + delay, finishedAt: null, log: [...fresh.log, { at: now(), msg: `عطل عابر (${out.error.code}) — إعادة محاولة بعد ${delay}ms`, attempt: fresh.attempts }] }; await save(n); await enqueueIdx(n); await state.delete("jobrun", j.id); return { status: "requeued", job: api.view(n) }; }
      const n = { ...fin, status, log: [...fresh.log, { at: now(), msg: "انتهت: " + status }] }; await save(n); await state.delete("jobrun", j.id); return { status, job: api.view(n) };
    },
    /** دورة عامل واحدة: يحجز ويُنفّذ مهمة إن وُجدت. */
    async runOnce() { const j = await api.claim(); if (!j) return null; return api.execute(j); },
    start(intervalMs = 500) { let stop = false, busy = false; const t = setInterval(async () => { if (stop || busy) return; busy = true; try { while (!stop && (await api.runOnce())) { /* استنزف الطابور */ } } catch { /* */ } finally { busy = false; } }, intervalMs); t.unref?.(); return { stop: () => { stop = true; clearInterval(t); } }; },
    abortLocal(id) { running.get(id)?.abort("cancel"); },
  };
  return api;
}
