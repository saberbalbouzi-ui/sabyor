// Supabase محاكى محلياً (لا اتصال بأي مشروع حيّ): rpc/tenancy_route من routes.json (يُقرأ عند كل طلب)، وحاوية tenants العلنية من مجلد tenants/. يسجّل كل طلب في requests.log.
import http from "node:http"; import { readFileSync, existsSync, appendFileSync, statSync } from "node:fs"; import { join, normalize } from "node:path";
const D = new URL(".", import.meta.url).pathname, PORT = +process.argv[2] || 8791, LOG = join(D, "requests.log");
http.createServer((q, r) => {
  const u = new URL(q.url, "http://x"); let body = ""; q.on("data", (c) => (body += c)); q.on("end", () => {
    if (u.pathname === "/rest/v1/rpc/tenancy_route") { const h = JSON.parse(body || "{}").p_host; appendFileSync(LOG, `RPC ${h}\n`); const tbl = JSON.parse(readFileSync(join(D, "routes.json"), "utf8")); if (tbl.__FAIL__) { r.writeHead(500).end("x"); return; }
      r.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(tbl[h] ?? { kind: "unknown" })); return; }
    // الحاوية sites خاصة (كما في الإنتاج): لا /public/sites أبداً؛ القراءة عبر /authenticated بمفتاح anon وبشرط أن يكون الإصدار منشوراً (published.json يحاكي سياسة RLS المرتبطة بالسجل).
    const sm = /^\/storage\/v1\/object\/(public|authenticated)\/sites\/([a-z0-9-]+)\/v\/([^/]+)\/(.+)$/.exec(u.pathname);
    if (sm) {
      const pub = existsSync(join(D, "published.json")) ? JSON.parse(readFileSync(join(D, "published.json"), "utf8")) : [];
      if (sm[1] === "public") { appendFileSync(LOG, `DENY public ${u.pathname}\n`); r.writeHead(400, { "content-type": "application/json" }).end('{"error":"Bucket not found"}'); return; }
      if (!q.headers.apikey) { appendFileSync(LOG, `DENY noauth ${u.pathname}\n`); r.writeHead(401).end("no key"); return; }
      if (!pub.includes(sm[2] + "/" + sm[3])) { appendFileSync(LOG, `DENY unpublished ${sm[2]}/${sm[3]}\n`); r.writeHead(400, { "content-type": "application/json" }).end('{"error":"Object not found"}'); return; }
    }
    const m = /^\/storage\/v1\/object\/(?:public\/tenants|authenticated\/sites)\/(.+)$/.exec(u.pathname), BUCKET = /\/authenticated\/sites\//.test(u.pathname) ? "sites" : "tenants";
    if (m) { const key = decodeURIComponent(m[1]); appendFileSync(LOG, `${BUCKET === "sites" ? "EDGE" : "STORAGE"} ${key}\n`); const f = normalize(join(D, BUCKET, key)); if (!f.startsWith(join(D, BUCKET)) || !existsSync(f) || !statSync(f).isFile()) { r.writeHead(400, { "content-type": "application/json" }).end('{"error":"not_found"}'); return; }
      const b = readFileSync(f); r.writeHead(200, { "content-type": "text/plain", "content-length": b.length, "set-cookie": "sb=1", "x-sb": "1" }).end(b); return; }
    r.writeHead(404).end("no");
  });
}).listen(PORT, "127.0.0.1", () => console.log("fake supabase on", PORT));
