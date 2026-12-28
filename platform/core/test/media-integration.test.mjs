/* قبول E: Media Engine الحقيقي (محرّك الدالة الفعلي + Postgres محلي + العامل Python الفعلي) مع Platform Core: أصول حقيقية تُخزَّن وتُعالج (WebP) ثم تُحلّ
   مراجع asset:// في موقع مرفوع عبر API العميل وتُنشر مع المشروع. لا تفاعل مع Gemini إطلاقاً: الأصول تُرفع مباشرة (PNG حقيقي). يُتخطّى بوضوح إن غابت Pillow/Postgres. */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { boot, mintToken, U } from "./helpers/stack.mjs";
import { zipOf } from "./helpers/zipbuilder.mjs";
import { mediaEngineMaterializer } from "../src/adapters/media-engine.mjs";
import { makeEngine } from "../../supabase/functions/media-engine/core.js";
import { pg, fsStorage } from "../../supabase/functions/media-engine/test/drivers.mjs";
import { serve } from "../../supabase/functions/media-engine/test/server.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = resolve(HERE, "../../.."), TOOLS = join(REPO, "platform/tools"), MT = join(REPO, "platform/supabase/functions/media-engine/test");
const D = "/tmp/core-media-pg", PORT = 55741;
const pil = spawnSync("python3", ["-c", "import PIL"]).status === 0;
let up = null; if (pil) up = spawnSync("bash", [join(REPO, "platform/supabase/media-engine-test/up.sh"), D, String(PORT)], { encoding: "utf8", timeout: 240000 });
const ready = pil && up?.status === 0 && existsSync(D + "/env") && !/error/i.test(up.stdout.replace(/== .*\n/g, "")), PGBIN = ready ? readFileSync(D + "/env", "utf8").match(/PGBIN=(\S+)/)[1] : null;
after(() => { if (ready) spawnSync(PGBIN + "/pg_ctl", ["-D", D + "/data", "stop", "-m", "fast"]); if (ready && process.getuid?.() === 0) spawnSync("runuser", ["-u", "postgres", "--", PGBIN + "/pg_ctl", "-D", D + "/data", "stop", "-m", "fast"]); });
const t = ready ? test : (n, f) => test(n + ` [تخطّي: ${pil ? "Postgres/up.sh" : "Pillow"} غير متاح]`, { skip: true }, f);
const SVC = "core-media-service-key-0123", BEARER = "core-bearer", TA = mintToken(U.A), dirs = []; after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const sha = (b) => createHash("sha256").update(b).digest("hex");

t("E) أصول حقيقية من Media Engine الفعلي ← رفع عبر API ← حلّ asset:// ← نشر ← تقديم الصورة المعالجة بنفس البصمة؛ مرجع أصل موقع آخر/محرّك متوقف/تلاعب بالبصمة ← فشل صريح بلا نشر", { timeout: 180000 }, async () => {
  const W = mkdtempSync(join(tmpdir(), "core-media-")); dirs.push(W); spawnSync("python3", ["-I", join(MT, "make-fixtures.py"), join(W, "fx")]);
  const db = pg(D + "/env"), F = (n) => new Uint8Array(readFileSync(join(W, "fx", n)));
  db.run("set session_replication_role = replica; truncate public.media_assets, public.media_log, public.media_rate restart identity cascade;");
  const ids = JSON.parse(db.run(`with ua as (insert into auth.users (email, email_confirmed_at) values ('ca@test.invalid', now()) returning id), ub as (insert into auth.users (email, email_confirmed_at) values ('cb@test.invalid', now()) returning id),
    ca as (insert into saas_customers (name, owner_uid) select 'CORE A', id from ua returning id), cb as (insert into saas_customers (name, owner_uid) select 'CORE B', id from ub returning id),
    sa as (insert into saas_sites (customer_id, name, status) select id, 'core-site-a', 'active' from ca returning id), sb as (insert into saas_sites (customer_id, name, status) select id, 'core-site-b', 'active' from cb returning id)
    select json_build_object('ua',(select id from ua),'ub',(select id from ub),'sa',(select id from sa),'sb',(select id from sb))`));
  const TOK = { tokA: { id: ids.ua, email_confirmed_at: "x" }, tokB: { id: ids.ub, email_confirmed_at: "x" } };
  const engine = makeEngine({ rpc: db.rpc, storage: fsStorage(join(W, "bucket")), processor: null, serviceKey: SVC, limits: false, verifyUser: async (x) => TOK[x] ?? null, sleep: () => Promise.resolve(), log: () => {}, gemini: null });
  const S = await serve(engine); let boo = null;
  try {
    const upl = async (tok, file, site) => (await engine.handle({ method: "POST", path: "/v1/assets", query: {}, headers: { authorization: "Bearer " + tok, "x-file-name": file, "x-site-id": site }, body: F(file) })).json.asset;
    const A1 = await upl("tokA", "pend.png", ids.sa), B1 = await upl("tokB", "gem2.png", ids.sb); assert.ok(A1?.id && B1?.id, "رفع أصلين حقيقيين");
    const w = await new Promise((res) => { const p = spawn("python3", ["-I", join(TOOLS, "media_process.py"), "--worker", "--engine", S.url, "--once", "--name", "core-w"], { env: { PATH: process.env.PATH, MEDIA_SERVICE_KEY: SVC, MEDIA_GATEWAY_BEARER: BEARER } }); let o = ""; p.stdout.on("data", (d) => (o += d)); p.stderr.on("data", (d) => (o += d)); p.on("close", (c) => res({ c, o })); });
    assert.equal(w.c, 0, w.o); const ready = (await engine.handle({ method: "GET", path: "/v1/assets/" + A1.id, query: {}, headers: { authorization: "Bearer tokA" }, body: new Uint8Array(0) })).json.asset; assert.equal(ready.status, "ready"); assert.ok(ready.variants.some((v) => v.name === "full"));
    const mk = (over = {}) => mediaEngineMaterializer({ engineUrl: S.url, serviceKey: SVC, gatewayBearer: BEARER, siteFor: (p) => ({ "media-a": ids.sa }[p] ?? ids.sa), ...over });
    boo = await boot(tdirOf(W), { accounts: { [U.A]: { plan: "pro", status: "active" } }, media: mk() });
    const deployWith = async (id, html, media) => { await boo.api(TA, "POST", "/v1/projects", { name: id, id }); await boo.api(TA, "PUT", `/v1/projects/${id}/upload`, zipOf({ "index.html": html, "about/index.html": html.replace(/src="asset/g, 'src="asset') }), { "Content-Type": "application/zip" }); await boo.api(TA, "POST", `/v1/projects/${id}/deployments`, { subdomain: id }); return boo.jobs.runOnce(); };
    const r = await deployWith("media-a", `<!doctype html><html><body><img src="asset://${A1.id}"><img src="asset://${A1.id}/thumb"></body></html>`); assert.equal(r.status, "succeeded", JSON.stringify(r.job?.result));
    const home = (await boo.site("media-a.sabyor.com", "/")).body.toString(); assert.ok(!home.includes("asset://"), "لا مرجع معلّق"); const src = home.match(/src="(assets\/media\/[^"]+full\.webp)"/)?.[1]; assert.ok(src, home);
    const img = await boo.site("media-a.sabyor.com", "/" + src); assert.equal(img.status, 200); assert.equal(img.headers["content-type"].split(";")[0], "image/webp"); assert.equal(img.body.subarray(0, 4).toString("latin1"), "RIFF", "WebP حقيقية");
    const fullSha = ready.variants.find((v) => v.name === "full").sha256; assert.equal(sha(img.body), fullSha, "الصورة المنشورة تطابق بصمة المحرّك");
    assert.equal((await boo.site("media-a.sabyor.com", "/assets/media/manifest.json")).status, 200);
    // الفشل الصريح: أصل موقع آخر
    const x = await deployWith("media-x", `<img src="asset://${B1.id}">`); assert.equal(x.status, "failed"); assert.equal(x.job.result.error.code, "media_missing"); assert.equal(await boo.hosting.live("media-x"), null);
    // مرجع غير موجود
    const y = await deployWith("media-y", `<img src="asset://00000000-0000-4000-8000-000000000000">`); assert.equal(y.job.result.error.code, "media_missing");
    // محرّك متوقف
    const dead = mediaEngineMaterializer({ engineUrl: "http://127.0.0.1:9", serviceKey: SVC }); await assert.rejects(() => dead.materialize(new Map([["index.html", new TextEncoder().encode(`<img src="asset://${A1.id}">`)]]), { project: "media-a" }), /media_unavailable|غير متاح/);
    // تلاعب بالبصمة (محتوى مُتلاعَب به أثناء النقل)
    const evil = mediaEngineMaterializer({ engineUrl: S.url, serviceKey: SVC, gatewayBearer: BEARER, siteFor: () => ids.sa, fetchFn: async (u, o) => { const r = await fetch(u, o); if (!/\/content/.test(u)) return r; const b = new Uint8Array(await r.arrayBuffer()); b[b.length - 1] ^= 0xff; return new Response(b, { status: 200 }); } });
    await assert.rejects(() => evil.materialize(new Map([["index.html", new TextEncoder().encode(`<img src="asset://${A1.id}">`)]]), { project: "media-a" }), /media_integrity|البصمة/);
    // موقع بلا مراجع: لا اتصال بالمحرّك إطلاقاً
    const calls = []; const none = mediaEngineMaterializer({ engineUrl: S.url, serviceKey: SVC, fetchFn: async (...a) => { calls.push(a); throw new Error("must not call"); } }); const rr = await none.materialize(new Map([["index.html", new TextEncoder().encode("<p>no refs</p>")]]), { project: "p" }); assert.equal(rr.refs, 0); assert.equal(calls.length, 0);
  } finally { await boo?.close(); await S.close(); }
});
function tdirOf(W) { const d = mkdtempSync(join(tmpdir(), "core-media-stack-")); dirs.push(d); return d; }
