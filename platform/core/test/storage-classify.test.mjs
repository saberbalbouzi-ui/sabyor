/* EG3: تصنيف أخطاء Storage API — رفض حارس الحافة (500 + DatabaseError + P0001) دائم، وأي عطل آخر عابر. لا شبكة. */
import test from "node:test";
import assert from "node:assert/strict";
import { supabaseStorage } from "../src/storage.mjs";
import { withEdge, EDGE_PERMANENT } from "../src/edge.mjs";
import { TRANSIENT } from "../src/jobs.mjs";

const resp = (status, body, raw = false) => new Response(raw ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const GUARD = { statusCode: "500", error: "DatabaseError", message: "database error, code: P0001", code: "DatabaseError" };
const mk = (fn, opts = {}) => supabaseStorage({ url: "http://x.test", key: "k", bucket: "sites", fetchFn: async (...a) => fn(...a), ...opts });
const codeOf = async (p) => { try { await p; return null; } catch (e) { return e.code; } };

test("SC1: رفض الحارس على put (500 + DatabaseError + P0001) ⇒ edge_object_rejected دائم", async () => {
  assert.equal(await codeOf(mk(() => resp(500, GUARD)).put("p/v/vaaaa1-0000000a/index.html", new Uint8Array([1]))), "edge_object_rejected");
  assert.ok(EDGE_PERMANENT.has("edge_object_rejected"));
  assert.ok(!TRANSIENT.has("edge_object_rejected"));
});
test("SC2: رفض الحارس على delete ⇒ دائم أيضاً", async () => {
  assert.equal(await codeOf(mk(() => resp(500, GUARD)).delete(["p/v/vaaaa1-0000000a/index.html"])), "edge_object_rejected");
});
test("SC3: بقية الأعطال تبقى عابرة (storage_error): 500 عام، 500 بلا P0001، 500 بجسم غير JSON، 502/503/504، 429، 413", async () => {
  const cases = [
    [500, { message: "internal" }], [500, { statusCode: "500", error: "DatabaseError", message: "database error, code: 57014" }],
    [500, { statusCode: "500", error: "InternalError", message: "P0001 mentioned but not a DatabaseError" }],
    [502, GUARD], [503, GUARD], [504, GUARD], [429, GUARD], [413, { error: "Payload too large" }],
  ];
  for (const [st, body] of cases) {
    assert.equal(await codeOf(mk(() => resp(st, body)).put("a/b", new Uint8Array([1]))), "storage_error", `${st} ${JSON.stringify(body)}`);
    assert.equal(await codeOf(mk(() => resp(st, body)).delete(["a/b"])), "storage_error", `delete ${st}`);
  }
  assert.equal(await codeOf(mk(() => resp(500, "<html>boom", true)).put("a/b", new Uint8Array([1]))), "storage_error");
  assert.equal(await codeOf(mk(() => resp(500, "", true)).put("a/b", new Uint8Array([1]))), "storage_error");
});
test("SC4: انقطاع الشبكة (fetch يرمي) لا يُصنَّف دائماً: يخرج كما هو ليُعاد", async () => {
  const e = await mk(() => { throw new TypeError("fetch failed"); }).put("a/b", new Uint8Array([1])).catch((x) => x);
  assert.ok(e instanceof TypeError); assert.notEqual(e.code, "edge_object_rejected");
});
test("SC5: حاوية غير محروسة (guarded=false أو اسم آخر) لا تصنّف P0001 دائماً (لا نخمّن لحاويات ليس عليها حارس)", async () => {
  assert.equal(await codeOf(mk(() => resp(500, GUARD), { guarded: false }).put("a/b", new Uint8Array([1]))), "storage_error");
  assert.equal(await codeOf(supabaseStorage({ url: "http://x.test", key: "k", bucket: "artifacts", fetchFn: async () => resp(500, GUARD) }).put("a/b", new Uint8Array([1]))), "storage_error");
  assert.equal(await codeOf(supabaseStorage({ url: "http://x.test", key: "k", bucket: "artifacts", guarded: true, fetchFn: async () => resp(500, GUARD) }).put("a/b", new Uint8Array([1]))), "edge_object_rejected");
});
test("SC6: الأخطاء لا تحمل مفتاحاً ولا جسم الاستجابة (لا تسريب)", async () => {
  const e = await mk(() => resp(500, GUARD)).put("a/b", new Uint8Array([1])).catch((x) => x);
  const dump = JSON.stringify({ ...e, message: e.message }); assert.ok(!/"k"|Bearer|apikey/i.test(dump)); assert.ok(!/DatabaseError/.test(dump));
});
test("SC7: نجاح put/delete/get لم يتأثر (200 / 404 / 400 ⇒ null)", async () => {
  const s = mk((u, o) => o?.method === "DELETE" ? resp(200, []) : o?.method === "POST" ? resp(200, { Key: "x" }) : resp(404, { error: "not_found" }));
  await s.put("a/b", new Uint8Array([1])); await s.delete(["a/b"]); assert.equal(await s.get("a/b"), null);
});

// ---- التكامل مع withEdge: دائم ⇒ edge_rejected (لا إعادة)، عابر ⇒ edge_publish_failed (تُعاد) ----
const hosting = { async deploy() { return { ok: true, version: "vaaaa1-0000000a" }; }, async rollback() { return { version: "vaaaa1-0000000a" }; } };
const publisherFrom = (store) => ({ async publish() { await store.put("p/v/vaaaa1-0000000a/index.html", new Uint8Array([1])); return { ok: true }; }, async rollback() { return { ok: true }; } });
test("SC8: withEdge: حارس ⇒ edge_rejected (ليس ضمن TRANSIENT)", async () => {
  const r = await withEdge(hosting, publisherFrom(mk(() => resp(500, GUARD)))).deploy({ site: "p" });
  assert.equal(r.ok, false); assert.equal(r.error.code, "edge_rejected"); assert.equal(r.error.cause, "edge_object_rejected"); assert.ok(!TRANSIENT.has(r.error.code));
});
test("SC9: withEdge: 500 عام / 503 ⇒ edge_publish_failed (عابر، تُعاد المهمة)", async () => {
  for (const [st, b] of [[500, { message: "boom" }], [503, { message: "down" }]]) {
    const r = await withEdge(hosting, publisherFrom(mk(() => resp(st, b)))).deploy({ site: "p" });
    assert.equal(r.error.code, "edge_publish_failed", String(st)); assert.equal(r.error.cause, "storage_error"); assert.ok(TRANSIENT.has(r.error.code));
  }
});
