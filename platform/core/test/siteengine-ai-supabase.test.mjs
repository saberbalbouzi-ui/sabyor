import test from "node:test";
import assert from "node:assert/strict";
import { supabaseAiProvider } from "../src/siteengine/llm-supabase.mjs";
import { validateBlueprint } from "../src/siteengine/index.mjs";

const U = "https://abcdefghij.supabase.co";
const okFetch = (log) => async (url, o) => { log.push({ url, auth: o.headers.Authorization, body: JSON.parse(o.body) }); return { ok: true, status: 200, json: async () => ({ ok: true, model: "m", usage: { in: 10, out: 20 }, text: "```json\n" + JSON.stringify({ site: { name: "X", lang: "ar" }, pages: [{ title: "الرئيسية", sections: [{ kind: "hero", heading: "مرحبا", text: "نص" }] }] }) + "\n```" }) }; };

test("supabaseAiProvider: يستدعي site-ai بجلسة المستخدم، ينقّي JSON، يعدّ الاستهلاك، ويفرض السقف", async () => {
  const log = []; const p = supabaseAiProvider({ url: U, getToken: async () => "jwt-user-token-0123456789abcdef", fetch: okFetch(log), maxCalls: 2 });
  const raw = await p.generateSite({ brief: "مخبز", language: "ar" }); assert.ok(raw.pages.length); validateBlueprint(raw);
  assert.equal(log[0].url, `${U}/functions/v1/site-ai`); assert.equal(log[0].auth, "Bearer jwt-user-token-0123456789abcdef"); assert.equal(log[0].body.json, true); assert.ok(log[0].body.maxOutputTokens <= 3000);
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
