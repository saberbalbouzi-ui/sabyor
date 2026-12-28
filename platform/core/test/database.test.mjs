import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createDatabaseEngine, analyzeMigration, schemaFor } from "../src/database.mjs";
import { rewritePublic, splitStatements } from "../src/sqlscan.mjs";
import { createVault } from "../src/vault.mjs";
import { memoryState } from "../src/state.mjs";
import { memoryStorage } from "../src/storage.mjs";
import { startPg } from "./helpers/pgserver.mjs";

const pgs = startPg({ dir: "/tmp/core-db-pg", port: 55751, dbs: ["customers", "mgmtlike"] });
after(() => pgs?.stop());
const t = pgs ? test : (n, f) => test(n + " [تخطّي: Postgres غير متاح]", { skip: true }, f);
const wipe = (admin) => admin.run(`do $$ declare r record; begin
  for r in select nspname from pg_namespace where nspname ~ '^p_[0-9a-f]{12}$' or nspname in ('platform_core_db','platform_core_db_ext') loop execute format('drop schema %I cascade', r.nspname); end loop;
  for r in select rolname from pg_roles where rolname ~ '^p_[0-9a-f]{12}_app$' loop execute format('drop owned by %I', r.rolname); execute format('drop role %I', r.rolname); end loop;
  drop table if exists public.canary, public.hax, public.saas_customers; end $$;`);
const mk = (db = "customers") => { wipe(pgs.admin(db)); const state = memoryState(), storage = memoryStorage(), vault = createVault({ state, keyring: { k: randomBytes(32) }, activeKeyId: "k" }); return { state, storage, vault, admin: pgs.admin(db), eng: null }; };
const engine = (w) => (w.eng = createDatabaseEngine({ admin: w.admin, state: w.state, vault: w.vault, storage: w.storage, conn: { host: "db.internal", port: 5432, db: "customers" } }));
const throwsCode = async (p, code) => assert.rejects(p, (e) => e.code === code, code);
const asRole = (project, sql) => pgs.admin("customers").query(`select 1 where false`) && spawnSync(pgs.runAs ? "runuser" : `${pgs.bin}/psql`, pgs.runAs ? ["-u", pgs.runAs, "--", `${pgs.bin}/psql`, "-h", pgs.dir, "-p", "55751", "-U", `${schemaFor(project)}_app`, "-d", "customers", "-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql] : ["-h", pgs.dir, "-p", "55751", "-U", `${schemaFor(project)}_app`, "-d", "customers", "-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });

test("S1) الماسح: تقسيم، نصوص/تعليقات/دولار، إعادة كتابة public.", () => {
  const sql = "create table public.t(a int); -- public.x ; hidden\ninsert into public.t values ('public.keep;semi'); /* public.c */ create function public.f() returns int language sql as $$ select 1 from public.t $$;";
  assert.equal(splitStatements(sql).length, 3);
  const out = rewritePublic(sql, "p_abc"); assert.ok(out.includes("create table p_abc.t") && out.includes("'public.keep;semi'") && out.includes("-- public.x") && out.includes("from p_abc.t $$") && out.includes("function p_abc.f()"));
  assert.equal(rewritePublic("select a from mypublic.t, \"x\".public.t", "p_abc"), "select a from mypublic.t, \"x\".public.t");
});
test("S2) التحليل الساكن: محظور دائماً، تدميري، تحذيرات، وأوامر psql والحيل", () => {
  const A = (s) => analyzeMigration(s), b = (s) => A(s).blocked.map((x) => x.code), d = (s) => A(s).destructive.map((x) => x.code);
  assert.deepEqual(b("create table a(x int); create index i on a(x);"), []);
  for (const [sql, code] of [["create role evil login", "role_management"], ["alter system set x=1", "alter_system"], ["set role postgres", "set_role"], ["reset role; drop schema s cascade", "set_role"], ["create schema other", "schema_ddl"], ["copy t to program 'id'", "copy_program_file"], ["commit; drop table x", "transaction_control"], ["rollback", "transaction_control"], ["reset all", "reset_discard"], ["discard all", "reset_discard"], ["grant select on t to anon", "grant_to_named_role"], ["select * from auth.users", "platform_schema_ref"], ["select pg_read_file('/etc/passwd')", "catalog_secrets"], ["create extension plpython3u", "extension_not_allowed"], ["create function f() returns int language plpython3u as $$ return 1 $$", "unsafe_function_lang"], ["create server s foreign data wrapper w", "fdw_server"], ["select 1;\n\\! id", "psql_metacommand"], ["select E'\\'' ; \\! id", "psql_metacommand"], ["alter database x set y=1", "database_ddl"]]) assert.ok(b(sql).includes(code), sql + " → " + b(sql));
  assert.deepEqual(b("create extension if not exists pgcrypto; grant select on t to public; select 'a\\b'"), []);
  for (const [sql, code] of [["drop table x", "drop_object"], ["truncate x", "truncate"], ["delete from x", "delete_no_where"], ["update x set a=1", "update_no_where"], ["alter table x drop column a", "alter_drop_column"], ["drop schema s cascade", "drop_cascade"]]) assert.ok(d(sql).includes(code) || b(sql).includes(code), sql + " → " + d(sql));
  assert.deepEqual(d("delete from x where id=1; update x set a=1 where id=2; drop table if exists x /* ok? */;").slice(0, 1), ["drop_object"]);
  assert.ok(A("do $$ begin execute 'select 1'; end $$").warnings.some((w) => w.code === "anonymous_block")); assert.ok(b("x".repeat(100001)).includes("migration_too_large") || A("x".repeat(100001)).blocked.length > 0);
});
t("DB1) الحارس: لا يعمل على قاعدة إدارة المنصة", async () => {
  const w = mk("postgres"); await throwsCode(engine(w).provision("proj-aaa"), "db_is_management");
  const m = mk("mgmtlike"); m.admin.run("create table public.saas_customers(id int)"); await throwsCode(engine(m).provision("proj-aaa"), "db_is_management");
  const ok = mk(); const r = await engine(ok).provision("proj-aaa"); assert.ok(/^p_[0-9a-f]{12}$/.test(r.schema));
});
t("DB2) التجهيز: مخطّط ودور مقيَّد، DATABASE_URL مولَّد في الخزنة، idempotent", async () => {
  const w = mk(), e = engine(w); const a = await e.provision("proj-aaa"); assert.equal(a.created, true);
  const role = w.admin.query(`select rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolconnlimit, rolconfig from pg_roles where rolname='${a.role}'`)[0];
  assert.deepEqual([role.rolcanlogin, role.rolsuper, role.rolcreatedb, role.rolcreaterole, role.rolreplication, role.rolbypassrls, role.rolconnlimit], [true, false, false, false, false, false, 10]); assert.ok(role.rolconfig.some((c) => c.startsWith("search_path=")) && role.rolconfig.some((c) => c.startsWith("statement_timeout=")));
  assert.equal(w.admin.query(`select nspowner::regrole::text o from pg_namespace where nspname='${a.schema}'`)[0].o, a.role);
  const names = await w.vault.names("proj-aaa", "production"); assert.deepEqual(names.map((n) => n.name), ["DATABASE_URL"]); assert.equal(names[0].generated, true);
  const url = (await w.vault.resolveForRuntime("proj-aaa", "production", ["DATABASE_URL"])).env.DATABASE_URL; assert.match(url, new RegExp(`^postgresql://${a.role}:[^@]+@db\\.internal:5432/customers\\?options=-c%20search_path%3D${a.schema}%2Cplatform_core_db_ext$`));
  const again = await e.provision("proj-aaa"); assert.equal(again.created, false); assert.equal((await w.vault.names("proj-aaa", "production")).length, 1);
  assert.notEqual(schemaFor("proj-aaa"), schemaFor("proj-bbb"));
});
t("DB3) الهجرات: public.←المخطّط، دفتر، إعادة تشغيل آمنة، منع تعديل المُطبَّق، اكتشاف المخطّط", async () => {
  const w = mk(), e = engine(w); await e.provision("proj-aaa");
  const m1 = { name: "20240101_init.sql", sql: "create extension if not exists pgcrypto;\ncreate table public.profiles (id uuid primary key default gen_random_uuid(), name text not null);\ncreate table public.posts (id serial primary key, profile_id uuid references public.profiles(id), body text);\nalter table public.posts enable row level security;\ncreate policy p on public.posts for select using (true);\ncreate function public.count_posts() returns bigint language sql as $$ select count(*) from public.posts $$;" };
  const m2 = { name: "20240102_add.sql", sql: "alter table public.profiles add column bio text; insert into public.profiles(name) values ('alice');" };
  const r = await e.migrate("proj-aaa", [m2, m1]); assert.equal(r.applied, 2); assert.deepEqual(r.report.map((x) => x.name), [m1.name, m2.name]);
  const S = schemaFor("proj-aaa"); assert.deepEqual(w.admin.query(`select table_schema from information_schema.tables where table_name in ('profiles','posts') order by 1`).map((x) => x.table_schema), [S, S]);
  assert.equal(w.admin.query(`select count(*)::int c from information_schema.tables where table_schema='public' and table_name in ('profiles','posts')`)[0].c, 0);
  assert.equal(w.admin.query(`select ${S}.count_posts() n`)[0].n, 0); assert.equal(w.admin.query(`select count(*)::int c from ${S}.profiles`)[0].c, 1);
  assert.equal((await e.migrate("proj-aaa", [m1, m2])).applied, 0); await throwsCode(e.migrate("proj-aaa", [{ ...m1, sql: m1.sql + "\n-- edited" }]), "migration_changed");
  const info = await e.schemaInfo("proj-aaa"); assert.deepEqual(Object.keys(info.tables).sort(), ["posts", "profiles"]); assert.ok(info.tables.profiles.some((c) => c.name === "bio")); assert.deepEqual(info.relations, [{ table_name: "posts", column_name: "profile_id", ref_table: "profiles", ref_column: "id" }]);
  assert.equal(info.version, m2.name); assert.equal(info.migrations, 2); assert.ok(info.bytes > 0);
  for (const n of ["../evil.sql", "a/b.sql", "x..y.sql", ".hidden.sql", "no-ext"]) await throwsCode(e.migrate("proj-aaa", [{ name: n, sql: "select 1" }]), "bad_migration_name");
});
t("DB4) التدميري والمحظور: لا شيء يُنفَّذ من دفعة فيها هجرة مرفوضة؛ والتدميري بموافقة صريحة", async () => {
  const w = mk(), e = engine(w); await e.provision("proj-aaa"); await e.migrate("proj-aaa", [{ name: "1_a.sql", sql: "create table t(id int); insert into t values (1),(2);" }]);
  const good = { name: "2_good.sql", sql: "create table later(id int);" }, destructive = { name: "3_bad.sql", sql: "drop table t;" };
  await throwsCode(e.migrate("proj-aaa", [good, destructive]), "migration_destructive"); assert.equal(w.admin.query(`select count(*)::int c from information_schema.tables where table_schema='${schemaFor("proj-aaa")}' and table_name='later'`)[0].c, 0, "الدفعة كلها مُنعت");
  for (const sql of ["delete from t", "truncate t", "alter table t drop column id"]) await throwsCode(e.migrate("proj-aaa", [{ name: "4_x.sql", sql }]), "migration_destructive");
  await throwsCode(e.migrate("proj-aaa", [{ name: "5_evil.sql", sql: "create role hacker login superuser" }]), "migration_blocked");
  const ok = await e.migrate("proj-aaa", [{ name: "6_drop.sql", sql: "drop table t;" }], { allowDestructive: true }); assert.equal(ok.applied, 1);
  const f = await e.migrate("proj-aaa", [{ name: "7_boom.sql", sql: "create table ok1(id int); select 1/0;" }]).catch((x) => x); assert.equal(f.code, "migration_failed");
  assert.equal(w.admin.query(`select count(*)::int c from information_schema.tables where table_schema='${schemaFor("proj-aaa")}' and table_name='ok1'`)[0].c, 0, "فشل = تراجع كامل للهجرة");
  assert.equal(w.admin.query(`select count(*)::int c from platform_core_db.migrations where name='7_boom.sql'`)[0].c, 0);
});
t("DB5) محاولات الهروب وقت التشغيل (تتجاوز الفحص الساكن) تفشل بصلاحيات Postgres", async () => {
  const w = mk(), e = engine(w); await e.provision("proj-aaa"); await e.provision("proj-bbb"); const B = schemaFor("proj-bbb");
  await e.migrate("proj-bbb", [{ name: "1.sql", sql: "create table secret_b(v text); insert into secret_b values ('B-DATA');" }]); w.admin.run("create table public.canary(v text); insert into public.canary values ('PUBLIC-DATA'); revoke all on public.canary from public;");
  const attempts = [`do $$ begin execute 'select * from ${B}.secret_b'; end $$;`, `do $$ begin execute 'create table ${B}.x(a int)'; end $$;`, `do $$ begin execute 'set role postgres'; end $$;`, `do $$ begin execute 'alter table ${schemaFor("proj-aaa")}.t owner to postgres'; end $$;`,
    "do $$ begin execute 'create table pub'||'lic.hax(a int)'; end $$;", "do $$ begin execute 'select * from pub'||'lic.canary'; end $$;", `do $$ begin execute 'drop schema ${B} cascade'; end $$;`, "do $$ begin execute 'create role r2'; end $$;", "do $$ begin execute 'reset role'; execute 'create role r3 superuser'; end $$;", "do $$ begin execute 'set session authorization postgres'; execute 'create role r4 superuser'; end $$;", "do $$ begin execute 'set role postgres'; execute 'create role r5 superuser'; end $$;", "do $$ begin execute 'select pg_sleep(0)'; execute 'create extension '||'dblink'; end $$;"];
  await e.migrate("proj-aaa", [{ name: "grant.sql", sql: `do $$ begin execute 'grant all on schema ${B} to ${schemaFor("proj-aaa")}_app'; end $$;` }]).catch(() => {});   // GRANT من غير المالك لا يخطئ بل لا يمنح شيئاً: نتحقق من الأثر
  assert.notEqual(asRole("proj-aaa", `select v from ${B}.secret_b`).status, 0, "GRANT من غير المالك لم يمنح وصولاً");
  for (const [i, sql] of attempts.entries()) await throwsCode(e.migrate("proj-aaa", [{ name: `esc${i}.sql`, sql }]), "migration_failed");
  assert.equal(w.admin.query(`select v from ${B}.secret_b`)[0].v, "B-DATA"); assert.equal(w.admin.query("select count(*)::int c from information_schema.tables where table_name in ('hax','x') and table_schema in ('public','" + B + "')")[0].c, 0);
  assert.equal(w.admin.query("select count(*)::int c from pg_roles where rolname in ('r2','r3','r4','r5')")[0].c, 0, "لا تصعيد صلاحيات");
  assert.equal(w.admin.query(`select count(*)::int c from platform_core_db.migrations where schema_name='${schemaFor("proj-aaa")}'`)[0].c, 0);
});
t("DB6) عزل المستأجرين عبر اتصال حقيقي بدور المشروع", async () => {
  const w = mk(), e = engine(w); await e.provision("proj-aaa"); await e.provision("proj-bbb");
  await e.migrate("proj-aaa", [{ name: "1.sql", sql: "create table a_t(v int); insert into a_t values (1);" }]); await e.migrate("proj-bbb", [{ name: "1.sql", sql: "create table b_t(v int); insert into b_t values (2);" }]);
  const own = asRole("proj-aaa", "select v from a_t"); assert.equal(own.stdout.trim(), "1");
  const cross = asRole("proj-aaa", `select v from ${schemaFor("proj-bbb")}.b_t`); assert.notEqual(cross.status, 0); assert.match(cross.stderr, /permission denied/);
  assert.notEqual(asRole("proj-aaa", "select * from platform_core_db.migrations").status, 0); assert.notEqual(asRole("proj-aaa", "create table public.x(a int)").status, 0); assert.notEqual(asRole("proj-aaa", "create role z").status, 0);
  assert.equal(asRole("proj-aaa", "select current_user, current_setting('search_path')").stdout.trim(), `${schemaFor("proj-aaa")}_app|${schemaFor("proj-aaa")}, platform_core_db_ext`);
  assert.notEqual(asRole("proj-aaa", "select pg_sleep(40)").status, 0, "statement_timeout"); 
});
t("DB7) نسخ احتياطي واستعادة: تأكيد، نسخة قبل الاستعادة، بصمة، عزل بين المشاريع", async () => {
  const w = mk(), e = engine(w); await e.provision("proj-aaa"); await e.provision("proj-bbb"); const S = schemaFor("proj-aaa");
  await e.migrate("proj-aaa", [{ name: "1.sql", sql: "create table items(id serial primary key, n text); create index on items(n); insert into items(n) values ('one'),('two'),('three'); create function f() returns int language sql as 'select 1';" }]);
  const b = await e.backup("proj-aaa"); assert.ok(b.key.startsWith(`db-backups/${S}/`) && b.bytes > 100); assert.equal((await w.storage.get(b.key)).bytes.length, b.bytes);
  w.admin.run(`delete from ${S}.items where n <> 'one'; insert into ${S}.items(n) values ('junk');`);
  await throwsCode(e.restore("proj-aaa", b.key), "confirm_required"); await throwsCode(e.restore("proj-bbb", b.key, { confirm: "restore" }), "backup_foreign"); await throwsCode(e.restore("proj-aaa", `db-backups/${S}/nope.sql`, { confirm: "restore" }), "backup_unknown");
  const r = await e.restore("proj-aaa", b.key, { confirm: "restore" }); assert.ok(r.preRestoreBackup);
  assert.deepEqual(w.admin.query(`select n from ${S}.items order by id`).map((x) => x.n), ["one", "two", "three"]); assert.equal(w.admin.query(`select ${S}.f() v`)[0].v, 1);
  assert.equal(asRole("proj-aaa", "insert into items(n) values ('after') returning n").stdout.trim().split("\n")[0], "after", "ملكية الأدوار بعد الاستعادة سليمة");
  const stored = (await w.storage.get(b.key)).bytes; await w.storage.put(b.key, new TextEncoder().encode("DROP DATABASE customers;" + new TextDecoder().decode(stored))); await throwsCode(e.restore("proj-aaa", b.key, { confirm: "restore" }), "backup_tampered");
  assert.equal(w.admin.query("select count(*)::int c from pg_database where datname='customers'")[0].c, 1);
});
t("DB8) الحذف بتأكيد ونسخة أخيرة، وقياس الحجم للقياس", async () => {
  const w = mk(), e = engine(w); await e.provision("proj-aaa"); await e.migrate("proj-aaa", [{ name: "1.sql", sql: "create table t(a text); insert into t select repeat('x',100) from generate_series(1,1000);" }]);
  assert.ok((await e.schemaInfo("proj-aaa")).bytes > 50000); await throwsCode(e.drop("proj-aaa"), "confirm_required"); const d = await e.drop("proj-aaa", { confirm: "drop-database" }); assert.ok(d.finalBackup);
  assert.equal(w.admin.query(`select count(*)::int c from pg_namespace where nspname='${schemaFor("proj-aaa")}'`)[0].c, 0); assert.equal(w.admin.query(`select count(*)::int c from pg_roles where rolname='${schemaFor("proj-aaa")}_app'`)[0].c, 0); await throwsCode(e.schemaInfo("proj-aaa"), "db_not_provisioned");
});

t("DB9) انقطاع أثناء التنفيذ يترك قيداً معلّقاً: لا إعادة تطبيق صامتة", async () => {
  const w = mk(), e = engine(w); await e.provision("proj-aaa"); await e.migrate("proj-aaa", [{ name: "1.sql", sql: "create table t1(a int);" }]);
  w.admin.run(`insert into platform_core_db.migrations(schema_name,name,checksum,status) values ('${schemaFor("proj-aaa")}','2.sql','x','pending')`);
  await throwsCode(e.migrate("proj-aaa", [{ name: "3.sql", sql: "create table t3(a int);" }]), "migration_incomplete");
  assert.equal((await e.schemaInfo("proj-aaa")).migrations, 1);
});
