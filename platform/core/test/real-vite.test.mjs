/* بناء حقيقي لمشروع React/Vite داخل الصندوق: تثبيت من سجل npm (مرحلة تثبيت بشبكة) ثم بناء بلا شبكة. يُتخطّى بوضوح إن تعذّر الوصول لسجل npm. */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { importProject } from "../src/importer.mjs";
import { buildProject, detectSandbox } from "../src/build.mjs";
import { createHosting } from "../src/hosting.mjs";
import { memoryStorage } from "../src/storage.mjs";
import { zipOf } from "./helpers/zipbuilder.mjs";

const SB = detectSandbox(), reg = spawnSync("npm", ["view", "vite", "version"], { timeout: 40000, encoding: "utf8" });
const can = SB.available && reg.status === 0;
const t = can ? test : (n, f) => test(n + ` [تخطّي: ${SB.available ? "سجل npm غير متاح" : "الصندوق غير متاح"}]`, { skip: true }, f);
const pass = Object.fromEntries(["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy"].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
const ca = [process.env.NODE_EXTRA_CA_CERTS, "/root/.ccr/ca-bundle.crt"].find((p) => p && existsSync(p)) || null;

t("R1) React+Vite حقيقي: استيراد ← تثبيت ← بناء معزول ← نشر ← تقديم SPA", async () => {
  const z = zipOf({
    "package.json": JSON.stringify({ name: "demo-react", private: true, scripts: { build: "vite build" }, dependencies: { react: "18.3.1", "react-dom": "18.3.1" }, devDependencies: { vite: "5.4.10", "@vitejs/plugin-react": "4.3.3" } }),
    "index.html": '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>',
    "src/main.jsx": "import React from 'react';import {createRoot} from 'react-dom/client';createRoot(document.getElementById('root')).render(<h1>مرحبا {import.meta.env.VITE_TITLE}</h1>)",
    "vite.config.js": "import {defineConfig} from 'vite';import react from '@vitejs/plugin-react';export default defineConfig({plugins:[react()]})",
    ".env": "SECRET=must-not-be-imported",
  });
  const imp = importProject(z); assert.equal(imp.ok, true); assert.equal(imp.manifest.framework, "vite-react"); assert.equal(imp.files.has(".env"), false);
  const b = await buildProject({ files: imp.files, manifest: imp.manifest, env: { VITE_TITLE: "Sabyor" }, passInstallEnv: pass, caFile: ca, limits: { installTimeoutMs: 240000, buildTimeoutMs: 120000 } });
  assert.equal(b.ok, true, JSON.stringify(b.error) + JSON.stringify(b.logs).slice(0, 1500));
  assert.ok(b.outputFiles.has("index.html")); const js = [...b.outputFiles.keys()].find((k) => /^assets\/.*\.js$/.test(k)); assert.ok(js, "حزمة JS مبنية");
  assert.ok(new TextDecoder().decode(b.outputFiles.get(js)).includes("Sabyor"), "متغير VITE_ العام مدمج"); assert.ok(![...b.outputFiles.keys()].some((k) => k.includes("node_modules")));
  const h = createHosting({ storage: memoryStorage() }); const d = await h.deploy({ site: "react-demo", files: b.outputFiles, manifest: imp.manifest }); assert.equal(d.ok, true);
  assert.equal((await h.serve("react-demo", { method: "GET", path: "/" })).status, 200); assert.equal((await h.serve("react-demo", { method: "GET", path: "/some/client/route" })).status, 200);
  assert.equal((await h.serve("react-demo", { method: "GET", path: "/" + js })).headers["Cache-Control"], "public, max-age=31536000, immutable");
});
