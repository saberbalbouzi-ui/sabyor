/* قبول B: مشاريع Vite/React وVite/Vue وNext (تصدير ثابت) حقيقية عبر API العميل: تثبيت من سجل npm الحقيقي داخل netns لا يصله إلا وكيل مرشَّح (registry.npmjs.org فقط)،
   بناء بلا شبكة، نشر، تقديم عبر خادم HTTP. يُتخطّى بوضوح إن غاب الصندوق/الشبكة/سجل npm. لا مفتاح ولا خدمة مدفوعة. */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { boot, mintToken, U } from "./helpers/stack.mjs";
import { zipOf } from "./helpers/zipbuilder.mjs";
import { detectSandbox } from "../src/build.mjs";
import { createEgress, egressAvailable } from "../src/egress.mjs";

const SB = detectSandbox(), reg = spawnSync("npm", ["view", "vite", "version"], { timeout: 40000, encoding: "utf8" });
const eg = SB.available && egressAvailable();
const can = SB.available && eg && reg.status === 0, why = !SB.available ? "الصندوق غير متاح" : !eg ? "لا صلاحية إنشاء netns (CAP_NET_ADMIN)" : "سجل npm غير متاح";
const t = can ? test : process.env.REQUIRE_EGRESS === "1" ? (n) => test(n + " [مطلوب في CI]", () => assert.fail("بيئة التثبيت المقيَّد غير متاحة: " + why)) : (n, f, o) => test(n + ` [تخطّي: ${why}]`, { skip: true }, f);
const ca = [process.env.NODE_EXTRA_CA_CERTS, "/root/.ccr/ca-bundle.crt"].find((p) => p && existsSync(p)) || null;
const TA = mintToken(U.A), dirs = []; after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const egress = can ? createEgress() : null;
const stack = () => { const d = mkdtempSync(join(tmpdir(), "acc-b-")); dirs.push(d); return boot(d, { accounts: { [U.A]: { plan: "pro", status: "active" } }, buildOpts: { egress, caFile: ca, limits: { installTimeoutMs: 280000, buildTimeoutMs: 150000 } } }); };
async function deploy(s, id, zip, dep = {}) {
  assert.equal((await s.api(TA, "POST", "/v1/projects", { name: id, id })).status, 201);
  const up = await s.api(TA, "PUT", `/v1/projects/${id}/upload`, zip, { "Content-Type": "application/zip" }); assert.equal(up.status, 201, up.body.toString());
  const d = await s.api(TA, "POST", `/v1/projects/${id}/deployments`, { subdomain: id, ...dep }); assert.equal(d.status, 202);
  const r = await s.jobs.runOnce(); const job = s.J(await s.api(TA, "GET", `/v1/projects/${id}/jobs/${s.J(d).job.id}`)).job; return { rep: s.J(up), job, r };
}
const first = (m) => [...m][0];

t("B1) React+Vite: رفع ← تقرير (vite-react) ← تثبيت عبر الوكيل المرشَّح ← بناء بلا شبكة ← رابط يعمل (SPA، أصول بكاش دائم، متغير عام مدمج، لا أسرار)", { timeout: 360000 }, async () => {
  const s = await stack(); try {
    const z = zipOf({ "package.json": JSON.stringify({ name: "demo-react", private: true, scripts: { build: "vite build" }, dependencies: { react: "18.3.1", "react-dom": "18.3.1" }, devDependencies: { vite: "5.4.10", "@vitejs/plugin-react": "4.3.3" } }),
      "index.html": '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>', "src/main.jsx": "import React from 'react';import {createRoot} from 'react-dom/client';createRoot(document.getElementById('root')).render(<h1>مرحبا {import.meta.env.VITE_TITLE}</h1>)",
      "vite.config.js": "import {defineConfig} from 'vite';import react from '@vitejs/plugin-react';export default defineConfig({plugins:[react()]})", ".env": "SERVER_ONLY_SECRET=must-never-ship-123", ".env.production": "VITE_TITLE=Sabyor-B1" });
    // VITE_TITLE عام: يُضبط عبر الخزنة قبل النشر (لا من .env المرفوع)
    await s.api(TA, "POST", "/v1/projects", { name: "react-b1", id: "react-b1" }); assert.equal((await s.api(TA, "PUT", "/v1/projects/react-b1/secrets/production/VITE_TITLE", { value: "Sabyor-B1" })).status, 200);
    const up = await s.api(TA, "PUT", "/v1/projects/react-b1/upload", z, { "Content-Type": "application/zip" }); assert.equal(up.status, 201, up.body.toString()); assert.equal(s.J(up).report.framework, "vite-react"); assert.equal(s.J(up).report.build.needed, true);
    await s.api(TA, "POST", "/v1/projects/react-b1/deployments", { subdomain: "react-b1" }); const r = await s.jobs.runOnce(); assert.equal(r.status, "succeeded", JSON.stringify(r.job?.result || r).slice(0, 900));
    const H = "react-b1.sabyor.com", home = await s.site(H, "/"); assert.equal(home.status, 200); assert.match(home.body.toString(), /<div id="root">/); const js = home.body.toString().match(/\/assets\/[^"]+\.js/)[0];
    const jsr = await s.site(H, js); assert.equal(jsr.status, 200); assert.equal(jsr.headers["cache-control"], "public, max-age=31536000, immutable"); assert.ok(jsr.body.toString().includes("Sabyor-B1"), "متغير VITE_ العام مدمج"); assert.ok(!jsr.body.toString().includes("must-never-ship"));
    assert.equal((await s.site(H, "/some/client/route")).status, 200, "SPA fallback"); assert.equal((await s.site(H, "/.env")).status, 404); assert.equal((await s.site(H, "/node_modules/react/package.json")).status, 404);
    assert.ok(egress.stats.allowed >= 1 && egress.stats.denied.length === 0, "التثبيت مرّ بالوكيل المرشَّح فقط: " + JSON.stringify(egress.stats));
    assert.ok((await s.metering.usage("react-b1")).build_minutes > 0);
  } finally { await s.close(); }
});

t("B2) Vue+Vite: نفس الدورة عبر API", { timeout: 360000 }, async () => {
  const s = await stack(); try {
    const z = zipOf({ "package.json": JSON.stringify({ name: "demo-vue", private: true, scripts: { build: "vite build" }, dependencies: { vue: "3.5.12" }, devDependencies: { vite: "5.4.10", "@vitejs/plugin-vue": "5.1.4" } }),
      "index.html": '<!doctype html><html><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>', "src/main.js": "import {createApp} from 'vue';import App from './App.vue';createApp(App).mount('#app')",
      "src/App.vue": "<template><h1>Vue-OK-B2</h1></template>", "vite.config.js": "import {defineConfig} from 'vite';import vue from '@vitejs/plugin-vue';export default defineConfig({plugins:[vue()]})" });
    const { rep, job } = await deploy(s, "vue-b2", z); assert.equal(rep.report.framework, "vite-vue"); assert.equal(job.status, "succeeded", JSON.stringify(job.result).slice(0, 900));
    const home = await s.site("vue-b2.sabyor.com", "/"), js = home.body.toString().match(/\/assets\/[^"]+\.js/)[0]; assert.ok((await s.site("vue-b2.sabyor.com", js)).body.toString().includes("Vue-OK-B2")); assert.equal((await s.site("vue-b2.sabyor.com", "/about")).status, 200);
  } finally { await s.close(); }
});

t("B3) Next.js تصدير ثابت (output: export): اكتشاف next-static ← تثبيت ← next build بلا شبكة ← صفحات out/ مقدَّمة", { timeout: 420000 }, async () => {
  const s = await stack(); try {
    const z = zipOf({ "package.json": JSON.stringify({ name: "demo-next", private: true, scripts: { build: "next build" }, dependencies: { next: "14.2.15", react: "18.3.1", "react-dom": "18.3.1" } }),
      "next.config.js": "module.exports = { output: 'export', images: { unoptimized: true } };", "app/layout.js": "export default function L({children}){return <html lang='en'><body>{children}</body></html>}", "app/page.js": "export default function P(){return <h1>Next-OK-B3</h1>}", "app/about/page.js": "export default function A(){return <p>About-B3</p>}" });
    const up = await s.api(TA, "POST", "/v1/projects", { name: "next-b3", id: "next-b3" }); assert.equal(up.status, 201);
    const u = await s.api(TA, "PUT", "/v1/projects/next-b3/upload", z, { "Content-Type": "application/zip" }); assert.equal(u.status, 201, u.body.toString()); assert.equal(s.J(u).report.framework, "next-static");
    await s.api(TA, "POST", "/v1/projects/next-b3/deployments", { subdomain: "next-b3" }); const r = await s.jobs.runOnce(); assert.equal(r.status, "succeeded", JSON.stringify(r.job?.result || r).slice(0, 1200));
    assert.match((await s.site("next-b3.sabyor.com", "/")).body.toString(), /Next-OK-B3/); assert.match((await s.site("next-b3.sabyor.com", "/about")).body.toString() + (await s.site("next-b3.sabyor.com", "/about.html")).body.toString(), /About-B3/);
  } finally { await s.close(); }
});

t("B4) تقييد شبكة التثبيت: لا مسار للإنترنت/المضيف/metadata من الصندوق؛ الوكيل يرفض غير registry.npmjs.org وغير 443 وIP صريح", { timeout: 120000 }, async () => {
  const { runSandboxed } = await import("../src/build.mjs"); const e = createEgress(), a = await e.acquire(), cwd = mkdtempSync(join(tmpdir(), "acc-b4-")); dirs.push(cwd);
  const run = (cmd) => runSandboxed({ cwd, argv: ["bash", "-c", cmd], env: {}, network: true, egress: a, timeoutMs: 40000 });
  try {
    for (const target of ["1.1.1.1/443", "169.254.169.254/80", "10.0.0.1/22"]) { const r = await run(`exec 3<>/dev/tcp/${target} && echo REACHED || echo BLOCKED`); assert.match(r.output, /BLOCKED/, target); assert.doesNotMatch(r.output, /REACHED/, target); }
    const lo = await run("exec 3<>/dev/tcp/127.0.0.1/" + new URL(a.proxyUrl).port + " && echo REACHED || echo BLOCKED"); assert.match(lo.output, /BLOCKED/, "loopback الصندوق ≠ loopback المضيف");
    const probe = (host) => run(`printf 'CONNECT ${host} HTTP/1.1\\r\\nHost: ${host}\\r\\n\\r\\n' | timeout 5 bash -c 'exec 3<>/dev/tcp/${new URL(a.proxyUrl).hostname}/${new URL(a.proxyUrl).port}; cat >&3; head -1 <&3'`);
    for (const h of ["example.com:443", "registry.npmjs.org:80", "169.254.169.254:443", "1.2.3.4:443", "registry.npmjs.org.evil.com:443"]) assert.match((await probe(h)).output, /403/, h);
    assert.ok(e.stats.denied.length >= 5, JSON.stringify(e.stats.denied)); assert.ok(e.stats.denied.some((d) => d.why === "host_not_allowed") && e.stats.denied.some((d) => d.why === "port_not_allowed") && e.stats.denied.some((d) => d.why === "ip_literal"));
  } finally { await a.release(); }
  assert.equal(spawnSync("ip", ["netns", "list"], { encoding: "utf8" }).stdout.includes(a.netns), false, "تفكيك netns بعد الانتهاء");
});
