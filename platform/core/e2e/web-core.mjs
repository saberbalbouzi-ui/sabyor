#!/usr/bin/env node
/* مساعد اختبار web-workspace.cjs: يشغّل Platform Core الحقيقي محلياً (طابور البناء، التخزين على قرص مؤقت، المحرّك، النطاقات) مع مصادقة **محاكاة** تقبل رموز mock-auth-server.js وحدها
   (mock.<uuid>.<hex> ⇒ sub=<uuid>). لا اتصال بأي خدمة حية. التشغيل: node web-core.mjs <منفذ> <أصل-CORS> <مجلد-بيانات> */
import { readFileSync } from "node:fs";
import { startCore } from "../bin/serve.mjs";
import { createArchitectService, createSimulatedProvider, fixtureScript } from "../src/siteengine/architect/index.mjs";
const [port, cors, dir] = [process.argv[2] || "8787", process.argv[3] || "http://127.0.0.1:8792", process.argv[4] || "/tmp/sabyor-web-core"];
const auth = { verify(tok) { const m = /^mock\.([0-9a-f-]{36})\.[0-9a-f]+$/.exec(String(tok || "")); return m ? { sub: m[1], email: null, role: "authenticated" } : null; } };
/* الباقة: free افتراضياً؛ من يُكتب معرّفه في <مجلد-البيانات>/pro.json (مصفوفة) يُعامَل باقة pro — يتيح للاختبار إثبات حدّ الباقة الحقيقي ثم تجاوزه */
const accounts = { async get(sub) { let pro = []; try { pro = JSON.parse(readFileSync(dir + "/pro.json", "utf8")); } catch {} return { plan: pro.includes(sub) ? "pro" : "free", status: "active" }; } };
/* مزوّد Architect المحاكى الموسوم: يُفعَّل فقط بعلامة اختبار صريحة (SABYOR_E2E_SIM_ARCHITECT=1)؛ لا Gemini ولا مفتاح. SABYOR_E2E_SIM_FAIL=N يجعل أول N استدعاءات تفشل (اختبار الإعادة). */
let simFail = Number(process.env.SABYOR_E2E_SIM_FAIL || 0); const base = fixtureScript();
const siteOpts = process.env.SABYOR_E2E_SIM_ARCHITECT === "1" ? { architect: createArchitectService({ provider: createSimulatedProvider({ testMode: true, env: { SABYOR_ALLOW_SIMULATION: "1" }, script: (n, req) => (simFail > 0 && simFail-- > 0 ? { text: "not json" } : base(n, req)) }) }) } : {};
const core = await startCore({ ...process.env, PORT: port, HOST: "127.0.0.1", CORE_DATA_DIR: dir, CORE_CORS_ORIGINS: cors, CORE_API_HOSTS: "127.0.0.1,localhost", CORE_WORKER_MS: "150" }, { auth, accounts, siteOpts });
console.log("READY " + port);
process.on("SIGTERM", () => { try { core.close && core.close(); } catch {} process.exit(0); });
