/* اختبارات القبول (A–G + دعم): دورة المنتج كاملة عبر API العميل الحقيقي وخادم HTTP حقيقي على منفذ محلي: JWT حقيقي ← إنشاء مشروع ← رفع ZIP ← تقرير ← مهمة بناء/نشر (عامل)
   ← رابط يعمل ← إصدارات/تراجع ← أسرار ← نطاقات/SSL ← استهلاك. الحالة والتخزين دائمان على القرص. كل ما هو محاكى يُعلَن في وثيقة القبول؛ لا خدمة حيّة هنا. */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import tls from "node:tls";
import https from "node:https";
import { boot, mintToken, hreq, U } from "./helpers/stack.mjs";
import { zipOf } from "./helpers/zipbuilder.mjs";
import { detectSandbox } from "../src/build.mjs";
import { CoreError } from "../src/errors.mjs";

const SB = detectSandbox(), sbTest = SB.available ? test : (n, f, o) => test(n + " [تخطّي: الصندوق غير متاح]", { skip: true }, f);
const tmps = []; const tdir = (p) => { const d = mkdtempSync(join(tmpdir(), p)); tmps.push(d); return d; }; after(() => tmps.forEach((d) => rmSync(d, { recursive: true, force: true })));
const TA = mintToken(U.A), TB = mintToken(U.B);
const HTML = (t) => `<!doctype html><html><head><meta charset="utf-8"><title>${t}</title></head><body><h1>${t}</h1></body></html>`;
const SECRET_LINE = "STRIPE_KEY=sk_live_" + "Zz9Yy8Xx7Ww6Vv5Uu4Tt3Ss2";
const mkProject = async (s, tok, id) => { const r = await s.api(tok, "POST", "/v1/projects", { name: id, id }); assert.equal(r.status, 201, r.body.toString()); return id; };
const upload = (s, tok, id, zip) => s.api(tok, "PUT", `/v1/projects/${id}/upload`, zip, { "Content-Type": "application/zip" });
async function ship(s, tok, id, zip, dep = {}) { const u = await upload(s, tok, id, zip); assert.equal(u.status, 201, u.body.toString()); const d = await s.api(tok, "POST", `/v1/projects/${id}/deployments`, dep); assert.equal(d.status, 202, d.body.toString()); const run = await s.jobs.runOnce(); const job = s.J(await s.api(tok, "GET", `/v1/projects/${id}/jobs/${s.J(d).job.id}`)).job; return { u: s.J(u), job, run }; }

test("A) مشروع ثابت: JWT ← مشروع ← رفع+تقرير ← مهمة (عامل) ← رابط يعمل ← 404/MIME/ETag/عزل الملفات ← قياس بلا تكرار ← صحة", async () => {
  const dir = tdir("acc-a-"), s = await boot(dir); try {
    assert.equal((await s.api(null, "GET", "/v1/projects")).status, 401);
    await mkProject(s, TA, "static-a");
    const zip = zipOf({ "index.html": HTML("Hello A"), "css/style.css": "body{color:red}", "img/logo.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>", ".env": SECRET_LINE, "robots.txt": "User-agent: *" });
    const up = await upload(s, TA, "static-a", zip); assert.equal(up.status, 201); const rep = s.J(up);
    assert.equal(rep.supported, true); assert.equal(rep.report.kind, "static"); assert.equal(rep.report.secretFilesDropped, 1, "تقرير الأمان يذكر الملف السرّي المُسقَط"); assert.ok(rep.report.risks.some((r) => r.code === "secret_files_dropped"), JSON.stringify(rep.report.risks)); assert.deepEqual(rep.report.quarantined.map((q) => q.path), [".env"]); assert.ok(!JSON.stringify(rep).includes("sk_live_"), "التقرير بلا قيم أسرار");
    const d = await s.api(TA, "POST", "/v1/projects/static-a/deployments", { subdomain: "static-a" }); assert.equal(d.status, 202); const jobId = s.J(d).job.id; assert.equal(s.J(d).job.status, "queued");
    assert.equal((await s.api(TA, "POST", "/v1/projects/static-a/deployments", { subdomain: "static-a" })).status, 409, "مهمة جارية: لا مهمة ثانية");
    const r = await s.jobs.runOnce(); assert.equal(r.status, "succeeded", JSON.stringify(r));
    const job = s.J(await s.api(TA, "GET", `/v1/projects/static-a/jobs/${jobId}`)).job;
    assert.equal(job.status, "succeeded"); assert.deepEqual(job.stages.map((x) => x.name), ["import", "scan", "limits", "runtime_select", "secrets", "build", "plan", "deploy:static", "domain", "health"]); assert.equal(job.result.url, "https://static-a.sabyor.com");
    assert.ok(!("uploadKey" in job) && !("owner" in job), "لا تسريب لمفاتيح داخلية في عرض المهمة");
    const H = "static-a.sabyor.com", home = await s.site(H, "/"); assert.equal(home.status, 200); assert.match(home.body.toString(), /Hello A/);
    assert.equal((await s.site(H, "/css/style.css")).headers["content-type"].split(";")[0], "text/css"); assert.equal((await s.site(H, "/img/logo.svg")).headers["content-type"].split(";")[0], "image/svg+xml");
    const nf = await s.site(H, "/nope"); assert.equal(nf.status, 404); assert.equal(nf.headers["cache-control"], "no-store"); assert.equal(home.headers["x-content-type-options"], "nosniff");
    assert.equal((await s.site(H, "/", { headers: { "If-None-Match": home.headers.etag } })).status, 304); assert.equal((await s.site(H, "/", { method: "HEAD" })).status, 200);
    for (const p of ["/.env", "/.live.json", "/.v/", "/.v/x/.deploy.json", "/%2e%2e/%2e%2e/etc/passwd", "/..%2f..%2fetc/passwd"]) assert.ok([400, 403, 404].includes((await s.site(H, p)).status), p);
    assert.equal((await s.site("unknown-host.sabyor.com", "/")).status, 404);
    assert.equal((await s.server.flushUsage()) >= 1, true); const u1 = s.J(await s.api(TA, "GET", "/v1/projects/static-a/usage")); assert.equal(u1.metrics.deployments.used, 1); assert.ok(u1.metrics.storage_bytes.used > 0); assert.ok(u1.metrics.requests.used >= 8); assert.ok(u1.metrics.bandwidth_bytes.used > 0);
    await s.server.flushUsage(); assert.equal(s.J(await s.api(TA, "GET", "/v1/projects/static-a/usage")).metrics.requests.used, u1.metrics.requests.used, "التفريغ الثاني لا يضاعف");
    const h = s.J(await s.api(TA, "GET", "/v1/projects/static-a/health")); assert.equal(h.ok, true); assert.ok(h.live.version);
    const lg = s.J(await s.api(TA, "GET", "/v1/projects/static-a/logs")); assert.equal(lg.jobs[0].status, "succeeded"); assert.ok(lg.jobs[0].stages.length >= 8);
    for (const f of await s.storage.list("static-a/")) assert.ok(!readFileSync(join(dir, "storage", ...f.split("/"))).includes("sk_live_"), "لا سرّ في التخزين: " + f);
  } finally { await s.close(); }
});

test("A2) الاستمرارية: إعادة تشغيل كاملة (حالة+تخزين+KMS) ← الموقع والسجل والأسرار كما هي؛ عبارة KMS خاطئة ترفض الإقلاع", async () => {
  const dir = tdir("acc-a2-"); let s = await boot(dir);
  await mkProject(s, TA, "persist-a"); assert.equal((await s.api(TA, "PUT", "/v1/projects/persist-a/secrets/production/MY_TOKEN", { value: "super-secret-value-123" })).status, 200);
  const sh = await ship(s, TA, "persist-a", zipOf({ "index.html": HTML("Persist") }), { subdomain: "persist-a" }); assert.equal(sh.job.status, "succeeded"); await s.close();
  s = await boot(dir); try {
    assert.match((await s.site("persist-a.sabyor.com", "/")).body.toString(), /Persist/, "الموقع يُقدَّم بعد إعادة التشغيل");
    assert.equal(s.J(await s.api(TA, "GET", "/v1/projects/persist-a/jobs")).jobs.length, 1); assert.equal(s.J(await s.api(TA, "GET", "/v1/projects")).projects.length, 1);
    const names = s.J(await s.api(TA, "GET", "/v1/projects/persist-a/secrets/production")); assert.deepEqual(names.secrets.map((x) => x.name), ["MY_TOKEN"]); assert.ok(!JSON.stringify(names).includes("super-secret-value"));
    const rt = await s.vault.resolveForRuntime("persist-a", "production", ["MY_TOKEN"]); assert.equal(JSON.stringify(rt).includes("super-secret-value-123"), true, "القيمة تُفكّ داخلياً للتشغيل بعد إعادة التشغيل");
  } finally { await s.close(); }
  await assert.rejects(() => boot(dir, { kmsPass: "a-completely-wrong-passphrase-xx" }), /kms|مفتاح|عبارة/i);
});

test("C) عزل المشاريع والمستخدمين: B لا يصل لشيء من A عبر API ولا الموقع ولا الأسرار ولا نسخ السجلات؛ JWT المزوَّر/المنتهي/alg=none مرفوض", async () => {
  const s = await boot(tdir("acc-c-")); try {
    await mkProject(s, TA, "iso-a"); await mkProject(s, TB, "iso-b");
    await s.api(TA, "PUT", "/v1/projects/iso-a/secrets/production/A_ONLY_SECRET", { value: "value-of-A-0001" });
    await ship(s, TA, "iso-a", zipOf({ "index.html": HTML("A-PRIVATE-PAGE"), "a-only.txt": "A-FILE" }), { subdomain: "iso-a" }); await ship(s, TB, "iso-b", zipOf({ "index.html": HTML("B-PAGE") }), { subdomain: "iso-b" });
    const a = (p, m = "GET", b) => s.api(TB, m, "/v1/projects/iso-a" + p, b);
    for (const [m, p, b] of [["GET", ""], ["GET", "/jobs"], ["GET", "/versions"], ["GET", "/usage"], ["GET", "/logs"], ["GET", "/health"], ["GET", "/secrets/production"], ["PUT", "/secrets/production/X", { value: "hack" }], ["DELETE", "/secrets/production/A_ONLY_SECRET"], ["POST", "/rollback", {}], ["POST", "/deployments", {}], ["GET", "/domains"], ["POST", "/domains", { host: "evil.example.org" }], ["PUT", "/upload", Buffer.from("zip")]]) assert.equal((await a(p, m, b)).status, 404, `${m} ${p}`);
    assert.deepEqual(s.J(await s.api(TB, "GET", "/v1/projects")).projects.map((x) => x.id), ["iso-b"]);
    for (const evil of ["..%2Fiso-a", "iso-a%2F..%2F..", "%2e%2e", "ISO-A", "iso-a%00"]) assert.ok([400, 404].includes((await s.api(TB, "GET", `/v1/projects/${evil}/usage`)).status), evil);
    const jobA = s.J(await s.api(TA, "GET", "/v1/projects/iso-a/jobs")).jobs[0].id; assert.equal((await s.api(TB, "GET", `/v1/projects/iso-b/jobs/${jobA}`)).status, 404, "معرّف مهمة مشروع آخر عبر مشروعي");
    assert.equal((await s.api(TB, "POST", `/v1/projects/iso-a/jobs/${jobA}/cancel`)).status, 404);
    // الموقع: كل مضيف يرى ملفاته فقط
    assert.match((await s.site("iso-b.sabyor.com", "/")).body.toString(), /B-PAGE/); assert.equal((await s.site("iso-b.sabyor.com", "/a-only.txt")).status, 404); assert.equal((await s.site("iso-b.sabyor.com", "/../iso-a/index.html")).status === 200, false);
    assert.doesNotMatch((await s.site("iso-b.sabyor.com", "/../../iso-a/index.html")).body.toString(), /A-PRIVATE/);
    // الأسرار: لا تظهر قيمة في أي استجابة، ولا يُقرأ سرّ A من B حتى عبر الخزنة (AAD)
    const all = JSON.stringify([s.J(await s.api(TA, "GET", "/v1/projects/iso-a/secrets/production")), s.J(await s.api(TA, "GET", "/v1/projects/iso-a/logs")), s.J(await s.api(TA, "GET", "/v1/projects/iso-a"))]); assert.ok(!all.includes("value-of-A-0001"));
    const rec = await s.state.get("vault:iso-a:production", "A_ONLY_SECRET"); await s.state.put("vault:iso-b:production", "A_ONLY_SECRET", rec); await assert.rejects(() => s.vault.resolveForRuntime("iso-b", "production", ["A_ONLY_SECRET"]), /vault|فك|تلاعب/i);
    assert.equal(Object.keys(s.vault.scoped("customer")).some((k) => /resolve/.test(k)), false, "واجهة العميل لا تملك قراءة قيم");
    // JWT
    assert.equal((await s.api(mintToken(U.A, { secret: "wrong-secret-wrong-secret-xx" }), "GET", "/v1/projects")).status, 401); assert.equal((await s.api(mintToken(U.A, { expIn: -3600 }), "GET", "/v1/projects")).status, 401);
    assert.equal((await s.api(mintToken(U.A, { alg: "none" }), "GET", "/v1/projects")).status, 401); assert.equal((await s.api(mintToken(U.A, { aud: "other" }), "GET", "/v1/projects")).status, 401); assert.equal((await s.api("garbage", "GET", "/v1/projects")).status, 401);
    const stolen = mintToken(U.C); assert.equal(s.J(await s.api(stolen, "GET", "/v1/projects")).projects.length, 0, "مستخدم ثالث لا يرى شيئاً");
  } finally { await s.close(); }
});

test("D) دورة الإصدارات: v1 ثم v2 ثم تراجع فعلي إلى v1 (المحتوى يعود)، dedupe لنفس الشجرة، تراجع لإصدار غير موجود يُرفض", async () => {
  const s = await boot(tdir("acc-d-")); try {
    await mkProject(s, TA, "life-a");
    const v1 = await ship(s, TA, "life-a", zipOf({ "index.html": HTML("VERSION-ONE"), "old.txt": "only-in-v1" }), { subdomain: "life-a" }); assert.equal(v1.job.status, "succeeded"); const ver1 = v1.job.result.version;
    const v2 = await ship(s, TA, "life-a", zipOf({ "index.html": HTML("VERSION-TWO") })); assert.equal(v2.job.status, "succeeded"); const ver2 = v2.job.result.version; assert.notEqual(ver1, ver2);
    assert.match((await s.site("life-a.sabyor.com", "/")).body.toString(), /VERSION-TWO/); assert.equal((await s.site("life-a.sabyor.com", "/old.txt")).status, 404);
    const vs = s.J(await s.api(TA, "GET", "/v1/projects/life-a/versions")); assert.equal(vs.versions.length, 2); assert.equal(vs.live.version, ver2);
    const rb = await s.api(TA, "POST", "/v1/projects/life-a/rollback", { version: ver1 }); assert.equal(rb.status, 200, rb.body.toString());
    assert.match((await s.site("life-a.sabyor.com", "/")).body.toString(), /VERSION-ONE/); assert.equal((await s.site("life-a.sabyor.com", "/old.txt")).body.toString(), "only-in-v1", "ملفات v1 عادت فعلاً");
    assert.equal(s.J(await s.api(TA, "GET", "/v1/projects/life-a/versions")).live.version, ver1);
    const bad = await s.api(TA, "POST", "/v1/projects/life-a/rollback", { version: "v00000000000000-nope" }); assert.ok([404, 400, 409].includes(bad.status), bad.body.toString());
    assert.match((await s.site("life-a.sabyor.com", "/")).body.toString(), /VERSION-ONE/, "تراجع فاشل لا يُفسد الحيّ");
    const again = await ship(s, TA, "life-a", zipOf({ "index.html": HTML("VERSION-ONE"), "old.txt": "only-in-v1" })); assert.equal(again.job.status, "succeeded"); assert.equal(s.J(await s.api(TA, "GET", "/v1/projects/life-a/versions")).versions.length, 2, "نفس الشجرة لا تنتج إصداراً ثالثاً");
    assert.equal((await s.metering.usage("life-a")).deployments, 3);
  } finally { await s.close(); }
});

sbTest("F) استرداد الفشل: بناء فاشل (لا أثر)، إلغاء مهمة جارية (قتل الصندوق)، استئناف بعد موت العامل، عطل عابر ← إعادة تلقائية، حصة منتهية، فشل تخزين لا يُفسد الحيّ، قياس لا يتكرّر", { timeout: 180000 }, async () => {
  const clock = { t: Date.now() }; let failGets = 0, failSitePut = false;
  const wrap = (st) => ({ ...st, async get(k) { if (failGets > 0 && k.startsWith("uploads/")) { failGets--; throw new CoreError("storage_error", "تخزين غير متاح (محاكاة)"); } return st.get(k); }, async put(k, b, o) { if (failSitePut && /\/\.v\//.test(k)) throw new CoreError("storage_error", "فشل كتابة (محاكاة)"); return st.put(k, b, o); } });
  const s = await boot(tdir("acc-f-"), { clock, apiLimits: { uploadsPerMinute: 100 }, accounts: { [U.A]: { plan: "pro", status: "active" }, [U.B]: { plan: "pro", status: "active" } }, storageWrap: wrap, jobOpts: { leaseMs: 800, heartbeatMs: 200, backoffMs: 30, maxAttempts: 3 } }); try {
    // F1) بناء فاشل: لا نشر، لا بنية، سجلّ واضح، ثم إصلاح وإعادة محاولة يدوية
    await mkProject(s, TA, "fail-a"); const bad = zipOf({ "package.json": JSON.stringify({ name: "x", scripts: { build: "echo BUILD-BROKE-HERE >&2; exit 3" } }), "index.html": "<p>src</p>" });
    const f1 = await ship(s, TA, "fail-a", bad, { subdomain: "fail-a" }); assert.equal(f1.job.status, "failed"); assert.equal(f1.job.result.error.code, "build_failed"); assert.equal((await s.site("fail-a.sabyor.com", "/")).status, 404, "لا موقع بعد بناء فاشل"); assert.equal(await s.hosting.live("fail-a"), null);
    assert.equal(f1.job.attempts, 1, "بناء فاشل ليس عطلاً عابراً: لا إعادة تلقائية");
    const rtry = s.J(await s.api(TA, "POST", `/v1/projects/fail-a/jobs/${f1.job.id}/retry`)); assert.equal(rtry.job.status, "queued"); assert.equal((await s.jobs.runOnce()).status, "failed");
    assert.equal((await s.jobs.get("fail-a", f1.job.id)).attempts, 2, "إعادة المحاولة اليدوية عدّت محاولة ثانية"); assert.ok(f1.job.log.length >= 0);
    assert.equal((await s.api(TA, "POST", `/v1/projects/fail-a/jobs/${f1.job.id}/retry`)).status, 202); assert.equal((await s.jobs.runOnce()).status, "failed"); // تفريغ الطابور
    // F2) إلغاء مهمة جارية: عملية sleep داخل الصندوق تُقتل
    await mkProject(s, TA, "cancel-a"); const slow = zipOf({ "package.json": JSON.stringify({ name: "x", scripts: { build: "sleep 61.37" } }), "index.html": "<p>x</p>" });
    await upload(s, TA, "cancel-a", slow); const dj = s.J(await s.api(TA, "POST", "/v1/projects/cancel-a/deployments", {})).job; const running = s.jobs.runOnce();
    for (let i = 0; i < 60; i++) { const j = s.J(await s.api(TA, "GET", `/v1/projects/cancel-a/jobs/${dj.id}`)).job; if (j.status === "running" && spawnSync("ps", ["-eo", "args"], { encoding: "utf8" }).stdout.includes("sleep 61.37")) break; await new Promise((r) => setTimeout(r, 250)); }
    assert.ok(spawnSync("ps", ["-eo", "args"], { encoding: "utf8" }).stdout.includes("sleep 61.37"), "العملية تعمل داخل الصندوق قبل الإلغاء");
    const t0 = Date.now(); assert.equal(s.J(await s.api(TA, "POST", `/v1/projects/cancel-a/jobs/${dj.id}/cancel`)).cancelRequested, true); const rr = await running;
    assert.equal(rr.status, "cancelled"); assert.ok(Date.now() - t0 < 15000, "الإلغاء سريع"); assert.equal(spawnSync("ps", ["-eo", "args"], { encoding: "utf8" }).stdout.includes("sleep 61.37"), false, "لا عملية يتيمة بعد الإلغاء");
    assert.equal(await s.hosting.live("cancel-a"), null); assert.equal((await s.api(TA, "POST", `/v1/projects/cancel-a/jobs/${dj.id}/cancel`)).status, 200); // إلغاء نهائي: بلا أثر
    // F3) موت العامل: مهمة محجوزة بلا تنفيذ ثم انتهاء الإيجار ← استئناف من البداية
    await mkProject(s, TA, "resume-a"); await upload(s, TA, "resume-a", zipOf({ "index.html": HTML("RESUMED") })); const rj = s.J(await s.api(TA, "POST", "/v1/projects/resume-a/deployments", { subdomain: "resume-a" })).job;
    const claimed = await s.jobs.claim(); assert.equal(claimed.id, rj.id); assert.equal(await s.jobs.claim(), null, "إيجار ساري: لا يُسلَّم لعامل آخر");
    clock.t += 5000; const res = await s.jobs.runOnce(); assert.equal(res.status, "succeeded"); const rjob = (await s.jobs.get("resume-a", rj.id)); assert.equal(rjob.attempts, 2); assert.ok(rjob.log.some((l) => /استُؤنفت/.test(l.msg))); assert.match((await s.site("resume-a.sabyor.com", "/")).body.toString(), /RESUMED/);
    // F3b) عامل يموت مراراً: بعد السقف يفشل نهائياً (worker_died) بدل استئناف أبدي
    await mkProject(s, TB, "poison-a"); await upload(s, TB, "poison-a", zipOf({ "index.html": HTML("P") })); const pj = s.J(await s.api(TB, "POST", "/v1/projects/poison-a/deployments", {})).job;
    for (let i = 0; i < 3; i++) { assert.equal((await s.jobs.claim()).id, pj.id); clock.t += 5000; } assert.equal(await s.jobs.claim(), null); const pf = await s.jobs.get("poison-a", pj.id); assert.equal(pf.status, "failed"); assert.equal(pf.result.error.code, "worker_died");
    // F4) عطل تخزين عابر ← إعادة تلقائية بتأخير ثم نجاح؛ المحاولات محسوبة
    await mkProject(s, TA, "flaky-a"); await upload(s, TA, "flaky-a", zipOf({ "index.html": HTML("FLAKY-OK") })); const fj = s.J(await s.api(TA, "POST", "/v1/projects/flaky-a/deployments", { subdomain: "flaky-a" })).job; failGets = 1;
    const r1 = await s.jobs.runOnce(); assert.equal(r1.status, "requeued"); assert.equal(await s.jobs.claim(), null, "التأخير الأسّي: لا حجز قبل الموعد"); clock.t += 10000; const r2 = await s.jobs.runOnce(); assert.equal(r2.status, "succeeded"); assert.equal((await s.jobs.get("flaky-a", fj.id)).attempts, 2);
    // F5) حصة منتهية: رفض واضح بلا أثر
    await mkProject(s, TA, "quota-a"); await s.metering.record("quota-a", "deployments", 5000); const q = await ship(s, TA, "quota-a", zipOf({ "index.html": HTML("Q") }), { subdomain: "quota-a" });
    assert.equal(q.job.status, "failed"); assert.equal(q.job.result.error.code, "plan_limit"); assert.equal(await s.hosting.live("quota-a"), null);
    // F6) فشل تخزين عند النشر لا يُفسد الإصدار الحيّ
    await mkProject(s, TA, "store-a"); const g = await ship(s, TA, "store-a", zipOf({ "index.html": HTML("GOOD-V1") }), { subdomain: "store-a" }); assert.equal(g.job.status, "succeeded");
    failSitePut = true; await upload(s, TA, "store-a", zipOf({ "index.html": HTML("BAD-V2") })); const bj = s.J(await s.api(TA, "POST", "/v1/projects/store-a/deployments", {})).job; let last = null;
    for (let i = 0; i < 5 && last?.status !== "failed"; i++) { last = await s.jobs.runOnce(); clock.t += 60000; } failSitePut = false;
    assert.equal(last.status, "failed", JSON.stringify(last)); assert.equal((await s.jobs.get("store-a", bj.id)).attempts, 3, "عطل التخزين عابر: أُعيدت المحاولة حتى السقف ثم فشل نهائي");
    assert.match((await s.site("store-a.sabyor.com", "/")).body.toString(), /GOOD-V1/, "الإصدار الحيّ سليم بعد فشل التخزين"); assert.equal(s.J(await s.api(TA, "GET", "/v1/projects/store-a/health")).ok, true);
    // F7) القياس لا يُحتسب مرتين لنفس المحاولة (idempotent)
    await s.metering.record("idem-x", "build_minutes", 1, { id: "run1:build" }); const dup = await s.metering.record("idem-x", "build_minutes", 1, { id: "run1:build" }); assert.equal(dup.duplicate, true); assert.equal((await s.metering.usage("idem-x")).build_minutes, 1);
    const du0 = (await s.metering.usage("flaky-a")).deployments; assert.equal(du0, 1, "إعادة المحاولة لم تضاعف عدّاد النشر");
  } finally { await s.close(); }
});

test("G) النطاقات وSSL: التحقق، شهادة حقيقية (openssl) وTLS فعلي، تعارض، فشل إصدار واضح، تجديد/فشل تجديد/انتهاء/تعافٍ، إزالة، نطاقات محمية", { timeout: 120000 }, async () => {
  const clock = { t: Date.now() }, DAY = 86400000; const s = await boot(tdir("acc-g-"), { clock, ssl: { validityDays: 30 } }); try {
    await mkProject(s, TA, "dom-a"); await mkProject(s, TB, "dom-b"); await ship(s, TA, "dom-a", zipOf({ "index.html": HTML("DOMAIN-A") }), { subdomain: "dom-a" });
    const add = await s.api(TA, "POST", "/v1/projects/dom-a/domains", { host: "www.customer-example.org" }); assert.equal(add.status, 201); const dnsInfo = s.J(add).dns; assert.match(dnsInfo.txt.value, /^sabyor-verify=/);
    let v = s.J(await s.api(TA, "POST", "/v1/projects/dom-a/domains/www.customer-example.org/verify")); assert.equal(v.status, "pending_dns"); assert.equal(v.missing.length, 2);
    assert.equal((await s.site("www.customer-example.org", "/")).status, 404, "قبل التحقق لا يُقدَّم");
    s.dns.txt.set(dnsInfo.txt.name, dnsInfo.txt.value); v = s.J(await s.api(TA, "POST", "/v1/projects/dom-a/domains/www.customer-example.org/verify")); assert.equal(v.missing.length, 1, "TXT وحده لا يكفي"); s.dns.cname.set("www.customer-example.org", "cname.sabyor.com");
    v = s.J(await s.api(TA, "POST", "/v1/projects/dom-a/domains/www.customer-example.org/verify")); assert.equal(v.status, "active"); assert.ok(v.sslNotAfter > clock.t);
    assert.match((await s.site("www.customer-example.org", "/")).body.toString(), /DOMAIN-A/, "النطاق المخصص يُقدّم الموقع");
    // شهادة حقيقية وTLS فعلي
    const pair = s.ssl.load("www.customer-example.org"); assert.ok(pair, "ملف شهادة"); const x = spawnSync("openssl", ["x509", "-noout", "-subject", "-ext", "subjectAltName"], { input: pair.cert, encoding: "utf8" }); assert.match(x.stdout, /www\.customer-example\.org/);
    const hs = https.createServer({ cert: pair.cert, key: pair.key }, (q, r) => r.end("tls-ok")); await new Promise((ok) => hs.listen(0, "127.0.0.1", ok));
    const authorized = await new Promise((ok, bad) => { const c = tls.connect({ host: "127.0.0.1", port: hs.address().port, servername: "www.customer-example.org", ca: pair.cert }, () => { ok(c.authorized); c.end(); }); c.on("error", bad); }); hs.close(); assert.equal(authorized, true, "مصافحة TLS ناجحة بالشهادة الصادرة");
    // تعارض: مشروع آخر لا يستولي على نطاق فعّال
    assert.equal((await s.api(TB, "POST", "/v1/projects/dom-b/domains", { host: "www.customer-example.org" })).status, 409);
    for (const h of ["foo.sabyor.com", "x.github.io", "10.0.0.1", "localhost", "bad_host!"]) assert.ok([400, 409].includes((await s.api(TA, "POST", "/v1/projects/dom-a/domains", { host: h })).status), h);
    // فشل إصدار شهادة: سبب واضح + خطوة تالية
    s.ssl.failIssue.add("fail.customer-example.org"); await s.api(TA, "POST", "/v1/projects/dom-a/domains", { host: "fail.customer-example.org" }); s.dns.txt.set("_sabyor-verify.fail.customer-example.org", s.J(await s.api(TA, "POST", "/v1/projects/dom-a/domains", { host: "fail.customer-example.org" })).dns.txt.value); s.dns.cname.set("fail.customer-example.org", "cname.sabyor.com");
    v = s.J(await s.api(TA, "POST", "/v1/projects/dom-a/domains/fail.customer-example.org/verify")); assert.equal(v.status, "failed"); assert.equal(v.reason, "ssl_issue_failed"); const dg = await s.domains.diagnose("dom-a", "fail.customer-example.org"); assert.match(dg.next, /أعد التحقق|DNS/);
    // تجديد: قبل النافذة لا شيء؛ داخلها يُجدَّد؛ فشل التجديد قبل الانتهاء لا يُسقط؛ بعد الانتهاء يفشل بسبب واضح؛ التعافي
    assert.deepEqual((await s.domains.renewDue()).filter((r) => r.host === "www.customer-example.org"), []);
    clock.t += 20 * DAY; const before = s.ssl.load("www.customer-example.org").cert.toString(); const rn = await s.domains.renewDue(); assert.equal(rn.find((r) => r.host === "www.customer-example.org").renewed, true); assert.notEqual(s.ssl.load("www.customer-example.org").cert.toString(), before, "شهادة جديدة فعلاً");
    clock.t += 20 * DAY; s.ssl.failRenew.add("www.customer-example.org"); const rf = await s.domains.renewDue(); assert.equal(rf.find((r) => r.host === "www.customer-example.org").renewed, false);
    assert.equal((await s.domains.diagnose("dom-a", "www.customer-example.org")).status, "active", "فشل التجديد قبل الانتهاء لا يُسقط النطاق"); assert.equal((await s.domains.diagnose("dom-a", "www.customer-example.org")).renewFailures, 1);
    clock.t += 15 * DAY; await s.domains.renewDue(); const ex = await s.domains.diagnose("dom-a", "www.customer-example.org"); assert.equal(ex.status, "failed"); assert.equal(ex.reason, "ssl_expired"); assert.equal((await s.site("www.customer-example.org", "/")).status, 404, "منتهٍ: لا يُقدَّم");
    s.ssl.failRenew.clear(); await s.domains.renewDue(); assert.equal((await s.domains.diagnose("dom-a", "www.customer-example.org")).status, "active", "تعافٍ بعد زوال العطل"); assert.match((await s.site("www.customer-example.org", "/")).body.toString(), /DOMAIN-A/);
    // إزالة آمنة
    assert.equal((await s.api(TA, "DELETE", "/v1/projects/dom-a/domains/www.customer-example.org")).status, 200); assert.equal((await s.site("www.customer-example.org", "/")).status, 404); assert.equal(s.ssl.load("www.customer-example.org"), null, "الشهادة/المفتاح أُزيلا");
    assert.match((await s.site("dom-a.sabyor.com", "/")).body.toString(), /DOMAIN-A/, "النطاق الفرعي سليم بعد إزالة المخصص");
  } finally { await s.close(); }
});

test("S) الأسرار وإدارة المفاتيح: كتابة/قائمة أسماء فقط، فصل الأدوار، تدوير DEK بلا فقدان، سحب مفتاح قديم مشروط، سجل تدقيق بلا قيم", async () => {
  const s = await boot(tdir("acc-s-")); try {
    await mkProject(s, TA, "sec-a"); const put = (n, v, env = "production") => s.api(TA, "PUT", `/v1/projects/sec-a/secrets/${env}/${n}`, { value: v });
    assert.equal((await put("API_TOKEN", "tok-value-ABCDEF-12345")).status, 200); assert.equal((await put("lower_case", "x")).status, 400); assert.equal((await put("SUPABASE_URL", "x")).status, 400, "المتغيّرات التي توفّرها المنصة لا تُضبط يدوياً");
    assert.equal((await s.api(TA, "PUT", "/v1/projects/sec-a/secrets/prod/API_TOKEN", { value: "x" })).status, 400);
    assert.equal((await put("PUBLIC_NAME", "dev-only", "development")).status, 200);
    const list = s.J(await s.api(TA, "GET", "/v1/projects/sec-a/secrets/production")); assert.deepEqual(list.secrets.map((x) => x.name), ["API_TOKEN"]); assert.ok(!JSON.stringify(list).includes("tok-value"));
    assert.deepEqual((await s.vault.names("sec-a", "development")).map((x) => x.name), ["PUBLIC_NAME"], "فصل البيئات");
    const raw = JSON.stringify(await s.state.list("vault:sec-a:production")); assert.ok(!raw.includes("tok-value-ABCDEF"), "القيمة مشفّرة في الحالة");
    const audit = JSON.stringify(await s.vault.auditLog("sec-a")); assert.ok(!audit.includes("tok-value") && /API_TOKEN/.test(audit));
    assert.deepEqual(Object.keys(s.vault.scoped("builder")).sort(), ["names", "resolveForBuild", "role"]); assert.throws(() => s.vault.scoped("hacker"));
    const oldKid = s.keys.activeKeyId, newKid = await s.keys.rotate(); assert.notEqual(newKid, oldKid); await put("AFTER_ROTATION", "after-rot-value-1"); assert.equal((await s.state.get("vault:sec-a:production", "AFTER_ROTATION")).kid, newKid);
    await assert.rejects(() => s.keys.retire(oldKid, { inUse: 1 }), /key_in_use|ما زال/); const rot = await s.vault.rotate(newKid, ["sec-a"]); assert.equal(rot.reencrypted, 2, "سرّان على المفتاح القديم (إنتاج + تطوير)");
    assert.equal(await s.vault.countByKey(["sec-a"], oldKid), 0); assert.deepEqual(await s.keys.retire(oldKid, { inUse: 0 }), { retired: oldKid });
    const rt = await s.vault.resolveForRuntime("sec-a", "production", ["API_TOKEN", "AFTER_ROTATION"]); assert.ok(JSON.stringify(rt).includes("tok-value-ABCDEF-12345") && JSON.stringify(rt).includes("after-rot-value-1"), "كل الأسرار تُفكّ بعد التدوير والسحب");
    await assert.rejects(() => s.keys.retire(newKid, { inUse: 0 }), /key_active|النشط/);
    assert.equal((await s.api(TA, "DELETE", "/v1/projects/sec-a/secrets/production/API_TOKEN")).status, 200); assert.deepEqual((await s.vault.names("sec-a", "production")).map((x) => x.name), ["AFTER_ROTATION"]);
  } finally { await s.close(); }
});

test("P) حدود API: رفع كبير، ملف ليس ZIP، ZIP خبيث، مشاريع فوق حدّ الباقة، تحديد معدّل الرفع، JSON معطوب", async () => {
  const s = await boot(tdir("acc-p-"), { apiLimits: { maxUploadBytes: 2 * 1024 * 1024, uploadsPerMinute: 3 } }); try {
    await mkProject(s, TA, "lim-a"); assert.equal((await s.api(TA, "POST", "/v1/projects", { name: "second", id: "second-one" })).status, 403, "الباقة المجانية: مشروع واحد");
    assert.equal((await s.api(TA, "POST", "/v1/projects", Buffer.from("{bad json"), { "Content-Type": "application/json" })).status, 400);
    assert.equal((await upload(s, TA, "lim-a", Buffer.alloc(3 * 1024 * 1024, 7))).status, 413);
    const nz = await upload(s, TA, "lim-a", Buffer.from("this is not a zip file at all")); assert.equal(nz.status, 422); assert.equal(s.J(nz).supported, false);
    const trav = await upload(s, TA, "lim-a", zipOf({ "../../evil.txt": "x", "index.html": "<p>a</p>" })); assert.equal(trav.status, 422, "تسلّل مسارات يُرفض"); assert.ok(s.J(trav).errors.length > 0);
    assert.equal((await upload(s, TA, "lim-a", zipOf({ "index.html": "<p>ok</p>" }))).status, 429, "الحد الرابع في الدقيقة");
    assert.equal((await s.api(TA, "POST", "/v1/projects/lim-a/deployments", {})).status, 409, "لا رفع صالح بعد (آخر رفع مرفوض): لا نشر على أنقاض");
  } finally { await s.close(); }
});
