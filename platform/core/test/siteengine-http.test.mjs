/* الوصل الحقيقي: /v1/projects/:id/site/** عبر createPlatformCore → خادم HTTP حقيقي → موقع يُخدَم على نطاقه (بلا محاكاة للمسارات). */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boot, mintToken, U } from "./helpers/stack.mjs";


test("الوصل الحقيقي: إنشاء AI ← تحرير ← معاينة ← نشر ← خدمة ← عزل مالك آخر", async () => {
  const dir = mkdtempSync(join(tmpdir(), "se-http-")); const s = await boot(dir, { accounts: { [U.A]: { plan: "pro" }, [U.B]: { plan: "pro" } } });
  try {
    const A = mintToken(U.A), B = mintToken(U.B);
    assert.equal((await s.api(A, "POST", "/v1/projects", { name: "http-site", id: "http-site-a" })).status, 201);
    const c = await s.api(A, "POST", "/v1/projects/http-site-a/site", { source: "ai", brief: "مخبز حرفي في الجزائر يقدّم خبزاً طازجاً وحلويات", language: "ar", name: "مخبز الحي" });
    assert.equal(c.status, 201, c.body.toString().slice(0, 400));
    const g = await s.api(A, "GET", "/v1/projects/http-site-a/site"); assert.equal(g.status, 200); const doc = s.J(g);
    assert.ok(doc.rev >= 1);
    const pv = await s.api(A, "GET", "/v1/projects/http-site-a/site/preview"); assert.equal(pv.status, 200);
    const pub = await s.api(A, "POST", "/v1/projects/http-site-a/site/publish", { subdomain: "http-site-a" }); assert.equal(pub.status, 202, pub.body.toString().slice(0, 400));
    for (let i = 0; i < 10; i++) { if (!(await s.jobs.runOnce())) break; }
    const hit = await s.site("http-site-a.sabyor.com", "/"); assert.equal(hit.status, 200); assert.match(hit.body.toString(), /<html/i);
    for (const [m, p] of [["GET", ""], ["GET", "/preview"], ["POST", "/publish"], ["DELETE", ""], ["GET", "/history"]]) { const r = await s.api(B, m, "/v1/projects/http-site-a/site" + p, m === "POST" ? {} : null); assert.equal(r.status, 404, `${m} ${p}`); }
    assert.equal((await s.api(null, "GET", "/v1/projects/http-site-a/site")).status, 401);
    assert.equal((await s.api(A, "PATCH", "/v1/projects/http-site-a/site", { ops: [{ op: "bogus" }] })).status, 400);
    assert.equal((await s.api(A, "PATCH", "/v1/projects/http-site-a/site", { ops: [{ op: "set_meta", page: "index", title: "عنوان جديد" }], baseRev: 999 })).status, 409);
  } finally { await s.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("المُصرِّف لا يُسقط بصمت: النشر يُرفض 409 مع القائمة، ويمرّ بالإقرار الصريح، والمعاينة تُظهر التحذير", async () => {
  const dir = mkdtempSync(join(tmpdir(), "se-drop-")); const s = await boot(dir, { accounts: { [U.A]: { plan: "pro" } } });
  try {
    const A = mintToken(U.A);
    await s.api(A, "POST", "/v1/projects", { name: "drop-a", id: "drop-site-a" });
    assert.equal((await s.api(A, "POST", "/v1/projects/drop-site-a/site", { source: "manual", name: "x", language: "ar" })).status, 201);
    const doc = s.J(await s.api(A, "GET", "/v1/projects/drop-site-a/site")), pg = doc.doc.pages[0].slug;
    const patch = await s.api(A, "PATCH", "/v1/projects/drop-site-a/site", { ops: [{ op: "add_widget", page: pg, section: doc.doc.pages[0].sections[0].id, col: 0, type: "countdown", set: {} }], baseRev: doc.rev });
    assert.equal(patch.status, 200, patch.body.toString().slice(0, 300));
    const pv = s.J(await s.api(A, "GET", "/v1/projects/drop-site-a/site/preview")); assert.ok(pv.report.unsupportedTotal >= 1); assert.ok(pv.report.dropped.some((d) => d.type === "countdown"));
    const no = await s.api(A, "POST", "/v1/projects/drop-site-a/site/publish", { subdomain: "drop-site-a" }); assert.equal(no.status, 409); const nb = s.J(no); assert.match(JSON.stringify(nb), /unsupported_elements/); assert.match(JSON.stringify(nb), /countdown/);
    const yes = await s.api(A, "POST", "/v1/projects/drop-site-a/site/publish", { subdomain: "drop-site-a", acknowledgeDropped: true }); assert.equal(yes.status, 202, yes.body.toString().slice(0, 300));
  } finally { await s.close(); rmSync(dir, { recursive: true, force: true }); }
});
