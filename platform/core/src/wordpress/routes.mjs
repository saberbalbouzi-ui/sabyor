/* مسارات استيراد WordPress تحت /v1/projects/:id/wordpress/** — دالة نقية بنفس أسلوب siteengine/routes.mjs: ({req, who, p, seg, acct, mplan, rate}) → {status, json}.
   الوصل في api.mjs (سطر واحد داخل route() بعد projectOf — لم يُعدَّل هنا بقرار النطاق)، والباقي في core.mjs:
       import { createWordPressRoutes } from "./wordpress/routes.mjs";                       // أعلى api.mjs
       // core.mjs: const wpRoutes = createWordPressRoutes({ state, storage, jobs, fetcher: createSafeFetcher() أو null })  ثم createApi({ …, wpRoutes })
       if (sub === "wordpress") return await wpRoutes({ req, who, p, seg, acct, mplan, rate });   // بعد: const p = await projectOf(...), sub = seg[3]
   لا تعديل لـserver.mjs: المعاينة تُعاد JSON (محتوى نصي أو base64) كما في siteengine؛ ‎?inline=1‎ يدمج CSS والصور المحلية داخل الصفحة لتُعرض في iframe srcdoc بلا طلبات مصادَقة.
   العزل: المشروع مُتحقَّق من مالكه قبل الاستدعاء + سجل الاستيراد يحمل owner ويُتحقَّق منه (استيراد غيرك = 404). المصدر لا يُخزَّن: يُحفظ فقط الموقع الناتج (site.zip) وتقريره. */
import { randomBytes } from "node:crypto";
import { CoreError } from "../errors.mjs";
import { importProject } from "../importer.mjs";
import { readZip } from "../zip.mjs";
import { analyzeWordPress, toZip, KINDS } from "./index.mjs";

const j = (status, json) => ({ status, json });
const need = (c, code, m, extra) => { if (!c) throw new CoreError(code, m, extra); };
const parse = (req) => { if (!req.body?.length) return {}; let o; try { o = JSON.parse(Buffer.from(req.body).toString("utf8")); } catch { throw new CoreError("bad_json", "JSON غير صالح"); } need(o && typeof o === "object" && !Array.isArray(o), "bad_json", "جسم الطلب يجب أن يكون كائناً"); return o; };
const TYPES = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", xml: "application/xml; charset=utf-8", txt: "text/plain; charset=utf-8", svg: "image/svg+xml", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon", pdf: "application/pdf", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg" };
const extOf = (p) => p.slice(p.lastIndexOf(".") + 1).toLowerCase(), isText = (p) => ["html", "css", "xml", "txt"].includes(extOf(p));
const canon = (s) => { const v = String(s || "").trim(); if (!v) return ""; need(/^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(v) && v.length <= 300, "bad_request", "canonicalBase يجب أن يكون رابطاً كاملاً"); return v.replace(/\/+$/, ""); };

export function createWordPressRoutes({ state, storage, jobs, fetcher = null, limits = {}, now = () => Date.now(), publishFiles = null }) {   // publishFiles: نشر مباشر إلى الحافة بلا طابور بناء (دالة Supabase Edge)
  const L = { maxUploadBytes: 60 * 1024 * 1024, uploadsPerMinute: 4, urlPerMinute: 2, keepImports: 5, previewFileMax: 6 * 1024 * 1024, inlineImageMax: 1024 * 1024, inlineTotalMax: 8 * 1024 * 1024, ...limits };
  const cache = new Map();
  const ns = "wpimports", rec = (project, iid) => state.get(ns, `${project}:${iid}`), saveRec = (r) => state.put(ns, `${r.project}:${r.id}`, r);
  const zipKey = (project, iid) => `wp-imports/${project}/${iid}/site.zip`, repKey = (project, iid) => `wp-imports/${project}/${iid}/report.json`;
  const pub = (r) => ({ id: r.id, kind: r.kind, status: r.status, createdAt: r.createdAt, approvedAt: r.approvedAt || null, jobId: r.jobId || null, summary: r.summary });
  async function owned(project, owner, iid) { need(/^wp[0-9a-f]{12}$/.test(String(iid)), "not_found", "غير موجود"); const r = await rec(project, iid); need(r && r.owner === owner, "not_found", "غير موجود"); return r; }
  async function files(r) { const hit = cache.get(r.id); if (hit && now() - hit.at < 60000) return hit.z; const o = await storage.get(zipKey(r.project, r.id)); need(o, "not_found", "الاستيراد منتهٍ"); const z = readZip(o.bytes); cache.set(r.id, { z, at: now() }); if (cache.size > 6) cache.delete(cache.keys().next().value); return z; }
  async function prune(project, owner) {
    const mine = (await state.list(ns, project + ":")).map((x) => x.value).filter((x) => x.owner === owner).sort((a, b) => b.createdAt - a.createdAt);
    for (const old of mine.slice(L.keepImports)) { if (old.status === "approved") continue; await storage.delete([zipKey(project, old.id), repKey(project, old.id)]).catch(() => {}); await state.delete(ns, `${project}:${old.id}`); cache.delete(old.id); }
  }
  async function store({ project, owner, kind, res }) {
    const id = "wp" + randomBytes(6).toString("hex"), zip = res.ok ? toZip(res.files) : null;
    if (zip) await storage.put(zipKey(project, id), zip, { contentType: "application/zip" });
    await storage.put(repKey(project, id), new TextEncoder().encode(JSON.stringify(res.report)), { contentType: "application/json" });
    const r = { id, project, owner, kind, status: res.ok ? "ready" : "failed", createdAt: now(), summary: res.summary, zipBytes: zip?.length || 0 }; await saveRec(r); await prune(project, owner);
    return { import: pub(r), report: compactReport(res.report) };
  }
  const compactReport = (rep, n = 200) => ({ ...rep, items: { imported: rep.items.imported.slice(0, n), partial: rep.items.partial.slice(0, n), skipped: rep.items.skipped.slice(0, n), failed: rep.items.failed.slice(0, n), counts: { imported: rep.items.imported.length, partial: rep.items.partial.length, skipped: rep.items.skipped.length, failed: rep.items.failed.length }, truncated: Math.max(rep.items.imported.length, rep.items.partial.length, rep.items.skipped.length) > n }, redirects: rep.redirects.slice(0, n), media: { ...rep.media, hotlinked: rep.media.hotlinked.slice(0, 100) } });

  return async function wordpressRoutes({ req, who, p, seg, acct, mplan, rate }) {
    const { method } = req, id = p.id, owner = who.sub, rest = seg.slice(4), sub = rest[0];
    if (sub === "upload" && method === "PUT") {
      rate?.(owner, "wp-upload", L.uploadsPerMinute); const kind = String(req.query?.kind || ""); need(KINDS.includes(kind) && kind !== "url", "bad_request", "kind يجب أن يكون wxr أو sql أو backup");
      need(req.body?.length, "bad_request", "لا ملف"); need(req.body.length <= L.maxUploadBytes, "payload_too_large", "الملف أكبر من الحد");
      const res = await analyzeWordPress({ kind, bytes: new Uint8Array(req.body), options: { canonicalBase: canon(req.query?.canonicalBase), includeDrafts: req.query?.includeDrafts === "1", lang: String(req.query?.lang || "").slice(0, 12) } });
      return j(res.ok ? 201 : 422, await store({ project: id, owner, kind, res }));
    }
    if (sub === "imports" && rest.length === 1 && method === "POST") {
      rate?.(owner, "wp-url", L.urlPerMinute); need(fetcher, "url_import_disabled", "استيراد الرابط غير مُفعَّل على هذه المنصة"); const b = parse(req); need(typeof b.url === "string" && b.url.length <= 500 && /^https?:\/\/[^\s@]+$/i.test(b.url.trim()), "bad_request", "url مطلوب ويجب أن يكون رابط http(s) صالحاً بلا بيانات اعتماد"); b.url = b.url.trim();
      const res = await analyzeWordPress({ kind: "url", url: b.url, fetcher, options: { canonicalBase: canon(b.canonicalBase), includeDrafts: false, maxPages: Math.min(300, Math.max(1, parseInt(b.maxPages, 10) || 100)), lang: String(b.lang || "").slice(0, 12), fetchMedia: b.fetchMedia !== false } });
      return j(res.ok ? 201 : 422, await store({ project: id, owner, kind: "url", res }));
    }
    if (sub === "imports" && rest.length === 1 && method === "GET") return j(200, { imports: (await state.list(ns, id + ":")).map((x) => x.value).filter((r) => r.owner === owner).sort((a, b) => b.createdAt - a.createdAt).map(pub) });
    if (sub === "imports" && rest[1]) {
      const r = await owned(id, owner, rest[1]), act = rest[2];
      if (!act && method === "GET") { const o = await storage.get(repKey(id, r.id)); const rep = o ? JSON.parse(Buffer.from(o.bytes).toString("utf8")) : null; return j(200, { import: pub(r), report: rep ? (req.query?.full === "1" ? rep : compactReport(rep)) : null }); }
      if (!act && method === "DELETE") { need(r.status !== "approved", "import_approved", "استيراد معتمد لا يُحذف (النشر قائم)"); await storage.delete([zipKey(id, r.id), repKey(id, r.id)]).catch(() => {}); await state.delete(ns, `${id}:${r.id}`); cache.delete(r.id); return j(200, { ok: true }); }
      if (act === "preview" && method === "GET") {
        need(r.status !== "failed", "import_failed", "لا معاينة لاستيراد فاشل"); const z = await files(r);
        if (rest.length === 3) return j(200, { import: pub(r), files: [...z.files].map(([path, u]) => ({ path, bytes: u.length })).sort((a, b) => (a.path < b.path ? -1 : 1)) });
        let path = decodeURIComponent(rest.slice(3).join("/")).replace(/^\/+/, "") || "index.html"; need(!path.split("/").some((s) => s === ".." || s === "."), "not_found", "غير موجود");
        let f = z.files.get(path) || z.files.get(path.replace(/\/?$/, "/index.html")); if (!z.files.get(path)) path = path.replace(/\/?$/, "/index.html"); need(f, "not_found", "ملف غير موجود"); need(f.length <= L.previewFileMax, "payload_too_large", "الملف أكبر من حد المعاينة");
        const type = TYPES[extOf(path)] || "application/octet-stream";
        if (isText(path)) { let content = Buffer.from(f).toString("utf8"); if (req.query?.inline === "1" && extOf(path) === "html") content = inline(content, z.files, L); return j(200, { path, contentType: type, encoding: "utf8", content }); }
        return j(200, { path, contentType: type, encoding: "base64", content: Buffer.from(f).toString("base64") });
      }
      if (act === "approve" && method === "POST") {
        need(r.status === "ready", "import_state", "الاستيراد غير جاهز للاعتماد", { status: r.status }); const b = parse(req);
        need(r.summary.status !== "failed", "import_failed", "استيراد فاشل");
        need(r.summary.status === "success" || b.acknowledgePartial === true, "partial_needs_ack", "الاستيراد جزئي أو فيه فحوص فاشلة: راجع التقرير وأعد الطلب مع acknowledgePartial=true", { status: r.summary.status, verifyOk: r.summary.verifyOk });
        const o = await storage.get(zipKey(id, r.id)); need(o, "not_found", "الاستيراد منتهٍ"); const imp = importProject(o.bytes); need(imp.ok, "site_rejected", "رُفضت الحزمة المولَّدة في فحص الاستيراد", { report: (imp.errors || []).slice(0, 5) });
        if (publishFiles) {   // مسار الحافة: الموقع المولَّد ثابت أصلاً ⇒ يُنشر مباشرة (بعد فحص الاستيراد أعلاه) دون إنشاء مهمة بناء
          const ex = new Set(imp.manifest?.publishExclude || []), files = new Map([...readZip(o.bytes).files].filter(([pth]) => !ex.has(pth)));
          const pr = await publishFiles({ project: id, owner, files, kind: "wordpress", importId: r.id }), next = { ...r, status: "approved", approvedAt: now(), jobId: pr.jobId, version: pr.version, url: pr.url || null };
          await saveRec(next); return j(202, { job: { id: pr.jobId, status: "succeeded", result: { url: pr.url || null, version: pr.version } }, import: pub(next), excluded: [...ex] });
        }
        const proj = await state.get("projects", id); need(proj && proj.owner === owner, "not_found", "غير موجود");
        const uploadId = "u" + randomBytes(6).toString("hex"), key = `uploads/${id}/${uploadId}.zip`; await storage.put(key, o.bytes, { contentType: "application/zip" });
        const keep = await storage.list(`uploads/${id}/`); if (keep.length > 5) await storage.delete(keep.slice(0, keep.length - 5));
        await state.put("projects", id, { ...proj, lastUploadId: uploadId, lastUploadKey: key });
        const job = await jobs.enqueue({ project: id, owner, env: b.env || "production", uploadKey: key, plan: mplan(acct), subdomain: b.subdomain || null, customDomain: b.customDomain || null, allowDestructive: false });
        const next = { ...r, status: "approved", approvedAt: now(), jobId: job.id, uploadId }; await saveRec(next);
        return j(202, { job, import: pub(next), excluded: imp.manifest?.publishExclude || [] });
      }
    }
    throw new CoreError("not_found", "غير موجود");
  };
}

/** يدمج CSS والصور المحلية الصغيرة داخل صفحة المعاينة (srcdoc بلا طلبات)، ويضيف data-sb-path لروابط الصفحات ليعترضها الـdashboard. */
function inline(html, files, L) {
  let total = 0; const css = files.get("sb-assets/style.css");
  let out = css ? html.replace(/<link rel="stylesheet" href="\/sb-assets\/style\.css">/, () => `<style>${Buffer.from(css).toString("utf8")}</style>`) : html;
  out = out.replace(/(<img\b[^>]*?\ssrc=")(\/[^"]+)(")/g, (m, a, src, c) => { let rel; try { rel = decodeURIComponent(src).replace(/^\/+/, ""); } catch { return m; } const f = files.get(rel); const t = TYPES[extOf(rel)]; if (!f || !t || !t.startsWith("image/") || f.length > L.inlineImageMax || total + f.length > L.inlineTotalMax) return m; total += f.length; return `${a}data:${t.split(";")[0]};base64,${Buffer.from(f).toString("base64")}${c}`; });
  out = out.replace(/<a\b([^>]*?)\shref="(\/[^"#?]*)"/g, (m, pre, href) => `<a${pre} href="${href}" data-sb-path="${href}"`);
  return out;
}
