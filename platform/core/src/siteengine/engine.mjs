/* محرك إنشاء المواقع الموحّد: ثلاثة مسارات (ai | template | manual) ← مستند واحد (SiteDocument) ← عمليات تحرير ← تصريف ثابت ← معاينة ← نشر عبر المسار الحقيقي نفسه
   (ZIP → importProject → تخزين الرفع → jobs.enqueue → pipeline.run → hosting/edge). لا مسار نشر جانبي: النتيجة تمرّ من الفحوص الأمنية/الحدود ذاتها وتظهر في /versions و/rollback.
   الحالة في state (collection "sitedocs") مفتاحها معرّف المشروع؛ كل قراءة/كتابة تتحقق من المالك (عزل المشاريع). التزامن: قفل داخل العملية + baseRev (تعارض 409). */
import { createHash, randomBytes } from "node:crypto";
import { CoreError } from "../errors.mjs";
import { SITE_RE } from "../hosting.mjs";
import { applyOps } from "./ops.mjs";
import { compileSite } from "./compile.mjs";
import { blueprintToDocument, validateBlueprint, sectionToDoc } from "./blueprint.mjs";
import { clone, documentFromFreeformPage, newDocument, validateDocument, LIMITS } from "./schema.mjs";
import { localProvider } from "./llm.mjs";
import { TEMPLATE_IDS, templateDocument } from "./templates.mjs";
import { createArchitectService } from "./architect/service.mjs";

const COL = "sitedocs", KEEP_SNAPSHOTS = 10, KEEP_HISTORY = 100, KEEP_UPLOADS = 5;
/** صور المحرّر: png/jpeg/webp/gif فقط (بالتعرّف على البايتات لا بالامتداد)؛ SVG ممنوع (قد يحمل سكربتاً). */
export const MEDIA_MAX_BYTES = 5 * 1024 * 1024, MEDIA_MAX_FILES = 150, MEDIA_PREFIX = "assets/img/pages/";
const MEDIA_NAME = /^m[0-9a-f]{16}\.(?:png|jpg|webp|gif)$/, MEDIA_REF = /assets\/img\/pages\/(m[0-9a-f]{16}\.(?:png|jpg|webp|gif))/g;
const MEDIA_MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
export function sniffImage(b) {
  if (b.length > 12 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  if (b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "gif";
  return null;
}
const need = (c, code, msg, extra) => { if (!c) throw new CoreError(code, msg, extra); };

export function createSiteEngine({ state, storage, jobs, publishFiles = null, llm = localProvider(), architect = createArchitectService({}), reader = null, images = null, mediaReady = false, now = () => Date.now(), rng = Math.random }) {
  const locks = new Map();
  const withLock = (id, fn) => { const prev = locks.get(id) || Promise.resolve(); const next = prev.catch(() => {}).then(fn); locks.set(id, next); next.finally(() => { if (locks.get(id) === next) locks.delete(id); }).catch(() => {}); return next; };
  const load = async (id, owner) => { need(SITE_RE.test(id), "not_found", "غير موجود"); const r = await state.get(COL, id); if (!r || r.owner !== owner) throw new CoreError("site_not_found", "لا موقع لهذا المشروع", {}); return r; };
  const save = (r) => state.put(COL, r.project, r);
  const stamp = (r, op, summary, by) => { r.history = [...(r.history || []), { rev: r.rev, at: now(), op, summary: String(summary).slice(0, 120), by: String(by || "").slice(0, 8) }].slice(-KEEP_HISTORY); r.snapshots = { ...(r.snapshots || {}), [r.rev]: r.doc }; const ks = Object.keys(r.snapshots).map(Number).sort((a, b) => a - b); for (const k of ks.slice(0, Math.max(0, ks.length - KEEP_SNAPSHOTS))) delete r.snapshots[k]; r.updatedAt = now(); };

  async function imageMap(bp, project) {
    const map = {}, notes = []; const want = bp.pages.flatMap((p) => p.sections).filter((s) => s.image?.prompt);
    if (!want.length) return { map, notes };
    if (!images?.generate || !mediaReady) { notes.push("صور القسم لم تُولَّد: Media Engine غير مهيّأ — حُذفت الصور بدل ترك مراجع مكسورة"); return { map, notes }; }
    for (const s of want.slice(0, 8)) { try { const ref = await images.generate({ prompt: s.image.prompt, project }); if (/^asset:\/\/[A-Za-z0-9_-]{3,64}$/.test(String(ref))) map[s.image.prompt] = ref; else notes.push("مرجع صورة غير صالح من مولّد الصور"); } catch (e) { notes.push("تعذّر توليد صورة: " + String(e.code || e.message).slice(0, 60)); } }
    return { map, notes };
  }
  const refOf = async (url) => { if (!url) return null; need(reader, "reader_not_configured", "قارئ المواقع غير مهيّأ"); return reader.read(url); };

  /** صور المشروع المرجعية في المستند تُضاف إلى حزمة النشر/المعاينة من التخزين (المُصرِّف نقي ولا يقرأ التخزين). */
  async function attachMedia(project, doc, c) {
    const names = [...new Set([...JSON.stringify(doc).matchAll(MEDIA_REF)].map((m) => m[1]))];
    for (const n of names) { const f = await storage.get(`sitemedia/${project}/${n}`); if (f?.bytes) { c.files.set(MEDIA_PREFIX + n, new Uint8Array(f.bytes)); c.report.mediaFiles = (c.report.mediaFiles || 0) + 1; } else (c.report.warnings ||= []).push("صورة مرجعية غير موجودة: " + n); }
    return c;
  }

  const api = {
    /** رفع صورة من المحرّر: يُرجع المسار الذي يكتبه المحرّر في الصفحة (assets/img/pages/<اسم>)؛ الاسم من بصمة المحتوى فلا تكرار. */
    async mediaPut(owner, project, bytes) {
      await load(project, owner); need(bytes?.length, "bad_request", "لا ملف"); need(bytes.length <= MEDIA_MAX_BYTES, "payload_too_large", "الصورة أكبر من الحد", { limit: MEDIA_MAX_BYTES });
      const ext = sniffImage(bytes); need(ext, "unsupported_media", "صيغة الصورة غير مدعومة (png وjpeg وwebp وgif فقط)");
      const name = "m" + createHash("sha256").update(bytes).digest("hex").slice(0, 16) + "." + ext, key = `sitemedia/${project}/${name}`, have = await storage.list(`sitemedia/${project}/`);
      if (!have.includes(key)) { need(have.length < MEDIA_MAX_FILES, "media_limit", "بلغت حد الصور للموقع", { limit: MEDIA_MAX_FILES }); await storage.put(key, bytes, { contentType: MEDIA_MIME[ext] }); }
      return { name, path: MEDIA_PREFIX + name, bytes: bytes.length, type: MEDIA_MIME[ext] };
    },
    async mediaGet(owner, project, name) { await load(project, owner); need(MEDIA_NAME.test(String(name)), "not_found", "غير موجود"); const f = await storage.get(`sitemedia/${project}/${name}`); need(f?.bytes, "not_found", "غير موجود"); return { name, type: MEDIA_MIME[name.split(".").pop()], base64: Buffer.from(f.bytes).toString("base64") }; },
    async mediaList(owner, project) { await load(project, owner); const keys = await storage.list(`sitemedia/${project}/`); return { files: keys.map((k) => k.split("/").pop()).filter((n) => MEDIA_NAME.test(n)).map((n) => ({ name: n, path: MEDIA_PREFIX + n })), limit: MEDIA_MAX_FILES }; },
    /** إنشاء الموقع للمشروع: source = ai | template | manual. المشروع يُفترض أنه تحقّق من ملكيته في الطبقة الأعلى (routes). */
    async create(owner, project, o = {}) {
      return withLock(project, async () => {
        need(!(await state.get(COL, project)), "site_exists", "للمشروع موقع بالفعل");
        const source = o.source; need(["ai", "architect", "template", "manual"].includes(source), "bad_request", "source يجب أن يكون ai أو architect أو template أو manual");
        const language = ["ar", "fr", "en"].includes(o.language) ? o.language : "ar", name = String(o.name || "").trim().slice(0, 80); let doc, provider = null, notes = [], reference = null, arch = null;
        if (source === "architect") {      // From Description: التوليد كله على الخادم؛ الفشل ⇒ لا سجل ولا مسودة (يرمي architect_failed بتفاصيل آمنة)
          const g = await architect.generate({ state: o.state, briefHash: o.briefHash, confirm: o.confirm, year: new Date(now()).getUTCFullYear(), seed: createHash("sha256").update(project).digest().readUInt32BE(0) });
          doc = g.draft.document; provider = (g.provider.simulated ? "simulated:" : "architect:") + g.provider.id;
          arch = { v: 1, pipeline: g.rec.pipelineVersion, provider: g.provider.id, simulated: g.provider.simulated, attempts: g.attempts, repaired: g.rec.repaired, outputHash: g.outputHash, specHash: g.specHash, briefHash: String(o.briefHash).slice(0, 64), needsReview: true, review: g.draft.review,
            warnings: g.warnings.slice(0, 40).map((w) => ({ stage: w.stage, code: w.code, where: w.where })), corrections: g.corrections.slice(0, 40), blocksCorrected: g.blocksCorrected.slice(0, 40).map((b) => ({ where: b.where, reason: b.reason })), placeholders: g.placeholders.slice(0, 40), imageSlots: g.imageSlots.length, at: now() };
        } else if (source === "ai") {
          const brief = String(o.brief || "").trim(); need(brief.length >= 8 && brief.length <= 2000, "bad_request", "الوصف مطلوب (8–2000 حرفاً)");
          reference = await refOf(o.referenceUrl); const raw = await llm.generateSite({ brief, language, reference }); const bp = validateBlueprint(raw); if (name) bp.site.name = name; bp.site.lang = language;
          const im = await imageMap(bp, project); notes = im.notes; doc = blueprintToDocument(bp, { rng, images: im.map }); provider = llm.id || "custom";
        } else if (source === "template") {
          if (o.freeformPage) doc = documentFromFreeformPage(o.freeformPage, { name: name || undefined, lang: language });
          else { need(TEMPLATE_IDS.includes(o.template), "bad_template", "قالب غير معروف", { available: TEMPLATE_IDS }); doc = await templateDocument(o.template, { name: name || "موقعي", lang: language, rng }); }
          if (name) doc.site.name = name; provider = "template:" + (o.template || "freeform");
        } else { doc = newDocument({ name: name || "موقعي", lang: language }); provider = "manual"; }
        doc = validateDocument(doc); const r = { project, owner, source, provider, doc, rev: 1, createdAt: now(), updatedAt: now(), history: [], snapshots: {}, publishes: [], notes, reference: reference ? { url: reference.url, title: reference.title, notice: reference.notice } : null, architect: arch };
        stamp(r, "create", `إنشاء (${source})`, owner); await save(r); return view(r);
      });
    },
    async get(owner, project) { return view(await load(project, owner)); },
    async patch(owner, project, ops, { baseRev } = {}) {
      return withLock(project, async () => { const r = await load(project, owner); if (baseRev !== undefined) need(baseRev === r.rev, "rev_conflict", "عُدّل الموقع منذ قراءتك له", { current: r.rev, base: baseRev });
        const doc = applyOps(r.doc, ops, { rng }); r.doc = doc; r.rev += 1; stamp(r, "patch", `${ops.length} عملية`, owner); await save(r); return view(r); });
    },
    /** إعادة توليد قسم واحد بتعليمة (AI أو المزوّد المحلي)؛ النتيجة تُنقّى بقوالب الأقسام نفسها. */
    async regenerateSection(owner, project, { page, section, instruction }) {
      return withLock(project, async () => { const r = await load(project, owner); need(String(instruction || "").trim().length >= 3, "bad_request", "التعليمة مطلوبة");
        const pg = r.doc.pages.find((p) => p.slug === page); need(pg, "bad_op", "صفحة غير موجودة"); const i = pg.sections.findIndex((s) => s.id === section); need(i >= 0, "bad_op", "قسم غير موجود");
        const bp = validateBlueprint({ site: { name: r.doc.site.name, lang: r.doc.site.lang }, pages: [{ title: pg.title, sections: [await llm.generateSection({ instruction: String(instruction).slice(0, 600), language: r.doc.site.lang, current: { kind: undefined } })] }] });
        const ns = sectionToDoc(bp.pages[0].sections[0], { rng, dark: r.doc.site.theme.dark }); need(ns, "bad_blueprint", "قسم غير صالح");
        r.doc = applyOps(r.doc, [{ op: "replace_section", page, section, with: ns }], { rng }); r.rev += 1; stamp(r, "regenerate", "إعادة توليد قسم", owner); await save(r); return view(r); });
    },
    async undo(owner, project, { toRev }) {
      return withLock(project, async () => { const r = await load(project, owner); const snap = r.snapshots?.[toRev]; need(snap, "rev_unknown", "نسخة غير متاحة للاسترجاع", { available: Object.keys(r.snapshots || {}).map(Number) });
        r.doc = validateDocument(clone(snap)); r.rev += 1; stamp(r, "undo", `استرجاع إلى ${toRev}`, owner); await save(r); return view(r); });
    },
    /** معاينة بلا نشر: نفس المُصرِّف. */
    async preview(owner, project, { baseUrl = "" } = {}) { const r = await load(project, owner); const c = await attachMedia(project, r.doc, compileSite(r.doc, { baseUrl })); return { rev: r.rev, files: [...c.files].map(([path, u]) => ({ path, bytes: u.length })), report: c.report }; },
    async previewFile(owner, project, path) { const r = await load(project, owner); const c = await attachMedia(project, r.doc, compileSite(r.doc)); const p = String(path || "index.html").replace(/^\/+/, "") || "index.html"; const f = c.files.get(p) || c.files.get(p.replace(/\/?$/, "/index.html")); need(f, "not_found", "ملف المعاينة غير موجود"); const bin = /\.(png|jpg|webp|gif|woff2)$/.exec(p); if (bin) return { path: p, contentType: bin[1] === "woff2" ? "font/woff2" : MEDIA_MIME[bin[1]], base64: Buffer.from(f).toString("base64") }; return { path: p, contentType: p.endsWith(".css") ? "text/css" : p.endsWith(".xml") ? "application/xml" : p.endsWith(".txt") ? "text/plain" : "text/html", body: new TextDecoder().decode(f) }; },
    /** نشر/إعادة نشر: يستعمل رفع ZIP نفسه وطابور المهام نفسه. */
    async publish(owner, project, { env = "production", subdomain = null, customDomain = null, plan = "free", baseUrl = "", acknowledgeDropped = false } = {}) {
      return withLock(project, async () => { const r = await load(project, owner), c = await attachMedia(project, r.doc, compileSite(r.doc, { baseUrl }));
        need(!c.report.unsupportedTotal || acknowledgeDropped === true, "unsupported_elements", "يحوي الموقع عناصر لا يدعمها المُصرِّف الثابت وستُحذف من الموقع المنشور؛ راجع القائمة ثم أعد النشر مع الإقرار acknowledgeDropped=true أو عدّل المحتوى", { unsupported: c.report.unsupported, total: c.report.unsupportedTotal, dropped: c.report.dropped.slice(0, 50) });
        need(!(c.report.assetRefs.length && !mediaReady), "media_unavailable", "الموقع يحوي صوراً من Media Engine وهو غير مهيّأ", { refs: c.report.assetRefs.length });
        if (publishFiles) {      // نشر بلا مضيف (دالة Supabase): الملفات مباشرة إلى الحافة، بلا ZIP ولا طابور مهام
          const pr = await publishFiles({ project, owner, rev: r.rev, files: c.files, report: c.report, baseUrl, now: now() });
          r.publishes = [...(r.publishes || []), { rev: r.rev, jobId: pr.jobId, at: now(), version: pr.version, url: pr.url || null, subdomain: null, customDomain: null }].slice(-50); await save(r);
          return { job: { id: pr.jobId, status: "succeeded" }, rev: r.rev, report: c.report, version: pr.version };
        }
        const { buildZip } = await import("./zipwrite.mjs"), { importProject } = await import("../importer.mjs");
        const zip = buildZip(c.files), imp = importProject(zip); need(imp.ok, "site_rejected", "رُفضت الحزمة المولَّدة في فحص الاستيراد", { report: (imp.errors || []).slice(0, 5) });
        const p = await state.get("projects", project); need(p && p.owner === owner, "not_found", "غير موجود");
        const uploadId = "u" + randomBytes(6).toString("hex"), key = `uploads/${project}/${uploadId}.zip`; await storage.put(key, zip, { contentType: "application/zip" });
        const keep = await storage.list(`uploads/${project}/`); if (keep.length > KEEP_UPLOADS) await storage.delete(keep.slice(0, keep.length - KEEP_UPLOADS));
        await state.put("projects", project, { ...p, lastUploadId: uploadId, lastUploadKey: key });
        const prev = r.publishes || [], firstSub = subdomain && !prev.some((x) => x.subdomain === subdomain), firstDom = customDomain && !prev.some((x) => x.customDomain === customDomain);      // إعادة النشر لا تُخصِّص العنوان نفسه ثانية (address_taken)
        const job = await jobs.enqueue({ project, owner, env, uploadKey: key, plan, subdomain: firstSub ? subdomain : null, customDomain: firstDom ? customDomain : null, allowDestructive: false });
        r.publishes = [...(r.publishes || []), { rev: r.rev, jobId: job.id, at: now(), uploadId, subdomain: subdomain || null, customDomain: customDomain || null }].slice(-50); await save(r);
        return { job, rev: r.rev, report: c.report };
      });
    },
    async status(owner, project) { const r = await load(project, owner); const last = r.publishes?.at(-1) || null; return { rev: r.rev, publishedRev: last?.rev ?? null, dirty: !last || last.rev !== r.rev, publishes: r.publishes || [] }; },
    async history(owner, project) { const r = await load(project, owner); return { history: r.history, snapshots: Object.keys(r.snapshots || {}).map(Number) }; },
    async remove(owner, project) { return withLock(project, async () => { await load(project, owner); await state.delete(COL, project); return { ok: true }; }); },
  };
  const view = (r) => ({ rev: r.rev, source: r.source, provider: r.provider, doc: r.doc, notes: r.notes || [], reference: r.reference, publishedRev: r.publishes?.at(-1)?.rev ?? null, updatedAt: r.updatedAt, architect: r.architect || null });
  api.architect = architect;
  return api;
}
