// خادم HTTP محلي حول makeEngine (للاختبار والعامل الخلفي وسكربتات النشر): يمرّر الطلب كما تفعل الدالة الطرفية. لا يُستعمل في الإنتاج.
import { createServer } from "node:http";
export function serve(engine, port = 0) {
  const srv = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const u = new URL(req.url, "http://x"), headers = {}; for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = String(v);
    const r = await engine.handle({ method: req.method, path: u.pathname, query: Object.fromEntries(u.searchParams), headers, body: new Uint8Array(Buffer.concat(chunks)) });
    if (r.bytes) { res.writeHead(r.status, r.headers ?? {}); res.end(Buffer.from(r.bytes)); return; }
    res.writeHead(r.status, { "Content-Type": "application/json", ...(r.headers ?? {}) }); res.end(JSON.stringify(r.json));
  });
  return new Promise((ok) => srv.listen(port, "127.0.0.1", () => ok({ srv, url: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise((r) => srv.close(r)) })));
}
