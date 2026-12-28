/* نشر المخرجات إلى «الحافة» (خيار B): المضيف يبني وينشر نسخة غير قابلة للتعديل إلى حاوية **خاصة** (staging) ثم يفعّلها: التفعيل ينشرها (published) ويحرّك المؤشر بمعاملة واحدة؛ الموزّع يخدم من المخزن بلا أي اتصال بالمضيف.
   البادئة الرسمية الوحيدة: source = core:<project>:<version>  (النمط القديم core:<project> بلا إصدار = جسر الاختبار A فقط، لا يُكتب في الإنتاج. لا بادئة ed: في أي مكان).
   التخطيط:  <site>/v/<version>/.deploy.json (البيان، يُكتب آخراً) + <site>/v/<version>/<path> (الملفات).
   الذرّية: لا يتحرك المؤشر إلا بعد: تسجيل الإصدار ← رفع كل الملف مع قراءة راجعة ← البيان آخراً ← complete (يتحقق من المخزن نفسه) ← set بشرط expect. أي فشل قبل set يترك الموقع على الإصدار السابق. التراجع = مؤشر فقط (لا مضيف). */
import { createHash } from "node:crypto";
import { CoreError } from "./errors.mjs";
import { SITE_RE } from "./hosting.mjs";

const sha = (u8) => createHash("sha256").update(u8).digest("hex"), enc = new TextEncoder(), dec = new TextDecoder();
export const VERSION_RE = /^v[0-9a-z]{4,12}-[0-9a-f]{8}$/;
/** حدود الخطة المجانية على Supabase: 50MB للملف، 1GB للمشروع كله (يشاركه محرّك الوسائط وغيره ⇒ نحجز هامشاً). */
export const EDGE_LIMITS = Object.freeze({ maxFileBytes: 52428800, quotaBytes: 1073741824, quotaReserve: 0.25 });
const okSite = (s) => { if (!SITE_RE.test(String(s))) throw new CoreError("bad_site", "معرّف موقع غير صالح"); return s; };
const okVer = (v) => { if (!VERSION_RE.test(String(v))) throw new CoreError("bad_version", "معرّف إصدار غير صالح"); return v; };
export const edgeSource = (site, version) => `core:${okSite(site)}:${okVer(version)}`;
/** أخطاء الحافة التي لا تُعاد محاولتها (المحاولة نفسها ستفشل). غيرها عابر: يُعاد النشر تلقائياً. */
export const EDGE_PERMANENT = new Set(["edge_file_too_large", "edge_quota_exceeded", "edge_unbound", "edge_version_conflict", "source_corrupt", "version_missing", "edge_site_inactive", "edge_object_not_staging", "edge_object_path_invalid", "edge_object_exceeds_declared", "edge_object_move_forbidden", "edge_object_delete_forbidden", "edge_object_rejected", "bad_site", "bad_version"]);

/** يحوّل رسالة خطأ قاعدة البيانات «edge:<name>: …» إلى CoreError. */
export function edgeErrorFrom(message, extra = {}) {
  const m = /^edge:([a-z_]+)(?::\s*(.*))?$/s.exec(String(message || "")); if (!m) return null;
  const code = m[1].startsWith("pointer_") ? m[1] : "edge_" + m[1]; return new CoreError(code, m[2] || code, extra);
}

/** مرجع تنفيذ المؤشر في الذاكرة بالدلالات نفسها لدوال SQL (للاختبارات ولتمرين المراجعة). edge: مخزن الحافة للتحقق من الاكتمال. */
export function memoryPointer({ edge, autoBind = false, onChange = null, limits = EDGE_LIMITS, now = () => Date.now() } = {}) {
  const bound = new Map(), versions = new Map(), live = new Map(), log = []; let chain = Promise.resolve();
  const vk = (p, v) => p + "|" + v, E = (n, msg) => new CoreError(n.startsWith("pointer_") ? n : "edge_" + n, msg || n);
  const lock = (fn) => { const r = chain.then(fn, fn); chain = r.then(() => {}, () => {}); return r; };            // تسلسل كالقفل الاستشاري
  const isBound = (project) => bound.has(project) || (autoBind ? (bound.set(project, { legacy: null }), true) : false);
  const rec = (action, project, from, to, ok, detail = {}) => log.push({ at: now(), action, project, from, to, ok, ...detail });   // مثل SQL: العمليات الفاشلة لا تُسجَّل (تتراجع معاملتها)
  const effective = () => Math.floor(limits.quotaBytes * (1 - limits.quotaReserve));
  async function verifyObjects(project, version) {
    const v = versions.get(vk(project, version)); if (!v) throw E("not_complete", "إصدار غير مسجّل");
    const keys = await edge.list(`${project}/v/${version}/`), manifest = `${project}/v/${version}/.deploy.json`;
    if (!keys.includes(manifest) || keys.length !== v.files + 1) throw E("incomplete", "ملفات الإصدار في الحافة ناقصة أو زائدة");
    let sum = 0; for (const k of keys) if (k !== manifest) { const g = await edge.get(k); sum += g ? g.bytes.length : 0; }
    if (sum !== v.bytes) throw E("incomplete", "حجم الملفات في الحافة لا يطابق المسجّل");
  }
  const api = {
    kind: "memory", log, bound, versions, live,
    async bind(project, { legacySource = null } = {}) { return lock(async () => { okSite(project); if (!bound.has(project)) { bound.set(project, { legacy: legacySource }); rec("bind", project, null, null, true); } return { ok: true }; }); },
    async unbind(project) { return lock(async () => { const b = bound.get(project); if (!b) throw E("unbound", "غير مربوط"); const cur = live.get(project); live.delete(project); for (const v of versions.values()) if (v.project === project && v.status === "published") v.status = "staged"; bound.delete(project); rec("unbind", project, cur?.version ?? null, null, true, { restored: b.legacy }); onChange?.(project, null, b.legacy); return { ok: true, restored: b.legacy }; }); },
    async get(project) { okSite(project); const l = live.get(project); return l ? { version: l.version, previous: l.prev ?? null, seq: l.seq } : null; },
    async register(project, version, { files, bytes, maxFile, manifestSha }) {
      return lock(async () => {
        okSite(project); okVer(version); if (maxFile > limits.maxFileBytes) throw E("file_too_large", "ملف يتجاوز الحد"); if (!isBound(project)) throw E("unbound", "المشروع غير مربوط بموقع");
        const cur = versions.get(vk(project, version));
        if (cur && (cur.status === "staged" || cur.status === "published")) { if (cur.manifestSha !== manifestSha) throw E("version_conflict", "الإصدار موجود بمحتوى مختلف"); return { status: cur.status, already: true }; }
        let used = 0; for (const [k, v] of versions) if (k !== vk(project, version) && v.status !== "purged") used += v.bytes;
        if (used + bytes > effective()) throw E("quota_exceeded", "حصة التخزين لا تكفي");
        versions.set(vk(project, version), { project, version, status: "staging", files, bytes, maxFile, manifestSha }); rec("register", project, null, version, true); return { status: "staging", already: false };
      });
    },
    async complete(project, version) { return lock(async () => { const v = versions.get(vk(project, version)); if (!v) throw E("not_complete", "إصدار غير مسجّل"); if (v.status === "purged") throw E("not_complete", "إصدار مُنظَّف"); await verifyObjects(project, version); if (v.status === "staging") { v.status = "staged"; rec("complete", project, null, version, true); } return { ok: true }; }); },
    async set(project, version, { expect = null, actor = "host", action = "set" } = {}) {
      return lock(async () => {
        okSite(project); okVer(version); if (!isBound(project)) throw E("unbound", "الموقع غير مربوط بمشروع");
        const cur = live.get(project), v = versions.get(vk(project, version));
        if (!v || (v.status !== "staged" && v.status !== "published")) throw E("not_complete", "الإصدار غير مكتمل");
        if (action === "rollback" && v.status !== "published") throw E("not_published", "التراجع لا يكون إلا إلى إصدار نُشر سابقاً");
        await verifyObjects(project, version);
        if (expect !== null && (cur?.version ?? "") !== expect) throw E("pointer_conflict", "المؤشر تغيّر منذ قراءته");
        if (cur && cur.version === version) { onChange?.(project, version, null); return { ok: true, version, previous: cur.prev ?? null, seq: cur.seq, unchanged: true }; }
        v.status = "published";                                                                             // النشر والمؤشر بخطوة واحدة (الدالة متسلسلة بالقفل)
        const n = { version, prev: cur?.version ?? null, seq: (cur?.seq ?? 0) + 1 }; live.set(project, n); rec(action, project, cur?.version ?? null, version, true, { actor }); onChange?.(project, version, null);
        return { ok: true, version, previous: n.prev, seq: n.seq };
      });
    },
    async rollback(project, { to = null, actor = "host" } = {}) {
      okSite(project); const cur = live.get(project); const target = to ?? cur?.prev; if (!cur) throw E("unbound", "لا إصدار مفعّل"); if (!target) throw E("no_previous", "لا إصدار سابق للتراجع إليه");
      return api.set(project, target, { actor, action: "rollback" });
    },
    async purge(project, version) { return lock(async () => { const cur = live.get(project), v = versions.get(vk(project, version)); if (!v) return { ok: true, unchanged: true, objects: [] }; if (cur && (cur.version === version || cur.prev === version)) throw E("protected", "إصدار مفعّل أو سابق مباشر"); const was = v.status; if (was !== "purged") { v.status = "purged"; rec("purge", project, null, version, true); } return { ok: true, unchanged: was === "purged", objects: await edge.list(`${project}/v/${version}/`) }; }); },
    async usage() { let bytes = 0, n = 0; for (const v of versions.values()) if (v.status !== "purged") { bytes += v.bytes; n++; } return { bytes, versions: n, quota: effective() }; },
  };
  return api;
}

/** مؤشر Supabase: يستدعي دوال core_edge_* و core_get_live/core_set_live (مفتاح service_role فقط؛ لا تُنفَّذ إلا ببوابة مستقلة). */
export function supabasePointer({ url, key, fetchFn = globalThis.fetch }) {
  const H = { apikey: key, Authorization: "Bearer " + key, "content-type": "application/json" }, base = url.replace(/\/$/, "") + "/rest/v1/rpc/";
  async function rpc(fn, args) {
    let r; try { r = await fetchFn(base + fn, { method: "POST", headers: H, body: JSON.stringify(args) }); } catch (e) { throw new CoreError("pointer_error", "تعذّر الاتصال بقاعدة المؤشر", { cause: String(e.message || e) }); }
    const text = await r.text(); let j = null; try { j = text ? JSON.parse(text) : null; } catch (_) { /* غير JSON */ }
    if (!r.ok) throw edgeErrorFrom(j?.message ?? "", { status: r.status }) || new CoreError("pointer_error", "فشل استدعاء قاعدة المؤشر", { status: r.status, fn });
    return j;
  }
  return {
    kind: "supabase", rpc,
    bind: (project, { siteId, actor = "host" } = {}) => rpc("core_edge_bind", { p_project: project, p_site: siteId, p_actor: actor }),
    unbind: (project, { actor = "host" } = {}) => rpc("core_edge_unbind", { p_project: project, p_actor: actor }),
    async get(project) { const j = await rpc("core_get_live", { p_project: project }); return j && j.version ? { version: j.version, previous: j.previous ?? null, seq: j.seq } : null; },
    register: (project, version, m) => rpc("core_edge_register", { p_project: project, p_version: version, p_files: m.files, p_bytes: m.bytes, p_max_file: m.maxFile, p_manifest_sha: m.manifestSha }),
    complete: (project, version) => rpc("core_edge_complete", { p_project: project, p_version: version }),
    set: (project, version, { expect = null, actor = "host" } = {}) => rpc("core_set_live", { p_project: project, p_version: version, p_expect: expect, p_actor: actor }),
    rollback: (project, { to = null, actor = "host" } = {}) => rpc("core_rollback_live", { p_project: project, p_to: to, p_actor: actor }),
    purge: (project, version) => rpc("core_edge_purge", { p_project: project, p_version: version }),
    usage: () => rpc("core_edge_usage", {}),
  };
}

/** storage: مخزن المضيف؛ edge: مخزن الحافة {put,get,list,delete}؛ pointer: واجهة المؤشر أعلاه. */
export function createEdgePublisher({ storage, edge, pointer, keep = 5, concurrency = 6, verify = true, limits = EDGE_LIMITS }) {
  const manifestAt = async (store, site, v) => { const g = await store.get(`${site}/${store === storage ? ".v" : "v"}/${v}/.deploy.json`); return g ? JSON.parse(dec.decode(g.bytes)) : null; };
  async function pool(items, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => { while (i < items.length) await fn(items[i++]); })); }
  async function complete(site, version) {
    const m = await manifestAt(edge, site, version); if (!m) return false;
    const have = new Set(await edge.list(`${site}/v/${version}/`)); return m.files.every((f) => have.has(`${site}/v/${version}/${f.path}`));
  }

  async function publish(site, version, { actor = "host" } = {}) {
    okSite(site); okVer(version);
    const m = await manifestAt(storage, site, version); if (!m) throw new CoreError("version_missing", "الإصدار غير موجود في مخزن المضيف");
    // 1) فحص الحدود قبل أي كتابة (المخزن نفسه يرفض أيضاً: file_size_limit، والقاعدة تفرض الحصة)
    for (const f of m.files) if (f.size > limits.maxFileBytes) throw new CoreError("edge_file_too_large", "ملف يتجاوز حد الحافة", { path: f.path, size: f.size, max: limits.maxFileBytes });
    const bytes = m.files.reduce((a, f) => a + f.size, 0), meta = { files: m.files.length, bytes, maxFile: m.files.reduce((a, f) => Math.max(a, f.size), 0), manifestSha: m.manifestSha || sha(enc.encode(JSON.stringify(m))) };
    // 2) تسجيل الإصدار (يفرض الحصة؛ عند امتلاء الحصة ننظّف إصدارات هذا الموقع القديمة غير المفعّلة مرة واحدة)
    let reg; try { reg = await pointer.register(site, version, meta); }
    catch (e) { if (e.code !== "edge_quota_exceeded") throw e; const cur = await pointer.get(site); await prune(site, cur?.version ?? null, cur?.previous ?? null, 0); reg = await pointer.register(site, version, meta); }
    // 3) الرفع مع قراءة راجعة (يتخطى ما اكتمل)، ثم البيان آخراً، ثم التحقق من الاكتمال في المخزن نفسه
    const already = (reg.status === "staged" || reg.status === "published") && await complete(site, version); let uploaded = 0;
    if (!already) {
      await pool(m.files, async (f) => {
        const g = await storage.get(`${site}/.v/${version}/${f.path}`); if (!g || sha(g.bytes) !== f.sha256) throw new CoreError("source_corrupt", "ملف المصدر تالف أو ناقص قبل النشر", { path: f.path });
        await edge.put(`${site}/v/${version}/${f.path}`, g.bytes, { contentType: f.type }); uploaded++;
        if (verify) { const r = await edge.get(`${site}/v/${version}/${f.path}`); if (!r || sha(r.bytes) !== f.sha256) throw new CoreError("edge_verify_failed", "فشل التحقق الراجع من الملف في الحافة", { path: f.path }); }
      });
      await edge.put(`${site}/v/${version}/.deploy.json`, enc.encode(JSON.stringify(m)), { contentType: "application/json" });   // البيان آخراً
      await pointer.complete(site, version);
    } else if (reg.status === "staging") await pointer.complete(site, version);
    // 4) التبديل الذرّي الوحيد بشرط expect: لا نكتب فوق نشر متزامن آخر
    const prev = await pointer.get(site), r = await pointer.set(site, version, { expect: prev?.version ?? "", actor });
    await prune(site, version, prev?.version ?? null, keep).catch(() => { /* التنظيف لا يُفشل النشر */ });
    return { ok: true, version, previous: prev?.version ?? null, seq: r.seq, files: m.files.length, uploaded, alreadyPublished: already };
  }

  /** تفعيل إصدار مكتمل موجود في الحافة (تراجع/تقدّم) دون لمس الملفات ودون المضيف. */
  async function rollback(site, { to = null, actor = "host" } = {}) { okSite(site); if (to) okVer(to); return pointer.rollback(site, { to, actor }); }
  async function activate(site, version, { actor = "host" } = {}) { okSite(site); okVer(version); const prev = await pointer.get(site); return pointer.set(site, version, { expect: null, actor }).then((r) => ({ ...r, previous: prev?.version ?? null })); }

  async function versions(site) { okSite(site); const all = await edge.list(`${site}/v/`); return [...new Set(all.map((k) => k.split("/")[2]))].filter((v) => VERSION_RE.test(v)).sort(); }
  async function prune(site, liveV, prevV, keepN = keep) {
    const vs = await versions(site), drop = vs.filter((v) => v !== liveV && v !== prevV).slice(0, Math.max(0, vs.length - keepN)), done = [];
    for (const v of drop) { const r = await pointer.purge(site, v); await edge.delete((r && r.objects) || []); done.push(v); }   // القاعدة تعلّم purged (فيتوقف القراءة) وتعيد ما يُحذف؛ نحذف تلك الأسماء فقط
    return done;
  }
  return { publish, activate, rollback, versions, prune, complete };
}

/** يغلّف hosting: بعد كل نشر ناجح يُحرَّك مؤشر الحافة. أعطال عابرة ⇒ edge_publish_failed (تُعاد المهمة)، دائمة ⇒ edge_rejected (لا تُعاد). */
export function withEdge(hosting, publisher) {
  return { ...hosting,
    async deploy(args) {
      const r = await hosting.deploy(args); if (!r.ok) return r;
      try { const e = await publisher.publish(args.site, r.version); return { ...r, edge: e }; }
      catch (err) { const permanent = EDGE_PERMANENT.has(err.code); return { ok: false, error: { code: permanent ? "edge_rejected" : "edge_publish_failed", message: permanent ? "رُفض النشر إلى الحافة؛ لم يتغيّر ما يراه الزوار" : "فشل النشر إلى الحافة؛ لم يتغيّر ما يراه الزوار", cause: err.code || "error" }, hostVersion: r.version }; }
    },
    async rollback(site, to) { const r = await hosting.rollback(site, to); try { const e = await publisher.rollback(site, { to: r.version }); return { ...r, edge: e }; } catch (err) { throw new CoreError("edge_rollback_failed", "تراجع المضيف نجح لكن تفعيل الحافة فشل", { cause: err.code || "error" }); } },
  };
}
