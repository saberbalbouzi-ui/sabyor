/* موصّل Media Engine للنواة: يحلّ مراجع asset://<uuid>[/variant] في مخرجات البناء إلى ملفات حقيقية داخل الموقع (assets/media/<id>/<variant>.<ext>) عبر
   عقد المحرّك الموجود (HTTP: /v1/sites/{site}/tenant و/manifest و/assets/{id}/content) — لا نسخة من المحرّك ولا تخزين وسائط هنا. يتحقق من بصمة SHA-256 لكل أصل.
   مرجع لأصل غير موجود/غير مسموح، أو بصمة لا تطابق، أو محرّك متوقف ← فشل صريح (لا نشر لمرجع معلّق). منفذ بالنسبة لمنطق media_site.py ومُختبَر أمام المحرّك الحقيقي المحلي. */
import { createHash } from "node:crypto";
import { posix } from "node:path";
import { CoreError } from "../errors.mjs";

const REF = /asset:\/\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/(full|thumb|w[0-9]{2,4}|original))?/gi;
const TEXT = /\.(html?|css|js|mjs|json|svg)$/i, dec = new TextDecoder(), enc = new TextEncoder();
const sha = (u8) => createHash("sha256").update(u8).digest("hex");

export function mediaEngineMaterializer({ engineUrl, serviceKey, gatewayBearer = null, siteFor = (p) => p, fetchFn = globalThis.fetch }) {
  const base = engineUrl.replace(/\/$/, "");
  const get = async (path, tenant, asJson = true) => {
    const h = { "x-media-service-key": serviceKey, "x-tenant-id": tenant, "x-actor": "platform-core", ...(gatewayBearer ? { Authorization: "Bearer " + gatewayBearer } : {}) };
    let r; try { r = await fetchFn(base + path, { headers: h }); } catch (e) { throw new CoreError("media_unavailable", "Media Engine غير متاح"); }
    if (!r.ok) throw new CoreError(r.status === 404 || r.status === 403 || r.status === 401 ? "media_denied" : "media_error", `المحرّك رفض الطلب (${r.status})`, { status: r.status });
    return asJson ? r.json() : new Uint8Array(await r.arrayBuffer());
  };
  return {
    async materialize(files, { project }) {
      const out = new Map(files), refs = new Map();
      for (const [p, u] of files) { if (!TEXT.test(p)) continue; for (const m of dec.decode(u).matchAll(REF)) { const id = m[1].toLowerCase(); (refs.get(id) || refs.set(id, new Set()).get(id)).add((m[2] || "full").toLowerCase()); } }
      if (!refs.size) return { files: out, refs: 0 };                                              // لا مراجع: لا اتصال ولا أثر
      const site = siteFor(project), tenant = (await get(`/v1/sites/${encodeURIComponent(site)}/tenant`, "00000000-0000-0000-0000-000000000000")).tenant_id;
      const man = await get(`/v1/sites/${encodeURIComponent(site)}/manifest`, tenant);
      const assets = new Map(man.assets.filter((a) => ["stored", "ready"].includes(a.status)).map((a) => [a.id.toLowerCase(), a]));
      const missing = [...refs.keys()].filter((id) => !assets.has(id)); if (missing.length) throw new CoreError("media_missing", "مراجع أصول غير موجودة أو غير مسموحة لهذا الموقع: " + missing.map((m) => m.slice(0, 8)).join(", "));
      const placed = new Map();
      for (const [aid, variants] of refs) {
        const a = assets.get(aid), have = new Set(a.variants.map((v) => v.name));
        for (const want of variants) {
          let name, ext, q;
          if (a.kind === "image" && have.has(want)) [name, ext, q] = [want, "webp", `?variant=${want}`];
          else if (a.kind === "image" && ["full", "original"].includes(want) && have.size) [name, ext, q] = ["full", "webp", "?variant=full"];
          else if (["full", "original"].includes(want) || !have.size) [name, ext, q] = ["original", a.ext, ""];
          else [name, ext, q] = have.has("full") ? ["full", "webp", "?variant=full"] : ["original", a.ext, ""];
          const rel = `assets/media/${aid}/${name}.${ext}`;
          if (!out.has(rel)) {
            const data = await get(`/v1/assets/${aid}/content${q}`, tenant, false);
            const wantSha = name === "original" ? a.sha256 : a.variants.find((v) => v.name === name)?.sha256;
            if (wantSha && sha(data) !== wantSha) throw new CoreError("media_integrity", `سلامة الأصل ${aid.slice(0, 8)}: البصمة لا تطابق السجل — رُفض`);
            out.set(rel, data);
          }
          placed.set(aid + "|" + want, rel);
        }
      }
      for (const [p, u] of files) {
        if (!TEXT.test(p)) continue; const t = dec.decode(u), base = posix.dirname(p) === "." ? "" : posix.dirname(p);
        const n = t.replace(REF, (_, id, v) => posix.relative(base || ".", placed.get(id.toLowerCase() + "|" + (v || "full").toLowerCase())));
        if (n !== t) out.set(p, enc.encode(n));
      }
      out.set("assets/media/manifest.json", enc.encode(JSON.stringify({ assets: [...refs.keys()].sort().map((id) => ({ id, mime: assets.get(id).mime, width: assets.get(id).width, height: assets.get(id).height, files: [...placed].filter(([k]) => k.startsWith(id + "|")).map(([, r]) => r).sort() })) }, null, 1)));
      return { files: out, refs: refs.size };
    },
  };
}
