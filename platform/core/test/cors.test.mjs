/* CORS لمضيف الـAPI فقط: قائمة بيضاء صريحة، preflight، لا "*"، لا اعتماد، ولا رؤوس على مواقع المشاريع. */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boot, mintToken, hreq, U, API_HOST } from "./helpers/stack.mjs";

const OK = "https://sabyor.com", OTHER = "https://evil.example";
async function withStack(opts, fn) { const dir = mkdtempSync(join(tmpdir(), "cors-")); const s = await boot(dir, opts); try { await fn(s); } finally { await s.close(); rmSync(dir, { recursive: true, force: true }); } }
const pre = (s, origin, host = API_HOST, extra = {}) => hreq(s.port, { host, method: "OPTIONS", path: "/v1/projects", headers: { Origin: origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type", ...extra } });

test("الافتراضي: لا أصول مسموحة ⇒ لا رؤوس CORS ولا preflight", async () => {
  await withStack({}, async (s) => {
    const r = await pre(s, OK); assert.equal(r.status, 403); assert.equal(r.headers["access-control-allow-origin"], undefined);
    const g = await hreq(s.port, { host: API_HOST, path: "/v1/projects", headers: { Origin: OK, Authorization: "Bearer " + mintToken(U.A) } });
    assert.equal(g.status, 200); assert.equal(g.headers["access-control-allow-origin"], undefined);
  });
});
test("أصل مسموح: preflight 204 برؤوس محدّدة، وطلب فعلي يعيد الأصل نفسه لا *", async () => {
  await withStack({ corsOrigins: [OK] }, async (s) => {
    const r = await pre(s, OK); assert.equal(r.status, 204);
    assert.equal(r.headers["access-control-allow-origin"], OK); assert.notEqual(r.headers["access-control-allow-origin"], "*");
    assert.match(r.headers["access-control-allow-headers"], /Authorization/i); assert.match(r.headers["access-control-allow-headers"], /Content-Type/i);
    assert.equal(r.headers["access-control-allow-credentials"], undefined, "لا اعتماد/كوكيز");
    assert.match(r.headers["vary"], /Origin/i);
    const g = await hreq(s.port, { host: API_HOST, path: "/v1/projects", headers: { Origin: OK, Authorization: "Bearer " + mintToken(U.A) } });
    assert.equal(g.status, 200); assert.equal(g.headers["access-control-allow-origin"], OK);
    const u = await hreq(s.port, { host: API_HOST, path: "/v1/projects", headers: { Origin: OK } });             // 401 يحمل CORS أيضاً ليقرأه المتصفح
    assert.equal(u.status, 401); assert.equal(u.headers["access-control-allow-origin"], OK);
  });
});
test("أصل غير مسموح: preflight 403 بلا رؤوس، والطلب الفعلي بلا allow-origin", async () => {
  await withStack({ corsOrigins: [OK] }, async (s) => {
    const r = await pre(s, OTHER); assert.equal(r.status, 403); assert.equal(r.headers["access-control-allow-origin"], undefined);
    const g = await hreq(s.port, { host: API_HOST, path: "/v1/projects", headers: { Origin: OTHER, Authorization: "Bearer " + mintToken(U.A) } });
    assert.equal(g.headers["access-control-allow-origin"], undefined);
    const nul = await pre(s, "null"); assert.equal(nul.status, 403);
  });
});
test('"*" وقيم غير صالحة تُهمَل؛ لا أصل = لا CORS', async () => {
  await withStack({ corsOrigins: ["*", "sabyor.com", "https://a.example/path", ""] }, async (s) => {
    for (const o of ["*", "https://sabyor.com", "https://a.example"]) { const r = await pre(s, o); assert.equal(r.status, 403, o); }
  });
});
test("CORS لا يمسّ مواقع المشاريع ولا مضيفاً آخر", async () => {
  await withStack({ corsOrigins: [OK] }, async (s) => {
    const r = await hreq(s.port, { host: "nobody.sabyor.test", path: "/", headers: { Origin: OK } });
    assert.equal(r.headers["access-control-allow-origin"], undefined);
  });
});

test("/_metrics: loopback فقط، يُرفض بوجود ترويسات وكيل، ويعدّ طلبات الـAPI", async () => {
  await withStack({}, async (s) => {
    await hreq(s.port, { host: API_HOST, path: "/v1/projects", headers: { Authorization: "Bearer " + mintToken(U.A) } });
    const m = await hreq(s.port, { host: "localhost", path: "/_metrics" }); assert.equal(m.status, 200); assert.match(String(m.body), /api_requests_total|requests/i);
    const j = await hreq(s.port, { host: "localhost", path: "/_metrics.json" }); assert.equal(j.status, 200);
    const x = await hreq(s.port, { host: "localhost", path: "/_metrics", headers: { "x-forwarded-for": "1.2.3.4" } }); assert.notEqual(x.status, 200);
    const c = await hreq(s.port, { host: "localhost", path: "/_metrics", headers: { "cf-connecting-ip": "1.2.3.4" } }); assert.notEqual(c.status, 200);
  });
});
