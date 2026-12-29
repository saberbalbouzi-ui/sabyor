#!/usr/bin/env node
/* مساعد اختبار test-web.js: يشغّل Platform Core الحقيقي محلياً (طابور البناء، التخزين على قرص مؤقت، المحرّك، النطاقات) مع مصادقة **محاكاة** تقبل رموز mock-auth-server.js وحدها
   (mock.<uuid>.<hex> ⇒ sub=<uuid>). لا اتصال بأي خدمة حية. التشغيل: node web-core.mjs <منفذ> <أصل-CORS> <مجلد-بيانات> */
import { readFileSync } from "node:fs";
import { startCore } from "../../platform/core/bin/serve.mjs";
const [port, cors, dir] = [process.argv[2] || "8787", process.argv[3] || "http://127.0.0.1:8792", process.argv[4] || "/tmp/sabyor-web-core"];
const auth = { verify(tok) { const m = /^mock\.([0-9a-f-]{36})\.[0-9a-f]+$/.exec(String(tok || "")); return m ? { sub: m[1], email: null, role: "authenticated" } : null; } };
/* الباقة: free افتراضياً؛ من يُكتب معرّفه في <مجلد-البيانات>/pro.json (مصفوفة) يُعامَل باقة pro — يتيح للاختبار إثبات حدّ الباقة الحقيقي ثم تجاوزه */
const accounts = { async get(sub) { let pro = []; try { pro = JSON.parse(readFileSync(dir + "/pro.json", "utf8")); } catch {} return { plan: pro.includes(sub) ? "pro" : "free", status: "active" }; } };
const core = await startCore({ ...process.env, PORT: port, HOST: "127.0.0.1", CORE_DATA_DIR: dir, CORE_CORS_ORIGINS: cors, CORE_API_HOSTS: "127.0.0.1,localhost", CORE_WORKER_MS: "150" }, { auth, accounts });
console.log("READY " + port);
process.on("SIGTERM", () => { try { core.close && core.close(); } catch {} process.exit(0); });
