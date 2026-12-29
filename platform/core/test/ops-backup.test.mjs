/* النسخ الاحتياطي والاستعادة (محلياً، بلا شبكة): تشفير، أرشيف، تحقق، رفض، استعادة موقع بخلفية مُحاكاة تحاكي قواعد حافة SABYOR. */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildZip } from "../src/siteengine/zipwrite.mjs";
import { encrypt, decrypt, isEncrypted, packForWrite, unpack, buildArchive, readArchive, insertSql, planSiteRestore, restoreSite, verifySite, sha256 } from "../src/ops/backup.mjs";

const REF = "qsbhblhzhjbyufnzqhqo", enc = new TextEncoder(), dec = new TextDecoder(), code = async (f) => { try { await f(); return null; } catch (e) { return e.code || e.message; } };
const SITE = { id: "11111111-2222-4333-8444-555555555555", name: "موقع", sub: "bk-test1", status: "active", lifecycle_managed: true, source: "core:bk-test1:v1abc-00000002", created_at: "2026-12-29T00:00:00+00:00", updated_at: "2026-12-29T00:01:00+00:00" };
const V = (n, st, files, bytes, pub) => ({ project: "bk-test1", version: n, status: st, files, bytes, max_file: 10, manifest_sha: createHash("sha256").update(n).digest("hex"), created_at: pub, completed_at: pub, published_at: st === "published" ? pub : null, purged_at: null });
const V1 = "v1abc-00000001", V2 = "v1abc-00000002";
function fixture() {
  const objs = []; for (const [v, tag] of [[V1, "one"], [V2, "two"]]) { objs.push({ bucket: "sites", key: `bk-test1/v/${v}/index.html`, bytes: enc.encode("<h1>" + tag + "</h1>"), contentType: "text/html" }); objs.push({ bucket: "sites", key: `bk-test1/v/${v}/.deploy.json`, bytes: enc.encode("{}"), contentType: "application/json" }); }
  const tables = [{ schema: "public", name: "saas_sites", rows: [SITE, { ...SITE, id: "99999999-2222-4333-8444-555555555555", sub: "other", source: null }], dbMd5: "x", pk: ["id"] },
    { schema: "platform_core", name: "edge_bind", rows: [{ project: "bk-test1", site_id: SITE.id, legacy_source: null, bound_at: "t" }], pk: ["project"] },
    { schema: "platform_core", name: "edge_versions", rows: [V(V1, "published", 1, 10, "2026-12-29T00:00:10Z"), V(V2, "published", 1, 10, "2026-12-29T00:00:20Z")], pk: ["project", "version"] },
    { schema: "platform_core", name: "edge_live", rows: [{ project: "bk-test1", version: V2, prev_version: V1, seq: 2, updated_at: "t" }], pk: ["project"] }];
  return buildArchive({ ref: REF, tables, objects: objs, now: () => new Date("2026-12-29T01:00:00Z") });
}
// خلفية مُحاكاة بالدلالات الأساسية لقاعدة الحافة (تسجيل ← رفع ← إكمال ← تفعيل)
function fakeBackend({ preexisting = false } = {}) {
  const db = { sites: new Map(), bind: new Map(), versions: new Map(), live: new Map() }, log = [], store = new Map();
  if (preexisting) db.sites.set(SITE.id, { ...SITE });
  const rowsOf = (sqlText) => { const m = /\$(q[0-9a-f]+)\$([\s\S]*?)\$\1\$/.exec(sqlText); return m ? JSON.parse(m[2]) : []; };
  return { db, log, store,
    async sql(q) { log.push(["sql", q.slice(0, 60)]);
      if (/^insert into public\.saas_sites/.test(q)) { for (const r of rowsOf(q)) db.sites.set(r.id, { ...r }); return []; }
      if (/^select id from public\.saas_sites/.test(q)) { const id = /'([^']+)'/.exec(q)[1]; return db.sites.has(id) ? [{ id }] : []; }
      if (/^select project from platform_core\.edge_bind/.test(q)) { const p = /'([^']+)'/.exec(q)[1]; return db.bind.has(p) ? [{ project: p }] : []; }
      if (/^select status from platform_core\.edge_versions/.test(q)) { const [, p, v] = /'([^']+)'.*'([^']+)'/.exec(q); const x = db.versions.get(p + "|" + v); return x ? [{ status: x.status }] : []; }
      if (/^update public\.saas_sites set status/.test(q)) { const [, st, id] = /'([^']+)'.*'([^']+)'/.exec(q); db.sites.get(id).status = st; return []; }
      if (/to_jsonb\(s\) as r from public\.saas_sites/.test(q)) { const id = /'([^']+)'/.exec(q)[1]; return db.sites.has(id) ? [{ r: db.sites.get(id) }] : []; }
      if (/to_jsonb\(v\) as r from platform_core\.edge_versions/.test(q)) return [...db.versions.values()].map((r) => ({ r }));
      if (/select version, prev_version from platform_core\.edge_live/.test(q)) { const p = /'([^']+)'/.exec(q)[1]; const l = db.live.get(p); return l ? [{ version: l.version, prev_version: l.prev_version }] : []; }
      if (/^select source from public\.saas_sites/.test(q)) { const id = /'([^']+)'/.exec(q)[1]; return [{ source: db.sites.get(id)?.source }]; }
      throw new Error("sql غير متوقع: " + q.slice(0, 80)); },
    async rpc(n, a) { log.push([n, a.p_version || a.p_project]);
      if (n === "core_edge_bind") { const s = db.sites.get(a.p_site); if (!s || s.status !== "active") throw new Error("edge:site_inactive"); db.bind.set(a.p_project, a.p_site); return { ok: true }; }
      if (n === "core_edge_register") { if (!db.bind.has(a.p_project)) throw new Error("edge:unbound"); db.versions.set(a.p_project + "|" + a.p_version, { project: a.p_project, version: a.p_version, status: "staging", files: a.p_files, bytes: a.p_bytes, max_file: a.p_max_file, manifest_sha: a.p_manifest_sha }); return {}; }
      if (n === "core_edge_complete") { const v = db.versions.get(a.p_project + "|" + a.p_version); const have = [...store.keys()].filter((k) => k.startsWith(`${a.p_project}/v/${a.p_version}/`)); if (have.length !== v.files + 1) throw new Error("edge:incomplete"); v.status = "staged"; return {}; }
      if (n === "core_set_live") { const v = db.versions.get(a.p_project + "|" + a.p_version); if (!v || !["staged", "published"].includes(v.status)) throw new Error("edge:not_complete"); v.status = "published"; const cur = db.live.get(a.p_project); db.live.set(a.p_project, { project: a.p_project, version: a.p_version, prev_version: cur ? cur.version : null }); const s = db.sites.get(db.bind.get(a.p_project)); s.source = `core:${a.p_project}:${a.p_version}`; return {}; }
      throw new Error("rpc غير متوقع " + n); },
    storage: { async put(k, b) { log.push(["put", k]); const m = /^([^/]+)\/v\/([^/]+)\/(.+)$/.exec(k); const v = m && db.versions.get(m[1] + "|" + m[2]); if (!v || v.status !== "staging") throw new Error("حارس: الكتابة خارج staging"); store.set(k, { bytes: new Uint8Array(b) }); }, async get(k) { return store.get(k) || null; } },
  };
}

test("تشفير AES-256-GCM: ذهاب وإياب، رفض كلمة خاطئة/عبث/قصيرة، وسياسة الإلزام", () => {
  const data = enc.encode("بيانات حساسة ".repeat(100)), pw = "correct horse battery staple";
  const e = encrypt(data, pw); assert.ok(isEncrypted(e)); assert.ok(!Buffer.from(e).includes(Buffer.from("بيانات"))); assert.deepEqual(decrypt(e, pw), data);
  assert.equal(code(() => decrypt(e, "wrong-password-xx")) instanceof Promise, true);
  assert.throws(() => decrypt(e, "wrong-password-xx"), /كلمة السر خاطئة/); const t = Buffer.from(e); t[t.length - 5] ^= 1; assert.throws(() => decrypt(new Uint8Array(t), pw), /تالف|خاطئة/);
  const t2 = Buffer.from(e); t2[10] ^= 1; assert.throws(() => decrypt(new Uint8Array(t2), pw)); assert.throws(() => encrypt(data, "short"), /قصيرة/);
  assert.notDeepEqual(Buffer.from(encrypt(data, pw)), Buffer.from(e), "ملح/IV عشوائيان");
  assert.throws(() => packForWrite(data, { passphrase: "", requireEncryption: true }), /لا كتابة بلا تشفير/); assert.equal(packForWrite(data, { passphrase: "", requireEncryption: false }).encrypted, false);
  const p = packForWrite(data, { passphrase: pw, requireEncryption: true }); assert.equal(p.encrypted, true); assert.deepEqual(unpack(p.bytes, { passphrase: pw }), data); assert.deepEqual(unpack(data), data);
});

test("الأرشيف: بناء/قراءة/تحقق sha256 وعدد الصفوف، ورفض التلف والإضافات والمرجع الممنوع", () => {
  const { zip, manifest } = fixture(); const a = readArchive(zip); assert.equal(a.manifest.ref, REF); assert.equal(manifest.counts.objects, 4); assert.equal(a.tables.get("public.saas_sites").length, 2); assert.equal(dec.decode(a.files.get("storage/sites/bk-test1/v/" + V2 + "/index.html")), "<h1>two</h1>");
  assert.throws(() => buildArchive({ ref: "qvdaiundlkfbmjlummni", tables: [] }), /ممنوع/); assert.throws(() => buildArchive({ ref: "", tables: [] }));
  const f = new Map([...readArchive(zip).files]); f.set("storage/sites/bk-test1/v/" + V2 + "/index.html", enc.encode("<h1>EVIL</h1>")); assert.throws(() => readArchive(buildZip(f)), /sha256 لا يطابق/);
  const g = new Map([...readArchive(zip).files]); g.set("extra.txt", enc.encode("x")); assert.throws(() => readArchive(buildZip(g)), /غير مُدرجة/);
  const h = new Map([...readArchive(zip).files]); h.delete("tables/public.saas_sites.json"); assert.throws(() => readArchive(buildZip(h)), /مفقود/);
  const i = new Map([...readArchive(zip).files]); i.delete("manifest.json"); assert.throws(() => readArchive(buildZip(i)), /manifest/); assert.throws(() => readArchive(new Uint8Array([1, 2, 3, 4])), /تالف/);
  const z = Buffer.from(zip); z[Math.floor(z.length / 2)] ^= 0xff; assert.throws(() => readArchive(new Uint8Array(z)), /تالف|لا يطابق|مفقود|غير/);
});

test("insertSql: حقن SQL مستحيل (JSON داخل علامة دولار عشوائية) ورفض أسماء غير صالحة", () => {
  const evil = [{ id: "1", name: "x'); drop table public.saas_sites; --", note: "$q1$ $$ $tag$" }];
  const s = insertSql("public.saas_sites", evil, { pk: ["id"] }); const tag = /\$(q[0-9a-f]{10})\$/.exec(s)[1]; assert.ok(!JSON.stringify(evil).includes("$" + tag + "$")); assert.match(s, /^insert into public\.saas_sites select \* from jsonb_populate_recordset\(null::public\.saas_sites, \$q/); assert.match(s, /on conflict \(id\) do nothing$/);
  assert.match(insertSql("public.t", [{ id: 1, a: 2 }], { pk: ["id"], onConflict: "update" }), /do update set a = excluded\.a$/);
  assert.throws(() => insertSql("public.saas_sites; drop", [{ a: 1 }]), /غير صالح/); assert.throws(() => insertSql("public.t", [{ "a;drop": 1 }]), /عمود غير صالح/); assert.throws(() => insertSql("public.t", [{ a: 1 }], { pk: ["id) --"] }), /مفتاح غير صالح/);
});

test("planSiteRestore: ترتيب التفعيل (السابق ثم الحالي) وتحذير عند نقص الكائنات", () => {
  const { zip } = fixture(); const a = readArchive(zip), p = planSiteRestore(a, "bk-test1"); assert.equal(p.project, "bk-test1"); assert.deepEqual(p.activateOrder, [V1, V2]); assert.equal(p.versions.length, 2); assert.equal(p.warnings.length, 0); assert.equal(planSiteRestore(a, SITE.id).row.id, SITE.id);
  assert.throws(() => planSiteRestore(a, "nope"), /غير موجود في النسخة/);
  const f = new Map(a.files); const m = JSON.parse(dec.decode(f.get("manifest.json"))); const k = "storage/sites/bk-test1/v/" + V1 + "/index.html"; f.delete(k); m.entries = m.entries.filter((e) => e.path !== k); f.set("manifest.json", enc.encode(JSON.stringify(m))); assert.equal(planSiteRestore(readArchive(buildZip(f)), "bk-test1").warnings.length, 1);
});

test("restoreSite: dry-run لا يكتب؛ التطبيق يرفض بلا confirm/مشروع خاطئ/ALYSSUM؛ ثم يستعيد ويتحقق", async () => {
  const { zip } = fixture(); const a = readArchive(zip);
  let be = fakeBackend(); const dry = await restoreSite(a, "bk-test1", be, { ref: REF }); assert.equal(dry.applied, false); assert.equal(be.log.length, 0); assert.ok(dry.plan.length >= 5);
  assert.equal(await code(() => restoreSite(a, "bk-test1", be, { apply: true, confirm: "", ref: REF })), "backup_confirm_required"); assert.equal(await code(() => restoreSite(a, "bk-test1", be, { apply: true, confirm: "wrong", ref: REF })), "backup_confirm_required");
  assert.equal(await code(() => restoreSite(a, "bk-test1", be, { apply: true, confirm: "abcdefghijklmnopqrst", ref: "abcdefghijklmnopqrst" })), "backup_wrong_project"); assert.equal(await code(() => restoreSite(a, "bk-test1", be, { apply: true, confirm: "qvdaiundlkfbmjlummni", ref: "qvdaiundlkfbmjlummni" })), "backup_forbidden_ref"); assert.equal(be.log.length, 0, "لا أثر لأي رفض");
  const r = await restoreSite(a, "bk-test1", be, { apply: true, confirm: REF, ref: REF }); assert.equal(r.applied, true); assert.equal(r.verify.ok, true, JSON.stringify(r.verify.checks.filter((c) => !c.ok)));
  const calls = be.log.map((x) => x.join(":")); const iBind = calls.indexOf("core_edge_bind:bk-test1"), iR1 = calls.indexOf(`core_edge_register:${V1}`), iPut = calls.findIndex((c) => c.startsWith("put:")), iC1 = calls.indexOf(`core_edge_complete:${V1}`), iL1 = calls.indexOf(`core_set_live:${V1}`), iL2 = calls.indexOf(`core_set_live:${V2}`);
  assert.ok(iBind < iR1 && iR1 < iPut && iPut < iC1 && iC1 < iL1 && iL1 < iL2, calls.join(" | ")); const puts = calls.filter((c) => c.startsWith("put:bk-test1/v/" + V1)); assert.ok(puts[puts.length - 1].endsWith(".deploy.json"), "البيان آخراً");
  assert.deepEqual(be.db.live.get("bk-test1"), { project: "bk-test1", version: V2, prev_version: V1 }); assert.equal(be.db.sites.get(SITE.id).source, `core:bk-test1:${V2}`); assert.equal(be.db.sites.has("99999999-2222-4333-8444-555555555555"), false, "لا يستعيد موقعاً آخر");
  const again = await restoreSite(a, "bk-test1", be, { apply: true, confirm: REF, ref: REF }); assert.equal(again.verify.ok, true); assert.ok(again.actions.some((x) => /موجود/.test(x)), "إعادة التشغيل idempotent");
});

test("restoreSite: موقع غير نشط يُعاد لحالته، وفشل الحافة يوقف دون تفعيل جزئي، والتحقق يكشف كائناً معدَّلاً", async () => {
  const { zip } = fixture(); const a = readArchive(zip);
  const f = new Map(a.files), m = JSON.parse(dec.decode(f.get("manifest.json"))); const rows = JSON.parse(dec.decode(f.get("tables/public.saas_sites.json"))); rows[0].status = "suspended"; const b = enc.encode(JSON.stringify(rows)); f.set("tables/public.saas_sites.json", b); const e = m.entries.find((x) => x.path === "tables/public.saas_sites.json"); e.sha256 = sha256(b); e.bytes = b.length; f.set("manifest.json", enc.encode(JSON.stringify(m)));
  const be = fakeBackend(); const r = await restoreSite(readArchive(buildZip(f)), "bk-test1", be, { apply: true, confirm: REF, ref: REF }); assert.equal(be.db.sites.get(SITE.id).status, "suspended"); assert.equal(r.verify.ok, true);
  const bad = fakeBackend(); const orig = bad.storage.put; bad.storage.put = async (k, b2) => { if (k.includes(V2) && k.endsWith("index.html")) throw new Error("storage_error"); return orig(k, b2); };
  await assert.rejects(() => restoreSite(a, "bk-test1", bad, { apply: true, confirm: REF, ref: REF }), /storage_error/); assert.equal(bad.db.live.size, 0, "لم يُفعَّل مؤشر لإصدار ناقص");
  const ok = fakeBackend(); const res = await restoreSite(a, "bk-test1", ok, { apply: true, confirm: REF, ref: REF }); ok.store.set(`bk-test1/v/${V2}/index.html`, { bytes: enc.encode("<h1>tampered</h1>") }); const v = await verifySite(a, planSiteRestore(a, "bk-test1"), ok); assert.equal(v.ok, false); assert.ok(v.checks.some((c) => /sha256/.test(c.name) && !c.ok)); assert.ok(res.verify.ok);
});
