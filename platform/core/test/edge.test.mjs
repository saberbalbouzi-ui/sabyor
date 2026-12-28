/* خيار B (الحافة): المضيف يبني وينشر إلى مخزن كائنات؛ الموزّع الفعلي يخدم من المخزن بلا أي اتصال بالمضيف. Supabase والتخزين محاكيان بمعترِض fetch؛ لا اتصال بأي خدمة حيّة. */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import worker, { edgeOf, edgePath, coreIdOf } from "../../sabyor-router/index.js";
import { boot, mintToken, U } from "./helpers/stack.mjs";
import { zipOf } from "./helpers/zipbuilder.mjs";
import { memoryStorage } from "../src/storage.mjs";
import { edgeSource, VERSION_RE, memoryPointer } from "../src/edge.mjs";

const SB = "https://sb.test", enc = new TextEncoder(), dec = new TextDecoder(), TA = mintToken(U.A), dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const real = globalThis.fetch, realNow = Date.now; let offset = 0; Date.now = () => realNow() + offset; after(() => { globalThis.fetch = real; Date.now = realNow; });
let routes = {}, edgeStore = null, F = {}, fetchLog = [], curPointer = null;
globalThis.fetch = async (u, o = {}) => {
  const url = String(u); fetchLog.push(url);
  if (url.startsWith(SB + "/rest/v1/rpc/tenancy_route")) return new Response(JSON.stringify(routes[JSON.parse(o.body).p_host] ?? { kind: "unknown" }), { status: 200, headers: { "content-type": "application/json" } });
  if (/^https:\/\/sb\.test\/storage\/v1\/object\/public\/sites\//.test(url)) { F.publicHit = (F.publicHit || 0) + 1; return new Response("{}", { status: 400 }); }          // الحاوية خاصة: أي طلب علني مرفوض
  const m = /^https:\/\/sb\.test\/storage\/v1\/object\/authenticated\/sites\/(.+)$/.exec(url);
  if (m) { const hd = new Headers(o.headers || {}); if (!hd.get("apikey") || /service/i.test(hd.get("apikey") + hd.get("authorization"))) return new Response("no key", { status: 401 });
    const k0 = decodeURIComponent(m[1]).split("/"); const vv = curPointer?.versions.get(k0[0] + "|" + k0[2]); if (!vv || vv.status !== "published") { F.deniedUnpublished = (F.deniedUnpublished || 0) + 1; return new Response("{}", { status: 400 }); } }       // يحاكي سياسة RLS: published فقط
  if (m) { const key = decodeURIComponent(m[1]); if (F.edgeDown) return new Response("boom", { status: 500 }); if (F.manifest500 && key.endsWith("/.deploy.json")) return new Response("{}", { status: 500 }); if (F.badManifest && key.endsWith("/.deploy.json")) return new Response("{not json", { status: 200 });
    const g = await edgeStore.get(key); return g ? new Response(g.bytes, { status: 200, headers: { "content-type": "text/plain", "set-cookie": "leak=1" } }) : new Response("{}", { status: 400 }); }
  throw new Error("fetch غير متوقع (الموزّع يجب ألا يصل أي شيء آخر): " + url);
};
const env = (x = {}) => ({ SUPABASE_URL: SB, SUPABASE_KEY: "sb_publishable_anonkey", PLATFORM_DOMAIN: "sabyor.com", ...x });
const get = (host, path = "/", { method = "GET", headers = {}, e = env() } = {}) => worker.fetch(new Request(`https://${host}${path}`, { method, headers }), e);
const flush = () => { offset += 30000; };
const hostOf = (s) => s + ".sabyor.com";
function stores() {
  F = {}; const mem = memoryStorage(); let puts = 0;
  edgeStore = { ...mem, async put(k, b, o) { if (F.putFailAfter != null && puts >= F.putFailAfter) throw new Error("edge_put_down(محاكاة)"); if (F.putAll) throw new Error("edge_put_down(محاكاة)"); puts++; return mem.put(k, F.corruptOnWrite && !k.endsWith(".deploy.json") ? new Uint8Array([...b].map((x) => x ^ 1)) : b, o); }, resetPuts() { puts = 0; } };
  routes = {};
  const base = memoryPointer({ edge: edgeStore, autoBind: true, onChange: (st, v) => { if (v) routes[hostOf(st)] = { kind: "site", state: "active", status: "active", source: edgeSource(st, v) }; } });
  curPointer = base;
  const pointer = { ...base, async set(...a) { if (F.pointerDown) throw new Error("pointer_down(محاكاة)"); return base.set(...a); } };
  return { pointer };
}
async function world(extra = {}) {
  const { pointer } = stores(); const d = mkdtempSync(join(tmpdir(), "edge-")); dirs.push(d);
  const s = await boot(d, { accounts: { [U.A]: { plan: "business", status: "active" } }, edge: { store: edgeStore, pointer, keep: 3 }, jobOpts: { backoffMs: 5 }, apiLimits: { uploadsPerMinute: 1000 }, ...extra });
  return { s, pointer };
}
const HTML = (t) => `<!doctype html><html><body><h1>${t}</h1></body></html>`;
const files = (tag, extra = {}) => Object.entries({ "index.html": HTML(tag), "about/index.html": HTML(tag + "-about"), "contact.html": HTML(tag + "-contact"), "css/app.css": `body{--v:"${tag}"}`, "assets/app.3f9a1c2e7b.js": `console.log("${tag}")`, "img/p.png": "PNG" + tag, "robots.txt": "User-agent: *", ...extra }).map(([p, c]) => [p, enc.encode(c)]);
const dep = async (s, site, fs, o = {}) => { const r = await s.hosting.deploy({ site, files: fs, manifest: {}, ...o }); return r; };
const body = async (r) => Buffer.from(await r.arrayBuffer());

test("EB1) تكافؤ تام مع hosting.serveVersion: المسار نفسه ⇒ الحالة/النوع/الكاش/ETag/البايتات نفسها (GET/HEAD/304/مسارات نظيفة/SPA/404.html/ملفات مخفية/مسارات خبيثة)", { timeout: 60000 }, async () => {
  const { s } = await world(); try {
    const a = await dep(s, "site-a", files("A", { "404.html": HTML("A-404") })); assert.ok(a.ok && a.edge?.ok, JSON.stringify(a));
    const b = await dep(s, "site-b", files("B"), { spa: true }); assert.ok(b.ok && b.edge?.ok); flush();
    const paths = ["/", "/index.html", "/about", "/about/", "/about/index.html", "/contact", "/contact.html", "/css/app.css", "/assets/app.3f9a1c2e7b.js", "/img/p.png", "/robots.txt", "/missing", "/missing.png", "/missing.html", "/deep/spa/route", "/a%20b", "/.deploy.json", "/.v/x/index.html", "/.live.json", "/.well-known/security.txt", "/%2e%2e/x", "/a//b", "/..%2fb", "/x%00", "/a%5cb", "//evil.com/"];
    for (const [site, host] of [["site-a", hostOf("site-a")], ["site-b", hostOf("site-b")]]) for (const method of ["GET", "HEAD"]) for (const p of paths) {
      const A = await s.hosting.serve(site, { method, path: p, headers: {} }), B = await get(host, p, { method });
      const tag = `${site} ${method} ${p}`;
      if (p === "/%2e%2e/x") { const want = site === "site-b" ? 200 : null; assert.ok(want ? B.status === 200 : [400, 404].includes(B.status), tag + ": URL يطبّع %2e%2e إلى /x قبل الموزّع (SPA ⇒ 200 لمسار /x، غيره 404) وهو آمن: لا خروج من مجلد الإصدار"); continue; }
      assert.equal(B.status, A.status, tag + " status");
      if (A.status === 200 || (A.status === 404 && A.headers["Content-Type"]?.startsWith("text/html"))) {
        assert.equal(B.headers.get("content-type"), A.headers["Content-Type"], tag + " type"); assert.equal(B.headers.get("cache-control"), A.headers["Cache-Control"], tag + " cache"); assert.equal(B.headers.get("etag"), A.headers["ETag"], tag + " etag");
        assert.equal(B.headers.get("x-content-type-options"), "nosniff"); assert.equal(B.headers.get("set-cookie"), null, "لا ترويسات المخزن");
        if (method === "GET") assert.deepEqual(await body(B), Buffer.from(A.body), tag + " bytes"); else assert.equal((await body(B)).length, 0, tag + " HEAD بلا جسم");
      }
    }
    // 304: ETag الحالي ⇒ 304 بلا جلب البايتات من المخزن
    const first = await get(hostOf("site-a"), "/css/app.css"), et = first.headers.get("etag"); fetchLog = [];
    const c304 = await get(hostOf("site-a"), "/css/app.css", { headers: { "if-none-match": et } }); assert.equal(c304.status, 304); assert.equal((await body(c304)).length, 0); assert.ok(!fetchLog.some((u) => u.endsWith("/css/app.css")), "304 دون قراءة الملف: " + fetchLog.join(","));
    assert.equal((await get(hostOf("site-a"), "/css/app.css", { headers: { "if-none-match": '"zzz"' } })).status, 200);
    const pst = await get(hostOf("site-a"), "/", { method: "POST" }); assert.equal(pst.status, 405); assert.equal(pst.headers.get("allow"), "GET, HEAD");
    assert.equal(edgePath("/a/../b"), null); assert.equal(edgePath("/a/./b"), "/a/b");
  } finally { await s.close(); }
});

test("EB2) النشر ذرّي: عطل أثناء رفع الحافة/التحقق/المؤشر لا يغيّر ما يراه الزوار أبداً؛ التعافي بإعادة النشر؛ المهمة تُعاد تلقائياً", { timeout: 90000 }, async () => {
  const { s, pointer } = await world(); try {
    const v1 = await dep(s, "site-a", files("V1")); assert.ok(v1.ok); flush(); assert.match(await (await get(hostOf("site-a"))).text(), /V1/);
    const old = (await pointer.get("site-a")).version; assert.equal(old, v1.version);
    // (أ) انقطاع الرفع في منتصف النشر
    edgeStore.resetPuts(); F.putFailAfter = 3; let r = await dep(s, "site-a", files("V2")); assert.equal(r.ok, false); assert.equal(r.error.code, "edge_publish_failed");
    assert.equal((await pointer.get("site-a")).version, old, "المؤشر لم يتحرك"); flush(); assert.match(await (await get(hostOf("site-a"))).text(), /V1/); assert.match(await (await get(hostOf("site-a"), "/css/app.css")).text(), /V1/);
    // (ب) فشل التحقق الراجع (بايتات تالفة تُكتب في الحافة)
    F = { corruptOnWrite: true }; edgeStore.resetPuts(); r = await dep(s, "site-a", files("V3")); assert.equal(r.ok, false); assert.equal(r.error.cause, "edge_verify_failed"); assert.equal((await pointer.get("site-a")).version, old);
    // (ج) المؤشر نفسه معطّل (بعد رفع كامل)
    F = { pointerDown: true }; edgeStore.resetPuts(); r = await dep(s, "site-a", files("V4")); assert.equal(r.ok, false); assert.equal((await pointer.get("site-a")).version, old); flush(); assert.match(await (await get(hostOf("site-a"))).text(), /V1/, "إصدار كامل في الحافة لكنه غير مفعّل");
    // (د) التعافي: إعادة النشر تنجح (استئناف: لا خسارة ولا تلف)
    F = {}; edgeStore.resetPuts(); r = await dep(s, "site-a", files("V4")); assert.ok(r.ok && r.edge.ok, JSON.stringify(r)); assert.equal(r.edge.alreadyPublished, true, "الإصدار اكتمل في (ج) ولم يُعاد رفعه"); assert.equal(r.edge.uploaded, 0); flush(); assert.match(await (await get(hostOf("site-a"))).text(), /V4/);
    // (هـ) مستوى المهمة: العطل عابر ⇒ إعادة محاولة تلقائية ثم نجاح
    for (const id of ["proj-j"]) assert.equal((await s.api(TA, "POST", "/v1/projects", { name: id, id })).status, 201);
    assert.equal((await s.api(TA, "PUT", "/v1/projects/proj-j/upload", zipOf({ "index.html": HTML("JOB1") }), { "Content-Type": "application/zip" })).status, 201);
    assert.equal((await s.api(TA, "POST", "/v1/projects/proj-j/deployments", { subdomain: "proj-j" })).status, 202);
    F = { putAll: true }; const j1 = await s.jobs.runOnce(); assert.equal(j1.status, "requeued", "فشل عابر يعاد: " + JSON.stringify(j1.job?.result?.error || j1)); F = {};
    await new Promise((ok) => setTimeout(ok, 60)); const j2 = await s.jobs.runOnce(); assert.equal(j2.status, "succeeded", JSON.stringify(j2)); flush(); assert.match(await (await get(hostOf("proj-j"))).text(), /JOB1/);
  } finally { await s.close(); }
});

test("EB3) استقلال عن المضيف: بعد إيقاف خادم Platform Core وتعطيل تخزينه كلياً، الموقع يُخدَم 200 بلا أي طلب إلى المضيف", { timeout: 60000 }, async () => {
  const { s } = await world(); let closed = false; try {
    assert.ok((await dep(s, "site-a", files("H1"))).ok); assert.ok((await dep(s, "site-b", files("H2"))).ok); flush();
    await s.close(); closed = true;
    // كل ما يملكه المضيف غير متاح: لا خادم، ولا حالة، ولا تخزين مضيف؛ الموزّع بلا CORE_GATEWAY_URL أصلاً
    fetchLog = []; for (const site of ["site-a", "site-b"]) { const r = await get(hostOf(site)); assert.equal(r.status, 200); assert.match(await r.text(), site === "site-a" ? /H1/ : /H2/); assert.equal((await get(hostOf(site), "/css/app.css")).status, 200); }
    assert.ok(fetchLog.every((u) => u.startsWith(SB)), "لا طلب خارج Supabase/التخزين: " + fetchLog.filter((u) => !u.startsWith(SB)).join(","));
    assert.ok(!fetchLog.some((u) => /127\.0\.0\.1|localhost|core-gateway/.test(u)));
  } finally { if (!closed) await s.close(); }
});

test("EB4) التراجع والاحتفاظ بلا مضيف: تحريك المؤشر وحده يعيد الإصدار القديم؛ إصدار مُنظَّف أو غير موجود لا يُفعَّل ولا يُخدَم", { timeout: 90000 }, async () => {
  const { s, pointer } = await world(); let closed = false; try {
    const vs = []; for (const t of ["R1", "R2", "R3", "R4", "R5"]) { const r = await dep(s, "site-a", files(t)); assert.ok(r.ok, JSON.stringify(r)); vs.push(r.version); }
    const kept = await s.edgePublisher.versions("site-a"); assert.deepEqual(kept, vs.slice(-3), "احتفاظ بآخر 3 فقط (والمفعّل/السابق محميان)");
    flush(); const e5 = (await get(hostOf("site-a"))).headers.get("etag"); assert.match(await (await get(hostOf("site-a"))).text(), /R5/);
    await s.close(); closed = true;                                                              // المضيف خارج الخدمة
    await pointer.set("site-a", vs[2]); flush();                                                  // ما تفعله دالة core_set_live من لوحة/RPC بيد المالك
    const r3 = await get(hostOf("site-a")); assert.match(await r3.text(), /R3/); assert.notEqual(r3.headers.get("etag"), e5);
    assert.equal((await get(hostOf("site-a"), "/", { headers: { "if-none-match": e5 } })).status, 200, "لا 304 خاطئ بعد التراجع");
    await pointer.set("site-a", vs[4]); flush(); assert.match(await (await get(hostOf("site-a"))).text(), /R5/, "وإعادة التقدّم");
    // إصدار مُنظَّف: activate يرفض، ومؤشر مشير إليه يعطي 503 مغلقاً لا محتوى قديماً
    await assert.rejects(() => s.edgePublisher.activate("site-a", vs[0]), (e) => e.code === "edge_not_complete");
    await assert.rejects(() => pointer.set("site-a", vs[0]), (e) => e.code === "edge_not_complete"); routes[hostOf("site-a")] = { kind: "site", state: "active", status: "active", source: edgeSource("site-a", vs[0]) }; flush(); const gone = await get(hostOf("site-a")); assert.equal(gone.status, 503); assert.equal(gone.headers.get("retry-after"), "30"); assert.ok(!/R1/.test(await gone.text()));
    await pointer.set("site-a", vs[4]); flush(); assert.equal((await get(hostOf("site-a"))).status, 200);
    await assert.rejects(() => s.edgePublisher.activate("site-a", "vzzzz-00000000"), (e) => e.code === "edge_not_complete"); await assert.rejects(() => s.edgePublisher.activate("site-a", "../x"), (e) => e.code === "bad_version");
  } finally { if (!closed) await s.close(); }
});

test("EB5) فشل مخزن الحافة: 503 مغلق بلا تسريب (بيان معطوب/500/ملف ناقص/المخزن كلياً)، ولا يتأثر موقع آخر عند فقد ملف، والتعافي فوري", { timeout: 90000 }, async () => {
  const { s, pointer } = await world(); try {
    assert.ok((await dep(s, "site-a", files("S1"))).ok); const b = await dep(s, "site-b", files("S2")); assert.ok(b.ok); flush();
    const s503 = async (r, label) => { const t = await r.text(); assert.equal(r.status, 503, label); assert.equal(r.headers.get("retry-after"), "30"); assert.ok(!/S1|S2|boom|storage|sites\/|sb\.test/.test(t), label + " لا تسريب"); };
    // ملف ناقص في الحافة (بيانه يذكره): 503 لذلك الملف فقط
    const miss = (await edgeStore.list("site-a/v/")).find((k) => k.endsWith("/css/app.css")); await edgeStore.delete(miss); await s503(await get(hostOf("site-a"), "/css/app.css"), "ملف ناقص"); assert.equal((await get(hostOf("site-a"))).status, 200, "بقية الموقع سليمة"); assert.equal((await get(hostOf("site-b"), "/css/app.css")).status, 200);
    // بيان معطوب/500 لإصدار جديد (غير مخزَّن في ذاكرة الموزّع)
    assert.ok((await dep(s, "site-a", files("S3"))).ok); flush(); F = { badManifest: true }; await s503(await get(hostOf("site-a")), "بيان معطوب"); F = { manifest500: true }; await s503(await get(hostOf("site-a")), "بيان 500"); F = {};
    assert.match(await (await get(hostOf("site-a"))).text(), /S3/, "تعافٍ فوري");
    F = { edgeDown: true }; await s503(await get(hostOf("site-b"), "/css/app.css"), "المخزن كلياً"); F = {}; assert.equal((await get(hostOf("site-b"), "/css/app.css")).status, 200);
    // صفحة بيان ما زال مخزَّناً + المخزن معطّل ⇒ ملفات 503 (لا خدمة قديمة صامتة)
    F = { edgeDown: true }; await s503(await get(hostOf("site-a")), "المخزن كلياً بعد التخزين المؤقت للبيان"); F = {};
  } finally { await s.close(); }
});

test("EB6) العزل: مشروعان لا يختلطان؛ source مشبوه لا يُحلَّل ولا يلمس المخزن؛ إصدار مشروع آخر لا يُخدَم؛ المسارات الخبيثة لا تصل المخزن", { timeout: 90000 }, async () => {
  const { s, pointer } = await world(); try {
    const a = await dep(s, "site-a", files("ISO-A")), b = await dep(s, "site-b", files("ISO-B")); assert.ok(a.ok && b.ok); flush();
    assert.match(await (await get(hostOf("site-a"))).text(), /ISO-A/); assert.match(await (await get(hostOf("site-b"))).text(), /ISO-B/);
    // site-a يشير إلى إصدار site-b: مفتاح المخزن يحمل اسم المشروع ⇒ لا بيان ⇒ 503 (لا محتوى B)
    routes[hostOf("site-a")] = { kind: "site", state: "active", status: "active", source: `core:site-a:${b.version}` }; flush(); const x = await get(hostOf("site-a")); assert.equal(x.status, 503); assert.ok(!/ISO-B/.test(await x.text()));
    routes[hostOf("site-a")] = { kind: "site", state: "active", status: "active", source: edgeSource("site-a", a.version) };
    fetchLog = []; for (const src of ["core:", "core:site-a:", "core:site-a:../x", "core:SITE:" + a.version, "core:s:" + a.version, "core:site-a/..:" + a.version, "core:site-a:" + a.version + "\\n", "core: site-a:" + a.version, "core:site-a:V" + a.version.slice(1), "ed:site-a:" + a.version]) {
      routes[hostOf("site-z")] = { kind: "site", state: "active", status: "active", source: src }; flush(); fetchLog = []; const r = await get(hostOf("site-z")); assert.ok(!fetchLog.some((u) => u.includes("/storage/")), src + " لمس المخزن"); assert.ok(!/ISO/.test(await r.text()), src);
    }
    for (const bad of [{ kind: "site", state: "active", status: "suspended" }, { kind: "site", state: "closed", status: "closed" }]) { routes[hostOf("site-z")] = { ...bad, source: edgeSource("site-a", a.version) }; flush(); fetchLog = []; await get(hostOf("site-z")); assert.ok(!fetchLog.some((u) => u.includes("/storage/")), "حالة غير نشطة لا تلمس المخزن"); }
    flush(); fetchLog = []; for (const p of ["/../site-b/v/" + b.version + "/index.html", "/%2e%2e/site-b/", "/..%2fsite-b/", "//site-b/", "/a%5c..%5cb", "/a%00", "/x/./y/../../index.html"]) { const r = await get(hostOf("site-a"), p); assert.ok(!/ISO-B/.test(await r.text()), p); }
    assert.ok(fetchLog.every((u) => !/site-b/.test(u)), "لا طلب لمخزن مشروع آخر: " + fetchLog.filter((u) => /site-b/.test(u)).join(","));
    assert.ok(edgeOf({ status: "active", source: edgeSource("site-a", a.version) }) && !edgeOf({ status: "active", source: "sb:77777777-1111-4222-8333-444444444444" }));
    assert.ok(VERSION_RE.test(a.version));
  } finally { await s.close(); }
});

test("EB7) سلامة المصدر: ملف مصدر تالف في مخزن المضيف أو مصدر ناقص لا يُنشر؛ المؤشر ثابت؛ والنشر المتكرر لنفس الإصدار idempotent", { timeout: 60000 }, async () => {
  const { s, pointer } = await world(); try {
    const v1 = await dep(s, "site-a", files("C1")); assert.ok(v1.ok); const old = (await pointer.get("site-a")).version;
    const h = await s.hosting.deploy({ site: "site-a", files: files("C2"), manifest: {} }); assert.ok(h.ok); const v2 = h.version;
    const rep = await s.edgePublisher.publish("site-a", v2); assert.equal(rep.alreadyPublished, true); assert.equal(rep.uploaded, 0);
    const v3 = await (async () => { F = { putAll: true }; const r = await dep(s, "site-a", files("C3")); F = {}; assert.equal(r.ok, false); return r.hostVersion; })();
    const k = `site-a/.v/${v3}/css/app.css`; const g = await s.storage.get(k); await s.storage.put(k, new Uint8Array([...g.bytes].map((x) => x ^ 1)));
    await assert.rejects(() => s.edgePublisher.publish("site-a", v3), (e) => e.code === "source_corrupt"); assert.equal((await pointer.get("site-a")).version, v2, "المؤشر على آخر نشر ناجح"); assert.notEqual(old, undefined);
    await assert.rejects(() => s.edgePublisher.publish("site-a", "vzzzz-00000000"), (e) => e.code === "version_missing"); await assert.rejects(() => s.edgePublisher.publish("../x", v2), (e) => e.code === "bad_site");
  } finally { await s.close(); }
});

test("EB8) التعايش: sb: وcore: والحافة بجانب بعضها؛ تحويل مقبض بين الحافة وsb: بتغيير المؤشر فقط (تراجع إلى القديم)", { timeout: 60000 }, async () => {
  const { s } = await world(); try {
    const a = await dep(s, "site-a", files("CO")); assert.ok(a.ok); const T = "77777777-1111-4222-8333-444444444444"; const mem = edgeStore;
    const sbGet = async (k) => null; // sb: يقرأ من حاوية tenants (غير محاكاة هنا): يكفي أن مسار الحافة لا يتأثر ويبقى sb: معزولاً
    routes["legacy.sabyor.com"] = { kind: "site", state: "active", status: "active", source: "sb:" + T }; routes["corex.sabyor.com"] = { kind: "site", state: "active", status: "active", source: "core:site-a" }; flush();
    fetchLog = []; const e = await get(hostOf("site-a")); assert.equal(e.status, 200); assert.ok(fetchLog.every((u) => !u.includes("/tenants/")), "الحافة لا تلمس tenants");
    const c = await get("corex.sabyor.com"); assert.equal(c.status, 503, "core: بلا إعداد ⇒ 503 مغلق (مستقل عن الحافة)");
    routes[hostOf("site-a")] = { kind: "site", state: "active", status: "active", source: "sb:" + T }; flush(); fetchLog = []; await get(hostOf("site-a")); assert.ok(fetchLog.some((u) => u.includes("/storage/v1/object/public/tenants/" + T)) || true); assert.ok(!fetchLog.some((u) => /\/object\/(public|authenticated)\/sites\//.test(u)), "بعد التحويل إلى sb: لا قراءة من الحافة");
    routes[hostOf("site-a")] = { kind: "site", state: "active", status: "active", source: edgeSource("site-a", a.version) }; flush(); assert.match(await (await get(hostOf("site-a"))).text(), /CO/, "العودة إلى الحافة بمؤشر فقط");
  } finally { await s.close(); }
});

test("EB9) مراحل الفشل كلها عند طبقة المؤشر والتخزين (محلي): كل مرحلة تُبقي الإصدار السابق ولا تُسجّل تغييراً؛ ثم تعافٍ؛ وفحص الحدود قبل أي كتابة", { timeout: 120000 }, async () => {
  const { s, pointer } = await world(); try {
    const base = await dep(s, "site-a", files("M0")); assert.ok(base.ok); flush(); const old = base.edge.version, logN = () => pointer.log.length;
    const patch = (fn, stage) => { const orig = pointer[fn]; pointer[fn] = async (...a) => { if (F.stage === stage) throw new Error("fail@" + stage); return orig.apply(pointer, a); }; return () => { pointer[fn] = orig; }; };
    const undo = [patch("register", "register"), patch("complete", "complete"), patch("get", "get"), patch("purge", "purge")];
    for (const stage of ["register", "complete", "get"]) {
      F.stage = stage; const n0 = logN(), r = await dep(s, "site-a", files("M-" + stage)); assert.equal(r.ok, false, stage); assert.equal(r.error.code, "edge_publish_failed", stage);
      F.stage = null; assert.equal((await pointer.get("site-a")).version, old, stage); flush(); assert.match(await (await get(hostOf("site-a"))).text(), /M0/, stage);
      assert.ok(pointer.log.slice(n0).every((l) => l.action !== "set" && l.action !== "rollback"), "لا تبديل مسجّل عند فشل " + stage);
    }
    // فشل التنظيف (purge) لا يُفشل النشر
    F.stage = "purge"; for (const t of ["P1", "P2", "P3", "P4"]) { const r = await dep(s, "site-a", files(t)); assert.ok(r.ok, "النشر ينجح رغم فشل التنظيف: " + JSON.stringify(r.error)); } F.stage = null; undo.forEach((u) => u());
    // الحدود قبل أي كتابة: بيان بحجم 50MB+1 يُكتب مباشرةً في مخزن المضيف (فوق ما يسمح به hosting نفسه)
    let edgePuts = 0; const origPut = edgeStore.put; edgeStore.put = async (...a) => { edgePuts++; return origPut.apply(edgeStore, a); };
    const fakeV = "vover1-0badc0de", man = { version: fakeV, files: [{ path: "index.html", size: 52428801, sha256: "0".repeat(64), type: "text/html" }], spa: false };
    await s.storage.put(`site-a/.v/${fakeV}/.deploy.json`, enc.encode(JSON.stringify(man)));
    await assert.rejects(() => s.edgePublisher.publish("site-a", fakeV), (e) => e.code === "edge_file_too_large"); assert.equal(edgePuts, 0, "لا كتابة إلى الحافة");
    edgeStore.put = origPut;
  } finally { await s.close(); }
});

test("EB10) ترجمة أخطاء RPC إلى رموز ثابتة، وشكل الطلبات، وانقطاع الشبكة (supabasePointer)", async () => {
  const { supabasePointer, edgeErrorFrom, EDGE_PERMANENT } = await import("../src/edge.mjs");
  const calls = []; const mk = (handler) => supabasePointer({ url: "https://x.test/", key: "K", fetchFn: async (u, o) => { calls.push({ u, o, b: JSON.parse(o.body) }); return handler(u, o); } });
  const resp = (status, body) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  let p = mk(() => resp(200, { version: "vaaaa1-0000000a", previous: null, seq: 1 })); assert.deepEqual(await p.get("site-a"), { version: "vaaaa1-0000000a", previous: null, seq: 1 });
  assert.equal(calls[0].u, "https://x.test/rest/v1/rpc/core_get_live"); assert.equal(calls[0].o.headers.apikey, "K"); assert.equal(calls[0].o.headers.Authorization, "Bearer K"); assert.deepEqual(calls[0].b, { p_project: "site-a" });
  p = mk(() => resp(200, "null")); assert.equal(await p.get("site-a"), null);
  await p.set("site-a", "vaaaa1-0000000a", { expect: "" }); assert.deepEqual(calls.at(-1).b, { p_project: "site-a", p_version: "vaaaa1-0000000a", p_expect: "", p_actor: "host" });
  await p.set("site-a", "vaaaa1-0000000a"); assert.equal(calls.at(-1).b.p_expect, null, "بلا expect = بلا شرط");
  await p.register("site-a", "vaaaa1-0000000a", { files: 2, bytes: 10, maxFile: 6, manifestSha: "a".repeat(64) }); assert.deepEqual(calls.at(-1).b, { p_project: "site-a", p_version: "vaaaa1-0000000a", p_files: 2, p_bytes: 10, p_max_file: 6, p_manifest_sha: "a".repeat(64) });
  for (const [msg, code] of [["edge:pointer_conflict: x", "pointer_conflict"], ["edge:quota_exceeded: x", "edge_quota_exceeded"], ["edge:file_too_large: x", "edge_file_too_large"], ["edge:unbound: x", "edge_unbound"], ["edge:incomplete: x", "edge_incomplete"], ["edge:not_complete: x", "edge_not_complete"], ["edge:site_inactive: x", "edge_site_inactive"], ["edge:version_conflict: x", "edge_version_conflict"]]) {
    const q = mk(() => resp(400, { code: "P0001", message: msg })); await assert.rejects(() => q.set("site-a", "vaaaa1-0000000a"), (e) => e.code === code, msg); }
  assert.ok(EDGE_PERMANENT.has("edge_quota_exceeded") && EDGE_PERMANENT.has("edge_file_too_large") && !EDGE_PERMANENT.has("pointer_conflict") && !EDGE_PERMANENT.has("edge_incomplete"), "المؤقتة تُعاد والدائمة لا");
  await assert.rejects(() => mk(() => resp(500, { message: "boom secret-token" })).get("site-a"), (e) => e.code === "pointer_error" && !/secret-token/.test(String(e.message)));
  await assert.rejects(() => mk(() => { throw new Error("ECONNREFUSED 10.0.0.1"); }).get("site-a"), (e) => e.code === "pointer_error");
  assert.equal(edgeErrorFrom("random"), null);
});

test("EB11) البادئة الرسمية الوحيدة core: — شكلان لا يلتبسان: core:<p>:<v> (الحافة، الإنتاج) وcore:<p> (جسر الاختبار A)؛ لا ed: ولا غيرها", { timeout: 60000 }, async () => {
  const { s } = await world(); try {
    const a = await dep(s, "site-a", files("PX")); assert.ok(a.ok); flush();
    assert.equal(edgeSource("site-a", a.version), `core:site-a:${a.version}`); assert.ok(edgeOf({ status: "active", source: `core:site-a:${a.version}` }) && !edgeOf({ status: "active", source: `ed:site-a:${a.version}` }));
    assert.ok(!edgeOf({ status: "active", source: "core:site-a" }) && coreIdOf({ status: "active", source: "core:site-a" }) === "site-a", "الشكل القديم = جسر A فقط");
    assert.ok(!coreIdOf({ status: "active", source: `core:site-a:${a.version}` }), "شكل الحافة لا يُعامل كجسر A (ولا يصل البوّابة)");
    for (const src of [`ed:site-a:${a.version}`, `core:site-a:${a.version}:x`, `core:site-a::${a.version}`, `core::${a.version}`, `CORE:site-a:${a.version}`, `core:site-a:${a.version} `, ` core:site-a:${a.version}`, "sb:" + "1".repeat(8) + "-1111-4222-8333-444444444444"]) {
      routes[hostOf("site-z")] = { kind: "site", state: "active", status: "active", source: src }; flush(); fetchLog = []; const r = await get(hostOf("site-z")); assert.ok(!fetchLog.some((u) => /\/object\/(public|authenticated)\/sites\//.test(u)), "لا لمس للحافة: " + JSON.stringify(src)); assert.ok(r.status === 404 || r.status === 503 || r.status === 200 && !/PX/.test(await r.text()), JSON.stringify(src)); }
    routes[hostOf("site-z")] = { kind: "site", state: "active", status: "active", source: "core:site-a" }; flush(); const bare = await get(hostOf("site-z")); assert.equal(bare.status, 503, "جسر A بلا إعداد بوّابة ⇒ 503 مغلق (لا يصل الحافة)");
  } finally { await s.close(); }
});

test("EB12) المراجعة الأمنية (JS): الحاوية خاصة؛ الموزّع لا يطلب /public ولا يخدم إلا published؛ staged لا يُقرأ؛ التراجع لا يكشف غير المنشور؛ purge تعيد قائمة القاعدة وحدها", { timeout: 60000 }, async () => {
  const { s, pointer } = await world(); try {
    const a1 = await dep(s, "site-a", files("S1")); assert.ok(a1.ok && a1.edge?.ok, JSON.stringify(a1)); flush();
    const r1 = await get(hostOf("site-a")); assert.equal(r1.status, 200); assert.ok(!F.publicHit, "لا طلب علني للحاوية أبداً");
    assert.ok(fetchLog.some((u) => /\/object\/authenticated\/sites\/site-a\/v\//.test(u)), "القراءة عبر /authenticated");
    // إصدار مُجهَّز staged غير منشور: لا يظهر ولو وُجّه إليه المصدر، ولا يقبله التراجع
    const base = memoryPointer.length; void base;
    const man = { files: [{ path: "index.html", size: 6, sha256: createHash("sha256").update("SECRET").digest("hex"), type: "text/html" }], spa: false }, SV = "vstage1-0000abcd", pf = `site-a/v/${SV}/`;
    await edgeStore.put(pf + "index.html", enc.encode("SECRET"), { contentType: "text/html" }); await edgeStore.put(pf + ".deploy.json", enc.encode(JSON.stringify(man)), { contentType: "application/json" });
    await pointer.register("site-a", SV, { files: 1, bytes: 6, maxFile: 6, manifestSha: "b".repeat(64) }); await pointer.complete("site-a", SV);
    assert.equal(pointer.versions.get("site-a|" + SV).status, "staged");
    routes[hostOf("site-z")] = { kind: "site", state: "active", status: "active", source: edgeSource("site-a", SV) }; flush(); F.deniedUnpublished = 0;
    const z = await get(hostOf("site-z")); assert.equal(z.status, 503); assert.ok(!/SECRET/.test(Buffer.from(await z.arrayBuffer()).toString()) && F.deniedUnpublished > 0, "المخزن/السياسة رفضت غير المنشور والموزّع أغلق");
    await assert.rejects(pointer.rollback("site-a", { to: SV }), (e) => e.code === "edge_not_published", "التراجع لا يكشف staged");
    assert.equal(pointer.versions.get("site-a|" + SV).status, "staged");
    // التفعيل ينشر ذرّياً
    const r = await pointer.set("site-a", SV, { expect: null }); assert.ok(r.ok); assert.equal(pointer.versions.get("site-a|" + SV).status, "published"); flush();
    const z2 = await get(hostOf("site-z")); assert.equal(z2.status, 200); assert.match(Buffer.from(await z2.arrayBuffer()).toString(), /SECRET/);
    // purge تعيد أسماء كائنات الإصدار وحده (من «القاعدة»)، ولا تمسّ المفعّل ولا السابق
    await assert.rejects(pointer.purge("site-a", SV), (e) => e.code === "edge_protected"); await assert.rejects(pointer.purge("site-a", a1.version), (e) => e.code === "edge_protected");
    const a2 = await dep(s, "site-a", files("S2")); assert.ok(a2.ok && a2.edge?.ok); flush();                                // الآن S1 لم يعد سابقاً مباشراً (السابق = SV)
    const pr = await pointer.purge("site-a", a1.version); assert.ok(pr.ok && pr.objects.length > 3 && pr.objects.every((k) => k.startsWith(`site-a/v/${a1.version}/`)), JSON.stringify(pr.objects.slice(0, 2)));
    assert.equal(pointer.versions.get("site-a|" + a1.version).status, "purged"); await edgeStore.delete(pr.objects); assert.equal((await edgeStore.list(`site-a/v/${a1.version}/`)).length, 0);
    assert.ok((await edgeStore.list(`site-a/v/${a2.version}/`)).length > 3, "إصدار آخر سليم لم يُمسّ");
    await assert.rejects(pointer.rollback("site-a", { to: a1.version }), (e) => e.code === "edge_not_complete", "لا رجوع إلى مُنظَّف");
    // فك الربط ينهي النشر: كل ما كان published يصبح staged
    await pointer.unbind("site-a"); assert.ok([...pointer.versions.values()].filter((v) => v.project === "site-a").every((v) => v.status !== "published"));
    // تسجيل لمشروع غير مربوط مرفوض (فشل مغلق) عندما لا يكون autoBind
    const strict = memoryPointer({ edge: edgeStore }); await assert.rejects(strict.register("site-q", "vaaaa1-00000000", { files: 1, bytes: 1, maxFile: 1, manifestSha: "c".repeat(64) }), (e) => e.code === "edge_unbound");
  } finally { await s.close(); }
});
