/* خادم HTTP للمنصة: مضيف API (apiHosts) → api.handle؛ أي مضيف آخر → البوابة (نطاق ← مشروع ← دوال/ملفات ثابتة). يقيس الطلبات والنطاق الترددي دفعات (flushUsage).
   حدود: جسم الرفع، مهلة رؤوس، لا خرائط أخطاء داخلية للعميل. لا يعرف شيئاً عن Cloudflare: يُوضَع خلف أي موزّع. */
import http from "node:http";
import { URL } from "node:url";
import { verifyRouterRequest } from "./router-auth.mjs";

export function createServer({ api, gateway, domains, metering = null, apiHosts = ["api.sabyor.com"], corsOrigins = [], maxBody = 61 * 1024 * 1024, now = () => Date.now(), routerAuth = null, metrics = null }) {
  const apiSet = new Set(apiHosts.map((h) => h.toLowerCase())), acc = new Map(); let flushSeq = 0;
  /* CORS لمضيف الـAPI فقط: قائمة بيضاء صريحة من الأصول (لا "*"، لا اعتماد/كوكيز). الافتراضي لا أصول ⇒ لا رؤوس CORS إطلاقاً. */
  const corsSet = new Set((corsOrigins || []).map((o) => String(o).trim()).filter((o) => o && o !== "*" && /^https?:\/\/[^/\s]+$/i.test(o)).map((o) => o.toLowerCase()));
  const corsFor = (req) => { const o = String(req.headers.origin || "").toLowerCase(); return o && corsSet.has(o) ? { "Access-Control-Allow-Origin": req.headers.origin, "Vary": "Origin" } : { "Vary": "Origin" }; };
  const hostOf = (req) => String(req.headers.host || "").toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  const readBody = (req) => new Promise((ok, bad) => { const ch = []; let n = 0; req.on("data", (d) => { n += d.length; if (n > maxBody) { bad(Object.assign(new Error("too_large"), { code: "payload_too_large" })); req.destroy(); } else ch.push(d); }); req.on("end", () => ok(Buffer.concat(ch))); req.on("error", bad); });
  const track = (project, bytes) => { const a = acc.get(project) || { requests: 0, bytes: 0 }; a.requests++; a.bytes += bytes; acc.set(project, a); };
  const srv = http.createServer(async (req, res) => {
    const sec = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
    try {
      const u = new URL(req.url, "http://x"), host = hostOf(req), path = (() => { try { return decodeURIComponent(u.pathname); } catch { return null; } })();
      if (path == null || !String(req.url).startsWith("/")) { res.writeHead(400, sec).end("bad path"); return; }
      if (metrics && (path === "/_metrics" || path === "/_metrics.json") && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress || "") && !req.headers["x-forwarded-for"] && !req.headers["cf-connecting-ip"]) {   // مقاييس التشغيل: loopback فقط (لا تُكشف عبر النفق/الإنترنت)
        const json = path.endsWith(".json"), b = Buffer.from(json ? JSON.stringify(metrics.json()) : metrics.prometheus()); res.writeHead(200, { ...sec, "Content-Type": json ? "application/json" : "text/plain; version=0.0.4", "Cache-Control": "no-store", "Content-Length": b.length }).end(b); return;
      }
      if (apiSet.has(host) && !routerAuth?.routerOnly) {                       // وضع routerOnly: هذا المستمع لا يخدم Customer API أبداً (يُكشَف عبر النفق للموزّع فقط)
        const cors = corsFor(req); sec["Vary"] = "Origin"; if (cors["Access-Control-Allow-Origin"]) sec["Access-Control-Allow-Origin"] = cors["Access-Control-Allow-Origin"];
        if (req.method === "OPTIONS") {                                      // preflight: يُقبل فقط من أصل مسموح؛ غيره 403 بلا رؤوس CORS
          if (!cors["Access-Control-Allow-Origin"]) { res.writeHead(403, sec).end(); return; }
          res.writeHead(204, { ...sec, "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Max-Age": "600", "Content-Length": 0 }).end(); return;
        }
        const body = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) ? await readBody(req) : Buffer.alloc(0);
        const out = await api.handle({ method: req.method, path, query: Object.fromEntries(u.searchParams), headers: req.headers, body });
        const b = Buffer.from(JSON.stringify(out.json)); res.writeHead(out.status, { ...sec, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Content-Length": b.length }); res.end(b); return;
      }
      let out, project = null;
      if (routerAuth) {                                                      // عقد core v1: لا يُخدَم غير الطلبات الموقَّعة من الموزّع (ما لم يُضبط required:false)
        const v = verifyRouterRequest({ secrets: routerAuth.secrets, headers: req.headers, method: req.method, path: req.url, now: now(), skewSec: routerAuth.skewSec ?? 60 });
        if (v.ok && (req.method === "GET" || req.method === "HEAD")) { project = v.project; out = await gateway.handleProject(project, { method: req.method, path: req.url, headers: req.headers, body: new Uint8Array(0), query: Object.fromEntries(u.searchParams) }); }
        else if (routerAuth.required !== false || routerAuth.routerOnly) { routerAuth.onReject?.(v.reason || "method"); res.writeHead(403, sec).end("forbidden"); return; }
      }
      if (!out) {
        const body = req.method === "GET" || req.method === "HEAD" ? new Uint8Array(0) : new Uint8Array(await readBody(req));
        out = await gateway.handle(host, { method: req.method, path: req.url, headers: req.headers, body, query: Object.fromEntries(u.searchParams) });
      }
      const buf = Buffer.from(out.body || []); res.writeHead(out.status, { ...sec, ...(out.headers || {}), "Content-Length": buf.length }); res.end(req.method === "HEAD" ? undefined : buf);
      if (project) track(project, buf.length); else { const r = await domains.resolveHost(host).catch(() => null); if (r) track(r.project, buf.length); }
    } catch (e) {
      if (e.code === "payload_too_large") { res.writeHead(413, sec).end("payload too large"); return; }
      res.writeHead(500, sec).end("internal error");
    }
  });
  srv.requestTimeout = 120000; srv.headersTimeout = 20000;
  return {
    srv,
    listen: (port = 0, host = "127.0.0.1") => new Promise((ok) => srv.listen(port, host, () => ok(srv.address().port))),
    close: () => new Promise((ok) => { srv.close(ok); srv.closeAllConnections?.(); }),
    /** يُفرغ عدّادات الطلبات/النطاق الترددي إلى القياس (معرّف تكرار لكل دفعة). */
    async flushUsage() { if (!metering) return 0; let n = 0; const seq = ++flushSeq, ts = now(); for (const [project, a] of acc) { await metering.record(project, "requests", a.requests, { id: `srv:${project}:${ts}:${seq}:req` }); await metering.record(project, "bandwidth_bytes", a.bytes, { id: `srv:${project}:${ts}:${seq}:bw` }); n++; } acc.clear(); return n; },
  };
}
