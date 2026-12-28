/* واجهة تخزين موحّدة: put/get/list/delete على مفاتيح نصية «a/b/c». محوّلات: ذاكرة (اختبار)، قرص (اختبار)، Supabase Storage (إنتاج). */
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, statSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { CoreError } from "./errors.mjs";

export function checkKey(k) {
  if (typeof k !== "string" || !k || k.length > 700 || k.startsWith("/") || k.includes("\0") || k.includes("\\") || k.split("/").some((s) => s === ".." || s === "." || s === "")) throw new CoreError("bad_key", "مفتاح تخزين غير صالح");
  return k;
}
export function memoryStorage() {
  const m = new Map();
  return { kind: "memory", _m: m,
    async put(k, bytes, o = {}) { m.set(checkKey(k), { bytes: new Uint8Array(bytes), type: o.contentType || "application/octet-stream" }); },
    async get(k) { const v = m.get(checkKey(k)); return v ? { bytes: v.bytes, contentType: v.type } : null; },
    async list(prefix) { return [...m.keys()].filter((k) => k.startsWith(prefix)).sort(); },
    async delete(keys) { for (const k of [].concat(keys)) m.delete(checkKey(k)); },
  };
}
export function fsStorage(root) {
  const p = (k) => join(root, ...checkKey(k).split("/"));
  const walk = (d, pre, out) => { if (!existsSync(d)) return out; for (const f of readdirSync(d)) { const fp = join(d, f); if (statSync(fp).isDirectory()) walk(fp, pre + f + "/", out); else out.push(pre + f); } return out; };
  return { kind: "fs",
    async put(k, bytes) { const f = p(k); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, bytes); },
    async get(k) { const f = p(k); return existsSync(f) ? { bytes: new Uint8Array(readFileSync(f)), contentType: "application/octet-stream" } : null; },
    async list(prefix) { return walk(root, "", []).filter((k) => k.startsWith(prefix)).sort(); },
    async delete(keys) { for (const k of [].concat(keys)) rmSync(p(k), { force: true }); },
  };
}
/** محوّل Supabase Storage (REST). الإعدادات تُحقن (لا تُقرأ من البيئة هنا). لم يُجرَّب حيّاً في هذا الإصدار؛ مُختبَر أمام خادم محاكٍ بنفس شكل الطلبات. */
export function supabaseStorage({ url, key, bucket, fetchFn = globalThis.fetch, guarded = bucket === "sites" }) {
  // رفض حارس القاعدة (edge_object_guard) يظهر من Storage API كـHTTP 500 {error:"DatabaseError", message:"database error, code: P0001"} (قياس EG2 الحيّ): رفض دائم لا يُعاد.
  // لا نصنّف كل 500 دائماً: فقط 500 + DatabaseError + P0001 على حاوية محروسة (guarded)، وغيره (500 عام، 502/503/504، شبكة) يبقى storage_error العابر.
  const guardReject = async (r, what) => {
    let body = ""; try { body = await r.text(); } catch (_) { /* */ }
    let j = null; try { j = JSON.parse(body); } catch (_) { /* */ }
    const isGuard = guarded && r.status === 500 && j && String(j.error || "") === "DatabaseError" && /\bP0001\b/.test(String(j.message || ""));
    if (isGuard) return new CoreError("edge_object_rejected", "رفضت القاعدة الكتابة/الحذف (حارس الحافة)", { status: r.status, pg: "P0001" });
    return new CoreError("storage_error", what, { status: r.status });
  };
  const base = url.replace(/\/$/, "") + "/storage/v1/object";
  const H = (extra = {}) => ({ Authorization: "Bearer " + key, apikey: key, ...extra });
  const enc = (k) => checkKey(k).split("/").map(encodeURIComponent).join("/");
  return { kind: "supabase",
    async put(k, bytes, o = {}) { const r = await fetchFn(`${base}/${bucket}/${enc(k)}`, { method: "POST", headers: H({ "content-type": o.contentType || "application/octet-stream", "x-upsert": "true", "cache-control": "max-age=0" }), body: bytes }); if (!r.ok) throw await guardReject(r, "فشل رفع ملف إلى التخزين"); },
    async get(k) { const r = await fetchFn(`${base}/authenticated/${bucket}/${enc(k)}`, { headers: H() }); if (r.status === 404 || r.status === 400) return null; if (!r.ok) throw new CoreError("storage_error", "فشل قراءة من التخزين", { status: r.status }); return { bytes: new Uint8Array(await r.arrayBuffer()), contentType: r.headers.get("content-type") || "application/octet-stream" }; },
    async list(prefix) {
      const out = []; const dirs = [prefix.replace(/\/?[^/]*$/, "")];                    // يمشي المجلدات (واجهة Supabase تسرد مجلداً واحداً في كل طلب)
      const seen = new Set();
      while (dirs.length) {
        const d = dirs.pop(); if (seen.has(d)) continue; seen.add(d);
        for (let off = 0; ; off += 1000) {
          const r = await fetchFn(`${base.replace("/object", "/object/list")}/${bucket}`, { method: "POST", headers: H({ "content-type": "application/json" }), body: JSON.stringify({ prefix: d, limit: 1000, offset: off, sortBy: { column: "name", order: "asc" } }) });
          if (!r.ok) throw new CoreError("storage_error", "فشل سرد التخزين", { status: r.status });
          const rows = await r.json(); for (const it of rows) { const full = d ? d + "/" + it.name : it.name; if (it.id === null || it.metadata == null) dirs.push(full); else if (full.startsWith(prefix)) out.push(full); }
          if (rows.length < 1000) break;
        }
      }
      return out.sort();
    },
    async delete(keys) { const ks = [].concat(keys).map(checkKey); for (let i = 0; i < ks.length; i += 100) { const r = await fetchFn(`${base}/${bucket}`, { method: "DELETE", headers: H({ "content-type": "application/json" }), body: JSON.stringify({ prefixes: ks.slice(i, i + 100) }) }); if (!r.ok) throw await guardReject(r, "فشل حذف من التخزين"); } },
  };
}
