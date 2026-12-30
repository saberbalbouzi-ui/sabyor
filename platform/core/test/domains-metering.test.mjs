import test from "node:test";
import assert from "node:assert/strict";
import { createDomains, normalizeHost } from "../src/domains.mjs";
import { createMetering, periodOf, RESOURCE_LIMITS } from "../src/metering.mjs";
import { memoryState } from "../src/state.mjs";

const dns = { txt: new Map(), cname: new Map() };
const resolver = { async resolveTxt(n) { if (!dns.txt.has(n)) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }); return [dns.txt.get(n)]; }, async resolveCname(n) { if (!dns.cname.has(n)) throw Object.assign(new Error("ENODATA"), { code: "ENODATA" }); return [dns.cname.get(n)]; } };
const ssl = { mode: "ok", states: new Map(), async issue(h) { if (this.mode === "fail") throw new Error("CA rejected"); this.states.set(h, "pending"); return { ref: "ref-" + h }; }, async status(h) { return { state: this.states.get(h), reason: "validation_timeout" }; }, revoked: [], async revoke(h) { this.revoked.push(h); } };
const mk = (now) => createDomains({ state: memoryState(), resolver, sslProvider: ssl, secret: "test-domain-secret-1234567890", now });

test("D1) نطاق فرعي تلقائي: صيغة، محجوز، مكرّر، غير لاتيني", async () => {
  const d = mk(); assert.deepEqual(await d.allocateSubdomain("proj-a", "My-Shop"), { host: "my-shop.sabyor.com", status: "active" });
  for (const bad of ["www", "admin", "user123", "عربي", "a", "bad_name", "-x-", "my--shop"]) await assert.rejects(d.allocateSubdomain("proj-b", bad), (e) => e.code === "bad_subdomain", bad);
  await assert.rejects(d.allocateSubdomain("proj-b", "my-shop"), (e) => e.reason === "address_taken");
  assert.deepEqual(await d.exportRoutes(), [{ host: "my-shop.sabyor.com", project: "proj-a" }]); assert.deepEqual(await d.resolveHost("MY-SHOP.sabyor.com:443"), { project: "proj-a", type: "subdomain" });
});
test("D2) نطاق مخصّص: سجلات مطلوبة، رفض IP/محجوز/تالف، IDN", async () => {
  const d = mk(); const r = await d.addCustom("proj-a", "Shop.Example.COM."); assert.equal(r.host, "shop.example.com"); assert.equal(r.status, "pending_dns");
  assert.equal(r.dns.txt.name, "_sabyor-verify.shop.example.com"); assert.match(r.dns.txt.value, /^sabyor-verify=[0-9a-f]{32}$/); assert.equal(r.dns.cname.target, "cname.sabyor.com");
  for (const bad of ["1.2.3.4", "localhost", "a.b", "-x.com", "x..com", "foo.sabyor.com", "evil.workers.dev", "x.github.io", "a".repeat(70) + ".com", "[::1]", "javascript:alert(1)", ""]) await assert.rejects(d.addCustom("proj-a", bad), (e) => ["bad_domain", "domain_reserved"].includes(e.code), bad);
  assert.equal(normalizeHost("bücher.example"), "xn--bcher-kva.example");
  const t1 = (await d.addCustom("proj-a", "a.example.com")).dns.txt.value, t2 = (await d.addCustom("proj-b", "b.example.com")).dns.txt.value; assert.notEqual(t1, t2);
});
test("D3) التحقق: يبقى pending_dns مع قائمة ما ينقص، ثم SSL ثم active؛ وحالة الفشل", async () => {
  dns.txt.clear(); dns.cname.clear(); ssl.mode = "ok"; const d = mk(); const { dns: rec } = await d.addCustom("proj-a", "shop.example.com");
  let v = await d.verify("proj-a", "shop.example.com"); assert.equal(v.status, "pending_dns"); assert.deepEqual(v.missing.map((m) => m.type).sort(), ["CNAME", "TXT"]);
  dns.txt.set(rec.txt.name, rec.txt.value); v = await d.verify("proj-a", "shop.example.com"); assert.deepEqual(v.missing.map((m) => m.type), ["CNAME"]);
  dns.txt.set(rec.txt.name, "sabyor-verify=wrong"); dns.cname.set("shop.example.com", "cname.sabyor.com."); assert.equal((await d.verify("proj-a", "shop.example.com")).status, "pending_dns");
  dns.txt.set(rec.txt.name, rec.txt.value); v = await d.verify("proj-a", "shop.example.com"); assert.equal(v.status, "ssl_pending");
  assert.deepEqual(await d.exportRoutes(), [], "غير نشط لا يُصدَّر"); assert.equal((await d.refreshSsl("proj-a", "shop.example.com")).status, "ssl_pending");
  ssl.states.set("shop.example.com", "active"); assert.equal((await d.refreshSsl("proj-a", "shop.example.com")).status, "active");
  assert.deepEqual(await d.exportRoutes(), [{ host: "shop.example.com", project: "proj-a" }]); assert.deepEqual(await d.resolveHost("shop.example.com"), { project: "proj-a", type: "custom" });
  // فشل إصدار الشهادة
  ssl.mode = "fail"; const r2 = await d.addCustom("proj-a", "bad.example.com"); dns.txt.set(r2.dns.txt.name, r2.dns.txt.value); dns.cname.set("bad.example.com", "cname.sabyor.com");
  const f = await d.verify("proj-a", "bad.example.com"); assert.equal(f.status, "failed"); assert.equal(f.reason, "ssl_issue_failed"); assert.ok((await d.list("proj-a")).some((x) => x.host === "bad.example.com" && x.status === "failed"));
  ssl.mode = "ok"; const r3 = await d.addCustom("proj-a", "slow.example.com"); dns.txt.set(r3.dns.txt.name, r3.dns.txt.value); dns.cname.set("slow.example.com", "cname.sabyor.com"); await d.verify("proj-a", "slow.example.com");
  ssl.states.set("slow.example.com", "failed"); const sf = await d.refreshSsl("proj-a", "slow.example.com"); assert.equal(sf.status, "failed"); assert.equal(sf.reason, "validation_timeout");
});
test("D4) تعارض واستيلاء: المحقَّق يحجب، وغير المحقَّق لا يحجب المالك الفعلي", async () => {
  dns.txt.clear(); dns.cname.clear(); ssl.mode = "ok"; const d = mk();
  await d.addCustom("attacker", "victim.example.com");                                      // مطالبة بلا إثبات
  const real = await d.addCustom("owner", "victim.example.com"); dns.txt.set(real.dns.txt.name, real.dns.txt.value); dns.cname.set("victim.example.com", "cname.sabyor.com");
  assert.equal((await d.verify("attacker", "victim.example.com").catch((e) => e.code)), "domain_unknown", "المهاجم فقد المطالبة");
  assert.equal((await d.verify("owner", "victim.example.com")).status, "ssl_pending");
  await assert.rejects(d.addCustom("attacker", "victim.example.com"), (e) => e.code === "domain_conflict");               // الآن محجوز بتحقق
  await assert.rejects(d.verify("attacker", "victim.example.com"), (e) => e.code === "domain_unknown");
  assert.deepEqual(await d.remove("attacker", "victim.example.com"), { removed: false }); assert.deepEqual(await d.remove("owner", "victim.example.com"), { removed: true }); assert.deepEqual(ssl.revoked.slice(-1), ["victim.example.com"]);
});
test("D5) سلامة الإعداد: سرّ ضعيف مرفوض", () => assert.throws(() => createDomains({ state: memoryState(), resolver, sslProvider: ssl, secret: "short" }), (e) => e.code === "bad_config"));

/* ───── القياس ───── */
const T0 = Date.UTC(2026, 11, 28);
test("M1) عدّادات تُجمع ومقاييس لحظية تأخذ الأخيرة، شهرياً ولكل مشروع", async () => {
  const m = createMetering({ state: memoryState(), now: () => T0 });
  await m.record("proj-a", "build_minutes", 3); await m.record("proj-a", "build_minutes", 4.5); await m.record("proj-a", "storage_bytes", 100); await m.record("proj-a", "storage_bytes", 250);
  await m.record("proj-a", "function_invocations", 10); await m.record("proj-b", "build_minutes", 99); await m.record("proj-a", "build_minutes", 50, { at: Date.UTC(2026, 10, 15) });
  const u = await m.usage("proj-a"); assert.equal(u.build_minutes, 7.5); assert.equal(u.storage_bytes, 250); assert.equal(u.function_invocations, 10); assert.equal((await m.usage("proj-b")).build_minutes, 99);
  assert.equal((await m.usage("proj-a", "2026-11")).build_minutes, 50); assert.equal(periodOf(T0), "2026-12");
  await assert.rejects(m.record("proj-a", "nope", 1), (e) => e.code === "bad_metric"); await assert.rejects(m.record("proj-a", "build_minutes", -1), (e) => e.code === "bad_value"); await assert.rejects(m.record("../x", "build_minutes", 1), (e) => e.code === "bad_project");
});
test("M2) حدود الباقات: ok/warn/blocked، غير محدود للمؤسسات، تجاوزات مخصّصة", async () => {
  const m = createMetering({ state: memoryState(), now: () => T0 }); await m.record("proj-a", "deployments", 150);
  let c = await m.check("proj-a", "free", "deployments", 1); assert.equal(c.level, "ok"); assert.equal(c.remaining, 49);
  await m.record("proj-a", "deployments", 20); c = await m.check("proj-a", "free", "deployments", 1); assert.equal(c.level, "warn"); assert.equal(c.allowed, true);
  await m.record("proj-a", "deployments", 30); c = await m.check("proj-a", "free", "deployments", 1); assert.equal(c.level, "blocked"); assert.equal(c.allowed, false);
  assert.equal((await m.check("proj-a", "enterprise", "deployments", 1e9)).allowed, true); assert.equal((await m.check("proj-a", "free", "deployments", 1, { deployments: 500 })).allowed, true);
  assert.throws(() => m.limitsFor("gold"), (e) => e.code === "bad_plan"); assert.equal((await m.check("proj-a", "free", "function_errors", 5)).limit, null);
});
test("M3) لوحة الحالة وتصدير أحداث محايدة بلا أي فوترة", async () => {
  const m = createMetering({ state: memoryState(), now: () => T0 }); await m.record("proj-a", "storage_bytes", 250 * 1024 * 1024); await m.record("proj-a", "build_minutes", 25);
  const s = await m.status("proj-a", "free"); assert.equal(s.metrics.storage_bytes.pct, 50); assert.equal(s.metrics.build_minutes.pct, 25); assert.equal(s.metrics.function_errors.limit, null);
  const ev = await m.exportBillingEvents("proj-a"); assert.deepEqual(ev.map((e) => e.metric).sort(), ["build_minutes", "storage_bytes"]); assert.ok(ev.every((e) => e.project === "proj-a" && e.period === "2026-12" && !("price" in e) && !("amount" in e)));
  assert.ok(RESOURCE_LIMITS.free.deployments < RESOURCE_LIMITS.starter.deployments);
});

test("D6) بلا مزوّد شهادات: الملكية تُثبَت وتبقى verified؛ لا تُصدَّر مساراً ولا تُحلّ؛ والمطالبة الخاطئة لا تُثبت", async () => {
  const d = createDomains({ state: memoryState(), resolver, sslProvider: null, secret: "test-domain-secret-1234567890" });
  const a = await d.addCustom("proj-a", "shop.nossl.example"); dns.txt.set("_sabyor-verify.shop.nossl.example", [a.dns.txt.value]); dns.cname.set("shop.nossl.example", "cname.sabyor.com");
  // مطالب آخر لنفس المضيف يملك سجلّه هو لا سجلّ الأول: لا يُثبت ملكية بسجل غيره
  const b = await d.addCustom("proj-b", "shop.nossl.example"); assert.notEqual(a.dns.txt.value, b.dns.txt.value);
  assert.equal((await d.verify("proj-b", "shop.nossl.example")).status, "pending_dns");
  dns.txt.set("_sabyor-verify.shop.nossl.example", [b.dns.txt.value]); assert.equal((await d.verify("proj-b", "shop.nossl.example")).status, "verified");
  assert.equal((await d.verify("proj-b", "shop.nossl.example")).status, "verified"); assert.deepEqual(await d.exportRoutes(), []); assert.equal(await d.resolveHost("shop.nossl.example"), null);
  assert.deepEqual(await d.remove("proj-b", "shop.nossl.example").then(() => d.list("proj-b")), []);   // الحذف لا يتعثر بغياب المزوّد
});

test("D7) requireCname=false: TXT وحده يُثبت الملكية (CNAME مُسطَّح عند مزوّد DNS لا يمنع)، ويُبلَّغ عن رؤيته", async () => {
  const d = createDomains({ state: memoryState(), resolver, sslProvider: null, requireCname: false, secret: "test-domain-secret-1234567890" });
  const a = await d.addCustom("proj-a", "flat.example"); assert.equal((await d.verify("proj-a", "flat.example")).status, "pending_dns");
  dns.txt.set("_sabyor-verify.flat.example", [a.dns.txt.value]); const v = await d.verify("proj-a", "flat.example"); assert.deepEqual([v.status, v.cnameSeen], ["verified", false]);
});
