// خادم Platform Core محلي لتمرين مسار core على workerd: يتحقق من توقيع الموزّع (routerAuth)، يشغّل عامل المهام في الخلفية، ويحقن أعطال تخزين من faults.json (تُقرأ عند كل قراءة).
import { readFileSync, existsSync } from "node:fs"; import { mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const C = new URL("../", import.meta.url).pathname, D = new URL("../../sabyor-router/rehearsal/", import.meta.url).pathname, PORT = +process.argv[2] || 8792, SECRET = process.env.CORE_GATEWAY_SECRET || "";
const { boot, U } = await import(C + "test/helpers/stack.mjs");
const faults = () => (existsSync(D + "faults.json") ? JSON.parse(readFileSync(D + "faults.json", "utf8")) : {});
const wrap = (st) => ({ ...st, async get(k) { const f = faults(); if (f.all || (f.get || []).some((p) => k.startsWith(p))) throw new Error("storage_down(محاكاة)"); const v = await st.get(k); if (v && (f.corrupt || []).some((p) => k.startsWith(p))) return { ...v, bytes: new Uint8Array([...v.bytes].map((b) => b ^ 1)) }; return v; } });
const dir = process.env.CORE_DIR || mkdtempSync(join(tmpdir(), "core-srv-"));
const s = await boot(dir, { accounts: { [U.A]: { plan: "business", status: "active" } }, storageWrap: wrap, routerAuth: { secrets: [SECRET], skewSec: 60 }, apiLimits: { uploadsPerMinute: 1000 }, port: PORT });
s.jobs.start(150); console.log("CORE READY", s.port);
