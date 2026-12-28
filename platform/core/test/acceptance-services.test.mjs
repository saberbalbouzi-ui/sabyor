/* قبول: الدوال والقاعدة المُدارة عبر API العميل، وتكافؤ الحالة على Postgres (طابور المهام/الإيجار/الأسرار) — كلها محلية: Postgres مؤقت، مُنفِّذ دوال محلي معزول. */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { boot, mintToken, U } from "./helpers/stack.mjs";
import { zipOf } from "./helpers/zipbuilder.mjs";
import { startPg } from "./helpers/pgserver.mjs";
import { detectSandbox } from "../src/build.mjs";
import { pgState } from "../src/state.mjs";
import { createDatabaseEngine, schemaFor } from "../src/database.mjs";

const SB = detectSandbox(), SQL = resolve(dirname(fileURLToPath(import.meta.url)), "../../supabase/platform-core.sql");
const pgs = startPg({ dir: "/tmp/core-acc-pg", port: 55781, dbs: ["customers", "mgmt"] }); after(() => pgs?.stop());
const ok = (c) => (c ? test : (n, f) => test(n + " [تخطّي: Postgres/الصندوق غير متاح]", { skip: true }, f));
const TA = mintToken(U.A), TB = mintToken(U.B), dirs = []; after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tdir = (p) => { const d = mkdtempSync(join(tmpdir(), p)); dirs.push(d); return d; };
const HTML = (t) => `<!doctype html><html><body><h1>${t}</h1></body></html>`;
const lit = (v) => (v == null ? "null" : "'" + String(v).replace(/'/g, "''") + "'");
const mkExec = (admin) => async (sql, params = []) => { const s = sql.replace(/\$(\d+)(::jsonb)?/g, (_, n, c) => lit(params[n - 1]) + (c || "")); if (/^\s*select/i.test(s)) return admin.query(s); if (/returning/i.test(s)) return admin.mutate(s); admin.run(s); return []; };
const PRO = { accounts: { [U.A]: { plan: "pro", status: "active" }, [U.B]: { plan: "pro", status: "active" } } };

ok(SB.available && pgs)("SV1) دالة serverless عبر API: تنتظر السرّ (needs_secrets) ← تُضبط عبر API ← إعادة محاولة ← تعمل على /api ← استهلاك الدوال", { timeout: 120000 }, async () => {
  const s = await boot(tdir("acc-sv1-"), PRO); try {
    await s.api(TA, "POST", "/v1/projects", { name: "fn-app", id: "fn-app" });
    const z = zipOf({ "index.html": HTML("fn"), "supabase/functions/hello/index.ts": 'Deno.serve((req)=>{const k=Deno.env.get("STRIPE_API_KEY");return new Response(JSON.stringify({hello:new URL(req.url).searchParams.get("n"),hasKey:!!k,len:k?.length??0}),{headers:{"content-type":"application/json"}})})', ".env.example": "STRIPE_API_KEY=" });
    const up = await s.api(TA, "PUT", "/v1/projects/fn-app/upload", z, { "Content-Type": "application/zip" }); assert.equal(s.J(up).report.runtimes.includes("serverless"), true);
    const d1 = s.J(await s.api(TA, "POST", "/v1/projects/fn-app/deployments", { subdomain: "fn-app" })).job; const r1 = await s.jobs.runOnce(); assert.equal(r1.status, "needs_secrets"); assert.deepEqual(r1.job.result.needs.customerMustProvide.map((x) => x.name), ["STRIPE_API_KEY"]); assert.equal(await s.hosting.live("fn-app"), null, "لم يُفعَّل شيء");
    assert.equal((await s.api(TA, "PUT", "/v1/projects/fn-app/secrets/production/STRIPE_API_KEY", { value: "sk_test_value_0123456789" })).status, 200);
    assert.equal((await s.api(TA, "POST", `/v1/projects/fn-app/jobs/${d1.id}/retry`)).status, 202); const r2 = await s.jobs.runOnce(); assert.equal(r2.status, "succeeded", JSON.stringify(r2.job?.result));
    const fn = await s.site("fn-app.sabyor.com", "/api/hello?n=Sabyor"); assert.deepEqual(JSON.parse(fn.body.toString()), { hello: "Sabyor", hasKey: true, len: 24 }); assert.equal((await s.site("fn-app.sabyor.com", "/api/missing")).status, 404);
    const us = s.J(await s.api(TA, "GET", "/v1/projects/fn-app/usage")); assert.ok(us.metrics.function_invocations.used >= 1); assert.ok(!JSON.stringify([us, s.J(await s.api(TA, "GET", "/v1/projects/fn-app/logs"))]).includes("sk_test_value"));
  } finally { await s.close(); }
});

ok(SB.available && pgs)("SV2) قاعدة مُدارة عبر API: هجرة على بيئة اختبار، DATABASE_URL مولَّد بلا كشف، عزل بين مشروعين، هجرة محظورة ترفض بلا أثر، db_bytes في الاستهلاك", { timeout: 120000 }, async () => {
  const admin = pgs.admin("customers"); admin.run(`do $$ declare r record; begin for r in select nspname from pg_namespace where nspname ~ '^p_[0-9a-f]{12}$' or nspname in ('platform_core_db','platform_core_db_ext') loop execute format('drop schema %I cascade', r.nspname); end loop; for r in select rolname from pg_roles where rolname ~ '^p_[0-9a-f]{12}_app$' loop execute format('drop owned by %I', r.rolname); execute format('drop role %I', r.rolname); end loop; end $$;`);
  const s = await boot(tdir("acc-sv2-"), { ...PRO, database: ({ state, vault, storage }) => createDatabaseEngine({ admin, state, vault, storage, conn: { host: "db.internal", port: 5432, db: "customers" } }) }); try {
    for (const id of ["db-a", "db-b"]) await s.api(id === "db-a" ? TA : TB, "POST", "/v1/projects", { name: id, id });
    const mig = (extra) => zipOf({ "index.html": HTML("db"), "supabase/migrations/001_init.sql": "create table public.notes(id serial primary key, body text not null); insert into public.notes(body) values ('" + extra + "');" });
    for (const [tok, id, secret] of [[TA, "db-a", "SECRET-OF-A"], [TB, "db-b", "SECRET-OF-B"]]) { await s.api(tok, "PUT", `/v1/projects/${id}/upload`, mig(secret), { "Content-Type": "application/zip" }); await s.api(tok, "POST", `/v1/projects/${id}/deployments`, { subdomain: id }); const r = await s.jobs.runOnce(); assert.equal(r.status, "succeeded", JSON.stringify(r.job?.result)); }
    const A = schemaFor("db-a"), B = schemaFor("db-b"); assert.equal(admin.query(`select body from ${A}.notes`)[0].body, "SECRET-OF-A"); assert.equal(admin.query(`select body from ${B}.notes`)[0].body, "SECRET-OF-B");
    const names = s.J(await s.api(TA, "GET", "/v1/projects/db-a/secrets/production")).secrets; assert.ok(names.some((x) => x.name === "DATABASE_URL" && x.generated)); assert.ok(!JSON.stringify(names).includes("postgres"), "لا رابط اتصال في الاستجابة");
    const us = s.J(await s.api(TA, "GET", "/v1/projects/db-a/usage")); assert.ok(us.metrics.db_bytes.used > 0, "استهلاك القاعدة مقيس");
    const url = (await s.vault.resolveForRuntime("db-a", "production", ["DATABASE_URL"])); const dbu = JSON.stringify(url).match(/postgres(?:ql)?:\/\/([^:]+):([^@]+)@/); assert.ok(dbu, "الرابط مولَّد داخلياً");
    // دور A لا يقرأ مخطّط B
    const { spawnSync } = await import("node:child_process"); const asA = (sql) => spawnSync(pgs.runAs ? "runuser" : `${pgs.bin}/psql`, [...(pgs.runAs ? ["-u", pgs.runAs, "--", `${pgs.bin}/psql`] : []), "-h", pgs.dir, "-p", "55781", "-U", `${A}_app`, "-d", "customers", "-X", "-At", "-c", sql], { encoding: "utf8" });
    assert.match(asA(`select body from ${A}.notes`).stdout, /SECRET-OF-A/); const x = asA(`select body from ${B}.notes`); assert.doesNotMatch(x.stdout, /SECRET-OF-B/); assert.match(x.stderr, /permission denied/);
    assert.match(asA("set role postgres").stderr + asA("create role evil superuser").stderr, /permission denied|must be|cannot|not permitted/i);
    // هجرة محظورة: لا أثر ولا موقع
    await s.api(TA, "POST", "/v1/projects", { name: "db-bad", id: "db-bad" }); await s.api(TA, "PUT", "/v1/projects/db-bad/upload", zipOf({ "index.html": HTML("x"), "supabase/migrations/001.sql": "create role hacker superuser;" }), { "Content-Type": "application/zip" });
    await s.api(TA, "POST", "/v1/projects/db-bad/deployments", { subdomain: "db-bad" }); const rb = await s.jobs.runOnce(); assert.equal(rb.status, "failed"); assert.equal(rb.job.result.error.code, "migration_blocked"); assert.equal(await s.hosting.live("db-bad"), null);
  } finally { await s.close(); }
});

ok(pgs)("SV3) تكافؤ الحالة على Postgres: طابور مهام + إيجار + أسرار + نشر + إعادة تشغيل بنفس الحالة", { timeout: 120000 }, async () => {
  const a = pgs.admin("mgmt"); a.run("do $$ begin create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;"); a.run(readFileSync(SQL, "utf8")); a.run("truncate platform_core.state");
  const dir = tdir("acc-sv3-"), mk = () => boot(dir, { state: pgState(mkExec(a)) }); let s = await mk();
  try {
    await s.api(TA, "POST", "/v1/projects", { name: "pg-a", id: "pg-a" }); await s.api(TA, "PUT", "/v1/projects/pg-a/secrets/production/PG_SECRET", { value: "pg-secret-value-1234" });
    await s.api(TA, "PUT", "/v1/projects/pg-a/upload", zipOf({ "index.html": HTML("PG-STATE") }), { "Content-Type": "application/zip" }); const d = s.J(await s.api(TA, "POST", "/v1/projects/pg-a/deployments", { subdomain: "pg-a" })).job;
    assert.equal((await s.jobs.claim()).id, d.id, "الحجز عبر PG"); assert.equal(await s.jobs.claim(), null); const queued = a.query("select count(*)::int c from platform_core.state where ns='jobqueue'")[0].c; assert.equal(queued, 0, "فهرس الطابور نُظّف عند الحجز");
    await s.close(); s = await mk(); const cl = { t: Date.now() + 120000 }; assert.ok(a.query("select count(*)::int c from platform_core.state where ns='jobrun'")[0].c === 1, "إيجار جارٍ محفوظ في PG عبر إعادة التشغيل");
    // الإيجار 30 ثانية افتراضياً: بعد إعادة التشغيل لا يُحجز قبل الانتهاء؛ نُنهيه يدوياً ونُكمل
    a.run("update platform_core.state set value = jsonb_set(value, '{leaseUntil}', '1') where ns='jobrun'"); const r = await s.jobs.runOnce(); assert.equal(r.status, "succeeded", JSON.stringify(r));
    assert.match((await s.site("pg-a.sabyor.com", "/")).body.toString(), /PG-STATE/); assert.ok(a.query("select value::text v from platform_core.state where ns like 'vault:pg-a%'")[0].v.indexOf("pg-secret-value") < 0, "السرّ مشفّر في PG");
  } finally { await s.close(); }
});
