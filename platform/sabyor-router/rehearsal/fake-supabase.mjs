// Supabase محاكى محلياً (لا اتصال بأي مشروع حيّ): rpc/tenancy_route من routes.json (يُقرأ عند كل طلب)، وحاوية tenants العلنية من مجلد tenants/. يسجّل كل طلب في requests.log.
import http from "node:http"; import { readFileSync, existsSync, appendFileSync, statSync } from "node:fs"; import { join, normalize } from "node:path";
const D = new URL(".", import.meta.url).pathname, PORT = +process.argv[2] || 8791, LOG = join(D, "requests.log");
http.createServer((q, r) => {
  const u = new URL(q.url, "http://x"); let body = ""; q.on("data", (c) => (body += c)); q.on("end", () => {
    if (u.pathname === "/rest/v1/rpc/tenancy_route") { const h = JSON.parse(body || "{}").p_host; appendFileSync(LOG, `RPC ${h}\n`); const tbl = JSON.parse(readFileSync(join(D, "routes.json"), "utf8")); if (tbl.__FAIL__) { r.writeHead(500).end("x"); return; }
      r.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(tbl[h] ?? { kind: "unknown" })); return; }
    const m = /^\/storage\/v1\/object\/public\/(?:tenants|sites)\/(.+)$/.exec(u.pathname), BUCKET = /\/public\/sites\//.test(u.pathname) ? "sites" : "tenants";
    if (m) { const key = decodeURIComponent(m[1]); appendFileSync(LOG, `STORAGE ${key}\n`); const f = normalize(join(D, BUCKET, key)); if (!f.startsWith(join(D, BUCKET)) || !existsSync(f) || !statSync(f).isFile()) { r.writeHead(400, { "content-type": "application/json" }).end('{"error":"not_found"}'); return; }
      const b = readFileSync(f); r.writeHead(200, { "content-type": "text/plain", "content-length": b.length, "set-cookie": "sb=1", "x-sb": "1" }).end(b); return; }
    r.writeHead(404).end("no");
  });
}).listen(PORT, "127.0.0.1", () => console.log("fake supabase on", PORT));
