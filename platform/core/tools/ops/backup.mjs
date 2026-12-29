#!/usr/bin/env node
/* نسخة احتياطية كاملة لمشروع SABYOR (قراءة فقط من المصدر): جداول public.* وplatform_core.* (بلا hub_secrets إلا بـ--include-secrets مع التشفير)،
   كائنات حاوية Storage «sites»، وحالة Core المحلية اختيارياً (--state-dir). المخرج أرشيف ZIP واحد (مشفّر AES-256-GCM إن وُجدت BACKUP_PASSPHRASE) في --out-dir
   (افتراضي scratchpad/ops-backup) ولا يُحفظ في Git. BACKUP_REQUIRE_ENCRYPTION=1 ⇒ يرفض الكتابة بلا تشفير.
   الاستعمال: node backup.mjs [--out-dir DIR] [--state-dir DIR] [--include-secrets] [--tables a.b,c.d]        البيئة: BACKUP_PASSPHRASE, BACKUP_REQUIRE_ENCRYPTION */
import { mkdirSync, writeFileSync, readdirSync, statSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { buildArchive, readArchive, packForWrite, DEFAULT_EXCLUDE_TABLES, sha256 } from "../../src/ops/backup.mjs";
import { liveBackend, REF, opt, flag, sql, bucketsToBackup } from "./lib.mjs";

const outDir = opt("--out-dir", "/tmp/claude-0/s/432743840413/scratchpad/ops-backup"), pass = process.env.BACKUP_PASSPHRASE || "", reqEnc = process.env.BACKUP_REQUIRE_ENCRYPTION === "1";
const t0 = Date.now(); const be = await liveBackend();
if (flag("--include-secrets") && !pass) { console.error("رفض: --include-secrets يتطلب BACKUP_PASSPHRASE."); process.exit(2); }
const exclude = new Set(flag("--include-secrets") ? [] : DEFAULT_EXCLUDE_TABLES);
const list = await sql("select t.table_schema s, t.table_name n, (select string_agg(a.attname, ',' order by array_position(i.indkey::int2[], a.attnum)) from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attnum=any(i.indkey) where i.indrelid=(quote_ident(t.table_schema)||'.'||quote_ident(t.table_name))::regclass and i.indisprimary) pk from information_schema.tables t where table_schema in ('public','platform_core') and table_type='BASE TABLE' order by 1,2");
const only = opt("--tables") ? new Set(opt("--tables").split(",")) : null; const tables = [];
for (const t of list) {
  const full = `${t.s}.${t.n}`; if (exclude.has(full) || (only && !only.has(full))) continue; const pk = t.pk ? t.pk.split(",") : null; const rows = [];
  for (let off = 0; ; off += 200) { const page = await sql(`select to_jsonb(x) as r from ${t.s}.${t.n} x order by to_jsonb(x)::text offset ${off} limit 200`); for (const p of page) rows.push(p.r); if (page.length < 200) break; }
  const [fp] = await sql(`select md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by to_jsonb(x)::text), '')) m from ${t.s}.${t.n} x`);
  tables.push({ schema: t.s, name: t.n, rows, dbMd5: fp.m, pk });
}
const objects = []; for (const b of bucketsToBackup) { for (const key of await be.storage.list("")) { const g = await be.storage.get(key); if (g) objects.push({ bucket: b, key, bytes: g.bytes, contentType: g.contentType }); } }
const state = []; const sd = opt("--state-dir"); if (sd) { const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f), st = statSync(p); return st.isDirectory() ? walk(p) : [p]; }); for (const p of walk(sd)) state.push({ path: relative(sd, p), bytes: new Uint8Array(readFileSync(p)) }); }
const { zip, manifest } = buildArchive({ ref: REF, tables, objects, state, meta: { tool: "sabyor-ops-backup/1", excludedTables: [...exclude] } });
readArchive(zip);   // تحقق ذاتي فوري: لا نكتب نسخة لا يمكن قراءتها (مثلاً مسار يعارض قيود ZIP)
const packed = packForWrite(zip, { passphrase: pass, requireEncryption: reqEnc });
mkdirSync(outDir, { recursive: true, mode: 0o700 }); const name = `sabyor-${REF.slice(0, 4)}-${manifest.createdAt.replace(/[:.]/g, "-")}.sbk${packed.encrypted ? ".enc" : ""}`; const path = join(outDir, name); writeFileSync(path, packed.bytes, { mode: 0o600 });
console.log(JSON.stringify({ ok: true, file: path, encrypted: packed.encrypted, sizeBytes: packed.bytes.length, archiveSha256: sha256(packed.bytes), createdAt: manifest.createdAt, counts: manifest.counts, tables: manifest.tables.map((t) => ({ table: t.table, rows: t.rows, dbMd5: t.dbMd5 })), tookMs: Date.now() - t0, note: "لا تُحفظ النسخة في Git؛ RPO = createdAt" }, null, 1));
