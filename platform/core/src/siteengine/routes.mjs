/* مسارات الموقع تحت /v1/projects/:id/site/** — دالة نقية تتبع أسلوب api.mjs نفسه: ({req, who, p, seg, acct, mplan, rate}) → {status, json}.
   الوصل في api.mjs (سطر واحد داخل route() بعد projectOf، وهو ما لم يُعدَّل هنا بقرار النطاق):
       import { createSiteRoutes } from "./siteengine/routes.mjs";            // أعلى الملف
       const siteRoutes = createSiteRoutes({ engine: siteEngine });          // داخل createApi (siteEngine = createSiteEngine({state, storage, jobs, ...}))
       if (sub === "site") return await siteRoutes({ req, who, p, seg, acct, mplan, rate });   // بعد: const p = await projectOf(...), sub = seg[3]
   العزل: p (المشروع) مُتحقَّق من مالكه قبل الاستدعاء، ثم يتحقق المحرّك من المالك مرة ثانية على سجل الموقع. */
import { CoreError } from "../errors.mjs";

const j = (status, json) => ({ status, json });
const need = (c, code, m, extra) => { if (!c) throw new CoreError(code, m, extra); };
const parse = (req) => { if (!req.body?.length) return {}; let o; try { o = JSON.parse(Buffer.from(req.body).toString("utf8")); } catch { throw new CoreError("bad_json", "JSON غير صالح"); } need(o && typeof o === "object" && !Array.isArray(o), "bad_json", "جسم الطلب يجب أن يكون كائناً"); return o; };
export function createSiteRoutes({ engine, limits = {} }) {
  const L = { genPerMin: 6, publishPerMin: 6, mediaPerMin: 60, ...limits };
  return async function siteRoutes({ req, who, p, seg, acct, mplan, rate }) {
    const { method } = req, id = p.id, rest = seg.slice(4), sub = rest[0]; const owner = who.sub;
    if (!sub) {
      if (method === "POST") { rate?.(owner, "site-create", L.genPerMin); const b = parse(req); return j(201, await engine.create(owner, id, b)); }
      if (method === "GET") return j(200, { ...(await engine.get(owner, id)), status: await engine.status(owner, id) });
      if (method === "PATCH") { const b = parse(req); need(Array.isArray(b.ops), "bad_request", "ops مطلوبة"); return j(200, await engine.patch(owner, id, b.ops, { baseRev: b.baseRev })); }
      if (method === "DELETE") return j(200, await engine.remove(owner, id));
    }
    if (sub === "regenerate" && method === "POST") { rate?.(owner, "site-gen", L.genPerMin); const b = parse(req); return j(200, await engine.regenerateSection(owner, id, b)); }
    if (sub === "undo" && method === "POST") { const b = parse(req); return j(200, await engine.undo(owner, id, { toRev: Number(b.toRev) })); }
    if (sub === "preview" && method === "GET") { if (rest.length === 1) return j(200, await engine.preview(owner, id, { baseUrl: req.query?.baseUrl || "" })); return j(200, await engine.previewFile(owner, id, rest.slice(1).join("/"))); }
    if (sub === "publish" && method === "POST") { rate?.(owner, "site-publish", L.publishPerMin); const b = parse(req); const r = await engine.publish(owner, id, { env: b.env || "production", subdomain: b.subdomain || null, customDomain: b.customDomain || null, plan: mplan(acct), baseUrl: b.baseUrl || "", acknowledgeDropped: b.acknowledgeDropped === true }); return j(202, r); }
    if (sub === "media") {      // صور المحرّر: PUT خام (bytes) · GET قائمة · GET <اسم> ← {type, base64}
      if (method === "PUT" && rest.length === 1) { rate?.(owner, "site-media", L.mediaPerMin); return j(201, await engine.mediaPut(owner, id, new Uint8Array(req.body || []))); }
      if (method === "GET" && rest.length === 1) return j(200, await engine.mediaList(owner, id));
      if (method === "GET" && rest.length === 2) return j(200, await engine.mediaGet(owner, id, rest[1]));
    }
    if (sub === "status" && method === "GET") return j(200, await engine.status(owner, id));
    if (sub === "history" && method === "GET") return j(200, await engine.history(owner, id));
    throw new CoreError("not_found", "غير موجود");
  };
}
