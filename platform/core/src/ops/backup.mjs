/* مكتبة النسخ الاحتياطي والاستعادة (نقية قدر الإمكان؛ الشبكة عبر «backend» محقون ⇒ قابلة للاختبار بلا خدمات).
   الأرشيف: ZIP واحد (manifest.json يُكتب آخراً) يضم  tables/<schema>.<table>.json  وstorage/<bucket>/<key>  وstate/<مسار>؛ لكل ملف sha256 في البيان.
   التشفير الاختياري: AES-256-GCM بمفتاح مشتق scrypt من كلمة سر (تُقرأ من البيئة، لا تُخزَّن). BACKUP_REQUIRE_ENCRYPTION=1 ⇒ رفض الكتابة بلا تشفير.
   الاستعادة: dry-run افتراضياً؛ التطبيق يتطلب confirm == ref المشروع؛ استعادة موقع واحد تمرّ عبر RPC الرسمية لحافة SABYOR (لا كتابة مباشرة فوق حراس القاعدة). */
import { createHash, randomBytes, scryptSync, createCipheriv, createDecipheriv } from "node:crypto";
import { buildZip } from "../siteengine/zipwrite.mjs";
import { readZip } from "../zip.mjs";
import { CoreError } from "../errors.mjs";

export const FORMAT = "sabyor-backup/1";
const MAGIC = Buffer.from("SBKENC1\0");
const FORBIDDEN_REFS = new Set(["qvdaiundlkfbmjlummni"]);                 // ALYSSUM: لا نسخ ولا استعادة
export const DEFAULT_EXCLUDE_TABLES = Object.freeze(["public.hub_secrets"]);   // أسرار: لا تُنسخ إلا بـ includeSecrets مع التشفير
const sha256 = (b) => createHash("sha256").update(b).digest("hex");
const md5 = (b) => createHash("md5").update(b).digest("hex");
const enc = new TextEncoder(), dec = new TextDecoder();
const BIG = { maxZipBytes: 4 * 1024 ** 3, maxEntries: 200000, maxHardEntries: 400000, maxFileBytes: 1024 ** 3, maxTotalBytes: 4 * 1024 ** 3, maxRatio: 100000, maxPathLen: 600, maxSegmentLen: 250 };

// ---------- التشفير ----------
export const isEncrypted = (b) => b.length > MAGIC.length + 44 && Buffer.from(b.subarray(0, MAGIC.length)).equals(MAGIC);
export function encrypt(bytes, passphrase) {
  if (!passphrase || String(passphrase).length < 12) throw new CoreError("backup_bad_passphrase", "كلمة سر التشفير قصيرة (≥ 12 محرفاً)");
  const salt = randomBytes(16), iv = randomBytes(12), key = scryptSync(String(passphrase), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
  const c = createCipheriv("aes-256-gcm", key, iv); c.setAAD(MAGIC); const ct = Buffer.concat([c.update(Buffer.from(bytes)), c.final()]);
  return new Uint8Array(Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), ct]));
}
export function decrypt(bytes, passphrase) {
  if (!isEncrypted(bytes)) throw new CoreError("backup_not_encrypted", "الملف غير مشفّر بهذا التنسيق");
  const b = Buffer.from(bytes), o = MAGIC.length, salt = b.subarray(o, o + 16), iv = b.subarray(o + 16, o + 28), tag = b.subarray(o + 28, o + 44), ct = b.subarray(o + 44);
  try { const key = scryptSync(String(passphrase || ""), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }); const d = createDecipheriv("aes-256-gcm", key, iv); d.setAAD(MAGIC); d.setAuthTag(tag); return new Uint8Array(Buffer.concat([d.update(ct), d.final()])); }
  catch { throw new CoreError("backup_decrypt_failed", "كلمة السر خاطئة أو الملف تالف/معدَّل"); }
}
/** يقرّر هل يجوز كتابة النسخة كما هي (السياسة: BACKUP_REQUIRE_ENCRYPTION=1 ⇒ التشفير إلزامي). */
export function packForWrite(zipBytes, { passphrase = "", requireEncryption = false } = {}) {
  if (requireEncryption && !passphrase) throw new CoreError("backup_encryption_required", "BACKUP_REQUIRE_ENCRYPTION=1: لا كتابة بلا تشفير (عيّن BACKUP_PASSPHRASE)");
  return passphrase ? { bytes: encrypt(zipBytes, passphrase), encrypted: true } : { bytes: zipBytes, encrypted: false };
}
export function unpack(bytes, { passphrase = "" } = {}) { return isEncrypted(bytes) ? decrypt(bytes, passphrase) : bytes; }

// ---------- الأرشيف ----------
/** tables: [{schema,name,rows:[…],dbMd5,pk}] ؛ objects: [{bucket,key,bytes:Uint8Array,contentType}] ؛ state: [{path,bytes}] */
export function buildArchive({ ref, tables = [], objects = [], state = [], meta = {}, now = () => new Date() }) {
  if (!ref || FORBIDDEN_REFS.has(ref)) throw new CoreError("backup_forbidden_ref", "مرجع مشروع ممنوع أو غير محدد");
  const files = new Map(), entries = []; const add = (path, bytes, extra = {}) => { const u = bytes instanceof Uint8Array ? bytes : enc.encode(String(bytes)); files.set(path, u); entries.push({ path, bytes: u.length, sha256: sha256(u), ...extra }); };
  const tm = [];
  for (const t of tables) { const json = JSON.stringify(t.rows); add(`tables/${t.schema}.${t.name}.json`, json, { kind: "table" }); tm.push({ table: `${t.schema}.${t.name}`, rows: t.rows.length, dbMd5: t.dbMd5 || null, jsMd5: md5(json), pk: t.pk || null }); }
  for (const o of objects) add(`storage/${o.bucket}/${o.key}`, o.bytes, { kind: "object", bucket: o.bucket, key: o.key, contentType: o.contentType || "application/octet-stream" });
  for (const s of state) add(`state/${s.path}`, s.bytes, { kind: "state" });
  const manifest = { format: FORMAT, createdAt: now().toISOString(), ref, tables: tm, counts: { tables: tables.length, rows: tables.reduce((a, t) => a + t.rows.length, 0), objects: objects.length, objectBytes: objects.reduce((a, o) => a + o.bytes.length, 0), state: state.length }, entries, meta };
  files.set("manifest.json", enc.encode(JSON.stringify(manifest, null, 1)));
  return { zip: buildZip(files), manifest };
}
/** يقرأ ويتحقق: كل ملف موجود وsha256 مطابق وعدد الصفوف/الكائنات مطابق. يرمي backup_corrupt عند أي خلل. */
export function readArchive(zipBytes) {
  let files; try { files = readZip(zipBytes, BIG).files; } catch (e) { throw new CoreError("backup_corrupt", "أرشيف النسخة تالف: " + (e.message || e.code)); }
  const mb = files.get("manifest.json"); if (!mb) throw new CoreError("backup_corrupt", "manifest.json مفقود");
  let m; try { m = JSON.parse(dec.decode(mb)); } catch { throw new CoreError("backup_corrupt", "manifest.json غير صالح"); }
  if (m.format !== FORMAT) throw new CoreError("backup_corrupt", "تنسيق غير مدعوم: " + m.format);
  for (const e of m.entries || []) { const u = files.get(e.path); if (!u) throw new CoreError("backup_corrupt", "ملف مفقود: " + e.path); if (u.length !== e.bytes || sha256(u) !== e.sha256) throw new CoreError("backup_corrupt", "sha256 لا يطابق: " + e.path); }
  const extra = [...files.keys()].filter((k) => k !== "manifest.json" && !(m.entries || []).some((e) => e.path === k)); if (extra.length) throw new CoreError("backup_corrupt", "ملفات غير مُدرجة في البيان: " + extra[0]);
  const tables = new Map(); for (const t of m.tables || []) { const rows = JSON.parse(dec.decode(files.get(`tables/${t.table}.json`))); if (rows.length !== t.rows) throw new CoreError("backup_corrupt", `عدد صفوف ${t.table} لا يطابق`); tables.set(t.table, rows); }
  return { manifest: m, files, tables };
}

// ---------- استعادة موقع واحد ----------
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const dq = (s) => { for (let i = 0; i < 20; i++) { const tag = "q" + randomBytes(5).toString("hex"); if (!String(s).includes(`$${tag}$`)) return tag; } throw new CoreError("backup_bad_data", "تعذّر اختيار فاصل آمن"); };
/** INSERT … FROM jsonb_populate_recordset للصفوف (آمن من الحقن: JSON داخل علامة اقتباس بدولار بوسم عشوائي لا يظهر في البيانات). */
export function insertSql(table, rows, { pk = null, onConflict = "nothing" } = {}) {
  const json = JSON.stringify(rows), tag = dq(json); const [sch, tbl] = table.split("."); if (!/^[a-z_][a-z0-9_]*$/.test(sch) || !/^[a-z_][a-z0-9_]*$/.test(tbl)) throw new CoreError("backup_bad_data", "اسم جدول غير صالح");
  for (const r of rows) for (const k of Object.keys(r)) if (!/^[a-z_][a-z0-9_]*$/.test(k)) throw new CoreError("backup_bad_data", "اسم عمود غير صالح");
  for (const k of pk || []) if (!/^[a-z_][a-z0-9_]*$/.test(k)) throw new CoreError("backup_bad_data", "اسم مفتاح غير صالح");
  const oc = !pk ? "" : onConflict === "update" ? ` on conflict (${pk.join(",")}) do update set ${Object.keys(rows[0]).filter((k) => !pk.includes(k)).map((k) => `${k} = excluded.${k}`).join(", ")}` : ` on conflict (${pk.join(",")}) do nothing`;
  return `insert into ${sch}.${tbl} select * from jsonb_populate_recordset(null::${sch}.${tbl}, $${tag}$${json}$${tag}$::jsonb)${oc}`;
}
const stripVolatile = (r) => { const o = { ...r }; delete o.updated_at; delete o.source; return o; };
const same = (a, b) => JSON.stringify(Object.fromEntries(Object.entries(a).sort())) === JSON.stringify(Object.fromEntries(Object.entries(b).sort()));

/** يخطّط استعادة موقع من الأرشيف دون كتابة. يرجع الخطوات والتحذيرات. */
export function planSiteRestore(arch, site) {
  const sites = arch.tables.get("public.saas_sites") || []; const row = sites.find((s) => s.id === site || s.sub === site); if (!row) throw new CoreError("backup_site_not_found", "الموقع غير موجود في النسخة");
  const binds = (arch.tables.get("platform_core.edge_bind") || []).filter((b) => b.site_id === row.id); const project = binds[0]?.project || null;
  const versions = project ? (arch.tables.get("platform_core.edge_versions") || []).filter((v) => v.project === project) : [];
  const live = project ? (arch.tables.get("platform_core.edge_live") || []).find((l) => l.project === project) || null : null;
  const restorable = versions.filter((v) => v.status === "staged" || v.status === "published").sort((a, b) => String(a.published_at || a.created_at).localeCompare(String(b.published_at || b.created_at)));
  const objs = arch.manifest.entries.filter((e) => e.kind === "object" && e.bucket === "sites" && project && e.key.startsWith(project + "/v/"));
  const warnings = []; for (const v of restorable) { const n = objs.filter((o) => o.key.startsWith(`${project}/v/${v.version}/`)).length; if (n !== v.files + 1) warnings.push(`الإصدار ${v.version}: ${n} كائناً في النسخة مقابل ${v.files + 1} متوقعاً`); }
  // ترتيب التفعيل: كل المنشورة غير (السابق/الحالي) بترتيب النشر، ثم السابق، ثم الحالي ⇒ ينتهي المؤشر (version, prev) كما في النسخة
  const pubs = restorable.filter((v) => v.status === "published" && (!live || (v.version !== live.version && v.version !== live.prev_version))).map((v) => v.version);
  const order = live ? [...pubs, ...(live.prev_version ? [live.prev_version] : []), live.version] : pubs;
  return { row, project, bind: binds[0] || null, versions: restorable, live, objects: objs, activateOrder: order, warnings, steps: [`insert saas_sites ${row.id} (إن لم يوجد)`, project ? `core_edge_bind(${project})` : "(لا ربط حافة)", ...restorable.map((v) => `register+upload+complete ${v.version} (${v.files} ملف، ${v.bytes}B، ${v.status})`), ...order.map((v) => `core_set_live ${v}`), ...(row.status !== "active" ? [`status ← ${row.status}`] : [])] };
}

/** ينفّذ استعادة موقع. backend: { sql(query)→rows, rpc(name,args)→json, storage:{put,get,list} }. لا يكتب شيئاً بلا apply وconfirm==ref. */
export async function restoreSite(arch, site, backend, { apply = false, confirm = "", ref } = {}) {
  if (!ref || FORBIDDEN_REFS.has(ref)) throw new CoreError("backup_forbidden_ref", "مرجع ممنوع"); if (ref !== arch.manifest.ref) throw new CoreError("backup_wrong_project", `النسخة لمشروع ${arch.manifest.ref} لا ${ref}`);
  const plan = planSiteRestore(arch, site); const report = { plan: plan.steps, warnings: plan.warnings, applied: false, actions: [], verify: null };
  if (!apply) return report;
  if (confirm !== ref) throw new CoreError("backup_confirm_required", "التطبيق يتطلب --confirm=<ref المشروع>");
  const { row, project } = plan, act = (x) => report.actions.push(x);
  const exists = (await backend.sql(`select id from public.saas_sites where id = ${q(row.id)}`)).length > 0;
  if (!exists) { const r = { ...row, status: "active", source: plan.bind?.legacy_source ?? null }; await backend.sql(insertSql("public.saas_sites", [r], { pk: ["id"] })); act("saas_sites: أُدرج الصف"); } else act("saas_sites: الصف موجود (لم يُمسّ)");
  if (project) {
    const cur = (await backend.sql(`select project from platform_core.edge_bind where project = ${q(project)}`)).length > 0; if (!cur) { await backend.rpc("core_edge_bind", { p_project: project, p_site: row.id, p_actor: "restore" }); act("core_edge_bind"); }
    for (const v of plan.versions) {
      const have = await backend.sql(`select status from platform_core.edge_versions where project = ${q(project)} and version = ${q(v.version)}`);
      if (have[0] && (have[0].status === "staged" || have[0].status === "published")) { act(`إصدار ${v.version}: موجود (${have[0].status})`); continue; }
      await backend.rpc("core_edge_register", { p_project: project, p_version: v.version, p_files: v.files, p_bytes: v.bytes, p_max_file: v.max_file, p_manifest_sha: v.manifest_sha });
      const mine = plan.objects.filter((o) => o.key.startsWith(`${project}/v/${v.version}/`)); const manifestKey = `${project}/v/${v.version}/.deploy.json`;
      for (const o of mine.sort((a, b) => (a.key === manifestKey) - (b.key === manifestKey))) await backend.storage.put(o.key, arch.files.get(o.path), { contentType: o.contentType });      // البيان آخراً كما يفعل الناشر
      await backend.rpc("core_edge_complete", { p_project: project, p_version: v.version }); act(`إصدار ${v.version}: سُجّل ورُفع (${mine.length} كائن) وأُكمل`);
    }
    for (const v of plan.activateOrder) { await backend.rpc("core_set_live", { p_project: project, p_version: v, p_actor: "restore" }); act(`core_set_live ${v}`); }
  }
  if (row.status !== "active") { await backend.sql(`update public.saas_sites set status = ${q(row.status)} where id = ${q(row.id)}`); act("status أُعيد: " + row.status); }
  report.applied = true; report.verify = await verifySite(arch, plan, backend); return report;
}
/** تحقق ما بعد الاستعادة: الصف، الإصدارات، المؤشر، وsha256 لكل كائن من التخزين الحيّ. */
export async function verifySite(arch, plan, backend) {
  const checks = []; const ck = (name, ok, extra = "") => checks.push({ name, ok: !!ok, ...(extra ? { extra } : {}) });
  const [row] = await backend.sql(`select to_jsonb(s) as r from public.saas_sites s where id = ${q(plan.row.id)}`); ck("saas_sites: الصف مطابق (عدا updated_at/source)", row && same(stripVolatile(row.r), stripVolatile(plan.row)));
  if (plan.project) {
    const vs = await backend.sql(`select to_jsonb(v) as r from platform_core.edge_versions v where project = ${q(plan.project)}`);
    for (const v of plan.versions) { const got = vs.find((x) => x.r.version === v.version)?.r; ck(`edge_versions ${v.version}: files/bytes/manifest_sha`, got && got.files === v.files && Number(got.bytes) === Number(v.bytes) && got.manifest_sha === v.manifest_sha && (got.status === "published" || got.status === "staged"), got?.status); }
    const [lv] = await backend.sql(`select version, prev_version from platform_core.edge_live where project = ${q(plan.project)}`); if (plan.live) ck("edge_live: version/prev مطابقان", lv && lv.version === plan.live.version && (lv.prev_version ?? null) === (plan.live.prev_version ?? null), lv ? `${lv.version}/${lv.prev_version}` : "لا مؤشر");
    const [src] = await backend.sql(`select source from public.saas_sites where id = ${q(plan.row.id)}`); if (plan.live) ck("saas_sites.source = core:<project>:<version>", src?.source === `core:${plan.project}:${plan.live.version}`, src?.source);
    let bad = 0; for (const o of plan.objects) { const g = await backend.storage.get(o.key); if (!g || sha256(g.bytes) !== o.sha256) bad++; } ck(`كائنات التخزين (${plan.objects.length}): sha256 مطابق`, bad === 0, bad ? bad + " مختلف" : "");
  }
  return { ok: checks.every((c) => c.ok), checks };
}
export { sha256, md5 };
