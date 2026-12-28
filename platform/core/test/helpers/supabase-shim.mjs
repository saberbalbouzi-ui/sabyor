/* محاكٍ محلي لـSupabase فوق PostgreSQL حقيقي مؤقت: يجسّد ما نستعمله فقط — PostgREST RPC (بمنح الأدوار الحقيقية) + Storage (رفع/قراءة/سرد/حذف + file_size_limit + علنية الحاوية).
   لا اتصال بأي خدمة حيّة. يكتب صفوف storage.objects كما يفعل Supabase الحقيقي (metadata.size)، فتختبر دوال SQL الحقيقية. لا يحاكي: JWT الحقيقي، تعدد الحاويات بالسياسات الكاملة، CDN/كاش Supabase، حدود المعدّل. */
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, statSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";

const SIG = {
  core_get_live: [["p_project", "text"]], core_set_live: [["p_project", "text"], ["p_version", "text"], ["p_expect", "text"], ["p_actor", "text"]],
  core_rollback_live: [["p_project", "text"], ["p_to", "text"], ["p_actor", "text"]],
  core_edge_register: [["p_project", "text"], ["p_version", "text"], ["p_files", "int"], ["p_bytes", "bigint"], ["p_max_file", "bigint"], ["p_manifest_sha", "text"]],
  core_edge_complete: [["p_project", "text"], ["p_version", "text"]], core_edge_purge: [["p_project", "text"], ["p_version", "text"]],
  core_edge_bind: [["p_project", "text"], ["p_site", "uuid"], ["p_actor", "text"]], core_edge_unbind: [["p_project", "text"], ["p_actor", "text"]],
  core_edge_usage: [], core_edge_history: [["p_project", "text"], ["p_limit", "int"]], tenancy_route: [["p_host", "text"]],
};
const okKey = (k) => typeof k === "string" && k.length > 0 && k.length < 600 && !k.split("/").some((s) => s === ".." || s === "." || s === "") && !k.includes("\0") && !k.includes("\\");

export async function startShim({ pg, dir, serviceKey = "svc-key-test", anonKey = "anon-key-test", port = 0 }) {
  mkdirSync(dir, { recursive: true });
  const preSql = `create unique index if not exists bucketid_objname on storage.objects (bucket_id, name); grant select on storage.objects to anon;`;     // كما في Supabase الحقيقي
  const faults = { rpcDown: false, storageDown: false, failPut: null, failRpc: null, failGet: null }, log = { storage: [], rpc: [] }, ctype = new Map();
  const psql = (text, { role = null, vars = {} } = {}) => new Promise((resolve) => {
    const args = ["-h", pg.host, "-p", String(pg.port), "-U", "postgres", "-d", pg.db || "t", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", ...Object.entries(vars).flatMap(([k, v]) => ["-v", `${k}=${v}`])];
    const cmd = pg.runAs ? "runuser" : `${pg.bin}/psql`, full = pg.runAs ? ["-u", pg.runAs, "--", `${pg.bin}/psql`, ...args] : args;
    const p = spawn(cmd, full, { env: { PATH: process.env.PATH } }); let out = "", err = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out: out.trim(), err: err.trim() })); p.stdin.end((role ? `set role ${role};\n` : "") + text);
  });
  const roleOf = (req) => { const k = (req.headers.authorization || "").replace(/^Bearer\s+/i, "") || req.headers.apikey; return k === serviceKey ? "service_role" : k === anonKey ? "anon" : null; };
  const bodyOf = (req) => new Promise((res) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => res(Buffer.concat(c))); });
  const send = (res, status, body, headers = {}) => { const b = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body)); res.writeHead(status, { "content-length": b.length, ...(typeof body === "string" || Buffer.isBuffer(body) ? {} : { "content-type": "application/json" }), ...headers }); res.end(b); };
  const bucketInfo = async (b) => { const r = await psql(`select coalesce(public::text,'f') || '|' || coalesce(file_size_limit::text,'') from storage.buckets where id = :'b'`, { vars: { b } }); if (r.code !== 0 || !r.out) return null; const [pub, lim] = r.out.split("|"); return { public: pub === "true", limit: lim ? Number(lim) : null }; };

  async function rpc(req, res, fn) {
    const role = roleOf(req); if (!role) return send(res, 401, { message: "Invalid API key" });
    log.rpc.push({ fn, role }); if (faults.rpcDown || faults.failRpc?.(fn)) return send(res, 503, { message: "rpc down (محاكاة)" });
    const sig = SIG[fn]; if (!sig) return send(res, 404, { code: "PGRST202", message: "function not found" });
    const raw = (await bodyOf(req)).toString() || "{}", args = sig.map(([a, t]) => `${a} => (:'b'::jsonb ->> '${a}')::${t}`).join(", ");
    const r = await psql(`select public.${fn}(${args})::text;`, { role, vars: { b: raw } });
    if (r.code === 0) return send(res, 200, r.out === "" ? "null" : r.out, { "content-type": "application/json" });
    const m = /ERROR:\s+(.*)/.exec(r.err), msg = m ? m[1] : r.err;
    if (/permission denied/i.test(msg)) return send(res, 403, { code: "42501", message: msg });
    return send(res, 400, { code: /^edge:/.test(msg) ? "P0001" : "XX000", message: msg });
  }
  async function sitesRest(req, res, url) {                                              // جدول saas_sites فقط (يكفي سكربت التكامل): POST/GET?id=eq./DELETE?id=eq.
    if (roleOf(req) !== "service_role") return send(res, 403, { message: "permission denied" });
    const id = (url.searchParams.get("id") || "").replace(/^eq\./, "");
    if (req.method === "POST") { const raw = (await bodyOf(req)).toString(); const r = await psql(`insert into public.saas_sites (name, sub, status, lifecycle_managed, source) select r.name, r.sub, r.status, r.lifecycle_managed, r.source from jsonb_populate_record(null::public.saas_sites, :'b'::jsonb) r returning to_jsonb(saas_sites)::text;`, { vars: { b: raw } }); return r.code === 0 ? send(res, 201, "[" + r.out + "]", { "content-type": "application/json" }) : send(res, 400, { message: r.err }); }
    if (!/^[0-9a-f-]{36}$/.test(id)) return send(res, 400, { message: "id" });
    if (req.method === "GET") { const r = await psql(`select coalesce(json_agg(json_build_object('source', source)), '[]'::json)::text from public.saas_sites where id = :'i';`, { vars: { i: id } }); return send(res, 200, r.out, { "content-type": "application/json" }); }
    if (req.method === "DELETE") { await psql(`delete from public.saas_sites where id = :'i';`, { vars: { i: id } }); return send(res, 204, ""); }
    return send(res, 405, { message: "method" });
  }
  async function storage(req, res, url) {
    const role = roleOf(req); const parts = url.pathname.replace(/^\/storage\/v1\/object\/?/, "").split("/").map(decodeURIComponent);
    log.storage.push({ method: req.method, path: url.pathname, role }); if (faults.storageDown) return send(res, 503, { message: "storage down (محاكاة)" });
    if (parts[0] === "public") {                                                        // قراءة علنية: تعمل بلا مفتاح إذا كانت الحاوية علنية
      const [, bucket, ...k] = parts, key = k.join("/"), bi = await bucketInfo(bucket); if (!bi || !bi.public || !okKey(key)) return send(res, 400, { statusCode: "404", error: "not_found", message: "Bucket not found" });
      const f = join(dir, bucket, key); if (!existsSync(f) || statSync(f).isDirectory()) return send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
      if (faults.failGet?.(bucket, key)) return send(res, 500, { message: "get failed (محاكاة)" });
      return send(res, 200, readFileSync(f), { "content-type": ctype.get(bucket + "/" + key) || "application/octet-stream", "cache-control": "public, max-age=3600", "set-cookie": "sb=leak" });
    }
    if (parts[0] === "authenticated" && role === "anon") {                               // قراءة anon: تُقيَّم بسياسة RLS الحقيقية على storage.objects (لا تطبيق منطق في المحاكي)
      const [, bucket, ...k] = parts, key = k.join("/"); if (!okKey(key)) return send(res, 400, { statusCode: "404", message: "Object not found" });
      const r = await psql(`select count(*) from storage.objects where bucket_id = :'bk' and name = :'nm'`, { role: "anon", vars: { bk: bucket, nm: key } });
      if (r.code !== 0 || r.out !== "1") return send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
      const f = join(dir, bucket, key); if (!existsSync(f)) return send(res, 400, { statusCode: "404", message: "Object not found" });
      if (faults.failGet?.(bucket, key)) return send(res, 500, { message: "get failed (محاكاة)" });
      return send(res, 200, readFileSync(f), { "content-type": ctype.get(bucket + "/" + key) || "application/octet-stream", "cache-control": "public, max-age=3600", "set-cookie": "sb=leak" });
    }
    if (role !== "service_role") return send(res, 403, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" });
    if (parts[0] === "authenticated") { const [, bucket, ...k] = parts, key = k.join("/"); const f = join(dir, bucket, key); if (!okKey(key) || !existsSync(f)) return send(res, 400, { statusCode: "404", message: "Object not found" }); return send(res, 200, readFileSync(f), { "content-type": ctype.get(bucket + "/" + key) || "application/octet-stream" }); }
    if (parts[0] === "list") {
      const bucket = parts[1], b = JSON.parse((await bodyOf(req)).toString() || "{}"), prefix = String(b.prefix || ""), d = join(dir, bucket, prefix);
      if (prefix && !okKey(prefix)) return send(res, 400, { message: "bad prefix" }); if (!existsSync(d)) return send(res, 200, []);
      const rows = readdirSync(d).sort().map((n) => { const st = statSync(join(d, n)); return st.isDirectory() ? { name: n, id: null, metadata: null } : { name: n, id: "o-" + n, metadata: { size: st.size } }; });
      return send(res, 200, rows.slice(b.offset || 0, (b.offset || 0) + (b.limit || 100)));
    }
    if (req.method === "DELETE") {
      const bucket = parts[0], b = JSON.parse((await bodyOf(req)).toString() || "{}"), names = (b.prefixes || []).filter(okKey);
      if (names.length) { const r = await psql(`delete from storage.objects where bucket_id = :'bk' and name = any (string_to_array(:'nm', E'\\x01'))`, { vars: { bk: bucket, nm: names.join("\x01") } }); if (r.code !== 0) { const msg = (/ERROR:\s+(.*)/.exec(r.err) || [, r.err])[1]; return /^edge:/.test(msg) ? send(res, 500, { statusCode: "500", error: "DatabaseError", message: "database error, code: P0001", code: "DatabaseError" }) : send(res, 400, { statusCode: "400", error: "Database error", message: msg }); } }   // مشغّل القاعدة يقرّر؛ لا حذف للملفات إن رفض
      for (const n of names) { const f = join(dir, bucket, n); if (existsSync(f)) rmSync(f); ctype.delete(bucket + "/" + n); }
      return send(res, 200, names.map((name) => ({ name })));
    }
    if (req.method === "POST") {                                                         // رفع
      const [bucket, ...k] = parts, key = k.join("/"), bi = await bucketInfo(bucket); if (!bi) return send(res, 404, { statusCode: "404", error: "Bucket not found" }); if (!okKey(key)) return send(res, 400, { message: "bad key" });
      const body = await bodyOf(req); if (faults.failPut?.(bucket, key, body)) return send(res, 500, { message: "put failed (محاكاة)" });
      if (bi.limit != null && body.length > bi.limit) return send(res, 413, { statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size" });
      const r = await psql(`insert into storage.objects (bucket_id, name, metadata) values (:'bk', :'nm', jsonb_build_object('size', (:'sz')::bigint, 'mimetype', :'ct', 'eTag', md5(:'nm' || clock_timestamp()::text))) on conflict (bucket_id, name) do update set metadata = excluded.metadata;`, { vars: { bk: bucket, nm: key, sz: String(body.length), ct: req.headers["content-type"] || "" } });
      if (r.code !== 0) { const msg = (/ERROR:\s+(.*)/.exec(r.err) || [, r.err])[1]; return /^edge:/.test(msg) ? send(res, 500, { statusCode: "500", error: "DatabaseError", message: "database error, code: P0001", code: "DatabaseError" }) : send(res, 400, { statusCode: "403", error: "Unauthorized", message: msg }); }   // كما في Supabase الحقيقي (EG2): رفض الحارس = 500/P0001 بلا نص   // رفضه مشغّل القاعدة: لا يُكتب ملف
      const f = join(dir, bucket, key); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, body); ctype.set(bucket + "/" + key, req.headers["content-type"] || "application/octet-stream");
      return send(res, 200, { Key: bucket + "/" + key });
    }
    return send(res, 405, { message: "method" });
  }
  const server = http.createServer(async (req, res) => { try { const url = new URL(req.url, "http://x"); const m = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url.pathname); if (m && req.method === "POST") return await rpc(req, res, m[1]); if (url.pathname === "/rest/v1/saas_sites") return await sitesRest(req, res, url); if (url.pathname.startsWith("/storage/v1/object")) return await storage(req, res, url); send(res, 404, { message: "not found" }); } catch (e) { try { send(res, 500, { message: String(e.message || e) }); } catch (_) { /* */ } } });
  const pre = await psql(preSql); if (pre.code !== 0) throw new Error("shim preSql: " + pre.err);
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, serviceKey, anonKey, faults, log, psql, dir, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }) };
}
