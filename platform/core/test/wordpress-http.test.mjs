/* الوصل الحقيقي: /v1/projects/:id/wordpress/** عبر createPlatformCore + خادم HTTP حقيقي ← معاينة ← اعتماد ← نشر ← خدمة ← عزل. */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boot, mintToken, U } from "./helpers/stack.mjs";
import { arabicSiteWxr } from "./wordpress-fixtures.mjs";

test("WordPress عبر API الحقيقي: رفع WXR ← معاينة ← اعتماد ← نشر ← خدمة ← عزل مالك آخر ← رابط داخلي مرفوض", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wp-http-")); const s = await boot(dir, { accounts: { [U.A]: { plan: "pro" }, [U.B]: { plan: "pro" } } });
  try {
    const A = mintToken(U.A), B = mintToken(U.B);
    assert.equal((await s.api(A, "POST", "/v1/projects", { name: "wp-http", id: "wp-http-a" })).status, 201);
    const up = await s.api(A, "PUT", "/v1/projects/wp-http-a/wordpress/upload?kind=wxr&canonicalBase=https://old.example.com", Buffer.from(arabicSiteWxr()), { headers: { "Content-Type": "application/xml" } });
    assert.ok([201, 422].includes(up.status), up.body.toString().slice(0, 300)); assert.equal(up.status, 201, up.body.toString().slice(0, 500));
    const iid = s.J(up).import.id; assert.ok(iid);
    const pv = await s.api(A, "GET", `/v1/projects/wp-http-a/wordpress/imports/${iid}/preview`); assert.equal(pv.status, 200); assert.ok(s.J(pv).files.length > 3);
    assert.equal((await s.api(B, "GET", `/v1/projects/wp-http-a/wordpress/imports/${iid}`)).status, 404);
    assert.equal((await s.api(null, "GET", `/v1/projects/wp-http-a/wordpress/imports/${iid}`)).status, 401);
    const ssrf = await s.api(A, "POST", "/v1/projects/wp-http-a/wordpress/imports", { url: "http://169.254.169.254/latest/meta-data/" }); assert.ok([400, 422].includes(ssrf.status), String(ssrf.status));
    const ap = await s.api(A, "POST", `/v1/projects/wp-http-a/wordpress/imports/${iid}/approve`, { acknowledgePartial: true, subdomain: "wp-http-a" }); assert.ok([200, 202].includes(ap.status), ap.body.toString().slice(0, 400));
    for (let i = 0; i < 10; i++) { if (!(await s.jobs.runOnce())) break; }
    const hit = await s.site("wp-http-a.sabyor.com", "/"); assert.equal(hit.status, 200); assert.match(hit.body.toString(), /<html/i);
  } finally { await s.close(); rmSync(dir, { recursive: true, force: true }); }
});
