// SABYOR Media Engine — النواة المستقلة عن وقت التشغيل (Deno/Node): لا تستورد شيئاً، وكل تبعية تُحقَن (قاعدة، تخزين، معالج، Gemini، هوية).
// المبادئ: (1) نوع الملف يُحدَّد من محتواه لا من اسمه ولا ترويسة العميل (2) المسار مشتق من المعرّفات فقط (لا نصّ مستخدم فيه) (3) المستأجر يُحدَّد من الهوية
// في الخادم ولا يُقبل من الجسم (4) لا يُسجَّل أصل «محفوظ» إلا بعد كتابة الملف فعلاً (5) فشل المزوّد = خطأ صريح لا أصل وهمي (6) لا أسرار في الردود ولا السجل.
export const MAX_BYTES = 10 * 1024 * 1024, MAX_PIXELS = 64_000_000, MAX_DIM = 20000;
export const VARIANT_NAMES = /^(full|thumb|w[0-9]{2,4})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isUuid = (s) => typeof s === "string" && UUID.test(s);

export class EngineError extends Error {
  constructor(status, code, message) { super(message || code); this.status = status; this.code = code; }
}
const fail = (status, code, message) => { throw new EngineError(status, code, message); };

/* ───────── كشف النوع الحقيقي والأبعاد من البايتات ───────── */
const u16be = (b, i) => (b[i] << 8) | b[i + 1], u16le = (b, i) => b[i] | (b[i + 1] << 8);
const u32be = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const ascii = (b, i, n) => { let s = ""; for (let k = 0; k < n; k++) s += String.fromCharCode(b[i + k]); return s; };
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf" };

export function sniff(b) {
  if (!(b instanceof Uint8Array) || b.length < 12) return null;
  let mime = null, w = 0, h = 0;
  if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a && ascii(b, 12, 4) === "IHDR" && b.length >= 24) { mime = "image/png"; w = u32be(b, 16); h = u32be(b, 20); }
  else if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    mime = "image/jpeg"; let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1]; if (m === 0xff) { i++; continue; }
      if (m === 0xd9) break;
      if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = u16be(b, i + 5); w = u16be(b, i + 7); break; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      i += 2 + u16be(b, i + 2);
    }
  } else if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
    mime = "image/webp"; const t = ascii(b, 12, 4);
    if (t === "VP8 " && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) { w = u16le(b, 26) & 0x3fff; h = u16le(b, 28) & 0x3fff; }
    else if (t === "VP8L" && b.length >= 25 && b[20] === 0x2f) { w = 1 + (b[21] | ((b[22] & 0x3f) << 8)); h = 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0f) << 10)); }
    else if (t === "VP8X" && b.length >= 30) { w = 1 + (b[24] | (b[25] << 8) | (b[26] << 16)); h = 1 + (b[27] | (b[28] << 8) | (b[29] << 16)); }
  } else if ((ascii(b, 0, 6) === "GIF87a" || ascii(b, 0, 6) === "GIF89a")) { mime = "image/gif"; w = u16le(b, 6); h = u16le(b, 8); }
  else if (ascii(b, 0, 5) === "%PDF-") {
    const tail = ascii(b, Math.max(0, b.length - 1100), Math.min(1100, b.length));
    if (!tail.includes("%%EOF")) return null;                                   // PDF مبتور/ملغَّم
    return { mime: "application/pdf", ext: "pdf", kind: "file", width: null, height: null };
  }
  if (!mime) return null;
  if (!(w > 0 && h > 0 && w <= MAX_DIM && h <= MAX_DIM && w * h <= MAX_PIXELS)) return { error: "bad_dimensions", mime };
  return { mime, ext: EXT[mime], kind: "image", width: w, height: h };
}

/* ───────── أدوات ───────── */
export const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (bytes) => hex(await crypto.subtle.digest("SHA-256", bytes));
export const b64decode = (s) => { const bin = atob(String(s).replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/")); const o = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o; };
export const cleanName = (s) => String(s ?? "").normalize("NFKC").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>:"'|?*&;`$]/g, "").split(/[\\/]/).pop().replace(/^\.+/, "").trim().slice(0, 200) || "file";
export const slug = (s) => String(s).toLowerCase().replace(/\.[a-z0-9]{1,5}$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "asset";
export const assetPath = (tenant, id, ext) => `${tenant}/${id}/original.${ext}`;
export const variantPath = (tenant, id, name) => `${tenant}/${id}/${name}.webp`;
const safeEq = async (a, b) => { const [x, y] = await Promise.all([sha256(new TextEncoder().encode(String(a))), sha256(new TextEncoder().encode(String(b)))]); let d = 0; for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i); return d === 0; };
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function withRetry(fn, { tries = 3, base = 400, sleep = defaultSleep, retryable = (e) => e?.transient === true } = {}) {
  let last;
  for (let n = 0; n < tries; n++) { try { return await fn(n); } catch (e) { last = e; if (n === tries - 1 || !retryable(e)) throw e; await sleep(base * 2 ** n); } }
  throw last;
}

/* ───────── Gemini: استخراج الصورة الحقيقية من استجابة generateContent ───────── */
const BLOCKED = /SAFETY|PROHIBITED|BLOCKLIST|SPII|IMAGE_SAFETY|RECITATION|IMAGE_PROHIBITED/i;
export function parseGeminiImage(resp) {
  const r = typeof resp === "string" ? JSON.parse(resp) : resp;
  if (!r || typeof r !== "object") return { ok: false, code: "bad_response" };
  if (r.promptFeedback?.blockReason) return { ok: false, code: "provider_refused", detail: String(r.promptFeedback.blockReason).slice(0, 60) };
  const cand = (r.candidates ?? [])[0];
  if (!cand) return { ok: false, code: "no_image", detail: "no_candidates" };
  const parts = cand.content?.parts ?? [];
  for (const p of parts) {
    const d = p.inlineData ?? p.inline_data;
    if (d && /^image\//i.test(String(d.mimeType ?? d.mime_type ?? "")) && typeof d.data === "string" && d.data.length > 16) return { ok: true, bytes: b64decode(d.data), declared: String(d.mimeType ?? d.mime_type).toLowerCase() };
  }
  if (cand.finishReason && BLOCKED.test(String(cand.finishReason))) return { ok: false, code: "provider_refused", detail: String(cand.finishReason).slice(0, 60) };
  const hasUrl = parts.some((p) => p.fileData || p.file_data);
  return { ok: false, code: "no_image", detail: hasUrl ? "url_only" : "text_only" };          // رابط مؤقّت أو نص فقط ← لا يُحفَظ شيء
}

export function geminiClient({ fetchFn, key = "", model = "gemini-2.5-flash-image", timeoutMs = 60000, sleep, tries = 3 }) {
  return {
    model,
    async generate({ prompt, aspect = "" }) {
      const body = { contents: [{ parts: [{ text: String(prompt) }] }], generationConfig: { responseModalities: ["TEXT", "IMAGE"], ...(aspect ? { imageConfig: { aspectRatio: aspect } } : {}) } };
      return withRetry(async () => {
        let res;
        try {
          res = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
            method: "POST", headers: { "Content-Type": "application/json", ...(key ? { "x-goog-api-key": key } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
        } catch (e) { const x = new EngineError(502, "provider_unreachable", "تعذّر الاتصال بمزوّد الصور"); x.transient = true; throw x; }
        if (res.status === 429 || res.status >= 500) { const x = new EngineError(502, "provider_busy", "مزوّد الصور مشغول"); x.transient = true; throw x; }
        if (!res.ok) throw new EngineError(res.status === 400 || res.status === 403 || res.status === 404 ? 502 : 502, "provider_error", "رفض المزوّد الطلب (" + res.status + ")");
        return res.json();
      }, { tries, sleep });
    },
  };
}

/* ───────── المحرّك ───────── */
const SCOPES = ["media:read", "media:write", "media:delete"];
/** حدود الاستعمال الافتراضية (لكل مستأجر). [العدد، النافذة بالثواني]. limits:false في الإعداد يعطّلها (اختبارات/مهاجرة). */
export const DEFAULT_LIMITS = { req: [240, 60], upload: [60, 60], generate: [20, 3600], tenantBytes: 1024 ** 3, tenantAssets: 5000 };
export function makeEngine(d) {
  const { rpc, storage, processor = null, gemini = null, sleep = defaultSleep, log = () => {} } = d;
  const limits = d.limits === false ? null : { ...DEFAULT_LIMITS, ...(d.limits ?? {}) };
  const call = async (name, args) => { try { return await rpc(name, args); } catch (e) { log({ ev: "db_error", fn: name, msg: String(e?.message ?? e).slice(0, 120) }); throw new EngineError(500, "db_error", "خطأ داخلي"); } };
  const audit = (ctx, action, asset, detail = {}) => call("media_log_add", { p_tenant: ctx.tenant ?? ctx.tenantHeader, p_actor: ctx.actor, p_action: action, p_asset: asset ?? null, p_detail: detail }).catch(() => {});

  async function authenticate(headers) {
    const sk = headers["x-media-service-key"];
    if (sk !== undefined && sk !== "") {
      if (!d.serviceKey || !(await safeEq(sk, d.serviceKey))) fail(401, "unauthorized", "مفتاح الخدمة غير صالح");
      const tenant = String(headers["x-tenant-id"] ?? "").toLowerCase();
      return { service: true, actor: "svc:" + String(headers["x-actor"] ?? "internal").replace(/[^a-z0-9_.-]/gi, "").slice(0, 40), scopes: d.serviceScopes ?? SCOPES, tenantHeader: tenant };
    }
    const m = /^Bearer\s+(.+)$/i.exec(String(headers.authorization ?? "")); if (!m) fail(401, "unauthorized", "الدخول مطلوب");
    const u = await d.verifyUser(m[1].trim()).catch(() => null); if (!u?.id) fail(401, "unauthorized", "جلسة غير صالحة");
    if (!u.email_confirmed_at) fail(403, "email_unconfirmed", "أكّد بريدك أولاً");
    const tenant = await call("media_principal", { p_user: u.id }); if (!tenant) fail(403, "no_account", "لا حساب نشط");
    return { service: false, tenant, actor: "u:" + String(u.id).slice(0, 8), scopes: SCOPES };
  }
  const need = (ctx, scope) => { if (!ctx.scopes.includes(scope)) fail(403, "forbidden", "الصلاحية غير ممنوحة"); };
  const tenantOf = (ctx) => {                                                                  // الخدمة تُسمّي المستأجر صراحةً؛ المستخدم لا يستطيع ذلك أبداً
    if (!ctx.service) return ctx.tenant;
    if (!isUuid(ctx.tenantHeader)) fail(400, "tenant_required", "x-tenant-id مطلوب لمفتاح الخدمة");
    return ctx.tenantHeader;
  };

  /** حدّ معدّل: يفشل مفتوحاً عند عطل البنية (يُسجَّل) لأن الأمان يقوم على المصادقة والعزل لا على المحدِّد. */
  async function limit(tenant, bucket) {
    if (!limits || !limits[bucket]) return;
    let r; try { r = await rpc("media_rate_hit", { p_tenant: tenant, p_bucket: bucket, p_limit: limits[bucket][0], p_window: limits[bucket][1] }); } catch (e) { log({ ev: "rate_unavailable", bucket, msg: String(e?.message ?? e).slice(0, 80) }); return; }
    if (r && r.allowed === false) { const x = new EngineError(429, "rate_limited", "تجاوزتَ حدّ الطلبات؛ أعد المحاولة بعد قليل"); x.retryAfter = r.retry_after ?? 60; throw x; }
  }
  async function checkQuota(tenant, add) {
    if (!limits) return;
    let u; try { u = await rpc("media_usage", { p_tenant: tenant }); } catch (e) { log({ ev: "usage_unavailable", msg: String(e?.message ?? e).slice(0, 80) }); return; }
    if (u && (Number(u.bytes) + add > limits.tenantBytes || Number(u.assets) + 1 > limits.tenantAssets)) fail(413, "quota_exceeded", "تجاوزتَ سعة التخزين المسموحة لحسابك");
  }

  async function putWithRetry(path, bytes, mime) {
    return withRetry(() => storage.put(path, bytes, mime), { tries: 3, sleep });
  }

  /** إدخال موحّد: رفع، توليد، استيراد. يرجع الأصل فقط بعد أن كُتب ملفه فعلاً. */
  async function ingest(ctx, { bytes, name, siteId, source, provider = null, meta = {} }) {
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail(400, "empty_file", "ملف فارغ");
    if (bytes.length > MAX_BYTES) fail(413, "too_large", "الحد الأقصى 10MB");
    const t = sniff(bytes);
    if (!t) fail(415, "unsupported_type", "نوع الملف غير مدعوم (PNG/JPEG/WebP/GIF/PDF فقط)");
    if (t.error) fail(422, t.error, "أبعاد الصورة غير مقبولة");
    const tenant = tenantOf(ctx), id = crypto.randomUUID(), digest = await sha256(bytes), orig = cleanName(name);
    await checkQuota(tenant, bytes.length);
    const stored = `${slug(orig)}-${id.slice(0, 8)}.${t.ext}`;
    const res = await call("media_asset_create", { p: { id, tenant_id: tenant, site_id: siteId || null, kind: t.kind, source, provider, original_name: orig, stored_name: stored, mime: t.mime, ext: t.ext,
      size_bytes: bytes.length, width: t.width, height: t.height, sha256: digest, storage_path: assetPath(tenant, id, t.ext), meta } });
    if (!res.ok) fail(res.error === "site_forbidden" ? 403 : res.error === "tenant_inactive" ? 403 : 400, res.error, "رُفض الطلب");
    let a = res.asset;
    if (!res.created && a.status !== "pending") { await audit(ctx, "asset.dedupe", a.id, { sha: digest.slice(0, 12) }); return { asset: a, created: false }; }
    try { await putWithRetry(a.storage_path, bytes, t.mime); }
    catch (e) { await call("media_asset_mark", { p_tenant: tenant, p_id: a.id, p_status: "failed", p_error: "storage_failed", p_meta: null }).catch(() => {}); await audit(ctx, "asset.store_failed", a.id); fail(502, "storage_failed", "تعذّر حفظ الملف؛ أعد المحاولة"); }
    let m = await call("media_asset_mark", { p_tenant: tenant, p_id: a.id, p_status: "stored", p_error: null, p_meta: null });
    if (!m.ok) fail(500, "state_error", "تعذّر تثبيت الحالة");
    a = m.asset;
    if (t.kind === "image" && processor && t.mime !== "image/gif") a = await runProcessor(ctx, tenant, a, bytes);
    await audit(ctx, "asset.create", a.id, { source, mime: t.mime, bytes: bytes.length });
    return { asset: a, created: true };
  }

  async function runProcessor(ctx, tenant, a, bytes) {
    try {
      await call("media_asset_mark", { p_tenant: tenant, p_id: a.id, p_status: "processing", p_error: null, p_meta: null });
      const vs = await processor.process(bytes, a.mime);
      let cur = a;
      for (const v of vs) {
        if (!VARIANT_NAMES.test(v.name)) continue;
        await putWithRetry(variantPath(tenant, a.id, v.name), v.bytes, "image/webp");
        const r = await call("media_variant_put", { p_tenant: tenant, p_id: a.id, p: { name: v.name, width: v.width, height: v.height, size_bytes: v.bytes.length, sha256: await sha256(v.bytes) } });
        if (r.ok) cur = r.asset;
      }
      if (cur.status !== "ready") { const m = await call("media_asset_mark", { p_tenant: tenant, p_id: a.id, p_status: "ready", p_error: null, p_meta: null }); cur = m.asset ?? cur; }
      return cur;
    } catch (e) {                                                                         // فشل المعالجة لا يُفقد الأصل: يبقى «stored» وصالحاً بنسخته الأصلية
      const m = await call("media_asset_mark", { p_tenant: tenant, p_id: a.id, p_status: "stored", p_error: null, p_meta: { process_error: String(e?.code ?? e?.message ?? "process_failed").slice(0, 60) } }).catch(() => null);
      return m?.asset ?? a;
    }
  }

  const present = (a) => ({ ...a, ref: "asset://" + a.id, content_path: `/v1/assets/${a.id}/content` });
  const parseJson = (raw) => { try { const j = JSON.parse(new TextDecoder().decode(raw)); if (j && typeof j === "object" && !Array.isArray(j)) return j; } catch { /* */ } fail(400, "bad_json", "JSON غير صالح"); };
  const optUuid = (v, label) => { if (v == null || v === "") return null; if (!isUuid(String(v).toLowerCase())) fail(400, "validation_error", label + " غير صالح"); return String(v).toLowerCase(); };

  /** @returns {{status:number, json?:any, bytes?:Uint8Array, headers?:Record<string,string>}} */
  async function handle({ method, path, query = {}, headers = {}, body = new Uint8Array(0) }) {
    path = "/" + String(path).replace(/^\/+|\/+$/g, "");
    if (method === "GET" && path === "/health") return { status: 200, json: { ok: true, processor: !!processor, generation: !!gemini } };
    try {
      if (body.length > MAX_BYTES + 2_000_000) fail(413, "too_large", "الطلب كبير");
      const ctx = await authenticate(headers), seg = path.split("/").filter(Boolean);
      if (seg[0] !== "v1") fail(404, "not_found", "مسار غير موجود");
      const lc = (x) => String(x ?? "").toLowerCase();

      if (!ctx.service) await limit(ctx.tenant, "req");                                     // كل طلب مستخدم يُعدّ؛ مسارات العامل الخلفي (خدمة) معفاة من هذا السلّة
      if (method === "POST" && path === "/v1/assets") {                                    // رفع مباشر: الجسم = البايتات الخام
        need(ctx, "media:write"); await limit(tenantOf(ctx), "upload");
        const r = await ingest(ctx, { bytes: body, name: headers["x-file-name"] ? decodeURIComponentSafe(headers["x-file-name"]) : "upload", siteId: optUuid(lc(headers["x-site-id"]), "x-site-id"), source: "upload" });
        return { status: r.created ? 201 : 200, json: { ok: true, created: r.created, asset: present(r.asset) } };
      }
      if (method === "POST" && path === "/v1/assets/ingest-gemini") {                      // استجابة Gemini خام يملكها المُنسِّق ← حفظ تلقائي
        need(ctx, "media:write"); if (!ctx.service) fail(403, "service_only", "للخدمات الداخلية فقط");
        const j = parseJson(body), p = parseGeminiImage(j.response);
        if (!p.ok) fail(p.code === "provider_refused" ? 422 : 502, p.code, "لا توجد صورة قابلة للحفظ في استجابة المزوّد");
        const r = await ingest(ctx, { bytes: p.bytes, name: j.name || "generated", siteId: optUuid(lc(j.site_id), "site_id"), source: "ai", provider: "gemini", meta: { model: String(j.model ?? "").slice(0, 60), prompt: String(j.prompt ?? "").slice(0, 500) } });
        return { status: r.created ? 201 : 200, json: { ok: true, created: r.created, asset: present(r.asset) } };
      }
      if (method === "POST" && path === "/v1/assets/generate") {                           // توليد صور: مفتاح المزوّد على الخادم فقط
        need(ctx, "media:write"); if (!ctx.service) fail(403, "service_only", "التوليد للخدمات الداخلية (المُنسِّق) فقط");
        if (!gemini) fail(503, "generation_not_configured", "مزوّد توليد الصور غير مهيّأ");
        await limit(tenantOf(ctx), "generate");
        const j = parseJson(body), prompt = String(j.prompt ?? "").trim(); if (prompt.length < 3 || prompt.length > 2000) fail(400, "validation_error", "prompt بين 3 و2000 حرف");
        const count = Math.max(1, Math.min(4, Number(j.count) || 1)), site = optUuid(lc(j.site_id), "site_id"), out = [];
        for (let i = 0; i < count; i++) {
          let raw; try { raw = await gemini.generate({ prompt, aspect: String(j.aspect ?? "").slice(0, 8) }); } catch (e) { if (e instanceof EngineError) { await audit({ ...ctx, tenant: tenantOf(ctx) }, "asset.generate_failed", null, { code: e.code }); throw e; } throw e; }
          const p = parseGeminiImage(raw);
          if (!p.ok) { await audit({ ...ctx, tenant: tenantOf(ctx) }, "asset.generate_failed", null, { code: p.code, detail: p.detail }); fail(p.code === "provider_refused" ? 422 : 502, p.code, "لم يُرجع المزوّد صورة قابلة للحفظ"); }
          const r = await ingest(ctx, { bytes: p.bytes, name: (j.name || "generated") + (count > 1 ? "-" + (i + 1) : ""), siteId: site, source: "ai", provider: "gemini", meta: { model: gemini.model, prompt: prompt.slice(0, 500), aspect: String(j.aspect ?? "").slice(0, 8) } });
          let asset = r.asset;
          if (site && j.page != null) { const l = await call("media_link_add", { p_tenant: tenantOf(ctx), p_id: asset.id, p_site: site, p_page: String(j.page), p_element: String(j.element ?? "") + (count > 1 ? "#" + (i + 1) : ""), p_role: String(j.role ?? "") }); if (l.ok) asset = (await call("media_asset_get", { p_tenant: tenantOf(ctx), p_id: asset.id })) ?? asset; }
          out.push(present(asset));
        }
        return { status: 201, json: { ok: true, assets: out } };
      }
      if (method === "GET" && path === "/v1/assets") {
        need(ctx, "media:read");
        const r = await call("media_asset_list", { p_tenant: tenantOf(ctx), p_site: optUuid(lc(query.site_id), "site_id"), p_source: query.source || null, p_status: query.status || null, p_after: optUuid(lc(query.after), "after"), p_limit: Math.max(1, Math.min(100, Number(query.limit) || 50)) });
        return { status: 200, json: { ok: true, items: r.items.map(present), next: r.next } };
      }
      if (method === "POST" && path === "/v1/claim") {                                      // العامل الخلفي: حجز دفعة بإيجار (يعيد حجز ما مات عامله)
        need(ctx, "media:write"); if (!ctx.service) fail(403, "service_only", "للخدمات الداخلية فقط");
        const j = body.length ? parseJson(body) : {}, worker = String(j.worker || ctx.actor).replace(/[^a-z0-9_.:-]/gi, "").slice(0, 60) || "worker";
        const items = await call("media_claim", { p_limit: Math.max(1, Math.min(50, Number(j.limit) || 10)), p_worker: worker, p_lease: Math.max(30, Math.min(3600, Number(j.lease) || 300)), p_max_attempts: Math.max(1, Math.min(10, Number(j.max_attempts) || 5)) });
        return { status: 200, json: { ok: true, worker, items } };
      }
      if (method === "GET" && path === "/v1/usage") {                                       // استهلاك المستأجر الحالي مقابل الحدود
        need(ctx, "media:read"); const u = await call("media_usage", { p_tenant: tenantOf(ctx) });
        return { status: 200, json: { ok: true, usage: u, limits: limits ? { bytes: limits.tenantBytes, assets: limits.tenantAssets, per_minute: limits.req, uploads: limits.upload, generations: limits.generate } : null } };
      }
      if (method === "GET" && path === "/v1/stats") {                                       // مراقبة المنصة كلها: خدمة داخلية فقط
        need(ctx, "media:read"); if (!ctx.service) fail(403, "service_only", "للخدمات الداخلية فقط");
        return { status: 200, json: { ok: true, stats: await call("media_stats", {}) } };
      }
      if (method === "POST" && path === "/v1/admin/cleanup") {                              // تنظيف الأصول المنتهية: dry_run افتراضياً؛ التطبيق يتطلب confirm:"delete" وحداً أقصى 100
        need(ctx, "media:delete"); if (!ctx.service) fail(403, "service_only", "للخدمات الداخلية فقط");
        const j = body.length ? parseJson(body) : {}, ud = Math.max(7, Number(j.unlinked_days) || 30), fd = Math.max(1, Number(j.failed_days) || 2), lim = Math.max(1, Math.min(100, Number(j.limit) || 100));
        const cands = await call("media_cleanup_candidates", { p_unlinked_days: ud, p_failed_days: fd, p_limit: lim });
        if (j.dry_run !== false || j.confirm !== "delete") return { status: 200, json: { ok: true, dry_run: true, candidates: cands, retention: { unlinked_days: ud, failed_days: fd } } };
        const r = await call("media_cleanup_apply", { p_ids: cands.map((c) => c.id), p_unlinked_days: ud, p_failed_days: fd, p_confirm: "delete" });
        if (!r.ok) fail(400, r.error, "رُفض التنظيف");
        await storage.remove(r.paths.flat()).catch((e) => log({ ev: "orphan_files", n: r.paths.flat().length, msg: String(e?.message ?? e).slice(0, 80) }));
        await audit({ ...ctx, tenant: "00000000-0000-0000-0000-000000000000" }, "asset.cleanup", null, { deleted: r.deleted, skipped: r.skipped });
        return { status: 200, json: { ok: true, dry_run: false, deleted: r.deleted, skipped: r.skipped } };
      }
      if (method === "GET" && path === "/v1/pending") {                                    // للمعالِج الخلفي: أصول مخزَّنة بلا نسخ
        need(ctx, "media:read"); if (!ctx.service) fail(403, "service_only", "للخدمات الداخلية فقط");
        return { status: 200, json: { ok: true, items: await call("media_pending", { p_limit: Math.max(1, Math.min(100, Number(query.limit) || 25)) }) } };
      }
      if (seg[1] === "sites" && seg[3] === "tenant" && method === "GET") {                 // للنشر: من يملك هذا الموقع؟ (خدمات داخلية فقط)
        need(ctx, "media:read"); if (!ctx.service) fail(403, "service_only", "للخدمات الداخلية فقط"); if (!isUuid(lc(seg[2]))) fail(400, "validation_error", "site غير صالح");
        const t = await call("media_site_customer", { p_site: lc(seg[2]) }); if (!t) fail(404, "not_found", "موقع غير موجود");
        return { status: 200, json: { ok: true, tenant_id: t } };
      }
      if (seg[1] === "sites" && seg[3] === "manifest" && method === "GET") {
        need(ctx, "media:read"); if (!isUuid(lc(seg[2]))) fail(400, "validation_error", "site غير صالح");
        const r = await call("media_manifest", { p_tenant: tenantOf(ctx), p_site: lc(seg[2]) }); if (!r.ok) fail(403, r.error, "الموقع غير متاح");
        return { status: 200, json: { ...r, assets: r.assets.map(present) } };
      }
      if (seg[1] === "assets" && isUuid(lc(seg[2]))) {
        const id = lc(seg[2]), tenant = tenantOf(ctx);
        const get = async () => (await call("media_asset_get", { p_tenant: tenant, p_id: id })) ?? fail(404, "not_found", "غير موجود");   // أصل مستأجر آخر = «غير موجود» تماماً
        if (seg.length === 3 && method === "GET") { need(ctx, "media:read"); return { status: 200, json: { ok: true, asset: present(await get()) } }; }
        if (seg.length === 3 && method === "DELETE") {
          need(ctx, "media:delete"); await get();
          const force = query.force === "1" || query.force === "true";
          if (force && !ctx.service) fail(403, "force_service_only", "حذف أصل مستخدم في صفحات يتطلب فصله أولاً (الإجبار للخدمات الداخلية فقط)");
          const r = await call("media_asset_delete", { p_tenant: tenant, p_id: id, p_force: force });
          if (!r.ok) fail(r.error === "in_use" ? 409 : 404, r.error, r.error === "in_use" ? "الأصل مستخدم في صفحات؛ افصله أو أضف force=1" : "غير موجود");
          await storage.remove(r.paths).catch((e) => log({ ev: "orphan_files", id, n: r.paths.length, msg: String(e?.message ?? e).slice(0, 80) }));
          await audit({ ...ctx, tenant }, "asset.delete", id, { paths: r.paths.length });
          return { status: 200, json: { ok: true, deleted: id } };
        }
        if (seg[3] === "content" && method === "GET") {
          need(ctx, "media:read"); const a = await get(); const vn = query.variant ? String(query.variant) : "";
          let path_ = a.storage_path, mime = a.mime;
          if (vn) { if (!VARIANT_NAMES.test(vn)) fail(400, "validation_error", "variant غير صالح"); const v = a.variants.find((x) => x.name === vn); if (!v) fail(404, "not_found", "النسخة غير موجودة"); path_ = v.storage_path; mime = v.mime; }
          if (a.status === "pending" || a.status === "failed") fail(404, "not_found", "غير جاهز");
          const f = await storage.get(path_); if (!f) fail(404, "not_found", "الملف غير موجود");
          return { status: 200, bytes: f.bytes, headers: { "Content-Type": mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=300", "Content-Security-Policy": "default-src 'none'; sandbox",
            "Content-Disposition": (a.kind === "file" ? "attachment" : "inline") + `; filename="${a.stored_name}"` } };     // النوع من قاعدة البيانات لا من التخزين
        }
        if (seg[3] === "variants" && method === "POST" && VARIANT_NAMES.test(seg[4] ?? "")) {   // المعالِج الخلفي يرفع نسخة WebP جاهزة
          need(ctx, "media:write"); if (!ctx.service) fail(403, "service_only", "للخدمات الداخلية فقط"); await get();
          const t = sniff(body); if (!t || t.mime !== "image/webp") fail(415, "unsupported_type", "النسخة يجب أن تكون WebP");
          await putWithRetry(variantPath(tenant, id, seg[4]), body, "image/webp");
          const r = await call("media_variant_put", { p_tenant: tenant, p_id: id, p: { name: seg[4], width: t.width, height: t.height, size_bytes: body.length, sha256: await sha256(body) } });
          if (!r.ok) fail(409, r.error, "تعذّر تسجيل النسخة");
          if (seg[4] === "thumb") { /* thumb آخر نسخة عادةً */ }
          return { status: 201, json: { ok: true, asset: present(r.asset) } };
        }
        if (seg[3] === "done" && method === "POST") {                                          // العامل الخلفي: نتيجة المعالجة (نجاح/فشل) للأصل المحجوز
          need(ctx, "media:write"); if (!ctx.service) fail(403, "service_only", "للخدمات الداخلية فقط");
          const j = body.length ? parseJson(body) : {}, worker = String(j.worker || ctx.actor).replace(/[^a-z0-9_.:-]/gi, "").slice(0, 60);
          const r = await call("media_claim_done", { p_tenant: tenant, p_id: id, p_worker: worker, p_ok: j.ok === true, p_error: j.ok === true ? null : String(j.error ?? "process_failed").slice(0, 200) });
          if (!r.ok) fail(409, r.error, "تعذّر تسجيل نتيجة المعالجة");
          if (j.ok !== true) await audit({ ...ctx, tenant }, "asset.process_failed", id, { attempt: (r.asset.meta?.process_error ? 1 : 0) });
          return { status: 200, json: { ok: true, asset: present(r.asset) } };
        }
        if (seg[3] === "ready" && method === "POST") {                                          // المعالِج الخلفي يُنهي المعالجة
          need(ctx, "media:write"); if (!ctx.service) fail(403, "service_only", "للخدمات الداخلية فقط");
          const r = await call("media_asset_mark", { p_tenant: tenant, p_id: id, p_status: "ready", p_error: null, p_meta: null }); if (!r.ok) fail(409, r.error, "انتقال حالة غير مسموح");
          return { status: 200, json: { ok: true, asset: present(r.asset) } };
        }
        if (seg[3] === "links" && method === "POST") {
          need(ctx, "media:write"); await get(); const j = parseJson(body), site = optUuid(lc(j.site_id), "site_id"); if (!site) fail(400, "validation_error", "site_id مطلوب");
          const r = await call("media_link_add", { p_tenant: tenant, p_id: id, p_site: site, p_page: String(j.page ?? ""), p_element: String(j.element ?? ""), p_role: String(j.role ?? "") });
          if (!r.ok) fail(r.error === "site_forbidden" ? 403 : 404, r.error, "رُفض الربط");
          await audit({ ...ctx, tenant }, "asset.link", id, { site: site.slice(0, 8) }); return { status: 201, json: { ok: true, link: r.link } };
        }
        if (seg[3] === "links" && /^[0-9]{1,18}$/.test(seg[4] ?? "") && method === "DELETE") {
          need(ctx, "media:write"); await get();
          const okd = await call("media_link_remove", { p_tenant: tenant, p_id: id, p_link: Number(seg[4]) }); if (!okd) fail(404, "not_found", "الربط غير موجود");
          await audit({ ...ctx, tenant }, "asset.unlink", id); return { status: 200, json: { ok: true } };
        }
      }
      fail(404, "not_found", "مسار غير موجود");
    } catch (e) {
      if (e instanceof EngineError) return { status: e.status, json: { ok: false, error: { code: e.code, message: e.message } }, ...(e.retryAfter ? { headers: { "Retry-After": String(e.retryAfter) } } : {}) };
      log({ ev: "unhandled", msg: String(e?.message ?? e).slice(0, 120) });
      return { status: 500, json: { ok: false, error: { code: "server_error", message: "خطأ داخلي" } } };
    }
  }
  return { handle, ingest, authenticate };
}
function decodeURIComponentSafe(s) { try { return decodeURIComponent(String(s)); } catch { return String(s); } }
