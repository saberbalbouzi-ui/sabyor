/* تكامل الحافة end-to-end محلياً: SQL الحقيقي (edge-activation.sql) على PostgreSQL مؤقت + محاكي Supabase (RPC/Storage بأدوار حقيقية) + supabaseStorage/supabasePointer الحقيقيان
   + الموزّع الحقيقي (worker.fetch) + مضيف Platform Core. لا اتصال بأي خدمة حيّة. يُتخطّى إن لم تتوفر أدوات PostgreSQL. */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import worker from "../../sabyor-router/index.js";
import { boot, U } from "./helpers/stack.mjs";
import { startShim } from "./helpers/supabase-shim.mjs";
import { supabaseStorage } from "../src/storage.mjs";
import { supabasePointer, edgeSource } from "../src/edge.mjs";

const R = new URL("../../../", import.meta.url).pathname, PGROOT = "/usr/lib/postgresql", enc = new TextEncoder();
const have = existsSync(PGROOT) && existsSync(join(R, "platform/supabase/media-engine-test/up.sh"));
const dirs = [], real = { now: Date.now }; let offset = 0; Date.now = () => real.now() + offset; const flush = () => { offset += 30000; };
let pgd = null, shim = null, PGBIN = null; const W = mkdtempSync(join(tmpdir(), "edge-e2e-")); dirs.push(W);
const ids = { a: "e1000000-0000-4000-8000-00000000000a", b: "e1000000-0000-4000-8000-00000000000b", c: "e1000000-0000-4000-8000-00000000000c", alyssum: "e1000000-0000-4000-8000-0000000000a1", legacy: "e1000000-0000-4000-8000-0000000000b1" };
const UUID = { a: "aaaaaaaa-1111-4222-8333-444444444444", legacy: "bbbbbbbb-1111-4222-8333-444444444444" };
let store, pointer;
const sql = async (q, vars) => { const r = await shim.psql(q, { vars }); if (r.code !== 0) throw new Error("sql: " + r.err); return r.out; };

if (have) {
  pgd = join("/tmp", "edge-e2e-pg-" + process.pid); dirs.push(pgd); const port = 55740 + (process.pid % 200);
  const up = spawnSync("bash", [join(R, "platform/supabase/media-engine-test/up.sh"), pgd, String(port)], { env: { ...process.env, SKIP_MEDIA: "1" }, encoding: "utf8", timeout: 240000 });
  if (!existsSync(join(pgd, "env")) || /error/i.test(up.stdout || "")) throw new Error("up.sh: " + String(up.stdout).slice(-500) + String(up.stderr).slice(-300));
  PGBIN = readFileSync(join(pgd, "env"), "utf8").match(/PGBIN=(\S+)/)[1];
  shim = await startShim({ pg: { bin: PGBIN, host: pgd, port, db: "t" }, dir: join(W, "objects") });
  await sql(`alter table storage.objects add column if not exists metadata jsonb; insert into storage.buckets (id, name, public) values ('tenants', 'tenants', true) on conflict do nothing;`);
  await sql(readFileSync(join(R, "platform/supabase/tenancy-route.sql"), "utf8")); await sql(readFileSync(join(R, "platform/supabase/edge-activation.sql"), "utf8"));
  await sql(`insert into public.saas_sites (id, name, sub, status, lifecycle_managed, source) values
    ('${ids.a}', 'A', 'site-a', 'active', true, 'sb:${UUID.a}'), ('${ids.b}', 'B', 'site-b', 'active', true, null), ('${ids.c}', 'C', 'site-c', 'active', true, null),
    ('${ids.alyssum}', 'Alyssum', 'alyssum-x', 'active', false, 'gh:owner/repo'), ('${ids.legacy}', 'Legacy', 'legacy-1', 'active', true, 'sb:${UUID.legacy}')`);
  for (const [u, t] of [[UUID.a, "LEGACY-A"], [UUID.legacy, "LEGACY-1"]]) { mkdirSync(join(W, "objects/tenants", u), { recursive: true }); writeFileSync(join(W, "objects/tenants", u, "index.html"), `<h1>${t}</h1>`); }
  store = supabaseStorage({ url: shim.url, key: shim.serviceKey, bucket: "sites" }); pointer = supabasePointer({ url: shim.url, key: shim.serviceKey });
}
after(async () => { Date.now = real.now; try { await shim?.close(); } catch (_) { /* */ } if (pgd) { try { const root = process.getuid?.() === 0; spawnSync(root ? "runuser" : `${PGBIN}/pg_ctl`, [...(root ? ["-u", "postgres", "--", `${PGBIN}/pg_ctl`] : []), "-D", join(pgd, "data"), "stop", "-m", "fast"]); } catch (_) { /* */ } } dirs.forEach((d) => rmSync(d, { recursive: true, force: true })); });

const env = (x = {}) => ({ SUPABASE_URL: shim?.url, SUPABASE_KEY: shim?.anonKey, PLATFORM_DOMAIN: "sabyor.com", ...x });
const get = (host, path = "/", { method = "GET", headers = {}, e = env() } = {}) => worker.fetch(new Request(`https://${host}${path}`, { method, headers }), e);
const hostOf = (s) => s + ".sabyor.com", sha = (u8) => createHash("sha256").update(u8).digest("hex");
const HTML = (t) => `<!doctype html><html><body><h1>${t}</h1></body></html>`;
const files = (tag, extra = []) => [["index.html", enc.encode(HTML(tag))], ["about/index.html", enc.encode(HTML(tag + "-about"))], ["css/app.css", enc.encode(`body{--v:"${tag}"}`)], ["assets/app.3f9a1c2e7b.js", enc.encode(`console.log("${tag}")`)], ...extra];
const world = async (opts = {}) => { const d = mkdtempSync(join(tmpdir(), "edge-e2e-s-")); dirs.push(d); return boot(d, { accounts: { [U.A]: { plan: "business", status: "active" } }, edge: { store, pointer, keep: opts.keep ?? 3, limits: opts.limits }, jobOpts: { backoffMs: 5 }, apiLimits: { uploadsPerMinute: 1000 } }); };
const dep = (s, site, fs, o = {}) => s.hosting.deploy({ site, files: fs, manifest: {}, ...o });
const live = async (p) => { const r = await sql(`select coalesce(public.core_get_live('${p}')->>'version', '')`); return r; };
const srcOf = (sub) => sql(`select coalesce(source, '') from public.saas_sites where sub = '${sub}'`);
const text = async (r) => (await r.text());
const readdirSyncSafe = (d) => (existsSync(d) ? readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath || e.path, e.name)).sort() : []);   // ملفات فقط (المجلدات الفارغة أثر المحاكي)
const T = (name, fn, to = 120000) => test(name, { skip: !have && "لا PostgreSQL محلي", timeout: to }, fn);

T("EP1) دورة كاملة بدون محاكاة: legacy sb: ← ربط ← نشر v1 ← v2 ← تراجع/تقدّم بالمؤشر ← المضيف مغلق ← unbind يعيد sb: ؛ والمواقع غير المربوطة (أليسوم، legacy-1) لا تتغير", async () => {
  const fp = () => sql(`select md5(string_agg(to_jsonb(s)::text, '|' order by id)) from public.saas_sites s where id in ('${ids.alyssum}', '${ids.legacy}')`), fp0 = await fp();
  const s = await world(); let closed = false; try {
    flush(); assert.match(await text(await get(hostOf("site-a"))), /LEGACY-A/, "قبل الربط: sb: كما هو");
    await pointer.bind("site-a", { siteId: ids.a }); flush(); assert.match(await text(await get(hostOf("site-a"))), /LEGACY-A/, "بعد الربط وقبل أول نشر: لا تغيّر");
    const v1 = await dep(s, "site-a", files("E1")); assert.ok(v1.ok && v1.edge?.ok, JSON.stringify(v1)); flush();
    assert.equal(await srcOf("site-a"), edgeSource("site-a", v1.version)); const r1 = await get(hostOf("site-a")); assert.match(await text(r1), /E1/); assert.equal(r1.headers.get("set-cookie"), null);
    const v2 = await dep(s, "site-a", files("E2")); assert.ok(v2.ok); flush(); assert.match(await text(await get(hostOf("site-a"))), /E2/);
    await s.edgePublisher.rollback("site-a"); flush(); assert.match(await text(await get(hostOf("site-a"), "/css/app.css")), /E1/, "تراجع");
    await s.edgePublisher.rollback("site-a", { to: v2.version }); flush(); assert.match(await text(await get(hostOf("site-a"))), /E2/, "تقدّم");
    await s.close(); closed = true;                                                    // المضيف خارج الخدمة كلياً
    await pointer.rollback("site-a"); flush(); assert.match(await text(await get(hostOf("site-a"))), /E1/, "تراجع والمضيف مغلق");
    assert.equal(await srcOf("site-a"), edgeSource("site-a", v1.version));
    const hist = await pointer.rpc("core_edge_history", { p_project: "site-a", p_limit: 20 }); assert.ok(["bind", "register", "complete", "set", "rollback"].every((a) => hist.some((h) => h.action === a)), "السجل يحوي كل الأفعال");
    await pointer.unbind("site-a"); flush(); assert.equal(await srcOf("site-a"), "sb:" + UUID.a); assert.match(await text(await get(hostOf("site-a"))), /LEGACY-A/, "unbind يعيد القديم");
    assert.equal(await fp(), fp0, "أليسوم وlegacy-1 لم يتغيّرا بتاتاً"); assert.match(await text(await get(hostOf("legacy-1"))), /LEGACY-1/);
    assert.notEqual((await get(hostOf("alyssum-x"))).status, 500);
  } finally { if (!closed) await s.close(); }
});

T("EP2) حدود 50MB للملف: 50MB بالضبط ينجح عبر المخزن والقاعدة؛ +1 يُرفض قبل أي رفع؛ حد DB وحد الحاوية طبقتان مستقلتان", async () => {
  const s = await world(); try {
    await pointer.bind("site-b", { siteId: ids.b }); const MB50 = 52428800;
    const big = new Uint8Array(MB50).fill(97); const ok = await dep(s, "site-b", [["index.html", enc.encode(HTML("BIG"))], ["big.webp", big]]); assert.ok(ok.ok && ok.edge?.ok, JSON.stringify(ok)); flush();
    const r = await get(hostOf("site-b"), "/big.webp"); assert.equal(r.status, 200); assert.equal((await r.arrayBuffer()).byteLength, MB50, "50MiB كاملة عبر الموزّع");
    const before = shim.log.storage.length;
    await assert.rejects(() => dep(s, "site-b", [["index.html", enc.encode(HTML("OVER"))], ["big.webp", new Uint8Array(MB50 + 1).fill(98)]]), (e) => e.code === "deploy_file_too_large", "طبقة 1: المضيف يرفض 50MB+1");
    assert.equal(shim.log.storage.length, before, "لا طلب تخزين قبل الرفض"); assert.equal(await live("site-b"), ok.edge.version);
    // طبقة 2: القاعدة (register) ترفض ملفاً أكبر من 50MB حتى لو تجاوز أحدهم فحص JS
    await assert.rejects(() => pointer.register("site-b", "vover1-00000001", { files: 1, bytes: MB50 + 1, maxFile: MB50 + 1, manifestSha: "a".repeat(64) }), (e) => e.code === "edge_file_too_large");
    await pointer.register("site-b", "vover2-00000002", { files: 1, bytes: MB50, maxFile: MB50, manifestSha: "b".repeat(64) }); await pointer.purge("site-b", "vover2-00000002");   // 50MB بالضبط مقبول
    // طبقة 3: الحاوية (file_size_limit): نخفضه فيرفض Storage بـ413 والنشر ذرّي
    await sql(`update storage.buckets set file_size_limit = 1000 where id = 'sites'`); const lo = await dep(s, "site-b", files("LOW", [["pad.webp", new Uint8Array(1500).fill(1)]])); assert.equal(lo.ok, false); assert.equal(lo.error.code, "edge_publish_failed"); assert.equal(await live("site-b"), ok.edge.version); await sql(`update storage.buckets set file_size_limit = 52428800 where id = 'sites'`);
    flush(); assert.match(await text(await get(hostOf("site-b"))), /BIG/, "الموقع على الإصدار السابق");
  } finally { await s.close(); await pointer.unbind("site-b"); }
}, 240000);

T("EP3) حصة 1GB (بقياس مصغّر): الحد بالبايت بالضبط؛ امتلاء الحصة ينظّف القديم غير المفعّل ثم ينجح؛ وإلا يُرفض بلا مساس بالمفعّل", async () => {
  const s = await world({ keep: 10 }); try {
    await pointer.bind("site-c", { siteId: ids.c }); const sz = (a) => a.reduce((n, [, b]) => n + b.length, 0); const mk = (tag, pad) => [["index.html", enc.encode(HTML(tag))], ["pad.webp", new Uint8Array(pad).fill(tag.charCodeAt(0))]];
    const f1 = mk("Q1", 4000), f2 = mk("Q2", 4000), f3 = mk("Q3", 4000), f4 = mk("Q4", 4000), f4b = mk("QB", 4001), per = sz(f1);
    const others = (await pointer.usage()).bytes; await sql(`update platform_core.edge_config set quota_bytes = ${others + per * 3}, quota_reserve = 0`);
    try {
      assert.ok((await dep(s, "site-c", f1)).ok); assert.ok((await dep(s, "site-c", f2)).ok); const v3 = await dep(s, "site-c", f3); assert.ok(v3.ok, "الإصدار الثالث يملأ الحصة بالضبط: " + JSON.stringify(v3));
      assert.equal((await pointer.usage()).bytes, others + per * 3);
      const vb = await dep(s, "site-c", f4b); assert.equal(vb.ok, false, "+1 بايت فوق الحصة بعد تنظيف ما يمكن تنظيفه ⇒ رفض"); assert.equal(vb.error.cause, "edge_quota_exceeded"); assert.equal(await live("site-c"), v3.edge.version);
      const v4 = await dep(s, "site-c", f4); assert.ok(v4.ok, "بعد أن حُرّر الأقدم غير المفعّل يتسع الإصدار بالضبط: " + JSON.stringify(v4)); flush(); assert.match(await text(await get(hostOf("site-c"))), /Q4/);
      assert.ok((await pointer.usage()).bytes <= others + per * 3, "الاستهلاك ضمن الحصة بعد التنظيف");
      await sql(`update platform_core.edge_config set quota_bytes = ${others + per}, quota_reserve = 0`);            // أصغر من إصدارين: لا مجال للتنظيف (المفعّل والسابق محميان)
      const v5 = await dep(s, "site-c", mk("Q5", 4000)); assert.equal(v5.ok, false); assert.equal(v5.error.code, "edge_rejected"); assert.equal(v5.error.cause, "edge_quota_exceeded"); assert.equal(await live("site-c"), v4.edge.version); flush(); assert.match(await text(await get(hostOf("site-c"))), /Q4/);
    } finally { await sql(`update platform_core.edge_config set quota_bytes = 1073741824, quota_reserve = 0.25`); await pointer.unbind("site-c"); }
  } finally { await s.close(); }
}, 240000);

T("EP4) فشل كل مرحلة: register/رفع ملف/بيان/complete/set/get — المؤشر والزوار على الإصدار السابق دائماً، وإعادة النشر تتعافى", async () => {
  const s = await world(); try {
    await pointer.bind("site-b", { siteId: ids.b }); const base = await dep(s, "site-b", files("S0")); assert.ok(base.ok); flush();
    const stages = { register: { failRpc: (fn) => fn === "core_edge_register" }, "رفع ملف": { failPut: (b, k) => k.endsWith("/css/app.css") }, بيان: { failPut: (b, k) => k.endsWith("/.deploy.json") }, complete: { failRpc: (fn) => fn === "core_edge_complete" }, set: { failRpc: (fn) => fn === "core_set_live" }, "get مؤشر": { failRpc: (fn) => fn === "core_get_live" }, "تخزين كلياً": { storageDown: true }, "قاعدة كلياً": { rpcDown: true } };
    let n = 0; for (const [name, f] of Object.entries(stages)) {
      n++; Object.assign(shim.faults, { rpcDown: false, storageDown: false, failPut: null, failRpc: null, ...f });
      const r = await dep(s, "site-b", files("F" + n)); assert.equal(r.ok, false, name); assert.equal(r.error.code, "edge_publish_failed", name);
      Object.assign(shim.faults, { rpcDown: false, storageDown: false, failPut: null, failRpc: null }); assert.equal(await live("site-b"), base.edge.version, "المؤشر ثابت عند فشل " + name); assert.equal(await srcOf("site-b"), edgeSource("site-b", base.edge.version));
      flush(); const pg = await get(hostOf("site-b")); assert.match(await text(pg), /S0/, "الزوار على الإصدار السابق عند فشل " + name);
      const heal = await dep(s, "site-b", files("F" + n)); assert.ok(heal.ok && heal.edge.ok, "تعافٍ بعد " + name + ": " + JSON.stringify(heal)); flush(); assert.match(await text(await get(hostOf("site-b"))), new RegExp("F" + n));
      await s.edgePublisher.rollback("site-b", { to: base.edge.version }); flush();                      // نعيد القاعدة S0 للمرحلة التالية
    }
  } finally { Object.assign(shim.faults, { rpcDown: false, storageDown: false, failPut: null, failRpc: null }); await s.close(); await pointer.unbind("site-b"); }
}, 240000);

T("EP5) نشران متزامنان لموقع واحد: لا إصدار جزئي ولا ضياع مؤشر؛ الحالة النهائية متّسقة (المؤشر=source=إصدار مكتمل يُخدَم كله من إصدار واحد)", async () => {
  const s = await world({ keep: 10 }); try {
    await pointer.bind("site-b", { siteId: ids.b }); assert.ok((await dep(s, "site-b", files("C0"))).ok);
    for (let round = 1; round <= 3; round++) {
      const [x, y] = await Promise.all([dep(s, "site-b", files(`X${round}`)), dep(s, "site-b", files(`Y${round}`))]);
      assert.ok(x.ok || y.ok, "واحد على الأقل ينجح: " + JSON.stringify([x.error, y.error]));
      for (const r of [x, y]) if (!r.ok) assert.equal(r.error.code, "edge_publish_failed", "الفاشل عابر (يُعاد): " + JSON.stringify(r.error));
      const v = await live("site-b"); assert.equal(await srcOf("site-b"), edgeSource("site-b", v)); flush();
      const parts = await Promise.all(["/", "/about", "/css/app.css", "/assets/app.3f9a1c2e7b.js"].map(async (p) => text(await get(hostOf("site-b"), p)))); const tags = new Set(parts.map((t) => (/(?:C0|[XY]\d)/.exec(t) || [])[0]));
      assert.equal(tags.size, 1, "كل الملفات من إصدار واحد: " + [...tags]);
      for (const r of [x, y]) if (!r.ok) { const re = await dep(s, "site-b", files(r === x ? `X${round}` : `Y${round}`)); assert.ok(re.ok, "إعادة المحاولة (ما تفعله المهمة) تنجح"); }
    }
  } finally { await s.close(); await pointer.unbind("site-b"); }
}, 240000);

T("EP6) انقطاع Storage/قاعدة أثناء الخدمة والتراجع: 503 مغلق ثم تعافٍ فوري؛ التراجع يعمل والتخزين متوقف (يتحقق من القاعدة) ويخدم عند عودته؛ بوّابة المضيف الميتة لا تؤثر", async () => {
  const s = await world(); try {
    await pointer.bind("site-b", { siteId: ids.b }); const v1 = await dep(s, "site-b", files("O1")), v2 = await dep(s, "site-b", files("O2")); assert.ok(v1.ok && v2.ok); flush();
    const dead = env({ CORE_GATEWAY_URL: "http://127.0.0.1:1", CORE_GATEWAY_SECRET: "x".repeat(24) }); assert.match(await text(await get(hostOf("site-b"), "/", { e: dead })), /O2/, "بوّابة Core الميتة لا تمسّ مسار الحافة");
    shim.faults.storageDown = true; const down = await get(hostOf("site-b"), "/about"); assert.equal(down.status, 503); assert.equal(down.headers.get("retry-after"), "30"); assert.ok(!/O2/.test(await text(down)));
    const rb = await pointer.rollback("site-b"); assert.equal(rb.version, v1.edge.version, "التراجع ينجح والتخزين متوقف"); shim.faults.storageDown = false; flush(); assert.match(await text(await get(hostOf("site-b"), "/about")), /O1/, "يخدم الإصدار السابق عند عودة التخزين");
    shim.faults.rpcDown = true; flush(); const rd = await get(hostOf("site-b")); assert.ok(rd.status === 503 || rd.status === 200, "انقطاع قاعدة التوجيه: مغلق أو من الذاكرة المؤقتة، لا تسريب"); const t = await text(rd); assert.ok(!/ERROR|rpc down|svc-key/.test(t)); shim.faults.rpcDown = false; flush();
    assert.match(await text(await get(hostOf("site-b"))), /O1/);
  } finally { shim.faults.storageDown = false; shim.faults.rpcDown = false; await s.close(); await pointer.unbind("site-b"); }
}, 240000);

T("EP7) الحماية: مشروع غير مربوط ⇒ edge_rejected بلا مساس؛ anon لا يستدعي دوال ولا يرفع/يسرد؛ القراءة العلنية تعمل؛ مفتاح خاطئ 401؛ تعارض expect يصل كـpointer_conflict", async () => {
  const s = await world(); try {
    const r = await dep(s, "site-c", files("UNB")); assert.equal(r.ok, false); assert.equal(r.error.code, "edge_rejected"); assert.equal(r.error.cause, "edge_unbound"); assert.equal(await srcOf("site-c"), "");
    const anon = (fn, body) => fetch(`${shim.url}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: shim.anonKey, Authorization: "Bearer " + shim.anonKey, "content-type": "application/json" }, body: JSON.stringify(body) });
    for (const [fn, b] of [["core_set_live", { p_project: "site-a", p_version: "vaaaa-00000000" }], ["core_get_live", { p_project: "site-a" }], ["core_edge_usage", {}], ["core_edge_bind", { p_project: "x-aa", p_site: ids.a }]]) { const x = await anon(fn, b); assert.equal(x.status, 403, fn); }
    assert.equal((await fetch(`${shim.url}/rest/v1/rpc/core_edge_usage`, { method: "POST", headers: { apikey: "bad", "content-type": "application/json" }, body: "{}" })).status, 401);
    assert.equal((await fetch(`${shim.url}/storage/v1/object/sites/evil/v/x/index.html`, { method: "POST", headers: { apikey: shim.anonKey, Authorization: "Bearer " + shim.anonKey }, body: "x" })).status, 403, "anon لا يرفع");
    assert.equal((await fetch(`${shim.url}/storage/v1/object/list/sites`, { method: "POST", headers: { apikey: shim.anonKey, "content-type": "application/json" }, body: JSON.stringify({ prefix: "" }) })).status, 403, "anon لا يسرد");
    await pointer.bind("site-c", { siteId: ids.c }); const ok = await dep(s, "site-c", files("PR")); assert.ok(ok.ok); const key = `site-c/v/${ok.edge.version}/index.html`, pub = await fetch(`${shim.url}/storage/v1/object/public/sites/${key}`); assert.equal(pub.status, 400, "الحاوية خاصة: لا قراءة علنية مباشرة");
    const au = (p) => fetch(`${shim.url}/storage/v1/object/authenticated/sites/${p}`, { headers: { apikey: shim.anonKey } }); assert.equal((await au(key)).status, 200, "anon يقرأ الإصدار المنشور"); assert.equal((await au(`site-c/v/vzzzz-0000cafe/index.html`)).status, 400, "غير موجود/غير منشور");
    assert.equal((await fetch(`${shim.url}/storage/v1/object/authenticated/sites/${key}`)).status, 403, "بلا مفتاح لا قراءة");
    await assert.rejects(() => pointer.set("site-c", ok.edge.version, { expect: "vzzzz-00000000" }), (e) => e.code === "pointer_conflict");
    await assert.rejects(() => pointer.bind("site-c", { siteId: ids.b }), (e) => e.code === "edge_already_bound"); await assert.rejects(() => pointer.bind("zz-top", { siteId: ids.alyssum }), (e) => e.code === "edge_site_inactive", "أليسوم لا يُربط");
    await pointer.unbind("site-c");
  } finally { await s.close(); }
});

T("EP8) سكربت التكامل المحروس نفسه: Dry-run بلا اتصال؛ يرفض ALYSSUM/بلا تأكيد/بلا مفتاح؛ ويمرّ كله على المحاكي المحلي ثم يُنظّف (لا بقايا)", async () => {
  const script = new URL("../edge-gate/integration.mjs", import.meta.url).pathname, run = (args, e = {}) => new Promise((res) => { const p = spawn("node", [script, ...args], { env: { PATH: process.env.PATH, ...e } }); let o = "", er = ""; p.stdout.on("data", (d) => (o += d)); p.stderr.on("data", (d) => (er += d)); const t = setTimeout(() => p.kill("SIGKILL"), 100000); p.on("close", (status) => { clearTimeout(t); res({ status, stdout: o, stderr: er }); }); });   // غير متزامن: المحاكي في العملية نفسها
  const dry = await run([]); assert.equal(dry.status, 0); assert.match(dry.stdout, /Dry-run/); assert.match(dry.stdout, /لم يُشغَّل شيء/);
  assert.equal((await run(["--run"])).status, 2, "بلا بيئة"); assert.equal((await run(["--run"], { EDGE_IT_URL: "https://qvdaiundlkfbmjlummni.supabase.co", EDGE_IT_KEY: "k", EDGE_IT_CONFIRM: "qvdaiundlkfbmjlummni" })).status, 2, "ALYSSUM مرفوض دائماً");
  assert.equal((await run(["--run"], { EDGE_IT_URL: "https://abcdefghijklmnopqrst.supabase.co", EDGE_IT_KEY: "k", EDGE_IT_CONFIRM: "wrong" })).status, 2, "بلا تأكيد مطابق");
  assert.equal((await run(["--run"], { EDGE_IT_URL: shim.url, EDGE_IT_KEY: shim.serviceKey, EDGE_IT_CONFIRM: "local" })).status, 2, "http المحلي مرفوض بلا EDGE_IT_LOCAL");
  const before = await sql(`select count(*) from public.saas_sites`), objs = readdirSyncSafe(join(W, "objects/sites"));
  const r = await run(["--run"], { EDGE_IT_URL: shim.url, EDGE_IT_KEY: shim.serviceKey, EDGE_IT_CONFIRM: "local", EDGE_IT_LOCAL: "1", EDGE_IT_ANON: shim.anonKey }); assert.equal(r.status, 0, "\n" + r.stdout + r.stderr); assert.match(r.stdout, /النتيجة: \d+ نجح، 0 فشل/); assert.ok(!r.stdout.includes(shim.serviceKey), "المفتاح لا يُطبع");
  assert.equal(await sql(`select count(*) from public.saas_sites`), before, "صف الموقع التجريبي حُذف"); assert.deepEqual(readdirSyncSafe(join(W, "objects/sites")), objs, "لا كائنات متبقية");
  assert.equal(await sql(`select count(*) from platform_core.edge_bind where project like 'it-%'`), "0", "لا ربط متبقٍ");
});

T("EP9) المراجعة الأمنية end-to-end (SQL حقيقي + Storage بمشغّلات القاعدة + الموزّع): الإثباتات 1–10 بلا محاكاة منطق", async () => {
  const fpAll = () => sql(`select md5(string_agg(to_jsonb(s)::text, '|' order by id)) from public.saas_sites s where id in ('${ids.alyssum}', '${ids.legacy}')`), fp0 = await fpAll();
  const anonGet = (key) => fetch(`${shim.url}/storage/v1/object/authenticated/sites/${key}`, { headers: { apikey: shim.anonKey } });
  const put = (key, body) => fetch(`${shim.url}/storage/v1/object/sites/${key}`, { method: "POST", headers: { apikey: shim.serviceKey, Authorization: "Bearer " + shim.serviceKey, "content-type": "text/plain", "x-upsert": "true" }, body });
  const s = await world({ keep: 5 }); let closed = false; try {
    await pointer.bind("site-a", { siteId: ids.a }).catch(() => null); await pointer.bind("site-b", { siteId: ids.b }).catch(() => null);
    const a1 = await dep(s, "site-a", files("P1")); assert.ok(a1.ok && a1.edge?.ok, JSON.stringify(a1)); const a2 = await dep(s, "site-a", files("P2")); assert.ok(a2.ok && a2.edge?.ok); flush();
    const b1 = await dep(s, "site-b", files("B1")); assert.ok(b1.ok && b1.edge?.ok);
    // ----- 3) الإصدار المفعّل يُقرأ علناً (عبر الموزّع وعبر القراءة المباشرة بمفتاح anon)
    assert.match(await text(await get(hostOf("site-a"))), /P2/); assert.equal((await anonGet(`site-a/v/${a2.version}/index.html`)).status, 200); assert.equal((await anonGet(`site-a/v/${a1.version}/index.html`)).status, 200, "السابق منشور سابقاً ⇒ مقروء (للتراجع)");
    // ----- 1,2) إصدار staged: لا يُقرأ ولو عُرف المسار الدقيق؛ ولا بمفتاح خاطئ
    const SV = "vsecp01-0000d00d", sp = `site-a/v/${SV}/`; const man = { files: [{ path: "index.html", size: 6, sha256: sha(enc.encode("SECRET")), type: "text/html" }], spa: false };
    assert.equal((await put(sp + "index.html", "SECRET")).status, 400, "الكتابة لإصدار غير مسجَّل مرفوضة من القاعدة (المشغّل)");
    await pointer.register("site-a", SV, { files: 1, bytes: 6, maxFile: 6, manifestSha: sha(enc.encode(JSON.stringify(man))) }); assert.equal((await put(sp + "index.html", "SECRET")).status, 200, "الكتابة لإصدار staging مسموحة"); assert.equal((await put(sp + ".deploy.json", JSON.stringify(man))).status, 200);
    assert.equal((await anonGet(sp + "index.html")).status, 400, "staging غير مقروء ولو عُرف المسار"); await pointer.complete("site-a", SV); assert.equal((await anonGet(sp + "index.html")).status, 400, "staged غير مقروء");
    assert.equal((await fetch(`${shim.url}/storage/v1/object/public/sites/${sp}index.html`)).status, 400); assert.equal((await fetch(`${shim.url}/storage/v1/object/authenticated/sites/${sp}index.html`, { headers: { apikey: "wrong" } })).status, 403);
    flush(); await sql(`select 1`); const wr = await worker.fetch(new Request("https://site-a.sabyor.com/"), env()); assert.match(await text(wr), /P2/, "المسار الحيّ لم يتأثر");
    // ----- 4,5) لا تفعيل قبل التحقق؛ فشل التفعيل لا يغيّر الحيّ ولا يكشف الإصدار الفاشل
    const MV = "vsecp02-0000d00d", mp = `site-a/v/${MV}/`; await pointer.register("site-a", MV, { files: 2, bytes: 12, maxFile: 6, manifestSha: "d".repeat(64) }); await put(mp + "index.html", "SECRET");
    await assert.rejects(pointer.set("site-a", MV, { expect: null }), (e) => e.code === "edge_not_complete", "قبل الاكتمال لا تفعيل"); assert.equal(await live("site-a"), a2.version);
    await assert.rejects(pointer.complete("site-a", MV), (e) => e.code === "edge_incomplete"); assert.equal((await anonGet(mp + "index.html")).status, 400);
    // ----- 8) عزل: مشروع آخر لا يكتب ولا يحذف ولا يفعّل داخل مشروع/إصدار الأول
    assert.equal((await put(`site-a/v/${a2.version}/evil.txt`, "x")).status, 400, "لا كتابة داخل إصدار منشور"); assert.equal((await put(`site-b/v/${a2.version}/evil.txt`, "x")).status, 400, "لا كتابة لإصدار غير مسجَّل لمشروعه");
    await assert.rejects(store.delete([`site-a/v/${a2.version}/index.html`]), /.+/, "حذف كائن منشور مرفوض من القاعدة"); assert.equal((await anonGet(`site-a/v/${a2.version}/index.html`)).status, 200);
    await assert.rejects(pointer.set("site-b", a2.version, { expect: null }), (e) => e.code === "edge_not_complete"); await assert.rejects(pointer.rollback("site-b", { to: a2.version }), (e) => e.code === "edge_not_complete");
    assert.equal(await live("site-b"), b1.version); assert.match(await text(await get(hostOf("site-b"))), /B1/);
    // ----- 6,7) التراجع بلا مضيف، ولا يكشف staged
    await s.close(); closed = true; flush();
    const rb = await pointer.rollback("site-a", { to: a1.version }); assert.ok(rb.ok, "التراجع بلا مضيف"); flush(); assert.match(await text(await get(hostOf("site-a"))), /P1/); assert.equal(await srcOf("site-a"), edgeSource("site-a", a1.version));
    assert.equal((await anonGet(sp + "index.html")).status, 400, "التراجع لم يكشف staged"); await assert.rejects(pointer.rollback("site-a", { to: SV }), (e) => e.code === "edge_not_published");
    const fw = await pointer.rollback("site-a", { to: a2.version }); assert.ok(fw.ok); flush();
    // ----- 9) التنظيف يحفظ المفعّل والسابق ويحذف ما عداهما بقائمة القاعدة
    await assert.rejects(pointer.purge("site-a", a2.version), (e) => e.code === "edge_protected"); await assert.rejects(pointer.purge("site-a", a1.version), (e) => e.code === "edge_protected");
    const pr = await pointer.purge("site-a", SV); assert.ok(pr.objects.length === 2 && pr.objects.every((k) => k.startsWith(sp)), JSON.stringify(pr.objects)); await store.delete(pr.objects); assert.equal((await store.list(sp)).length, 0);
    assert.equal((await anonGet(`site-a/v/${a2.version}/index.html`)).status, 200); assert.equal((await anonGet(`site-a/v/${a1.version}/index.html`)).status, 200);
    // ----- 10) sb: وأليسوم لم يتغيّرا
    assert.equal(await fpAll(), fp0); flush(); assert.match(await text(await get(hostOf("legacy-1"))), /LEGACY-1/);
  } finally { if (!closed) await s.close(); }
});
