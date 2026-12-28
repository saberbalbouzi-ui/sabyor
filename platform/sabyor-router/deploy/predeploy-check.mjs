#!/usr/bin/env node
/* فحوص ما قبل النشر (محلية بالكامل، لا شبكة، لا أسرار): node platform/sabyor-router/deploy/predeploy-check.mjs
   يفشل (exit 1) إن كان في إعداد النشر ما قد يفعّل مسار core تلقائياً أو يكشف سرّاً أو يغيّر النطاقات.
   يُستورد أيضاً في الاختبارات (checks()). */
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, ".."), read = (f) => readFileSync(join(root, f), "utf8");
export const FORBIDDEN_VARS = ["CORE_GATEWAY_URL", "CORE_GATEWAY_SECRET", "CORE_ACCESS_CLIENT_ID", "CORE_ACCESS_CLIENT_SECRET", "CORE_TIMEOUT_MS"];   // أسرار/إعدادات تُضبط بـ wrangler secret/عند التفعيل فقط، وليس في الملف
export const EXPECTED_VARS = ["SUPABASE_URL", "SUPABASE_KEY", "PLATFORM_DOMAIN"];
export const EXPECTED_ROUTES = [{ pattern: "*.sabyor.com/*", zone_name: "sabyor.com" }];

export function checks({ wranglerToml = read("wrangler.toml"), indexJs = read("index.js") } = {}) {
  const out = [], ok = (name, pass, detail = "") => out.push({ name, pass: !!pass, detail });
  const noComment = wranglerToml.split("\n").map((l) => l.replace(/\s#.*$/, "")).join("\n");
  const vars = Object.fromEntries([...noComment.matchAll(/^\s*([A-Z_]+)\s*=\s*"([^"]*)"/gm)].map((m) => [m[1], m[2]]));
  for (const v of FORBIDDEN_VARS) ok(`wrangler.toml لا يحوي ${v} (لا تفعيل تلقائي لمسار core)`, !(v in vars) && !new RegExp("^\\s*" + v + "\\b", "m").test(noComment));
  ok("المتغيرات المتوقعة فقط", Object.keys(vars).filter((k) => !["name", "main", "compatibility_date", "pattern", "zone_name"].includes(k)).sort().join() === [...EXPECTED_VARS].sort().join(), Object.keys(vars).join());
  ok("SUPABASE_URL = مشروع SABYOR المستقل", /^https:\/\/qsbhblhzhjbyufnzqhqo\.supabase\.co$/.test(vars.SUPABASE_URL || ""), vars.SUPABASE_URL);
  ok("SUPABASE_KEY مفتاح علني (sb_publishable_ أو anon) لا سرّي", /^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(vars.SUPABASE_KEY || "") && !/^sb_secret_/.test(vars.SUPABASE_KEY || ""), (vars.SUPABASE_KEY || "").slice(0, 16) + "…");
  ok("لا مفتاح سرّي في الملف (sb_secret_/service_role/eyJ)", !/sb_secret_|service_role|eyJ[A-Za-z0-9_-]{20,}/.test(wranglerToml + indexJs));
  ok("المسار الوحيد *.sabyor.com/* في منطقة sabyor.com (لا نطاقات جديدة)", /routes\s*=\s*\[\s*\{\s*pattern\s*=\s*"\*\.sabyor\.com\/\*"\s*,\s*zone_name\s*=\s*"sabyor\.com"\s*\}\s*\]/.test(noComment) && (noComment.match(/pattern\s*=/g) || []).length === 1);
  ok("routes قبل [vars] (وإلا لا يُربط المسار)", noComment.indexOf("routes") >= 0 && noComment.indexOf("routes") < noComment.indexOf("[vars]"));
  ok("workers_dev = false (لا عنوان workers.dev)", /^\s*workers_dev\s*=\s*false/m.test(noComment));
  ok("لا ربط خدمات/كائنات/KV/D1/أسرار في wrangler.toml", !/^\s*\[\[?(kv_namespaces|d1_databases|r2_buckets|services|durable_objects|queues|vectorize|ai|analytics_engine_datasets)/m.test(noComment));
  ok("الموزّع لا يستورد من النواة ولا من أي وحدة (ملف مستقل، حارس I17)", !/^\s*import\s|require\(/m.test(indexJs));
  ok("مسار core مغلق افتراضياً: يتطلب CORE_GATEWAY_URL وCORE_GATEWAY_SECRET معاً", /if \(!env\.CORE_GATEWAY_URL \|\| !env\.CORE_GATEWAY_SECRET\) return fail\(\)/.test(indexJs));
  ok("لا مفتاح خدمة في مسار الحافة (anon فقط): الموزّع لا يقرأ SUPABASE_SERVICE*", !/SERVICE_ROLE|SUPABASE_SERVICE|service_role/i.test(indexJs));
  return out;
}
export const sha256 = (f) => createHash("sha256").update(readFileSync(join(root, f))).digest("hex");
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = checks(); for (const c of r) console.log((c.pass ? "PASS " : "FAIL ") + c.name + (c.pass ? "" : "  ← " + c.detail));
  const base = JSON.parse(readFileSync(join(root, "test/baseline/BASELINE.json"), "utf8")); console.log(`\nindex.js sha256 = ${sha256("index.js")}\nالمنشور حيّاً (${base.worker_version}) = ${base.sha256}`);
  console.log(existsSync(join(root, "deploy/EG3-DEPLOY-RUNBOOK.md")) ? "الدليل: platform/sabyor-router/deploy/EG3-DEPLOY-RUNBOOK.md" : "تحذير: لا دليل نشر");
  const bad = r.filter((c) => !c.pass); console.log(bad.length ? `\nفشل ${bad.length} فحص` : `\nكل الفحوص (${r.length}) نجحت`); process.exit(bad.length ? 1 : 0);
}
