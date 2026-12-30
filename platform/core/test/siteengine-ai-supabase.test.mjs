import test from "node:test";
import assert from "node:assert/strict";
import { supabaseAiProvider } from "../src/siteengine/llm-supabase.mjs";
import { validateBlueprint } from "../src/siteengine/index.mjs";

const U = "https://abcdefghij.supabase.co";
const okFetch = (log) => async (url, o) => { log.push({ url, auth: o.headers.Authorization, body: JSON.parse(o.body) }); return { ok: true, status: 200, json: async () => ({ ok: true, model: "m", usage: { in: 10, out: 20 }, text: "```json\n" + JSON.stringify({ site: { name: "X", lang: "ar" }, pages: [{ title: "الرئيسية", sections: [{ kind: "hero", heading: "مرحبا", text: "نص" }] }] }) + "\n```" }) }; };

test("supabaseAiProvider: يستدعي site-ai بجلسة المستخدم، ينقّي JSON، يعدّ الاستهلاك، ويفرض السقف", async () => {
  const log = []; const p = supabaseAiProvider({ url: U, getToken: async () => "jwt-user-token-0123456789abcdef", fetch: okFetch(log), maxCalls: 2 });
  const raw = await p.generateSite({ brief: "مخبز", language: "ar" }); assert.ok(raw.pages.length); validateBlueprint(raw);
  assert.equal(log[0].url, `${U}/functions/v1/site-ai`); assert.equal(log[0].auth, "Bearer jwt-user-token-0123456789abcdef"); assert.equal(log[0].body.json, true); assert.ok(log[0].body.maxOutputTokens <= 6000);
  await p.generateSection({ instruction: "x", current: {} });
  await assert.rejects(p.generateSite({ brief: "y" }), (e) => e.code === "ai_budget_exceeded");
  assert.deepEqual([p.stats.calls, p.stats.tokensIn, p.stats.tokensOut], [2, 20, 40]);
});
test("supabaseAiProvider: أخطاء الخدمة والمخرجات الفاسدة ورابط غير Supabase", async () => {
  assert.throws(() => supabaseAiProvider({ url: "https://evil.example.com", getToken: async () => "t" }), (e) => e.code === "ai_not_configured");
  const bad = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });
  const mk = (f) => supabaseAiProvider({ url: U, getToken: async () => "tok", fetch: f });
  await assert.rejects(mk(bad(429, { ok: false, error: { message: "حد" } })).generateSite({ brief: "a" }), (e) => e.code === "rate_limited");
  await assert.rejects(mk(bad(502, { ok: false, error: { message: "x" } })).generateSite({ brief: "a" }), (e) => e.code === "ai_failed");
  await assert.rejects(mk(bad(200, { ok: true, text: "ليس json", usage: {} })).generateSite({ brief: "a" }), (e) => e.code === "ai_bad_output");
  await assert.rejects(supabaseAiProvider({ url: U, getToken: async () => "", fetch: okFetch([]) }).generateSite({ brief: "a" }), (e) => e.code === "ai_not_configured");
});

test("ربط الدالة: رمز كل طلب يصل site-ai بلا اختلاط بين طلبين متزامنين، والفشل لا ينشئ موقعاً (لا رجوع صامت للمولّد المحلي)", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks"); const { createSiteEngine } = await import("../src/siteengine/engine.mjs");
  const seen = []; const bp = { site: { name: "عيادة", tagline: "t", lang: "ar" }, theme: {}, pages: [{ title: "الرئيسية", desc: "d", sections: [{ kind: "hero", heading: "h", text: "x" }] }] };
  const aiCtx = new AsyncLocalStorage();
  const fetchStub = async (u, init) => { const tok = init.headers.Authorization; seen.push(tok); await new Promise((r) => setTimeout(r, tok.endsWith("A") ? 20 : 1)); if (tok.endsWith("FAIL")) return new Response(JSON.stringify({ ok: false, error: { code: "upstream_502", message: "x" } }), { status: 502 }); return new Response(JSON.stringify({ ok: true, text: JSON.stringify(bp), model: "m", usage: { in: 1, out: 1 } }), { status: 200 }); };
  const mk = () => supabaseAiProvider({ url: U, getToken: async () => aiCtx.getStore(), fetch: fetchStub, maxCalls: 2 });
  const llm = { id: "gemini-site-ai", generateSite: (o) => mk().generateSite(o), generateSection: (o) => mk().generateSection(o) };
  const rows = new Map(); const state = { get: async (c, k) => rows.get(c + k) || null, put: async (c, k, v) => { rows.set(c + k, v); }, set: async (c, k, v) => { rows.set(c + k, v); }, list: async () => [], del: async (c, k) => { rows.delete(c + k); }, delete: async (c, k) => { rows.delete(c + k); } };
  const eng = createSiteEngine({ state, storage: { get: async () => null, put: async () => {}, list: async () => [] }, jobs: null, llm, mediaReady: false });
  const run = (tok, proj) => aiCtx.run("jwt-" + "0123456789abcdef0123".padEnd(20, "x") + tok, () => eng.create("o-" + tok, proj, { source: "ai", brief: "موقع لعيادة أسنان في الجزائر", language: "ar" }));
  const [a, b] = await Promise.all([run("A", "site-a"), run("B", "site-b")]);
  assert.equal(a.provider, "gemini-site-ai"); assert.equal(b.provider, "gemini-site-ai");
  assert.deepEqual(seen.map((t) => t.slice(-1)).sort(), ["A", "B"], "كل طلب استعمل رمزه فقط");
  await assert.rejects(run("FAIL", "site-f"), (e) => e.code === "ai_failed" || e.code === "rate_limited");
  assert.ok(rows.has("sitedocssite-a") && rows.has("sitedocssite-b"), "المنشآن محفوظان"); assert.equal(rows.has("sitedocssite-f"), false, "لا موقع بعد فشل الذكاء");
});
