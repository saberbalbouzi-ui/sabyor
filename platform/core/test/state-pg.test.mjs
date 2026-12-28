import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { pgState, memoryState } from "../src/state.mjs";
import { startPg } from "./helpers/pgserver.mjs";

const SQL = resolve(dirname(fileURLToPath(import.meta.url)), "../../supabase/platform-core.sql"), ROLLBACK = SQL.replace(".sql", "-rollback.sql");
const pgs = startPg({ dir: "/tmp/core-state-pg", port: 55771, dbs: ["t"] }); after(() => pgs?.stop());
const t = pgs ? test : (n, f) => test(n + " [تخطّي: Postgres غير متاح]", { skip: true }, f);
const lit = (v) => (v == null ? "null" : "'" + String(v).replace(/'/g, "''") + "'");
const mkExec = (admin) => async (sql, params = []) => { const s = sql.replace(/\$(\d+)(::jsonb)?/g, (_, n, c) => lit(params[n - 1]) + (c || "")); if (/^\s*select/i.test(s)) return admin.query(s); if (/returning/i.test(s)) return admin.mutate(s); admin.run(s); return []; };

t("ST1) الملف يُطبَّق مرتين (idempotent) على قاعدة فيها service_role وanon، ويقفل الوصول", async () => {
  const a = pgs.admin("t"); a.run("do $$ begin create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;");
  const sql = readFileSync(SQL, "utf8"); a.run(sql); a.run(sql);
  assert.equal(a.query("select relrowsecurity r, relforcerowsecurity f from pg_class where oid='platform_core.state'::regclass")[0].r, true);
  for (const r of ["anon", "authenticated"]) { assert.equal(a.query(`select has_table_privilege('${r}','platform_core.state','select') h`)[0].h, false, r); assert.equal(a.query(`select has_schema_privilege('${r}','platform_core','usage') h`)[0].h, false, r); }
  assert.equal(a.query("select has_table_privilege('service_role','platform_core.state','insert') h")[0].h, true); assert.equal(a.query("select count(*)::int c from pg_policies where schemaname='platform_core'")[0].c, 1);
});
t("ST2) pgState يطابق سلوك memoryState (get/put/list/delete/append/بادئة/اقتباس)", async () => {
  const a = pgs.admin("t"), pg = pgState(mkExec(a)), mem = memoryState();
  for (const s of [pg, mem]) {
    await s.put("vault:p1", "A", { n: 1, t: "it's \"quoted\" ✓" }); await s.put("vault:p1", "B_x", { n: 2 }); await s.put("vault:p2", "A", { n: 3 });
    assert.deepEqual(await s.get("vault:p1", "A"), { n: 1, t: "it's \"quoted\" ✓" }); assert.equal(await s.get("vault:p1", "nope"), null);
    await s.put("vault:p1", "A", { n: 9 }); assert.equal((await s.get("vault:p1", "A")).n, 9);
    assert.deepEqual((await s.list("vault:p1")).map((x) => x.key), ["A", "B_x"]); assert.deepEqual((await s.list("vault:p1", "B_")).map((x) => x.key), ["B_x"]); assert.deepEqual((await s.list("vault:p1", "%")).map((x) => x.key), [], "% حرفية لا نمط");
    await s.delete("vault:p1", "A"); assert.equal(await s.get("vault:p1", "A"), null); assert.equal((await s.get("vault:p2", "A")).n, 3);
    const k1 = await s.append("audit:p1", { e: 1 }), k2 = await s.append("audit:p1", { e: 2 }); assert.ok(k1 < k2); assert.deepEqual((await s.list("audit:p1")).map((x) => x.value.e), [1, 2]);
    await assert.rejects(s.put("Bad NS", "k", {}), (e) => e.code === "bad_state_key"); await assert.rejects(s.get("ok", "bad key!"), (e) => e.code === "bad_state_key");
  }
});
t("ST3) حقن SQL عبر المفاتيح/القيم مرفوض أو مُعطَّل", async () => {
  const a = pgs.admin("t"), pg = pgState(mkExec(a)); await assert.rejects(pg.put("x", "k'; drop table platform_core.state;--", {}), (e) => e.code === "bad_state_key");
  await pg.put("x:inj", "k", { v: "'); drop table platform_core.state;--" }); assert.equal((await pg.get("x:inj", "k")).v, "'); drop table platform_core.state;--"); assert.equal(a.query("select count(*)::int c from platform_core.state")[0].c >= 1, true);
});
t("ST4) التراجع يزيل المخطّط بالكامل ولا يلمس غيره", async () => {
  const a = pgs.admin("t"); a.run("create schema keep_me; create table keep_me.x(a int);"); a.run(readFileSync(ROLLBACK, "utf8"));
  assert.equal(a.query("select count(*)::int c from pg_namespace where nspname='platform_core'")[0].c, 0); assert.equal(a.query("select count(*)::int c from information_schema.tables where table_schema='keep_me'")[0].c, 1);
});
