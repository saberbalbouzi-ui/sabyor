/* نشر المخرجات إلى «الحافة» (خيار B): المضيف يبني ثم ينشر نسخة غير قابلة للتعديل إلى مخزن كائنات علني، ويحرّك مؤشراً واحداً؛ الموزّع يخدم من المخزن بلا أي اتصال بالمضيف.
   التخطيط:  <site>/v/<version>/.deploy.json (البيان، يُكتب آخراً) + <site>/v/<version>/<path> (الملفات).  المؤشر (من يخدم الآن): source = ed:<site>:<version> في tenancy_route.
   الذرّية: لا يتحرك المؤشر إلا بعد رفع كل الملفات والتحقق منها بقراءة راجعة ثم كتابة البيان؛ أي فشل/انقطاع قبل ذلك يترك الموقع على الإصدار السابق. استئناف آمن (إعادة النشر لا تضرّ).
   التراجع لا يحتاج المضيف: يكفي تحريك المؤشر (دالة قاعدة بيانات يستدعيها المالك) إلى إصدار ما زال موجوداً في الحافة. */
import { createHash } from "node:crypto";
import { CoreError } from "./errors.mjs";
import { SITE_RE } from "./hosting.mjs";

const sha = (u8) => createHash("sha256").update(u8).digest("hex"), enc = new TextEncoder(), dec = new TextDecoder();
export const VERSION_RE = /^v[0-9a-z]{4,12}-[0-9a-f]{8}$/;
const okSite = (s) => { if (!SITE_RE.test(String(s))) throw new CoreError("bad_site", "معرّف موقع غير صالح"); return s; };
const okVer = (v) => { if (!VERSION_RE.test(String(v))) throw new CoreError("bad_version", "معرّف إصدار غير صالح"); return v; };
export const edgeSource = (site, version) => `ed:${okSite(site)}:${okVer(version)}`;

/** storage: مخزن المضيف (hosting)؛ edge: مخزن الحافة {put,get,list,delete}؛ pointer: {get(site),set(site,version)}. */
export function createEdgePublisher({ storage, edge, pointer, keep = 5, concurrency = 6, verify = true }) {
  const manifestAt = async (store, site, v) => { const g = await store.get(`${site}/${store === storage ? ".v" : "v"}/${v}/.deploy.json`); return g ? JSON.parse(dec.decode(g.bytes)) : null; };
  async function pool(items, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => { while (i < items.length) await fn(items[i++]); })); }

  /** هل الإصدار مكتمل في الحافة؟ (البيان يُكتب آخراً فوجوده = اكتمال؛ نتحقق من عدد الملفات أيضاً). */
  async function complete(site, version) {
    const m = await manifestAt(edge, site, version); if (!m) return false;
    const have = new Set((await edge.list(`${site}/v/${version}/`)));
    return m.files.every((f) => have.has(`${site}/v/${version}/${f.path}`));
  }

  async function publish(site, version) {
    okSite(site); okVer(version);
    const m = await manifestAt(storage, site, version); if (!m) throw new CoreError("version_missing", "الإصدار غير موجود في مخزن المضيف");
    let already = await complete(site, version), uploaded = 0;
    if (!already) {
      await pool(m.files, async (f) => {
        const g = await storage.get(`${site}/.v/${version}/${f.path}`); if (!g || sha(g.bytes) !== f.sha256) throw new CoreError("source_corrupt", "ملف المصدر تالف أو ناقص قبل النشر", { path: f.path });
        await edge.put(`${site}/v/${version}/${f.path}`, g.bytes, { contentType: f.type }); uploaded++;
        if (verify) { const r = await edge.get(`${site}/v/${version}/${f.path}`); if (!r || sha(r.bytes) !== f.sha256) throw new CoreError("edge_verify_failed", "فشل التحقق الراجع من الملف في الحافة", { path: f.path }); }
      });
      await edge.put(`${site}/v/${version}/.deploy.json`, enc.encode(JSON.stringify(m)), { contentType: "application/json" });   // البيان آخراً
      if (!(await complete(site, version))) throw new CoreError("edge_incomplete", "الإصدار ناقص في الحافة بعد الرفع");
    }
    const prev = await pointer.get(site); await pointer.set(site, version);                                             // التبديل الذرّي الوحيد
    await prune(site, version, prev?.version ?? null).catch(() => { /* التنظيف لا يُفشل النشر */ });
    return { ok: true, version, previous: prev?.version ?? null, files: m.files.length, uploaded, alreadyPublished: already };
  }

  /** تفعيل إصدار موجود في الحافة (تراجع/تقدّم) دون لمس الملفات. */
  async function activate(site, version) {
    okSite(site); okVer(version);
    if (!(await complete(site, version))) throw new CoreError("version_missing_at_edge", "الإصدار غير مكتمل في الحافة");
    const prev = await pointer.get(site); await pointer.set(site, version); return { ok: true, version, previous: prev?.version ?? null };
  }

  async function versions(site) { okSite(site); const all = await edge.list(`${site}/v/`); return [...new Set(all.map((k) => k.split("/")[2]))].filter((v) => VERSION_RE.test(v)).sort(); }
  async function prune(site, liveV, prevV) {
    const vs = await versions(site), drop = vs.filter((v) => v !== liveV && v !== prevV).slice(0, Math.max(0, vs.length - keep));
    for (const v of drop) await edge.delete(await edge.list(`${site}/v/${v}/`));
    return drop;
  }
  return { publish, activate, versions, prune, complete };
}

/** يغلّف hosting: بعد كل نشر/تراجع ناجح يُحرَّك مؤشر الحافة. فشل الحافة = فشل النشر (المضيف قد يكون تحرّك، لكن العملاء يتبعون مؤشر الحافة). */
export function withEdge(hosting, publisher) {
  return { ...hosting,
    async deploy(args) { const r = await hosting.deploy(args); if (!r.ok) return r; try { const e = await publisher.publish(args.site, r.version); return { ...r, edge: e }; } catch (err) { return { ok: false, error: { code: "edge_publish_failed", message: "فشل النشر إلى الحافة؛ لم يتغيّر ما يراه الزوار", cause: err.code || "error" }, hostVersion: r.version }; } },
    async rollback(site, to) { const r = await hosting.rollback(site, to); try { const e = await publisher.activate(site, r.version); return { ...r, edge: e }; } catch (err) { throw new CoreError("edge_rollback_failed", "تراجع المضيف نجح لكن تفعيل الحافة فشل", { cause: err.code || "error" }); } },
  };
}

/** مؤشر Supabase: يستدعي دالة قاعدة بيانات core_set_live (لم تُنشأ بعد على أي مشروع — تُنشأ ببوابة مستقلة). */
export function supabasePointer({ url, key, fetchFn = globalThis.fetch }) {
  const H = { apikey: key, Authorization: "Bearer " + key, "content-type": "application/json" }, base = url.replace(/\/$/, "") + "/rest/v1/rpc/";
  return {
    async get(site) { const r = await fetchFn(base + "core_get_live", { method: "POST", headers: H, body: JSON.stringify({ p_project: site }) }); if (!r.ok) throw new CoreError("pointer_error", "فشل قراءة المؤشر", { status: r.status }); const j = await r.json(); return j && j.version ? { version: j.version } : null; },
    async set(site, version) { const r = await fetchFn(base + "core_set_live", { method: "POST", headers: H, body: JSON.stringify({ p_project: site, p_version: version }) }); if (!r.ok) throw new CoreError("pointer_error", "فشل تحريك المؤشر", { status: r.status }); },
  };
}
