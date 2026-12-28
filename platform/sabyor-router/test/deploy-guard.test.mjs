/* EG3 — حارس إعداد النشر: لا تفعيل تلقائي لمسار core، لا أسرار، لا نطاقات جديدة. (الفحوص نفسها في deploy/predeploy-check.mjs) */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { checks } from "../deploy/predeploy-check.mjs";
const here = dirname(fileURLToPath(import.meta.url)), W = readFileSync(join(here, "../wrangler.toml"), "utf8"), I = readFileSync(join(here, "../index.js"), "utf8");
const failing = (r) => r.filter((c) => !c.pass).map((c) => c.name);

test("DG1: إعداد النشر الحالي يجتاز كل الفحوص", () => assert.deepEqual(failing(checks()), []));
test("DG2: حقن أي متغير/سرّ core في wrangler.toml يُفشل الفحص (لا تفعيل بالخطأ)", () => {
  for (const v of ["CORE_GATEWAY_URL", "CORE_GATEWAY_SECRET", "CORE_ACCESS_CLIENT_ID", "CORE_ACCESS_CLIENT_SECRET", "CORE_TIMEOUT_MS"]) {
    const bad = W.replace('PLATFORM_DOMAIN = "sabyor.com"', `PLATFORM_DOMAIN = "sabyor.com"\n${v} = "x"`); assert.ok(failing(checks({ wranglerToml: bad })).length >= 1, v);
  }
});
test("DG3: مفتاح سرّي، مسار إضافي، workers_dev=true، ربط خدمة، أو استيراد في index.js — كلها تُفشل الفحص", () => {
  const mut = (f) => failing(checks({ wranglerToml: f(W) })).length >= 1;
  assert.ok(mut((w) => w.replace(/sb_publishable_[A-Za-z0-9_-]+/, "sb_secret_abcdefghijklmnopqrstuvwxyz")));
  assert.ok(mut((w) => w.replace('routes = [{ pattern = "*.sabyor.com/*", zone_name = "sabyor.com" }]', 'routes = [{ pattern = "*.sabyor.com/*", zone_name = "sabyor.com" }, { pattern = "*/*", zone_name = "sabyor.com" }]')));
  assert.ok(mut((w) => w.replace("workers_dev = false", "workers_dev = true")));
  assert.ok(mut((w) => w + '\n[[kv_namespaces]]\nbinding = "X"\nid = "1"\n'));
  assert.ok(mut((w) => w.replace("qsbhblhzhjbyufnzqhqo", "qvdaiundlkfbmjlummni")), "يرفض مشروع ALYSSUM القديم");
  assert.ok(failing(checks({ indexJs: 'import x from "../x/a.mjs";\n' + I })).length >= 1);
  assert.ok(failing(checks({ indexJs: I.replace("if (!env.CORE_GATEWAY_URL || !env.CORE_GATEWAY_SECRET) return fail()", "") })).length >= 1, "مسار core يجب أن يبقى مغلقاً افتراضياً");
});
test("DG4: لا ملف نشر/سكربت/وورك فلو في المستودع يكتب مصدر core: في الإنتاج أو يضبط أسرار الموزّع (التفعيل = قرار منفصل)", () => {
  const root = join(here, "../../.."); const sh = (f) => readFileSync(join(root, f), "utf8");
  for (const f of [".github/workflows/ci.yml", ".github/workflows/publish-site.yml", ".github/workflows/sabyor-pages.yml"]) { let t; try { t = sh(f); } catch (_) { continue; } assert.ok(!/wrangler\s+(deploy|secret|versions)/.test(t), f + " ينشر الموزّع"); assert.ok(!/CORE_GATEWAY/.test(t), f + " يلمس أسرار core"); }
});
