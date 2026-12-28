/* محرّك قاعدة البيانات المُدارة: مخطّط معزول لكل مشروع + دور مقيَّد، هجرات بدفتر وتجميد، منع التدميري، نسخ احتياطي/استعادة، اكتشاف المخطّط.
   لا يلمس قاعدة إدارة المنصة أبداً (حارس صريح). العزل: صلاحيات Postgres (دور المشروع مالك مخطّطه ولا يصل لغيره).
   حدّ معروف: في عنقود مشترك تظهر أسماء الكائنات الأخرى عبر pg_catalog (لا بياناتها)، ولا عزل للـCPU إلا statement_timeout وحدّ الاتصالات؛ العزل الأقوى = قاعدة/عنقود لكل مشروع (مرحلة Container Runtime). */
import { createHash, randomBytes } from "node:crypto";
import { CoreError } from "./errors.mjs";
import { splitStatements, rewritePublic, tokenize } from "./sqlscan.mjs";

const lit = (s) => { if (String(s).includes("\0")) throw new CoreError("bad_sql", "NUL"); return "'" + String(s).replace(/'/g, "''") + "'"; };
const ID_RE = /^p_[0-9a-f]{12}$/, ROLE_RE = /^p_[0-9a-f]{12}_app$/;
export const schemaFor = (project) => "p_" + createHash("sha256").update("sabyor-db|" + project).digest("hex").slice(0, 12);
const EXT_ALLOW = new Set(["pgcrypto", "uuid-ossp", "citext", "pg_trgm", "unaccent", "hstore", "btree_gin", "btree_gist"]);
const BLOCK = [
  ["role_management", /^(create|alter|drop) (role|user|group)\b/], ["alter_system", /^alter system\b/], ["set_role", /^(set|reset) (local |session )?(role|session authorization)\b/], ["schema_ddl", /^(create|alter|drop) schema\b/],
  ["copy_program_file", /^copy\b.*\b(program|to '|from '|to stdout|from stdin)/], ["fdw_server", /^(create|alter|drop) (server|foreign data wrapper|user mapping|foreign table)\b/], ["load", /^load\b/], ["language_ddl", /^create (or replace )?(trusted )?language\b/],
  ["unsafe_function_lang", /^create (or replace )?function\b.*\blanguage (c|internal|plpythonu|plpython3u|plperlu|pltclu)\b/], ["tablespace", /^(create|alter|drop) tablespace\b/], ["database_ddl", /^(create|alter|drop) database\b/],
  ["transaction_control", /^(commit|rollback|end|abort|begin|start transaction|savepoint|release|prepare transaction|set transaction|set constraints)\b/], ["reset_discard", /^(reset|discard)\b/],
  ["grant_to_named_role", /^(grant|revoke)\b.*\b(to|from) (?!public\b)[a-z_"]/], ["event_trigger", /^create event trigger\b/], ["publication", /^(create|alter|drop) (publication|subscription)\b/],
];
const BLOCK_REFS = [["platform_schema_ref", /\b(auth|storage|platform_core|platform_core_db|vault|extensions|supabase_functions|realtime)\s*\./], ["catalog_secrets", /\bpg_(authid|shadow|read_file|read_binary_file|ls_dir|stat_file)\b|\blo_(import|export)\b|\bdblink\b/]];
const DESTRUCTIVE = [
  ["drop_object", /^drop (table|view|materialized view|index|sequence|type|function|trigger|policy)\b/], ["truncate", /^truncate\b/], ["drop_cascade", /^drop\b.*\bcascade\b/], ["alter_drop_column", /^alter table\b.*\bdrop (column|constraint)\b/],
  ["delete_no_where", /^delete from [^ ]+( as [a-z_]+)?\s*$/], ["update_no_where", /^update [^ ]+ set\b(?!.*\bwhere\b)/], ["alter_column_type", /^alter table\b.*\balter column\b.*\btype\b/], ["rename_object", /^alter table\b.*\brename\b/],
];
export function analyzeMigration(sql) {
  const stmts = splitStatements(sql), blocked = [], destructive = [], warnings = [];
  if (tokenize(sql).some((p) => p.t === "code" && p.s.includes("\\"))) blocked.push({ code: "psql_metacommand", statement: 0 });
  if (Buffer.byteLength(sql) > 100000) blocked.push({ code: "migration_too_large", statement: 0 });
  stmts.forEach((s, i) => {
    for (const [code, re] of BLOCK) if (re.test(s.code)) blocked.push({ code, statement: i + 1 });
    for (const [code, re] of BLOCK_REFS) if (re.test(s.code) || re.test(s.text.toLowerCase().replace(/'[^']*'/g, "''"))) blocked.push({ code, statement: i + 1 });
    const ext = s.code.match(/^create extension (?:if not exists )?"?([a-z0-9_-]+)"?/); if (ext && !EXT_ALLOW.has(ext[1])) blocked.push({ code: "extension_not_allowed", statement: i + 1, name: ext[1] });
    for (const [code, re] of DESTRUCTIVE) if (re.test(s.code)) destructive.push({ code, statement: i + 1 });
    if (/^do\b/.test(s.code)) warnings.push({ code: "anonymous_block", statement: i + 1 }); if (/\bexecute\b/.test(s.code)) warnings.push({ code: "dynamic_sql", statement: i + 1 });
  });
  return { statements: stmts.length, blocked, destructive, warnings };
}

export function createDatabaseEngine({ admin, state, vault, storage, conn = {}, managementMarkers = ["saas_customers", "saas_sites"], now = () => Date.now(), managementDbNames = ["postgres"] }) {
  let guarded = false;
  const guard = () => { if (guarded) return; const cur = admin.query("select current_database() as d")[0].d; if (managementDbNames.includes(cur)) throw new CoreError("db_is_management", "قاعدة إدارة المنصة لا تُستعمل لبيانات العملاء"); const t = admin.query(`select table_name from information_schema.tables where table_schema='public' and table_name in (${managementMarkers.map(lit).join(",")})`); if (t.length) throw new CoreError("db_is_management", "هذه قاعدة إدارة المنصة (جداول saas_*)؛ استعمل قاعدة منفصلة للعملاء"); admin.run("create schema if not exists platform_core_db; create schema if not exists platform_core_db_ext; grant usage on schema platform_core_db_ext to public; create table if not exists platform_core_db.migrations(schema_name text not null, name text not null, checksum text not null, status text not null default 'applied', applied_at timestamptz not null default now(), primary key (schema_name, name)); create table if not exists platform_core_db.backups(schema_name text not null, key text primary key, sha256 text not null, bytes bigint not null, created_at timestamptz not null default now());"); guarded = true; };
  const info = async (project) => { const r = await state.get("db", project); if (!r) throw new CoreError("db_not_provisioned", "قاعدة المشروع غير مُجهَّزة"); return r; };
  const api = {
    schemaFor,
    /** يجهّز مخطّطاً ودوراً مقيَّداً، ويحفظ DATABASE_URL في الخزنة (مولَّد من المنصة). idempotent. */
    async provision(project, env = "production") {
      guard(); const S = schemaFor(project), R = S + "_app"; if (!ID_RE.test(S) || !ROLE_RE.test(R)) throw new CoreError("bad_project", "معرّف مشروع غير صالح");
      const cur = await state.get("db", project); const pass = cur ? null : randomBytes(24).toString("base64url");
      admin.run(`do $$ begin if not exists (select from pg_roles where rolname=${lit(R)}) then execute format('create role %I login password %L connection limit 10 nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls', ${lit(R)}, ${lit(pass || randomBytes(18).toString("hex"))}); end if; end $$;
        create schema if not exists ${S}; alter schema ${S} owner to ${R};
        alter role ${R} set search_path = ${S}, platform_core_db_ext; alter role ${R} set statement_timeout = '30s'; alter role ${R} set lock_timeout = '5s'; alter role ${R} set idle_in_transaction_session_timeout = '60s';
        revoke all on schema public from ${R};`);
      if (!cur) {
        await state.put("db", project, { schema: S, role: R, createdAt: now(), env });
        const host = conn.host || "localhost", port = conn.port || 5432, db = conn.db || "postgres";
        await vault.set(project, env, "DATABASE_URL", `postgresql://${R}:${encodeURIComponent(pass)}@${host}:${port}/${db}?options=-c%20search_path%3D${S}%2Cplatform_core_db_ext`, { by: "platform", generated: true });
      }
      return { schema: S, role: R, created: !cur };
    },
    async migrate(project, migrations, { allowDestructive = false } = {}) {
      guard(); const rec = await info(project), { schema: S, role: R } = rec, rows = admin.query(`select name, checksum, status from platform_core_db.migrations where schema_name=${lit(S)}`);
      const pend = rows.find((r) => r.status !== "applied"); if (pend) throw new CoreError("migration_incomplete", "هجرة سابقة بحالة غير مؤكدة (انقطاع أثناء التنفيذ)؛ تُراجَع يدوياً قبل المتابعة", { name: pend.name });
      const applied = new Map(rows.map((r) => [r.name, r.checksum]));
      const sorted = [...migrations].sort((a, b) => (a.name < b.name ? -1 : 1)), plan = [], report = [];
      for (const m of sorted) {
        if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,120}\.sql$/.test(m.name) || m.name.includes("..")) throw new CoreError("bad_migration_name", "اسم هجرة غير صالح", { name: m.name });
        const sum = createHash("sha256").update(m.sql).digest("hex");
        if (applied.has(m.name)) { if (applied.get(m.name) !== sum) throw new CoreError("migration_changed", "هجرة مُطبَّقة سابقاً تغيّر محتواها (تعديل هجرة منشورة ممنوع)", { name: m.name }); report.push({ name: m.name, status: "already_applied" }); continue; }
        const a = analyzeMigration(m.sql);
        if (a.blocked.length) throw new CoreError("migration_blocked", "الهجرة تحوي جملاً غير مسموحة في قاعدة معزولة", { name: m.name, blocked: a.blocked });
        if (a.destructive.length && !allowDestructive) throw new CoreError("migration_destructive", "الهجرة تحوي عمليات تدميرية؛ تتطلب موافقة صريحة allowDestructive", { name: m.name, destructive: a.destructive });
        const exts = [], body = [];
        for (const st of splitStatements(m.sql)) { const x = st.code.match(/^create extension (?:if not exists )?"?([a-z0-9_-]+)"?/); if (x && EXT_ALLOW.has(x[1])) exts.push(x[1]); else body.push(st.text); }
        plan.push({ ...m, sum, exts, sql: rewritePublic(body.join("\n"), S) });
      }
      const url = new URL((await vault.resolveForRuntime(project, rec.env, ["DATABASE_URL"])).env.DATABASE_URL), pass = decodeURIComponent(url.password), conn = admin.connectAs(R, pass);
      for (const m of plan) {                                                                                      // لا شيء يُنفَّذ قبل اجتياز تحليل كل الهجرات
        for (const x of m.exts) admin.run(`create extension if not exists "${x}" schema platform_core_db_ext;`);                 // الامتدادات المسموحة تُنشأ بواسطة المنصة (دور المشروع بلا صلاحية)
        admin.run(`insert into platform_core_db.migrations(schema_name,name,checksum,status) values (${lit(S)},${lit(m.name)},${lit(m.sum)},'pending');`);
        try { conn.runUntrusted(`begin; set local search_path = ${S}, platform_core_db_ext; ${m.sql}\n;\ncommit;`); }          // اتصال بهوية دور المشروع نفسه: لا SET ROLE ولا RESET ROLE ممكنان للتصعيد
        catch (e) { admin.run(`delete from platform_core_db.migrations where schema_name=${lit(S)} and name=${lit(m.name)} and status='pending';`); throw new CoreError("migration_failed", "فشل تنفيذ الهجرة؛ أُلغيت وحدها ولم تُسجَّل (الهجرات السابقة باقية)", { name: m.name, detail: String(e.message).slice(0, 200), applied: report.filter((r) => r.status === "applied").map((r) => r.name) }); }
        admin.run(`update platform_core_db.migrations set status='applied' where schema_name=${lit(S)} and name=${lit(m.name)};`);
        report.push({ name: m.name, status: "applied" });
      }
      return { schema: S, applied: report.filter((r) => r.status === "applied").length, report };
    },
    async schemaInfo(project) {
      guard(); const { schema: S } = await info(project), q = (s) => admin.query(s);
      const cols = q(`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema=${lit(S)} order by table_name, ordinal_position`);
      const fks = q(`select tc.table_name, kcu.column_name, ccu.table_name as ref_table, ccu.column_name as ref_column from information_schema.table_constraints tc join information_schema.key_column_usage kcu using (constraint_schema, constraint_name) join information_schema.constraint_column_usage ccu using (constraint_schema, constraint_name) where tc.constraint_type='FOREIGN KEY' and tc.table_schema=${lit(S)}`);
      const mig = q(`select name from platform_core_db.migrations where schema_name=${lit(S)} and status='applied' order by name`), size = q(`select coalesce(sum(pg_total_relation_size(c.oid)),0)::bigint as bytes from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=${lit(S)} and c.relkind in ('r','m','i','t')`)[0].bytes;
      const tables = {}; for (const c of cols) (tables[c.table_name] ??= []).push({ name: c.column_name, type: c.data_type, nullable: c.is_nullable === "YES", default: c.column_default });
      return { schema: S, tables, relations: fks, version: mig.length ? mig[mig.length - 1].name : null, migrations: mig.length, bytes: Number(size) };
    },
    async backup(project) {
      guard(); const { schema: S } = await info(project), bytes = admin.dump(S), sha = createHash("sha256").update(bytes).digest("hex"), key = `db-backups/${S}/${new Date(now()).toISOString().replace(/[:.]/g, "-")}.sql`;
      await storage.put(key, bytes, { contentType: "application/sql" }); admin.run(`insert into platform_core_db.backups(schema_name,key,sha256,bytes) values (${lit(S)},${lit(key)},${lit(sha)},${bytes.length})`); return { key, sha256: sha, bytes: bytes.length };
    },
    /** استعادة تستبدل محتوى المخطّط بالنسخة؛ تتطلب تأكيداً صريحاً، وتأخذ نسخة احتياطية تلقائية قبلها، وتتحقق من بصمة الملف. */
    async restore(project, key, { confirm } = {}) {
      guard(); const { schema: S, role: R } = await info(project); if (confirm !== "restore") throw new CoreError("confirm_required", "الاستعادة تستبدل بيانات المشروع؛ مرّر confirm:'restore'");
      if (!key.startsWith(`db-backups/${S}/`)) throw new CoreError("backup_foreign", "هذه النسخة ليست لهذا المشروع");
      const rec = admin.query(`select sha256 from platform_core_db.backups where schema_name=${lit(S)} and key=${lit(key)}`)[0]; if (!rec) throw new CoreError("backup_unknown", "نسخة غير مسجّلة");
      const got = await storage.get(key); if (!got) throw new CoreError("backup_missing", "ملف النسخة مفقود");
      if (createHash("sha256").update(got.bytes).digest("hex") !== rec.sha256) throw new CoreError("backup_tampered", "بصمة النسخة لا تطابق السجل؛ رُفضت");
      const pre = await api.backup(project);
      admin.run(`drop schema ${S} cascade;`); admin.run(new TextDecoder().decode(got.bytes).replace(/^CREATE SCHEMA .*$/m, `CREATE SCHEMA ${S};`));
      admin.run(`do $$ declare r record; begin alter schema ${S} owner to ${R};
        for r in select format('%I.%I', schemaname, tablename) q from pg_tables where schemaname=${lit(S)} loop execute 'alter table '||r.q||' owner to ${R}'; end loop;
        for r in select format('%I.%I', sequence_schema, sequence_name) q from information_schema.sequences where sequence_schema=${lit(S)} loop execute 'alter sequence '||r.q||' owner to ${R}'; end loop;
        for r in select format('%I.%I', schemaname, viewname) q from pg_views where schemaname=${lit(S)} loop execute 'alter view '||r.q||' owner to ${R}'; end loop;
        for r in select format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)) q from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=${lit(S)} loop execute 'alter function '||r.q||' owner to ${R}'; end loop; end $$;`);
      return { restored: key, preRestoreBackup: pre.key };
    },
    async drop(project, { confirm } = {}) { guard(); if (confirm !== "drop-database") throw new CoreError("confirm_required", "الحذف نهائي؛ مرّر confirm:'drop-database'"); const { schema: S, role: R } = await info(project); const b = await api.backup(project); admin.run(`drop schema ${S} cascade; delete from platform_core_db.migrations where schema_name=${lit(S)};`); admin.run(`do $$ begin if exists (select from pg_roles where rolname=${lit(R)}) then execute 'drop role ${R}'; end if; end $$;`); await state.delete("db", project); return { dropped: S, finalBackup: b.key }; },
  };
  return api;
}
