import test from "node:test";
import assert from "node:assert/strict";
import { cloudflareSslProvider } from "../src/adapters/cloudflare-ssl.mjs";

const ZONE = "a".repeat(32), TOKEN = "SECRET-TOKEN-VALUE-0123456789";
function fake(routes) { const calls = []; const f = async (url, init) => { calls.push({ url, method: init.method, auth: init.headers.Authorization, body: init.body ? JSON.parse(init.body) : null }); const r = routes(url, init.method, calls); return { status: r.status || 200, async json() { return r.body; } }; }; f.calls = calls; return f; }
const ok = (result) => ({ body: { success: true, result } }), err = (code, status = 400) => ({ status, body: { success: false, errors: [{ code, message: "x" }] } });

test("CF1) issue ينشئ Custom Hostname بـHTTP DCV وبـmin TLS؛ وإعادة المحاولة لا تكرّر", async () => {
  const hosts = new Map(); const f = fake((u, m) => { if (m === "GET") { const h = new URL(u).searchParams.get("hostname"); return ok(hosts.has(h) ? [hosts.get(h)] : []); } hosts.set("a.example.org", { id: "id1" }); return ok({ id: "id1" }); });
  const p = cloudflareSslProvider({ token: TOKEN, zoneId: ZONE, fetchImpl: f });
  assert.deepEqual(await p.issue("a.example.org"), { ref: "cf:id1" }); assert.deepEqual(await p.issue("a.example.org"), { ref: "cf:id1" });
  const post = f.calls.filter((c) => c.method === "POST"); assert.equal(post.length, 1, "إنشاء واحد فقط");
  assert.deepEqual(post[0].body, { hostname: "a.example.org", ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2", http2: "on" } } }); assert.ok(f.calls.every((c) => c.auth === "Bearer " + TOKEN));
});
test("CF2) status: pending → active، وأسباب الفشل، ولا يسرّب الرمز", async () => {
  let cur; const f = fake(() => ok(cur)); const p = cloudflareSslProvider({ token: TOKEN, zoneId: ZONE, fetchImpl: f });
  cur = { status: "pending", ssl: { status: "pending_validation" } }; assert.equal((await p.status("h", "cf:x")).state, "pending");
  cur = { status: "active", ssl: { status: "pending_deployment" } }; assert.equal((await p.status("h", "cf:x")).state, "pending", "لا تُعدّ جاهزة حتى تفعَّل الشهادة");
  cur = { status: "active", ssl: { status: "active", certificates: [{ expires_on: "2027-03-01T00:00:00Z" }] } }; const a = await p.status("h", "cf:x"); assert.deepEqual([a.state, a.notAfter], ["active", Date.parse("2027-03-01T00:00:00Z")]);
  cur = { status: "pending", ssl: { status: "validation_timed_out" } }; assert.deepEqual(await p.status("h", "cf:x"), { state: "failed", reason: "ssl_validation_timed_out" });
  cur = { status: "blocked", ssl: { status: "initializing" } }; assert.deepEqual(await p.status("h", "cf:x"), { state: "failed", reason: "host_blocked" });
  assert.deepEqual(await p.status("h", "local:x"), { state: "failed", reason: "unknown_ref" });
});
test("CF3) نطاق مستعمل في حساب آخر ⇒ ssl_issue_failed برسالة آمنة؛ وانقطاع الشبكة ⇒ ssl_provider_unreachable", async () => {
  const p = cloudflareSslProvider({ token: TOKEN, zoneId: ZONE, fetchImpl: fake((u, m) => (m === "GET" ? ok([]) : err(1406))) });
  await assert.rejects(p.issue("b.example.org"), (e) => e.code === "ssl_issue_failed" && !String(e.message).includes(TOKEN));
  const down = cloudflareSslProvider({ token: TOKEN, zoneId: ZONE, fetchImpl: async () => { throw new Error("ECONNRESET " + TOKEN); } });
  await assert.rejects(down.issue("c.example.org"), (e) => e.code === "ssl_provider_unreachable" && !JSON.stringify(e).includes(TOKEN) && !String(e.message).includes(TOKEN));
});
test("CF4) revoke يحذف بالاسم، ولا يفعل شيئاً إن لم يوجد؛ probe قراءة فقط ومنطقي", async () => {
  const st = { id: "id9" }; const f = fake((u, m) => (m === "GET" ? ok(new URL(u).searchParams.get("hostname") === "d.example.org" ? [st] : []) : ok({ id: "id9" })));
  const p = cloudflareSslProvider({ token: TOKEN, zoneId: ZONE, fetchImpl: f }); await p.revoke("d.example.org"); await p.revoke("none.example.org");
  assert.equal(f.calls.filter((c) => c.method === "DELETE").length, 1);
  assert.deepEqual(await p.probe(), { reachable: true });
  assert.deepEqual(await cloudflareSslProvider({ token: TOKEN, zoneId: ZONE, fetchImpl: fake(() => err(10000, 403)) }).probe(), { reachable: false, reason: "unauthorized" });
});
test("CF5) renew: جاهزة فقط؛ وإعداد ناقص مرفوض", async () => {
  const p = cloudflareSslProvider({ token: TOKEN, zoneId: ZONE, fetchImpl: fake(() => ok({ status: "active", ssl: { status: "active" } })) }); assert.equal((await p.renew("h", "cf:x")).ref, "cf:x");
  const q = cloudflareSslProvider({ token: TOKEN, zoneId: ZONE, fetchImpl: fake(() => ok({ status: "pending", ssl: { status: "pending_validation" } })) }); await assert.rejects(q.renew("h", "cf:x"), (e) => e.code === "ssl_renew_failed");
  assert.throws(() => cloudflareSslProvider({ token: "", zoneId: ZONE }), (e) => e.code === "bad_config"); assert.throws(() => cloudflareSslProvider({ token: TOKEN, zoneId: "zzz" }), (e) => e.code === "bad_config");
});
