// اختبار v2 لمحرّك الوسائط: حدود المعدّل والحصص، حماية حذف الأصل المستخدم، مطالبة العامل (إيجار/إعادة/تأخير/استنفاد)، التنظيف الحذِر، المراقبة.
// حقيقي: SQL على Postgres محلي + تخزين على القرص. لا Gemini ولا اتصال خارجي. الاستعمال: node test-v2.mjs PGENV_FILE
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeEngine } from "../core.js";
import { pg, fsStorage, pillow } from "./drivers.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
let pass = 0, bad = 0;
const ok = (n, c, extra = "") => { if (c) pass++; else { bad++; console.log("✗", n, extra); } };
const db = pg(process.argv[2]);
const W = mkdtempSync(join(tmpdir(), "media-v2-")), FX = join(W, "fx");
if (spawnSync("python3", ["-I", join(HERE, "make-fixtures.py"), FX]).status !== 0) process.exit(2);
const F = (n) => new Uint8Array(readFileSync(join(FX, n)));
try { db.run(`set session_replication_role = replica; truncate public.media_assets, public.media_log, public.media_rate restart identity cascade;`); } catch { /* */ }
const ids = JSON.parse(db.run(`
  with ua as (insert into auth.users (email, email_confirmed_at) values ('a2@test.invalid', now()) returning id),
       ub as (insert into auth.users (email, email_confirmed_at) values ('b2@test.invalid', now()) returning id),
       ca as (insert into saas_customers (name, owner_uid) select 'V2 Tenant A', id from ua returning id),
       cb as (insert into saas_customers (name, owner_uid) select 'V2 Tenant B', id from ub returning id),
       sa as (insert into saas_sites (customer_id, name, status) select id, 'v2-site-a', 'active' from ca returning id)
  select json_build_object('ua',(select id from ua),'ub',(select id from ub),'ca',(select id from ca),'cb',(select id from cb),'sa',(select id from sa))`));
const TOK = { tokA: { id: ids.ua, email_confirmed_at: "x" }, tokB: { id: ids.ub, email_confirmed_at: "x" } };
const SVC = "test-service-key-v2-0123456789";
const store = fsStorage(join(W, "bucket"));
const mk = (o = {}) => makeEngine({ rpc: db.rpc, storage: o.storage ?? store, processor: o.processor ?? null, serviceKey: SVC, limits: o.limits ?? false, verifyUser: async (t) => TOK[t] ?? null, sleep: () => Promise.resolve(), log: o.log ?? (() => {}) });
const call = (e, method, path, { tok, svc, tenant, body, headers = {}, query } = {}) => e.handle({ method, path, query: query ?? {}, body: body ?? new Uint8Array(0),
  headers: { ...(tok ? { authorization: "Bearer " + tok } : {}), ...(svc ? { "x-media-service-key": SVC, "x-tenant-id": tenant ?? ids.ca } : {}), ...headers } });
const up = (e, bytes, name, o = {}) => call(e, "POST", "/v1/assets", { tok: o.tok ?? "tokA", svc: o.svc, tenant: o.tenant, body: bytes, headers: { "x-file-name": name, ...(o.site ? { "x-site-id": o.site } : {}) } });
const enc = (o) => new TextEncoder().encode(JSON.stringify(o));

/* ───── 1) حدّ المعدّل: لكل مستأجر، 429 مع Retry-After، ولا يتأثر مستأجر آخر ───── */
{
  const e = mk({ limits: { req: [3, 60], upload: [2, 60], generate: [1, 3600], tenantBytes: 1 << 30, tenantAssets: 100 } });
  const rs = []; for (let i = 0; i < 4; i++) rs.push(await call(e, "GET", "/v1/assets", { tok: "tokA" }));
  ok("حدّ الطلبات: الأولى 3 تمرّ والرابعة 429", rs.slice(0, 3).every((r) => r.status === 200) && rs[3].status === 429 && rs[3].json.error.code === "rate_limited", rs.map((r) => r.status).join());
  ok("429 يحمل Retry-After عدداً موجباً", Number(rs[3].headers?.["Retry-After"]) > 0, JSON.stringify(rs[3].headers));
  const b = await call(e, "GET", "/v1/assets", { tok: "tokB" });
  ok("مستأجر آخر لا يتأثر بحدّ غيره", b.status === 200);
  const e2 = mk({ limits: { req: [100, 60], upload: [2, 60], generate: [1, 3600], tenantBytes: 1 << 30, tenantAssets: 100 } });
  const u = []; for (const n of ["big.png", "photo.jpg", "small.webp"]) u.push(await up(e2, F(n), n, { tok: "tokB" }));
  ok("حدّ الرفع: الثالث ضمن الدقيقة 429", u[0].status === 201 && u[1].status === 201 && u[2].status === 429, u.map((r) => r.status).join());
  const sv = []; for (let i = 0; i < 3; i++) sv.push(await call(e2, "GET", "/v1/assets", { svc: true }));
  ok("مسارات الخدمة (العامل) خارج سلّة طلبات المستخدم", sv.every((r) => r.status === 200));
  // عطل المحدِّد لا يوقف الخدمة (يفشل مفتوحاً ويُسجَّل)
  const logs = []; const e3 = makeEngine({ rpc: async (n, a) => (n === "media_rate_hit" ? Promise.reject(new Error("db down")) : db.rpc(n, a)), storage: store, processor: null, serviceKey: SVC, limits: { req: [1, 60] },
    verifyUser: async (t) => TOK[t] ?? null, log: (x) => logs.push(x) });
  const r3 = await call(e3, "GET", "/v1/assets", { tok: "tokA" });
  ok("تعطّل المحدِّد: الطلب يمرّ ويُسجَّل rate_unavailable", r3.status === 200 && logs.some((x) => x.ev === "rate_unavailable"));
}

/* ───── 2) الحصة: سعة المستأجر وعدد الأصول + نقطة /v1/usage ───── */
{
  db.run(`truncate public.media_assets restart identity cascade`);
  const e = mk({ limits: { tenantBytes: 5000, tenantAssets: 100 } });
  const small = F("tiny.gif"), r1 = await up(e, small, "tiny.gif", { tok: "tokB" });
  const r2 = await up(e, F("big.png"), "big.png", { tok: "tokB" });
  ok("ضمن الحصة يُقبل؛ تجاوز السعة 413 quota_exceeded", r1.status === 201 && r2.status === 413 && r2.json.error.code === "quota_exceeded", r1.status + "/" + r2.status);
  const u = await call(e, "GET", "/v1/usage", { tok: "tokB" });
  ok("/v1/usage يعرض الاستهلاك والحدود لمستأجره فقط", u.status === 200 && u.json.usage.assets >= 1 && u.json.limits.bytes === 5000);
  const e2 = mk({ limits: { tenantBytes: 1 << 30, tenantAssets: 1 } });
  const r3 = await up(e2, F("photo.jpg"), "photo.jpg", { tok: "tokB" });
  ok("حدّ عدد الأصول", r3.status === 413 && r3.json.error.code === "quota_exceeded");
}

/* ───── 3) حذف الأصل المستخدم: محمي من المستخدم، والإجبار للخدمة فقط ───── */
{
  const e = mk();
  const a = (await up(e, F("big.png"), "used.png", { site: ids.sa })).json.asset;
  await call(e, "POST", `/v1/assets/${a.id}/links`, { tok: "tokA", body: enc({ site_id: ids.sa, page: "index", element: "hero" }) });
  const d1 = await call(e, "DELETE", `/v1/assets/${a.id}`, { tok: "tokA" });
  const d2 = await call(e, "DELETE", `/v1/assets/${a.id}`, { tok: "tokA", query: { force: "1" } });
  ok("حذف أصل مربوط بصفحة: 409 in_use", d1.status === 409 && d1.json.error.code === "in_use");
  ok("المستخدم لا يستطيع force: 403 والأصل باقٍ", d2.status === 403 && d2.json.error.code === "force_service_only" && store.exists(a.storage_path));
  const d3 = await call(e, "DELETE", `/v1/assets/${a.id}`, { svc: true, query: { force: "1" } });
  ok("الخدمة تستطيع force وتُحذف الملفات", d3.status === 200 && !store.exists(a.storage_path));
}

/* ───── 4) مطالبة العامل: إيجار، تأخير تصاعدي، استنفاد، مالك، إعادة بعد انتهاء الإيجار؛ الأصل لا يضيع ───── */
{
  db.run(`truncate public.media_assets restart identity cascade`);
  const e = mk();                                                                        // بلا معالج مدمج: تبقى الأصول stored كما في الإنتاج
  const a = (await up(e, F("big.png"), "w.png", { site: ids.sa })).json.asset;
  ok("بلا معالج: الأصل stored بلا نسخ", a.status === "stored" && a.variants.length === 0);
  const claim = (w, extra = {}) => call(e, "POST", "/v1/claim", { svc: true, body: enc({ worker: w, limit: 5, ...extra }) });
  const c1 = await claim("w1");
  ok("claim: يحجز الأصل (processing) بمحاولة 1", c1.status === 200 && c1.json.items.length === 1 && c1.json.items[0].attempt === 1 && c1.json.items[0].id === a.id, JSON.stringify(c1.json));
  const c2 = await claim("w2");
  ok("عامل ثانٍ لا يحجز ما هو مؤجَّر (لا معالجة مكرّرة)", c2.json.items.length === 0);
  ok("المستخدم لا يستدعي claim/stats/cleanup", (await call(e, "POST", "/v1/claim", { tok: "tokA" })).status === 403 && (await call(e, "GET", "/v1/stats", { tok: "tokA" })).status === 403 && (await call(e, "POST", "/v1/admin/cleanup", { tok: "tokA" })).status === 403);
  const wrong = await call(e, "POST", `/v1/assets/${a.id}/done`, { svc: true, body: enc({ worker: "w2", ok: true }) });
  ok("عامل غير المالك لا يُنهي: 409 not_owner", wrong.status === 409 && wrong.json.error.code === "not_owner");
  const noVar = await call(e, "POST", `/v1/assets/${a.id}/done`, { svc: true, body: enc({ worker: "w1", ok: true }) });
  ok("نجاح بلا نسخ مرفوعة: 409 no_variants (لا ready وهمي)", noVar.status === 409 && noVar.json.error.code === "no_variants");
  const f1 = await call(e, "POST", `/v1/assets/${a.id}/done`, { svc: true, body: enc({ worker: "w1", ok: false, error: "boom" }) });
  ok("فشل: يعود stored مع process_error والأصل الأصلي سليم", f1.status === 200 && f1.json.asset.status === "stored" && f1.json.asset.meta.process_error === "boom" && store.exists(a.storage_path));
  const gated = await claim("w1");
  ok("بعد الفشل: لا إعادة حجز فورية (تأخير تصاعدي)", gated.json.items.length === 0);
  const content = await call(e, "GET", `/v1/assets/${a.id}/content`, { tok: "tokA" });
  ok("الأصل ما زال يُخدَّم بنسخته الأصلية رغم فشل المعالجة", content.status === 200 && content.headers["Content-Type"] === "image/png");
  db.run(`update public.media_assets set next_attempt_at = now() - interval '1 second' where id = '${a.id}'`);
  const c3 = await claim("w3");
  ok("بعد انقضاء التأخير يُحجز بمحاولة 2", c3.json.items.length === 1 && c3.json.items[0].attempt === 2);
  // المعالجة الحقيقية: Pillow ← نسخ ← done(ok)
  for (const v of pillow ? await pillow.process(F("big.png")) : []) await call(e, "POST", `/v1/assets/${a.id}/variants/${v.name}`, { svc: true, body: v.bytes });
  const d = await call(e, "POST", `/v1/assets/${a.id}/done`, { svc: true, body: enc({ worker: "w3", ok: true }) });
  ok("done(ok) بعد رفع النسخ ← ready بنسخ كاملة", d.status === 200 && d.json.asset.status === "ready" && d.json.asset.variants.length === 4, JSON.stringify(d.json).slice(0, 200));
  ok("الجاهز لا يُحجز ثانية", (await claim("w4")).json.items.length === 0);

  // انتهاء الإيجار (عامل مات) ← إعادة الحجز
  const b = (await up(e, F("photo.jpg"), "dead.jpg", { site: ids.sa })).json.asset;
  const cb = await claim("dead-worker", { lease: 30 }); ok("حُجز للعامل الذي سيموت", cb.json.items.some((i) => i.id === b.id));
  db.run(`update public.media_assets set lease_until = now() - interval '1 second' where id = '${b.id}'`);
  const rb = await claim("rescuer");
  ok("انتهى الإيجار: عامل آخر يُعيد حجزه (محاولة 2)", rb.json.items.some((i) => i.id === b.id && i.attempt === 2));
  // استنفاد المحاولات: يتوقف التكرار والأصل يبقى صالحاً
  let w = "rescuer", seq = [];
  for (let n = 3; n <= 5; n++) {
    await call(e, "POST", `/v1/assets/${b.id}/done`, { svc: true, body: enc({ worker: w, ok: false, error: "again" }) });
    db.run(`update public.media_assets set next_attempt_at = null where id = '${b.id}'`);
    w = "x" + n; const c = await claim(w, { max_attempts: 5 }); seq.push(c.json.items.find((x) => x.id === b.id)?.attempt);
  }
  ok("المحاولات تتزايد 3،4،5", seq.join() === "3,4,5", seq.join());
  await call(e, "POST", `/v1/assets/${b.id}/done`, { svc: true, body: enc({ worker: w, ok: false, error: "final" }) });
  db.run(`update public.media_assets set next_attempt_at = null where id = '${b.id}'`);
  ok("استنفاد 5 محاولات: لا حجز بعدها", (await claim("late")).json.items.every((x) => x.id !== b.id));
  const st = await call(e, "GET", "/v1/stats", { svc: true });
  ok("/v1/stats: الاستنفاد ظاهر للمراقبة والأصل ما زال stored", st.status === 200 && st.json.stats.exhausted_attempts >= 1 && st.json.stats.by_status.stored >= 1 && (await call(e, "GET", `/v1/assets/${b.id}/content`, { tok: "tokA" })).status === 200, JSON.stringify(st.json.stats));
  ok("الإحصاءات تغطي الجاهز والمعالجة العالقة والحجم", st.json.stats.by_status.ready === 1 && typeof st.json.stats.stuck_processing === "number" && st.json.stats.bytes > 0);
}

/* ───── 5) التنظيف الحذِر: dry_run افتراضي، لا حذف لمربوط/لموقع قائم، تأكيد صريح ───── */
{
  db.run(`truncate public.media_assets restart identity cascade`);
  const e = mk();
  const linked = (await up(e, F("big.png"), "linked.png", { site: ids.sa })).json.asset;
  await call(e, "POST", `/v1/assets/${linked.id}/links`, { tok: "tokA", body: enc({ site_id: ids.sa, page: "p", element: "e" }) });
  const siteOwned = (await up(e, F("photo.jpg"), "siteowned.jpg", { site: ids.sa })).json.asset;
  const orphan = (await up(e, F("small.webp"), "orphan.webp", { tok: "tokB" })).json.asset;             // بلا موقع/ربط
  const fresh = (await up(e, F("tiny.gif"), "fresh.gif", { tok: "tokB" })).json.asset;
  db.run(`update public.media_assets set created_at = now() - interval '45 days', updated_at = now() - interval '45 days' where id in ('${linked.id}','${siteOwned.id}','${orphan.id}')`);
  const failedOne = db.run(`insert into public.media_assets (id, tenant_id, kind, source, original_name, stored_name, mime, ext, size_bytes, width, height, sha256, storage_path, status, updated_at)
    select x, '${ids.cb}', 'image', 'upload', 'f.png', 'f.png', 'image/png', 'png', 10, 1, 1, repeat('a', 64), '${ids.cb}/' || x || '/original.png', 'failed', now() - interval '5 days' from (select gen_random_uuid() x) q returning id`).split("\n")[0];
  const dry = await call(e, "POST", "/v1/admin/cleanup", { svc: true, body: enc({}) });
  const got = new Map(dry.json.candidates.map((c) => [c.id, c.reason]));
  ok("dry_run افتراضي: لا حذف", dry.status === 200 && dry.json.dry_run === true && store.exists(orphan.storage_path));
  ok("المرشَّح: الأصل اليتيم القديم + الفاشل المنتهي فقط", got.get(orphan.id) === "unlinked_expired" && got.get(failedOne) === "failed_or_pending_expired" && got.size === 2, JSON.stringify([...got]));
  ok("لا يُرشَّح: مربوط، تابع لموقع قائم، حديث", !got.has(linked.id) && !got.has(siteOwned.id) && !got.has(fresh.id));
  const noConfirm = await call(e, "POST", "/v1/admin/cleanup", { svc: true, body: enc({ dry_run: false }) });
  ok("بلا confirm:'delete' يبقى dry_run", noConfirm.json.dry_run === true && store.exists(orphan.storage_path));
  // تغيّرت الحالة بين العرض والتطبيق: أصبح اليتيم مربوطاً ← لا يُحذف (إعادة فحص داخل الدالة)
  const apply = await call(e, "POST", "/v1/admin/cleanup", { svc: true, body: enc({ dry_run: false, confirm: "delete" }) });
  ok("التطبيق: يحذف المرشَّحَين فقط ويمسح ملفاتهما", apply.status === 200 && apply.json.deleted === 2 && !store.exists(orphan.storage_path) && store.exists(linked.storage_path) && store.exists(siteOwned.storage_path) && store.exists(fresh.storage_path), JSON.stringify(apply.json));
  const raw = db.rpc ? await db.rpc("media_cleanup_apply", { p_ids: [linked.id, siteOwned.id], p_unlinked_days: 30, p_failed_days: 2, p_confirm: "delete" }) : null;
  ok("الدالة نفسها ترفض مربوطاً/تابعاً لموقع (دفاع في العمق)", raw.deleted === 0 && raw.skipped === 2);
  const nc = await db.rpc("media_cleanup_apply", { p_ids: [orphan.id], p_unlinked_days: 30, p_failed_days: 2, p_confirm: "yes" });
  ok("بلا تأكيد صريح ترفض الدالة", nc.ok === false && nc.error === "confirm_required");
}

/* ───── 6) سلامة الصلاحيات: دوال v2 للخدمة فقط ───── */
{
  const fn = ["media_rate_hit(uuid,text,int,int)", "media_usage(uuid)", "media_claim(int,text,int,int)", "media_claim_done(uuid,uuid,text,boolean,text)", "media_cleanup_apply(uuid[],int,int,text)", "media_cleanup_candidates(int,int,int)", "media_stats()"];
  const bad2 = fn.filter((f) => db.run(`select has_function_privilege('anon','public.${f}','execute') or has_function_privilege('authenticated','public.${f}','execute')`) === "t");
  ok("anon/authenticated لا ينفّذان أي دالة v2", bad2.length === 0, bad2.join());
  ok("جدول media_rate مغلق على anon/authenticated", db.run(`select has_table_privilege('anon','public.media_rate','select') or has_table_privilege('authenticated','public.media_rate','select')`) === "f");
}

console.log(`v2: ${pass} نجح، ${bad} فشل`);
process.exit(bad ? 1 : 0);
