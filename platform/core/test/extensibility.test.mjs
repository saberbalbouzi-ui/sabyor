/* قابلية الإضافة: بيئة Node Container وهمية تُسجَّل بالعقد فقط، دون أي تعديل في الاستيراد/البناء/الاستضافة/الدوال/القاعدة/الأسرار/النطاقات/القياس.
   هذا يثبت أن العقد كافٍ، لا أن Container Runtime موجود: لا خادم يعمل فعلياً هنا. */
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRuntimeRegistry } from "../src/runtime.mjs";
import { staticRuntime } from "../src/runtimes/static.mjs";
import { createHosting } from "../src/hosting.mjs";
import { createVault } from "../src/vault.mjs";
import { createMetering } from "../src/metering.mjs";
import { createDomains } from "../src/domains.mjs";
import { createBackendServices } from "../src/services.mjs";
import { createPipeline } from "../src/pipeline.mjs";
import { memoryState } from "../src/state.mjs";
import { memoryStorage } from "../src/storage.mjs";
import { zipOf } from "./helpers/zipbuilder.mjs";

const EXPRESS = zipOf({ "package.json": JSON.stringify({ name: "api", scripts: { start: "node server.js" }, dependencies: { express: "4.19.0" } }), "server.js": "require('express')().listen(process.env.PORT)" });
const mk = (register) => {
  const state = memoryState(), storage = memoryStorage(), hosting = createHosting({ storage }), registry = createRuntimeRegistry(); registry.register(staticRuntime({ hosting })); register?.(registry);
  const vault = createVault({ state, keyring: { k: randomBytes(32) }, activeKeyId: "k" }), metering = createMetering({ state }), domains = createDomains({ state, secret: "ext-test-secret-1234567890", resolver: {}, sslProvider: {} });
  return { state, storage, pipeline: createPipeline({ state, registry, vault, metering, domains, services: createBackendServices({ database: null }), hosting }) };
};
test("X1) بلا بيئة container: مشروع خادم Node مرفوض بوضوح (لا ادّعاء)", async () => {
  const w = mk(), r = await w.pipeline.run({ project: "api-app", zip: EXPRESS }); assert.equal(r.status, "unsupported"); assert.ok(r.error.reasons.includes("needs_container_runtime")); assert.equal((await w.storage.list("api-app/")).length, 0);
});
test("X2) تسجيل بيئة node-container بالعقد فقط يجعل المسار نفسه يمرّ، دون تغيير أي محرّك", async () => {
  const calls = []; const container = { id: "node-container", handles: ["node-container"], plan(m) { calls.push("plan"); return { ok: true, start: m.packageManager }; }, async deploy(ctx) { calls.push("deploy:" + ctx.project); return { ok: true, image: "dummy" }; }, handle() { return { status: 200 }; }, async health() { calls.push("health"); return { ok: true }; } };
  const w = mk((reg) => reg.register(container)), r = await w.pipeline.run({ project: "api-app", zip: EXPRESS });
  assert.equal(r.status, "live", JSON.stringify(r.error || r.stages.filter((s) => s.status !== "ok"))); assert.deepEqual(calls, ["plan", "deploy:api-app", "health"]); assert.deepEqual(r.stages.map((s) => s.name).filter((n) => n.startsWith("deploy")), ["deploy:node-container"]);
  assert.equal((await w.storage.list("api-app/")).length, 0, "لا ملفات ثابتة لمشروع خادم بلا مخرجات");
});
test("X3) العقد يرفض بيئة ناقصة أو مكرّرة", () => {
  const reg = createRuntimeRegistry(); assert.throws(() => reg.register({ id: "x", handles: ["x"] }), (e) => e.code === "bad_runtime"); const ok = { id: "y", handles: ["y"], plan() {}, deploy() {}, handle() {}, health() {} }; reg.register(ok); assert.throws(() => reg.register(ok), (e) => e.code === "runtime_exists");
});
