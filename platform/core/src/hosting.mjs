/* محرّك الاستضافة الثابتة: إصدارات غير قابلة للتغيير + مؤشّر حيّ + تراجع + تقديم الطلبات مع عزل كامل بين المواقع.
   التخطيط: <site>/.v/<version>/<path> + <site>/.v/<version>/.deploy.json + <site>/.live.json (المؤشّر).
   وضع التوافق mirrorToRoot يكتب نسخة من الإصدار الحيّ في جذر <site>/ (نفس تخطيط publish-site الحالي الذي يخدمه الموزّع اليوم). */
import { createHash } from "node:crypto";
import { CoreError } from "./errors.mjs";
import { isPublishable, ext, isProbablyText } from "./policy.mjs";

export const SITE_RE = /^[a-z0-9][a-z0-9-]{2,62}$/;
export const HOST_LIMITS = Object.freeze({ maxFiles: 5000, maxBytes: 300 * 1024 * 1024, maxFileBytes: 50 * 1024 * 1024, keepVersions: 5 });
const MIME = { html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", json: "application/json; charset=utf-8", map: "application/json; charset=utf-8", txt: "text/plain; charset=utf-8", xml: "application/xml; charset=utf-8", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", pdf: "application/pdf", wasm: "application/wasm", webmanifest: "application/manifest+json", csv: "text/csv; charset=utf-8" };
export const mimeOf = (p) => MIME[ext(p)] || "application/octet-stream";
const sha = (u8) => createHash("sha256").update(u8).digest("hex");
const enc = new TextEncoder(), dec = new TextDecoder();
const siteOk = (s) => { if (!SITE_RE.test(String(s))) throw new CoreError("bad_site", "معرّف موقع غير صالح"); return s; };

/** يفكّ ويطبّع مسار الطلب. يرجع null للمسارات الخبيثة (تُقدَّم 400 لا 404 ملتبسة). */
export function normalizeRequestPath(raw) {
  let p = String(raw || "/").split("#")[0].split("?")[0];
  if (/%00|%2e%2e|%2f|%5c|\\|\0/i.test(p) || p.includes("//")) return null;               // %2f/%5c مرفوضة: لا تجاوز بترميز مزدوج
  try { p = decodeURIComponent(p); } catch { return null; }
  if (p.includes("\0") || p.includes("\\") || /[\u0000-\u001f]/.test(p)) return null;
  if (!p.startsWith("/")) return null;
  const segs = p.split("/").slice(1); const out = [];
  for (const s of segs) { if (s === "..") return null; if (s === "." ) continue; out.push(s); }
  return "/" + out.join("/");
}
const isHashed = (p) => /[.-][A-Za-z0-9_-]{8,}\.(js|css|mjs|woff2?|png|jpe?g|webp|avif|svg|map)$/.test(p) || /\/assets\//.test(p) && /\.(js|css|woff2?)$/.test(p);

export function createHosting({ storage, limits = {}, now = () => Date.now() } = {}) {
  const lim = { ...HOST_LIMITS, ...limits };
  const live = async (site) => { const g = await storage.get(`${site}/.live.json`); return g ? JSON.parse(dec.decode(g.bytes)) : null; };
  const meta = async (site, v) => { const g = await storage.get(`${site}/.v/${v}/.deploy.json`); return g ? JSON.parse(dec.decode(g.bytes)) : null; };

  async function health(site, version) {
    const checks = []; const r = await serveVersion(site, version, { method: "GET", path: "/" });
    checks.push({ name: "root_ok", ok: r.status === 200 && /html/.test(r.headers["Content-Type"] || "") });
    const m = await meta(site, version); checks.push({ name: "files_present", ok: !!m && (await storage.list(`${site}/.v/${version}/`)).length >= m.files.length + 1 });
    return { ok: checks.every((c) => c.ok), checks };
  }

  async function deploy({ site, files, manifest = {}, mirrorToRoot = false, spa }) {
    siteOk(site);
    const keep = [], excluded = [], excl = new Set(manifest.publishExclude || []);
    let bytes = 0;
    for (const [p, u8] of files) {
      if (!isPublishable(p) || excl.has(p)) { excluded.push(p); continue; }
      if (u8.length > lim.maxFileBytes) throw new CoreError("deploy_file_too_large", "ملف أكبر من الحد", { path: p });
      bytes += u8.length; keep.push([p, u8]);
    }
    if (keep.length > lim.maxFiles || bytes > lim.maxBytes) throw new CoreError("deploy_too_large", "حجم/عدد ملفات النشر يفوق الحد");
    if (!keep.some(([p]) => p === "index.html")) throw new CoreError("no_index", "لا index.html في المخرجات القابلة للنشر");
    keep.sort(([a], [b]) => (a < b ? -1 : 1));
    const listing = keep.map(([p, u]) => ({ path: p, size: u.length, sha256: sha(u), type: mimeOf(p) }));
    const treeHash = sha(enc.encode(listing.map((l) => l.path + ":" + l.sha256).join("\n")));
    const cur = await live(site);
    if (cur) { const cm = await meta(site, cur.version); if (cm?.treeHash === treeHash) return { ok: true, deduped: true, version: cur.version, files: keep.length, excluded }; }
    const version = "v" + now().toString(36) + "-" + treeHash.slice(0, 8);
    const hasSpa = spa ?? (/^vite|^cra|^vue-cli|angular/.test(manifest.framework || "") && !keep.some(([p]) => p === "404.html"));
    for (const [p, u8] of keep) await storage.put(`${site}/.v/${version}/${p}`, u8, { contentType: mimeOf(p) });
    await storage.put(`${site}/.v/${version}/.deploy.json`, enc.encode(JSON.stringify({ version, createdAt: now(), treeHash, spa: !!hasSpa, files: listing, framework: manifest.framework || null, manifestSha: manifest.sha256 || null })), { contentType: "application/json" });
    const h = await health(site, version);
    if (!h.ok) { await storage.delete((await storage.list(`${site}/.v/${version}/`))); return { ok: false, error: { code: "unhealthy", message: "فشل فحص الصحة قبل التفعيل؛ لم يُفعَّل الإصدار" }, checks: h.checks, excluded }; }
    await storage.put(`${site}/.live.json`, enc.encode(JSON.stringify({ version, previous: cur?.version ?? null, activatedAt: now() })), { contentType: "application/json" });
    if (mirrorToRoot) await mirror(site, version, keep);
    await prune(site, version, cur?.version);
    return { ok: true, deduped: false, version, previous: cur?.version ?? null, files: keep.length, bytes, excluded, checks: h.checks };
  }

  async function mirror(site, version, keep) {
    const want = new Set(keep.map(([p]) => p));
    for (const [p, u8] of keep) await storage.put(`${site}/${p}`, u8, { contentType: mimeOf(p) });
    const all = await storage.list(`${site}/`);
    const stale = all.filter((k) => { const rel = k.slice(site.length + 1); return !rel.startsWith(".v/") && rel !== ".live.json" && !want.has(rel); });
    if (stale.length) await storage.delete(stale);
  }
  async function prune(site, liveV, prevV) {
    const all = await storage.list(`${site}/.v/`), vs = [...new Set(all.map((k) => k.split("/")[2]))].sort();          // أقدم أولاً (ترتيب زمني ثابت للمعرّف)
    const drop = vs.filter((v) => v !== liveV && v !== prevV).slice(0, Math.max(0, vs.length - lim.keepVersions));
    for (const v of drop) await storage.delete(all.filter((k) => k.startsWith(`${site}/.v/${v}/`)));
  }
  async function rollback(site, to) {
    siteOk(site); const cur = await live(site); if (!cur) throw new CoreError("no_live", "لا إصدار حيّ");
    const target = to || cur.previous; if (!target) throw new CoreError("no_previous", "لا إصدار سابق للتراجع إليه");
    const m = await meta(site, target); if (!m) throw new CoreError("version_missing", "الإصدار المطلوب غير موجود");
    const h = await health(site, target); if (!h.ok) throw new CoreError("version_corrupt", "الإصدار المطلوب تالف", { checks: h.checks });
    await storage.put(`${site}/.live.json`, enc.encode(JSON.stringify({ version: target, previous: cur.version, activatedAt: now(), rolledBackFrom: cur.version })), { contentType: "application/json" });
    return { ok: true, version: target, from: cur.version };
  }
  async function versions(site) { siteOk(site); const all = await storage.list(`${site}/.v/`); const l = await live(site); return [...new Set(all.map((k) => k.split("/")[2]))].sort().map((v) => ({ version: v, live: l?.version === v })); }

  const H = (type, extra = {}) => ({ "Content-Type": type, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", ...extra });
  const text = (status, msg) => ({ status, headers: H("text/plain; charset=utf-8", { "Cache-Control": "no-store" }), body: enc.encode(msg) });
  async function serveVersion(site, version, req) {
    const m = await meta(site, version); if (!m) return text(404, "لا يوجد نشر");
    const path = normalizeRequestPath(req.path); if (!path) return text(400, "مسار غير صالح");
    if (!["GET", "HEAD"].includes(req.method)) return { status: 405, headers: H("text/plain; charset=utf-8", { Allow: "GET, HEAD" }), body: enc.encode("method not allowed") };
    const rel = path.slice(1);
    if (rel.split("/").some((s) => s.startsWith(".")) && !rel.startsWith(".well-known/")) return text(404, "غير موجود");     // .v/.live.json/.deploy.json/أي مخفي
    const idx = new Map(m.files.map((f) => [f.path, f]));
    const cands = rel === "" ? ["index.html"] : path.endsWith("/") ? [rel + "index.html"] : [rel, rel + ".html", rel + "/index.html"];
    let hit = cands.find((c) => idx.has(c)), status = 200;
    if (!hit && m.spa && !/\.[A-Za-z0-9]{1,8}$/.test(rel)) hit = "index.html";
    if (!hit) { if (idx.has("404.html")) { hit = "404.html"; status = 404; } else return text(404, "غير موجود"); }
    if (!isPublishable(hit)) return text(404, "غير موجود");                                                       // دفاع في العمق
    const f = idx.get(hit), etag = `"${f.sha256.slice(0, 32)}"`;
    const cache = /html?$/.test(hit) ? "no-cache" : isHashed(hit) ? "public, max-age=31536000, immutable" : "public, max-age=3600";
    if (status === 200 && req.headers?.["if-none-match"] === etag) return { status: 304, headers: H(f.type, { ETag: etag, "Cache-Control": cache }), body: new Uint8Array(0) };
    const g = await storage.get(`${site}/.v/${version}/${hit}`); if (!g) return text(500, "ملف ناقص في الإصدار");
    if (sha(g.bytes) !== f.sha256) return text(500, "سلامة الملف");
    return { status, headers: H(f.type, { ETag: etag, "Cache-Control": status === 404 ? "no-store" : cache, "Content-Length": String(g.bytes.length) }), body: req.method === "HEAD" ? new Uint8Array(0) : g.bytes };
  }
  async function serve(site, req) {
    if (!SITE_RE.test(String(site))) return text(404, "غير موجود");
    const l = await live(site); if (!l) return text(404, "لا يوجد نشر");
    return serveVersion(site, l.version, req);
  }
  return { deploy, rollback, serve, versions, live, health, mirror: mirror };
}
