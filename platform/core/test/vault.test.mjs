import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createVault, SELF_GENERATED_RE } from "../src/vault.mjs";
import { memoryState } from "../src/state.mjs";
import { importProject } from "../src/importer.mjs";
import { makeRedactor } from "../src/redact.mjs";
import { zipOf } from "./helpers/zipbuilder.mjs";

const mk = () => { const state = memoryState(), keyring = { k1: randomBytes(32), k2: randomBytes(32) }; return { state, keyring, v: createVault({ state, keyring, activeKeyId: "k1" }) }; };
const manifestOf = (o) => importProject(zipOf({ "index.html": "x", ...o })).manifest;

test("V1) تشفير: لا نصّ صريح في التخزين، وقيم لا تظهر في names/audit/JSON", async () => {
  const { v, state } = mk(); await v.set("proj-aaa", "production", "STRIPE_KEY", "sk-test-very-secret-value-123", { by: "owner" });
  const dump = JSON.stringify([...(await state.list("vault:proj-aaa:production")), ...(await state.list("vaultlog:proj-aaa"))]);
  assert.ok(!dump.includes("very-secret-value")); assert.deepEqual((await v.names("proj-aaa", "production")).map((x) => x.name), ["STRIPE_KEY"]);
  assert.ok(!JSON.stringify(await v.names("proj-aaa", "production")).includes("very-secret")); assert.ok(!JSON.stringify(v).includes("very-secret"));
  const log = await v.auditLog("proj-aaa"); assert.equal(log[0].action, "set"); assert.equal(log[0].by, "owner"); assert.ok(!JSON.stringify(log).includes("very-secret"));
});
test("V2) عزل المشاريع والبيئات: نقل نصّ مشفّر لمشروع/بيئة/اسم آخر يفشل (AAD)", async () => {
  const { v, state } = mk(); await v.set("proj-aaa", "production", "DB_PASS", "aaa-secret-value"); await v.set("proj-bbb", "production", "DB_PASS", "bbb-secret-value");
  const mf = { env: { public: [], platform: [] } };
  const a = await v.resolveForRuntime("proj-aaa", "production", ["DB_PASS"]), b = await v.resolveForRuntime("proj-bbb", "production", ["DB_PASS"]);
  assert.equal(a.env.DB_PASS, "aaa-secret-value"); assert.equal(b.env.DB_PASS, "bbb-secret-value");
  assert.deepEqual((await v.resolveForRuntime("proj-aaa", "preview", ["DB_PASS"])).missing, ["DB_PASS"]);
  const stolen = await state.get("vault:proj-aaa:production", "DB_PASS");
  await state.put("vault:proj-bbb:production", "DB_PASS", stolen); await assert.rejects(v.resolveForRuntime("proj-bbb", "production", ["DB_PASS"]), (e) => e.code === "vault_decrypt_failed");
  await state.put("vault:proj-aaa:preview", "DB_PASS", stolen); await assert.rejects(v.resolveForRuntime("proj-aaa", "preview", ["DB_PASS"]), (e) => e.code === "vault_decrypt_failed");
  await state.put("vault:proj-aaa:production", "OTHER_NAME", stolen); await assert.rejects(v.resolveForRuntime("proj-aaa", "production", ["OTHER_NAME"]), (e) => e.code === "vault_decrypt_failed");
  const t = { ...stolen, ct: Buffer.from("tampered!!").toString("base64") }; await state.put("vault:proj-aaa:production", "DB_PASS", t); await assert.rejects(v.resolveForRuntime("proj-aaa", "production", ["DB_PASS"]), (e) => e.code === "vault_decrypt_failed");
});
test("V3) البناء يأخذ المتغيرات العامة فقط؛ الأسرار الخادمية لا تدخل بناءً", async () => {
  const { v } = mk(); const m = manifestOf({ "src/a.js": "import.meta.env.VITE_PUBLIC_API; import.meta.env.VITE_SUPABASE_URL; process.env.STRIPE_SECRET_KEY" });
  await v.set("proj-aaa", "production", "VITE_PUBLIC_API", "https://api.example.com"); await v.set("proj-aaa", "production", "STRIPE_SECRET_KEY", "sk_live_notforbuild123456");
  const r = await v.resolveForBuild("proj-aaa", "production", m, { VITE_SUPABASE_URL: "https://x.supabase.co" });
  assert.deepEqual(r.env, { VITE_PUBLIC_API: "https://api.example.com", VITE_SUPABASE_URL: "https://x.supabase.co" }); assert.ok(!JSON.stringify(r).includes("sk_live"));
  assert.deepEqual((await v.resolveForBuild("proj-aaa", "preview", m)).missing, ["VITE_PUBLIC_API"]);
});
test("V4) المتطلبات: توليد ما تولّده المنصة، وإدراج الخارجي على العميل دون اختراعه", async () => {
  const { v } = mk(); const m = manifestOf({ ".env.example": "SESSION_SECRET=\nSTRIPE_API_KEY=\nOPENAI_API_KEY=\nVITE_PUB=\nSUPABASE_URL=\n" });
  let r = await v.requirements("proj-aaa", "production", m); assert.equal(r.ready, false);
  assert.deepEqual(r.customerMustProvide.map((x) => x.name).sort(), ["OPENAI_API_KEY", "STRIPE_API_KEY"]); assert.deepEqual(r.publicMissing, ["VITE_PUB"]); assert.ok(r.generated[0].includes("قابل للتوليد")); assert.ok(r.platform.includes("SUPABASE_URL"));
  assert.equal((await v.names("proj-aaa", "production")).length, 0, "لا توليد دون طلب");
  r = await v.requirements("proj-aaa", "production", m, { generate: true }); assert.deepEqual(r.generated, ["SESSION_SECRET"]);
  const names = await v.names("proj-aaa", "production"); assert.equal(names.length, 1); assert.equal(names[0].generated, true);
  const s = (await v.resolveForRuntime("proj-aaa", "production", ["SESSION_SECRET"])).env.SESSION_SECRET; assert.match(s, /^[0-9a-f]{64}$/);
  await v.set("proj-aaa", "production", "STRIPE_API_KEY", "x-value-123"); await v.set("proj-aaa", "production", "OPENAI_API_KEY", "y-value-123"); await v.set("proj-aaa", "production", "VITE_PUB", "p");
  assert.equal((await v.requirements("proj-aaa", "production", m)).ready, true); assert.ok(SELF_GENERATED_RE.test("JWT_SECRET") && !SELF_GENERATED_RE.test("STRIPE_API_KEY"));
});
test("V5) تحقّق المدخلات: اسم، قيمة، بيئة، متغيّر توفّره المنصة", async () => {
  const { v } = mk();
  await assert.rejects(v.set("proj-aaa", "production", "lower", "x"), (e) => e.code === "bad_secret_name"); await assert.rejects(v.set("proj-aaa", "production", "A", ""), (e) => e.code === "bad_secret_value");
  await assert.rejects(v.set("proj-aaa", "production", "A", "x".repeat(9000)), (e) => e.code === "bad_secret_value"); await assert.rejects(v.set("proj-aaa", "staging", "A", "x"), (e) => e.code === "bad_env");
  await assert.rejects(v.set("proj-aaa", "production", "SUPABASE_SERVICE_ROLE_KEY", "x"), (e) => e.code === "platform_provided"); await assert.rejects(v.set("../x", "production", "A", "x"), (e) => e.code === "bad_project");
});
test("V6) تدوير المفتاح الرئيسي: إعادة تشفير كاملة ثم إزالة القديم", async () => {
  const { v, state, keyring } = mk(); await v.set("proj-aaa", "production", "A_KEY", "alpha-value-111"); await v.set("proj-aaa", "preview", "B_KEY", "beta-value-222");
  const v2 = createVault({ state, keyring, activeKeyId: "k2" }); const r = await v2.rotate("k2", ["proj-aaa"]); assert.equal(r.reencrypted, 2);
  const only2 = createVault({ state, keyring: { k2: keyring.k2 }, activeKeyId: "k2" });
  assert.equal((await only2.resolveForRuntime("proj-aaa", "production", ["A_KEY"])).env.A_KEY, "alpha-value-111"); assert.equal((await only2.resolveForRuntime("proj-aaa", "preview", ["B_KEY"])).env.B_KEY, "beta-value-222");
  assert.ok((await only2.names("proj-aaa", "production")).every((n) => n.keyId === "k2"));
  const wrong = createVault({ state, keyring: { k2: randomBytes(32) }, activeKeyId: "k2" }); await assert.rejects(wrong.resolveForRuntime("proj-aaa", "production", ["A_KEY"]), (e) => e.code === "vault_decrypt_failed");
});
test("V7) إخفاء القيم من السجلات والنصوص", () => {
  const red = makeRedactor(["my-database-password-123"]);
  const out = red("connect postgres://u:my-database-password-123@h/db Authorization: Bearer abc.def.ghi password=hunter2xyz AKIAABCDEFGHIJKLMNOP eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.abcdefghijk");
  for (const leak of ["my-database-password-123", "hunter2xyz", "AKIAABCDEFGHIJKLMNOP", "eyJhbGciOiJIUzI1NiJ9"]) assert.ok(!out.includes(leak), leak);
});
