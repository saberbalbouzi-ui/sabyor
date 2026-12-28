// اختبار تكامل كامل: «مولّد مواقع» ← توليد (Gemini محاكى البنية بصورة PNG حقيقية، بلا أي اتصال بـGoogle) ← حفظ في المحرّك ← عامل خلفي (Python حقيقي عبر HTTP)
// ← بناء موقع فيه asset:// ← materialize ← فحص ← نشر (دالة collect الفعلية من publish-site.py) + حالات الفشل (ملكية، موقع آخر، محرّك متوقف، سلامة، أسرار).
// حقيقي: Postgres محلي، تخزين على القرص، خادم HTTP محلي حول المحرّك، Pillow، سكربتات media_process.py/media_site.py/publish-site.py الفعلية.
// محاكى (ويُعلَن): استجابة Gemini فقط. الاستعمال: node e2e.mjs PGENV_FILE
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeEngine, geminiClient } from "../core.js";
import { pg, fsStorage } from "./drivers.mjs";
import { serve } from "./server.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), TOOLS = join(HERE, "../../../../tools");
let pass = 0, bad = 0;
const ok = (n, c, extra = "") => { if (c) pass++; else { bad++; console.log("✗", n, extra); } };
const db = pg(process.argv[2]);
const W = mkdtempSync(join(tmpdir(), "media-e2e-")), FX = join(W, "fx");
if (spawnSync("python3", ["-I", join(HERE, "make-fixtures.py"), FX]).status !== 0) process.exit(2);
const F = (n) => new Uint8Array(readFileSync(join(FX, n)));
const b64 = (u8) => Buffer.from(u8).toString("base64");
const SVC = "e2e-service-key-0123456789", BEARER = "e2e-anon-bearer";
const run = (script, args, env = {}) => new Promise((res) => {                                   // غير حاجب: الخادم المحلي في هذه العملية يجب أن يظلّ يستجيب
  const p = spawn("python3", ["-I", join(TOOLS, script), ...args], { env: { PATH: process.env.PATH, ...env } });
  let out = "", err = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
  p.on("close", (code) => res({ code, out, err }));
});
const walk = (d, o = []) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p, o) : o.push(p); } return o; };

try { db.run(`set session_replication_role = replica; truncate public.media_assets, public.media_log, public.media_rate restart identity cascade;`); } catch { /* */ }
const ids = JSON.parse(db.run(`
  with ua as (insert into auth.users (email, email_confirmed_at) values ('ea@test.invalid', now()) returning id),
       ub as (insert into auth.users (email, email_confirmed_at) values ('eb@test.invalid', now()) returning id),
       ca as (insert into saas_customers (name, owner_uid) select 'E2E A', id from ua returning id),
       cb as (insert into saas_customers (name, owner_uid) select 'E2E B', id from ub returning id),
       sa as (insert into saas_sites (customer_id, name, status) select id, 'e2e-site-a', 'active' from ca returning id),
       sa2 as (insert into saas_sites (customer_id, name, status) select id, 'e2e-site-a2', 'active' from ca returning id),
       sb as (insert into saas_sites (customer_id, name, status) select id, 'e2e-site-b', 'active' from cb returning id)
  select json_build_object('ua',(select id from ua),'ub',(select id from ub),'ca',(select id from ca),'cb',(select id from cb),'sa',(select id from sa),'sa2',(select id from sa2),'sb',(select id from sb))`));
const TOK = { tokA: { id: ids.ua, email_confirmed_at: "x" }, tokB: { id: ids.ub, email_confirmed_at: "x" } };

/* مزوّد محاكى: يُرجع بنية generateContent الحقيقية بصورة PNG حقيقية؛ يسجّل ما أُرسل إليه (لإثبات أن الخلفية تتصل بمسار Google الصحيح عبر fetch محقون لا شبكة) */
const sent = []; let mode = "ok", n = 0;
const fakeFetch = async (url, opts) => {
  sent.push({ url, key: opts.headers["x-goog-api-key"], body: JSON.parse(opts.body) });
  if (mode === "429") return { ok: false, status: 429, json: async () => ({}) };
  if (mode === "text") return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "عذراً، لا أستطيع" }] }, finishReason: "STOP" }] }) };
  const png = F(["gem.png", "gem2.png", "big.png"][n++ % 3]);
  return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "ها هي" }, { inlineData: { mimeType: "image/png", data: b64(png) } }] }, finishReason: "STOP" }], usageMetadata: { totalTokenCount: 1 } }) };
};
const store = fsStorage(join(W, "bucket"));
const engine = makeEngine({ rpc: db.rpc, storage: store, processor: null, serviceKey: SVC, limits: false, verifyUser: async (t) => TOK[t] ?? null, sleep: () => Promise.resolve(), log: () => {},
  gemini: geminiClient({ fetchFn: fakeFetch, key: "SIM-KEY-NOT-REAL", model: "gemini-2.5-flash-image", sleep: () => Promise.resolve() }) });
const S = await serve(engine);
const ENV = { MEDIA_SERVICE_KEY: SVC, MEDIA_GATEWAY_BEARER: BEARER };
const svcCall = (method, path, tenant, body, headers = {}) => engine.handle({ method, path, query: {}, headers: { "x-media-service-key": SVC, "x-tenant-id": tenant, ...headers }, body: body ? new TextEncoder().encode(JSON.stringify(body)) : new Uint8Array(0) });

/* ───── 1) عقد مولّد المواقع: وصف ← مزوّد (Backend) ← بيانات الصورة ← حفظ ← asset:// ← ربط ───── */
const g = await svcCall("POST", "/v1/assets/generate", ids.ca, { prompt: "غلاف متجر عسل جبلي", site_id: ids.sa, name: "hero", count: 2, page: "index", element: "hero", aspect: "16:9" });
ok("التوليد: 201 وأصلان مصدرهما ai/gemini", g.status === 201 && g.json.assets.length === 2 && g.json.assets.every((a) => a.source === "ai" && a.provider === "gemini" && a.ref === "asset://" + a.id), JSON.stringify(g.json).slice(0, 200));
ok("طُلب مسار Google generateContent الصحيح بمفتاح في الترويسة (fetch محقون، لا شبكة)", sent.length === 2 && /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-2\.5-flash-image:generateContent$/.test(sent[0].url) && sent[0].key === "SIM-KEY-NOT-REAL");
ok("الوصف والنسبة وصلا للمزوّد بصيغته", sent[0].body.contents[0].parts[0].text === "غلاف متجر عسل جبلي" && sent[0].body.generationConfig.imageConfig.aspectRatio === "16:9" && sent[0].body.generationConfig.responseModalities.includes("IMAGE"));
const [G1, G2] = g.json.assets;
ok("الأصلان محفوظان فعلاً وبرابط مع الصفحة/العنصر", store.exists(G1.storage_path) && store.exists(G2.storage_path) && G1.links?.length === 1 && G1.links[0].element === "hero#1" && G2.links[0].element === "hero#2");
ok("الصور المولَّدة ليست بلا بيانات: PNG حقيقي بأبعاد", G1.width > 0 && G1.mime === "image/png" && G1.status === "stored");
mode = "text"; const gt = await svcCall("POST", "/v1/assets/generate", ids.ca, { prompt: "صورة", site_id: ids.sa });
ok("استجابة نصية بلا صورة: 502 no_image ولا أصل جديد", gt.status === 502 && gt.json.error.code === "no_image" && JSON.parse(db.run(`select count(*) from public.media_assets where tenant_id='${ids.ca}'`)) === 2);
mode = "429"; const g4 = await svcCall("POST", "/v1/assets/generate", ids.ca, { prompt: "صورة", site_id: ids.sa });
ok("مزوّد مشغول 429: يُعاد 3 مرات ثم فشل صريح بلا أصل", g4.status === 502 && g4.json.error.code === "provider_busy" && sent.filter((s) => s.body.contents[0].parts[0].text === "صورة").length >= 4);
mode = "ok";
const L = await engine.handle({ method: "POST", path: "/v1/assets", query: {}, headers: { authorization: "Bearer tokA", "x-file-name": "logo.png", "x-site-id": ids.sa }, body: F("pend.png") });
const LOGO = L.json.asset;

/* ───── 2) العامل الخلفي الحقيقي (Python عبر HTTP): يستنزف الطابور وينشئ WebP والنسخ ───── */
const w1 = await run("media_process.py", ["--worker", "--engine", S.url, "--once", "--name", "e2e-w"], ENV);
ok("العامل: خرج 0 ومعالجة 3 أصول بلا فشل", w1.code === 0 && JSON.parse(w1.out.trim().split("\n").pop()).processed === 3 && JSON.parse(w1.out.trim().split("\n").pop()).failed === 0, w1.out + w1.err);
const get = async (id) => (await engine.handle({ method: "GET", path: "/v1/assets/" + id, query: {}, headers: { authorization: "Bearer tokA" }, body: new Uint8Array(0) })).json.asset;
const [a1, a2, a3] = [await get(G1.id), await get(G2.id), await get(LOGO.id)];
ok("الأصول الثلاثة ready بنسخ WebP (full وthumb على الأقل) والأصل الأصلي باقٍ", [a1, a2, a3].every((a) => a.status === "ready" && a.variants.some((v) => v.name === "full") && a.variants.some((v) => v.name === "thumb") && store.exists(a.storage_path)));
const w2 = await run("media_process.py", ["--worker", "--engine", S.url, "--once", "--name", "e2e-w2"], ENV);
ok("تشغيل ثانٍ: لا معالجة مكرّرة", w2.code === 0 && JSON.parse(w2.out.trim().split("\n").pop()).processed === 0);
const w3 = await run("media_process.py", ["--worker", "--engine", "http://127.0.0.1:9", "--once"], ENV);
ok("محرّك غير متاح: العامل يخرج 3 بوضوح (لا انهيار)", w3.code === 3 && /engine_unreachable/.test(w3.out), w3.out + w3.err);
const w4 = await run("media_process.py", ["--worker", "--engine", S.url, "--once"], { MEDIA_SERVICE_KEY: "wrong-key-wrong-key", MEDIA_GATEWAY_BEARER: BEARER });
ok("مفتاح خاطئ: يُرفض (3) ولا يعالج شيئاً", w4.code === 3);

/* ───── 3) موقع فيه مراجع asset:// ← materialize ← check ← نشر ───── */
const SITE = join(W, "site"); mkdirSync(join(SITE, "about"), { recursive: true }); mkdirSync(join(SITE, "assets/img"), { recursive: true });
writeFileSync(join(SITE, "assets/img/local.png"), F("tiny.gif"));
const html = (p) => `<!doctype html><html><body><img src="${p}asset://${G1.id}" alt="a"><img src="${p}asset://${G1.id}/thumb"><img src="${p}asset://${G1.id}/w640"><img srcset="asset://${G2.id}/thumb 320w, asset://${G2.id}/full 1600w" src="asset://${G2.id}">` +
  `<img src="${p}assets/img/local.png"><link rel="stylesheet" href="${p}style.css"></body></html>`;
writeFileSync(join(SITE, "index.html"), html("")); writeFileSync(join(SITE, "about/index.html"), html("../").replace(/src="\.\.\/asset:/g, 'src="asset:').replace(/\.\.\/style/, "../style"));
writeFileSync(join(SITE, "style.css"), `.logo{background:url(asset://${LOGO.id})}`);
const m = await run("media_site.py", ["materialize", "--engine", S.url, "--site", ids.sa, "--out", SITE], ENV);
ok("materialize: خرج 0 وثلاثة أصول", m.code === 0 && JSON.parse(m.out.trim().split("\n").pop()).assets === 3, m.out + m.err);
const texts = walk(SITE).filter((p) => /\.(html|css)$/.test(p)).map((p) => readFileSync(p, "utf8")).join("\n");
ok("لا asset:// متبقٍّ ولا Base64 ولا رابط مزوّد", !/asset:\/\//.test(texts) && !/data:image/.test(texts) && !/googleusercontent|generativelanguage/.test(texts));
const idx = readFileSync(join(SITE, "index.html"), "utf8"), abt = readFileSync(join(SITE, "about/index.html"), "utf8");
ok("مسارات نسبية صحيحة للجذر وللصفحة الفرعية", idx.includes(`assets/media/${G1.id}/full.webp`) && idx.includes(`assets/media/${G1.id}/thumb.webp`) && abt.includes(`../assets/media/${G1.id}/full.webp`) && readFileSync(join(SITE, "style.css"), "utf8").includes(`assets/media/${LOGO.id}/full.webp`));
ok("الملفات الفعلية موجودة وهي WebP حقيقية، والمحلية لم تُمسّ", [`${G1.id}/full.webp`, `${G1.id}/thumb.webp`, `${G2.id}/thumb.webp`, `${LOGO.id}/full.webp`].every((f) => existsSync(join(SITE, "assets/media", f)) && readFileSync(join(SITE, "assets/media", f)).subarray(8, 12).toString() === "WEBP") && existsSync(join(SITE, "assets/img/local.png")));
const man = JSON.parse(readFileSync(join(SITE, "assets/media/manifest.json"), "utf8"));
ok("البيان العام بلا معرّف المستأجر ولا مسارات التخزين الداخلية", man.assets.length === 3 && !JSON.stringify(man).includes(ids.ca) && !/storage_path|tenant/.test(JSON.stringify(man)));
const ck = await run("media_site.py", ["check", SITE], ENV);
ok("check: لا روابط مكسورة ولا مراجع ممنوعة", ck.code === 0 && /"violations": 0/.test(ck.out), ck.out);
// النشر: الدالة الفعلية collect من publish-site.py تحدّد ما يُرفع؛ --prune يحذف كل ما ليس فيها ← يجب أن تحوي ملفات الوسائط
const col = spawnSync("python3", ["-I", "-c", `import importlib.util,pathlib,json
sp=importlib.util.spec_from_file_location('ps','${join(TOOLS, "publish-site.py")}');m=importlib.util.module_from_spec(sp);sp.loader.exec_module(m)
print(json.dumps(m.collect(pathlib.Path('${SITE}'),False)))`], { encoding: "utf8" });
const files = JSON.parse(col.stdout || "[]");
ok("collect (ما يرفعه النشر ويحميه --prune) يضمّ كل صور الوسائط وبيانها وصفحات الموقع", files.includes(`assets/media/${G1.id}/full.webp`) && files.includes(`assets/media/${G2.id}/thumb.webp`) && files.includes("assets/media/manifest.json") && files.includes("index.html") && files.includes("about/index.html") && files.includes("assets/img/local.png"), col.stderr);

/* ───── 4) حالات الفشل: لا نشر لمرجع غير مصرَّح أو مفقود، ولا أثر جزئي ───── */
const bUp = (await engine.handle({ method: "POST", path: "/v1/assets", query: {}, headers: { authorization: "Bearer tokB", "x-file-name": "b.png", "x-site-id": ids.sb }, body: F("gem2.png") })).json.asset;
const a2up = (await engine.handle({ method: "POST", path: "/v1/assets", query: {}, headers: { authorization: "Bearer tokA", "x-file-name": "other-site.jpg", "x-site-id": ids.sa2 }, body: F("photo.jpg") })).json.asset;
const bad1 = (name, refs) => { const d = join(W, name); mkdirSync(d, { recursive: true }); const f = join(d, "index.html"); writeFileSync(f, refs.map((r) => `<img src="asset://${r}">`).join("")); return { d, f, before: readFileSync(f, "utf8") }; };
for (const [label, ref] of [["أصل مستأجر آخر", bUp.id], ["أصل من موقع آخر لنفس المستأجر وغير مربوط", a2up.id], ["معرّف غير موجود", "11111111-2222-3333-4444-555555555555"]]) {
  const s = bad1("bad-" + label.length, [G1.id, ref]); const r = await run("media_site.py", ["materialize", "--engine", S.url, "--site", ids.sa, "--out", s.d], ENV);
  ok(`رفض النشر: ${label} ← خروج 3 بلا أي أثر جزئي`, r.code === 3 && readFileSync(s.f, "utf8") === s.before && !existsSync(join(s.d, "assets")), r.out + r.err);
}
{ // ربط الأصل بالموقع يجعله مسموحاً (الملكية تُثبَت بالربط لا بالتخمين)
  await engine.handle({ method: "POST", path: `/v1/assets/${a2up.id}/links`, query: {}, headers: { authorization: "Bearer tokA" }, body: new TextEncoder().encode(JSON.stringify({ site_id: ids.sa, page: "x", element: "y" })) });
  const s = bad1("linked", [a2up.id]); await engine.handle({ method: "GET", path: "/v1/stats", query: {}, headers: { "x-media-service-key": SVC, "x-tenant-id": ids.ca }, body: new Uint8Array(0) });
  const r = await run("media_site.py", ["materialize", "--engine", S.url, "--site", ids.sa, "--out", s.d], ENV);
  ok("بعد الربط بالموقع يُقبل الأصل (original لأنه لم يُعالَج بعد)", r.code === 0 && existsSync(join(s.d, "assets/media", a2up.id, "original.jpg")), r.out + r.err);
}
{ const s = bad1("noauth", [G1.id]); const r = await run("media_site.py", ["materialize", "--engine", S.url, "--site", ids.sa, "--out", s.d], { MEDIA_SERVICE_KEY: "wrong-key-wrong-key", MEDIA_GATEWAY_BEARER: BEARER });
  ok("مفتاح خدمة خاطئ ← خروج 3", r.code === 3); }
{ const s = bad1("down", [G1.id]); const r = await run("media_site.py", ["materialize", "--engine", "http://127.0.0.1:9", "--site", ids.sa, "--out", s.d, "--tenant", ids.ca], ENV);
  ok("محرّك متوقف مع وجود مراجع ← خروج 5 (فشل النشر لا نشر ناقص)", r.code === 5 && readFileSync(s.f, "utf8") === s.before, r.out + r.err); }
{ const d = join(W, "legacy"); mkdirSync(d, { recursive: true }); writeFileSync(join(d, "index.html"), '<img src="logo.png"><style>a{background:url(x.png)}</style>');
  const r = await run("media_site.py", ["materialize", "--engine", "http://127.0.0.1:9", "--site", ids.sa, "--out", d], ENV);
  ok("موقع قديم بلا مراجع: خروج 0 بلا أي اتصال (توافق كامل)", r.code === 0 && /"assets": 0/.test(r.out)); }
{ const g0 = await run("media_site.py", ["guard", join(W, "legacy")], {}); const g1 = await run("media_site.py", ["guard", bad1("guard", [G1.id]).d], {});
  ok("guard: بلا مراجع 0، مع مراجع وبلا أسرار 4", g0.code === 0 && g1.code === 4); }
{ const p1 = await run("media_site.py", ["preflight", "--engine", S.url], ENV), p2 = await run("media_site.py", ["preflight", "--engine", S.url], { MEDIA_SERVICE_KEY: SVC });
  ok("preflight: كامل ← 0 ويذكر «مضبوط» دون كشف أي قيمة", p1.code === 0 && /MEDIA_SERVICE_KEY: مضبوط/.test(p1.out) && !p1.out.includes(SVC) && !p1.out.includes(BEARER) && /generation/.test(p1.out), p1.out);
  ok("preflight: ناقص ← 2 ويسمّي الناقص فقط", p2.code === 2 && /MEDIA_GATEWAY_BEARER: غير مضبوط/.test(p2.out) && !p2.out.includes(SVC)); }
{ // سلامة المحتوى: تلاعب بملف مخزَّن ← البصمة لا تطابق السجل ← رفض
  writeFileSync(join(W, "bucket", a1.variants.find((v) => v.name === "full").storage_path), Buffer.from("tampered-not-webp-bytes"));
  const s = bad1("tamper", [G1.id]); const r = await run("media_site.py", ["materialize", "--engine", S.url, "--site", ids.sa, "--out", s.d], ENV);
  ok("ملف مخزَّن مُتلاعَب به ← خروج 6 ولا يُنشر", r.code === 6 && readFileSync(s.f, "utf8") === s.before, r.out + r.err); }

await S.close();
console.log(`e2e: ${pass} نجح، ${bad} فشل`);
process.exit(bad ? 1 : 0);
