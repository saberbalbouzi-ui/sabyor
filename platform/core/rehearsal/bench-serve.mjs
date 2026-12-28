// استعمال: node platform/core/rehearsal/bench-serve.mjs  (يقيس خدمة الملفات الثابتة عبر خادم Platform Core الحقيقي محلياً؛ العميل والخادم في عملية Node واحدة فالرقم محافظ)
// قياس خدمة المواقع الثابتة عبر خادم Platform Core الحقيقي (HTTP محلي): مشروع من 40 ملفاً، حمل متزامن.
import http from "node:http"; import { mkdtempSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const C = process.argv[2] || new URL("../", import.meta.url).pathname; const { boot, mintToken, U } = await import(C + "test/helpers/stack.mjs"); const { zipOf } = await import(C + "test/helpers/zipbuilder.mjs");
const d = mkdtempSync(join(tmpdir(), "bench-")); const s = await boot(d, { accounts: { [U.A]: { plan: "business", status: "active" } }, apiLimits: { uploadsPerMinute: 1000 } }); const T = mintToken(U.A);
const files = { "index.html": "<h1>bench</h1>" + "x".repeat(4000) }; for (let i = 0; i < 39; i++) files[`assets/f${i}.js`] = "/*" + "y".repeat(20000 + i) + "*/";
await s.api(T, "POST", "/v1/projects", { name: "bench", id: "bench" }); await s.api(T, "PUT", "/v1/projects/bench/upload", zipOf(files), { "Content-Type": "application/zip" }); await s.api(T, "POST", "/v1/projects/bench/deployments", { subdomain: "bench" }); const r = await s.jobs.runOnce(); if (r.status !== "succeeded") throw new Error("deploy " + JSON.stringify(r)); 
const host = "bench.sabyor.com"; await s.domains?.resolveHost?.(host).catch(() => null);
const agent = new http.Agent({ keepAlive: true, maxSockets: 64 });
const one = (path) => new Promise((ok, bad) => { const t0 = process.hrtime.bigint(); http.get({ host: "127.0.0.1", port: s.port, path, headers: { host }, agent }, (res) => { let n = 0; res.on("data", (c) => (n += c.length)); res.on("end", () => ok({ ms: Number(process.hrtime.bigint() - t0) / 1e6, st: res.statusCode, n })); }).on("error", bad); });
const first = await one("/"); console.log("sanity status:", first.st, "(200 = مقبض مربوط)");
async function run(conc, total) { const lat = []; let i = 0, bad = 0, bytes = 0; const t0 = Date.now(); await Promise.all(Array.from({ length: conc }, async () => { while (i < total) { const k = i++; const p = k % 40 === 0 ? "/" : `/assets/f${k % 39}.js`; const x = await one(p); lat.push(x.ms); bytes += x.n; if (x.st !== 200) bad++; } })); const sec = (Date.now() - t0) / 1000; lat.sort((a, b) => a - b); const q = (p) => lat[Math.floor(lat.length * p)].toFixed(1); return { conc, total, rps: Math.round(total / sec), MBps: (bytes / 1048576 / sec).toFixed(1), p50: q(0.5), p95: q(0.95), p99: q(0.99), bad, rssMB: Math.round(process.memoryUsage().rss / 1048576) }; }
await run(8, 400);
for (const [c, n] of [[1, 2000], [16, 8000], [64, 12000]]) console.log(JSON.stringify(await run(c, n)));
agent.destroy(); await s.close(); rmSync(d, { recursive: true, force: true });
