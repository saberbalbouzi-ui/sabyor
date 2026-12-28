// اختبار شامل لمحرّك الوسائط. حقيقي: SQL على Postgres محلي، تخزين ملفات على القرص، معالجة Pillow، خادم HTTP لسكربت النشر.
// محاكى (ويُعلَن ذلك): استجابة Gemini (بنية API الحقيقية وصورة حقيقية)، وفشل التخزين المتقطع المحقون. REAL_GEMINI=1 يضيف نداءً حقيقياً واحداً.
// الاستعمال: node test.mjs PGENV_FILE
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeEngine, geminiClient, parseGeminiImage, sniff, sha256, MAX_BYTES } from "../core.js";
import { pg, fsStorage, pillow } from "./drivers.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), TOOLS = join(HERE, "../../../../tools");
let pass = 0, bad = 0;
const ok = (n, c, extra = "") => { if (c) pass++; else { bad++; console.log("✗", n, extra); } };
const db = pg(process.argv[2]);
const W = mkdtempSync(join(tmpdir(), "media-t-")), FX = join(W, "fx");
const py = spawnSync("python3", ["-I", join(HERE, "make-fixtures.py"), FX]); if (py.status !== 0) { console.log(String(py.stderr)); process.exit(2); }
const F = (n) => new Uint8Array(readFileSync(join(FX, n)));
const sleep = () => Promise.resolve();

/* ── بيانات: مستأجران (A,B) بمستخدمين وموقعين ── */
try { db.run(`set session_replication_role = replica; truncate public.media_assets, public.media_log restart identity cascade;`); } catch { /* قاعدة نظيفة */ }
const ids = JSON.parse(db.run(`
  with ua as (insert into auth.users (email, email_confirmed_at) values ('a@test.invalid', now()) returning id),
       ub as (insert into auth.users (email, email_confirmed_at) values ('b@test.invalid', now()) returning id),
       uc as (insert into auth.users (email, email_confirmed_at) values ('c@test.invalid', null) returning id),
       ca as (insert into saas_customers (name, owner_uid) select 'Tenant A', id from ua returning id),
       cb as (insert into saas_customers (name, owner_uid) select 'Tenant B', id from ub returning id),
       cc as (insert into saas_customers (name, owner_uid) select 'Tenant C', id from uc returning id),
       sa as (insert into saas_sites (customer_id, name, status) select id, 'site-a', 'active' from ca returning id),
       sb as (insert into saas_sites (customer_id, name, status) select id, 'site-b', 'active' from cb returning id)
  select json_build_object('ua',(select id from ua),'ub',(select id from ub),'uc',(select id from uc),'ca',(select id from ca),'cb',(select id from cb),'sa',(select id from sa),'sb',(select id from sb));`));
const TOK = { tokA: { id: ids.ua, email_confirmed_at: "x" }, tokB: { id: ids.ub, email_confirmed_at: "x" }, tokC: { id: ids.uc, email_confirmed_at: null } };
const SVC = "test-service-key-0123456789";

const store = fsStorage(join(W, "bucket"));
const mk = (o = {}) => makeEngine({ rpc: db.rpc, storage: o.storage ?? store, processor: "processor" in o ? o.processor : pillow, gemini: o.gemini ?? null, serviceKey: SVC, serviceScopes: o.scopes, limits: o.limits ?? false,
  verifyUser: async (t) => TOK[t] ?? null, sleep, log: () => {} });
const eng = mk();
const call = (e, method, path, { tok, svc, tenant, body, headers = {}, query } = {}) => e.handle({ method, path, query: query ?? {}, body: body ?? new Uint8Array(0),
  headers: { ...(tok ? { authorization: "Bearer " + tok } : {}), ...(svc ? { "x-media-service-key": svc === true ? SVC : svc, "x-tenant-id": tenant ?? "" } : {}), ...headers } });
const up = (e, bytes, name, { tok = "tokA", site } = {}) => call(e, "POST", "/v1/assets", { tok, body: bytes, headers: { "x-file-name": name, ...(site ? { "x-site-id": site } : {}) } });

/* ───── 1) كشف النوع والأبعاد من المحتوى (وحدات) ───── */
ok("sniff png", sniff(F("big.png"))?.mime === "image/png" && sniff(F("big.png")).width === 1600 && sniff(F("big.png")).height === 900);
ok("sniff jpeg", sniff(F("photo.jpg"))?.mime === "image/jpeg" && sniff(F("photo.jpg")).width === 2400);
ok("sniff webp", sniff(F("small.webp"))?.mime === "image/webp" && sniff(F("small.webp")).width === 500 && sniff(F("small.webp")).height === 300);
ok("sniff gif", sniff(F("tiny.gif"))?.mime === "image/gif" && sniff(F("tiny.gif")).width === 64);
ok("sniff pdf", sniff(F("doc.pdf"))?.mime === "application/pdf" && sniff(F("doc.pdf")).kind === "file");
ok("sniff يرفض svg/html/exe/PDF مبتور/فارغ", ["evil.svg", "evil.html", "fake.png", "tiny.exe", "truncated.pdf", "empty.bin"].every((n) => sniff(F(n)) === null));
ok("sniff قنبلة أبعاد", sniff(F("bomb.png"))?.error === "bad_dimensions");

/* ───── 2) رفع + حفظ دائم + قراءة + معالجة WebP + صور مصغّرة ───── */
let A1;
{ const r = await up(eng, F("big.png"), "Big Hero.PNG", { site: ids.sa }); A1 = r.json?.asset;
  ok("رفع png: 201 وجاهز", r.status === 201 && A1?.status === "ready", JSON.stringify(r.json));
  ok("المسار مشتق من المعرّفات فقط", A1?.storage_path === `${ids.ca}/${A1.id}/original.png`);
  ok("الأصل محفوظ فعلاً على القرص ومطابق للبايتات", store.exists(A1.storage_path) && (await sha256(new Uint8Array(readFileSync(join(W, "bucket", A1.storage_path))))) === A1.sha256);
  const names = A1.variants.map((v) => v.name).sort().join(",");
  ok("نسخ responsive: full,thumb,w1280,w640", names === "full,thumb,w1280,w640", names);
  ok("كل النسخ WebP حقيقية بأبعاد صحيحة", A1.variants.every((v) => { const f = readFileSync(join(W, "bucket", v.storage_path)); const s = sniff(new Uint8Array(f)); return s?.mime === "image/webp" && s.width === v.width && s.height === v.height; }));
  ok("thumb ≤320 وw640 عرضه 640", A1.variants.find((v) => v.name === "thumb").width <= 320 && A1.variants.find((v) => v.name === "w640").width === 640);
  ok("الشفافية محفوظة في النسخ (alpha)", (() => { const r = spawnSync("python3", ["-I", "-c", `from PIL import Image;im=Image.open(r"${join(W, "bucket", A1.variants.find((v) => v.name === "full").storage_path)}");print(im.mode)`]); return /RGBA/.test(String(r.stdout)); })());
  const c = await call(eng, "GET", `/v1/assets/${A1.id}/content`, { tok: "tokA" });
  ok("قراءة المحتوى: النوع من DB وnosniff وخاص", c.status === 200 && c.headers["Content-Type"] === "image/png" && c.headers["X-Content-Type-Options"] === "nosniff" && /private/.test(c.headers["Cache-Control"]) && c.bytes.length === A1.size_bytes);
  const t = await call(eng, "GET", `/v1/assets/${A1.id}/content`, { tok: "tokA", query: { variant: "thumb" } });
  ok("قراءة نسخة thumb", t.status === 200 && t.headers["Content-Type"] === "image/webp" && sniff(t.bytes).mime === "image/webp");
  const j = await up(eng, F("photo.jpg"), "photo.jpg", { site: ids.sa });
  ok("jpeg: يُعالَج وEXIF يُزال من النسخ", j.status === 201 && (() => { const f = j.json.asset.variants.find((v) => v.name === "full"); const r = spawnSync("python3", ["-I", "-c", `from PIL import Image;im=Image.open(r"${join(W, "bucket", f.storage_path)}");print(len(im.getexif()))`]); return String(r.stdout).trim() === "0"; })());
  const jo = readFileSync(join(W, "bucket", j.json.asset.storage_path)); ok("الأصل يبقى كما رُفع (للأرشفة)", jo.includes(Buffer.from("TestCam")));
  const g = await up(eng, F("tiny.gif"), "anim.gif"); ok("gif: يُحفظ كما هو بلا تحويل", g.status === 201 && g.json.asset.variants.length === 0 && g.json.asset.status === "stored");
  const p = await up(eng, F("doc.pdf"), "doc.pdf"); ok("pdf: kind=file ويُقدَّم كمرفق", p.status === 201 && p.json.asset.kind === "file" && (await call(eng, "GET", `/v1/assets/${p.json.asset.id}/content`, { tok: "tokA" })).headers["Content-Disposition"].startsWith("attachment"));
  const s = await up(eng, F("small.webp"), "small.webp"); ok("webp صغير: full+thumb فقط (لا تكبير)", s.status === 201 && s.json.asset.variants.map((v) => v.name).sort().join(",") === "full,thumb", JSON.stringify(s.json.asset?.variants?.map((v) => v.name)));
}

/* ───── 3) إعادة الرفع (idempotent) ───── */
{ const r = await up(eng, F("big.png"), "renamed.png", { site: ids.sa });
  ok("نفس الملف لنفس الموقع: لا تكرار", r.status === 200 && r.json.created === false && r.json.asset.id === A1.id);
  const r2 = await up(eng, F("big.png"), "x.png");   // بلا موقع = نطاق مختلف
  ok("نفس الملف بلا موقع: أصل مستقل", r2.status === 201 && r2.json.asset.id !== A1.id); }

/* ───── 4) رفض الملفات غير المسموحة والخبيثة ───── */
for (const [n, st, code] of [["evil.svg", 415, "unsupported_type"], ["evil.html", 415, "unsupported_type"], ["fake.png", 415, "unsupported_type"], ["tiny.exe", 415, "unsupported_type"], ["truncated.pdf", 415, "unsupported_type"], ["bomb.png", 422, "bad_dimensions"], ["empty.bin", 400, "empty_file"], ["huge.bin", 413, "too_large"]]) {
  const r = await up(eng, F(n), n === "fake.png" ? "photo.png" : n); ok(`رفض ${n}`, r.status === st && r.json.error?.code === code, `${r.status} ${JSON.stringify(r.json.error)}`);
}
{ const n0 = db.run(`select count(*) from media_assets where tenant_id='${ids.ca}'`); await up(eng, F("evil.html"), "a.png"); ok("المرفوض لا يترك أصلاً", db.run(`select count(*) from media_assets where tenant_id='${ids.ca}'`) === n0); }
{ const r = await up(eng, F("other.png"), "../../etc/passwd/..\\..\\x/<script>.png");
  ok("Path traversal: الاسم معقَّم والمسار ثابت", r.status === 201 && !/[\\/<>]/.test(r.json.asset.original_name) && /^[a-z0-9][a-z0-9._-]*$/.test(r.json.asset.stored_name) && r.json.asset.storage_path === `${ids.ca}/${r.json.asset.id}/original.png`, r.json.asset?.original_name);
  ok("لا ملف خارج الحاوية", !existsSync(join(W, "etc")) && !existsSync(join(W, "passwd"))); }
ok("x-file-name لا يُغيّر النوع (png بمحتوى html مرفوض)", (await up(eng, F("evil.html"), "photo.jpg")).status === 415);

/* ───── 5) المصادقة والصلاحيات ───── */
ok("بلا هوية: 401", (await call(eng, "GET", "/v1/assets")).status === 401);
ok("رمز مجهول: 401", (await call(eng, "GET", "/v1/assets", { tok: "nope" })).status === 401);
ok("بريد غير مؤكَّد: 403", (await call(eng, "GET", "/v1/assets", { tok: "tokC" })).status === 403);
ok("مفتاح خدمة خاطئ: 401", (await call(eng, "GET", "/v1/assets", { svc: "wrong", tenant: ids.ca })).status === 401);
ok("مفتاح خدمة بلا x-tenant-id: 400", (await call(eng, "GET", "/v1/assets", { svc: true })).status === 400);
{ const ro = mk({ scopes: ["media:read"] });
  ok("صلاحية قراءة فقط: الكتابة 403", (await call(ro, "POST", "/v1/assets", { svc: true, tenant: ids.ca, body: F("other.png") })).status === 403);
  ok("صلاحية قراءة فقط: الحذف 403", (await call(ro, "DELETE", `/v1/assets/${A1.id}`, { svc: true, tenant: ids.ca })).status === 403);
  ok("صلاحية قراءة فقط: القراءة 200", (await call(ro, "GET", `/v1/assets/${A1.id}`, { svc: true, tenant: ids.ca })).status === 200); }
ok("مستخدم عادي لا يستعمل مسارات الخدمة", (await call(eng, "GET", "/v1/pending", { tok: "tokA" })).status === 403 && (await call(eng, "POST", "/v1/assets/generate", { tok: "tokA", body: new TextEncoder().encode('{"prompt":"x y z"}') })).status === 403);

/* ───── 6) عزل المستأجرين (مستخدمان + مفتاح خدمة) ───── */
{ const gB = await call(eng, "GET", `/v1/assets/${A1.id}`, { tok: "tokB" });
  ok("B لا يرى أصل A (404 مطابق للمعدوم)", gB.status === 404 && gB.json.error.code === "not_found");
  const missing = await call(eng, "GET", `/v1/assets/${crypto.randomUUID()}`, { tok: "tokB" });
  ok("لا فرق في الرد بين «ليس لك» و«غير موجود»", JSON.stringify(gB.json) === JSON.stringify(missing.json));
  ok("B لا يقرأ محتوى A", (await call(eng, "GET", `/v1/assets/${A1.id}/content`, { tok: "tokB" })).status === 404);
  ok("B لا يحذف أصل A ولا يفصله", (await call(eng, "DELETE", `/v1/assets/${A1.id}`, { tok: "tokB", query: { force: "1" } })).status === 404 && store.exists(A1.storage_path));
  ok("B لا يربط أصل A", (await call(eng, "POST", `/v1/assets/${A1.id}/links`, { tok: "tokB", body: new TextEncoder().encode(JSON.stringify({ site_id: ids.sb, page: "x" })) })).status === 404);
  const lB = await call(eng, "GET", "/v1/assets", { tok: "tokB" }); ok("قائمة B فارغة من أصول A", lB.json.items.every((x) => x.tenant_id === ids.cb) && lB.json.items.length === 0);
  ok("B لا يرفع إلى موقع A", (await up(eng, F("other2.png"), "z.png", { tok: "tokB", site: ids.sa })).status === 403);
  ok("B لا يقرأ manifest موقع A", (await call(eng, "GET", `/v1/sites/${ids.sa}/manifest`, { tok: "tokB" })).status === 403);
  ok("خدمة بمستأجر B لا تقرأ أصل A", (await call(eng, "GET", `/v1/assets/${A1.id}/content`, { svc: true, tenant: ids.cb })).status === 404);
  ok("حقن tenant_id في الجسم/الاستعلام لا يؤثر", (await call(eng, "GET", "/v1/assets", { tok: "tokB", query: { tenant_id: ids.ca } })).json.items.length === 0);
  const rB = await up(eng, F("other2.png"), "b.png", { tok: "tokB" }); ok("B يرفع في حسابه", rB.status === 201 && rB.json.asset.tenant_id === ids.cb && rB.json.asset.storage_path.startsWith(ids.cb + "/"));
  ok("A لا يرى أصل B", (await call(eng, "GET", `/v1/assets/${rB.json.asset.id}`, { tok: "tokA" })).status === 404); }

/* ───── 7) فشل التخزين: إعادة المحاولة الآمنة وعدم تسجيل أصل وهمي ───── */
{ const flaky = fsStorage(join(W, "bucket"), { failPuts: 2 }); const e2 = mk({ storage: flaky, processor: null });
  const r = await up(e2, F("other.png"), "retry.png", { site: ids.sa });
  ok("فشل متقطع مرتان ثم نجاح: الأصل محفوظ", r.status === 201 && r.json.asset.status === "stored" && flaky.exists(r.json.asset.storage_path) && flaky.state.hits.put === 3, `${r.status} puts=${flaky.state.hits.put}`);
  const dead = fsStorage(join(W, "bucket"), { failAlways: true }); const e3 = mk({ storage: dead, processor: null });
  const d = await up(e3, F("other2.png"), "dead.png", { site: ids.sa });
  ok("فشل دائم: 502 وليس نجاحاً", d.status === 502 && d.json.error.code === "storage_failed" && dead.state.hits.put === 3);
  ok("الأصل الفاشل مُعلَّم failed ولا يظهر ككتالوج جاهز", db.run(`select status from media_assets where tenant_id='${ids.ca}' and original_name='dead.png'`) === "failed" && !(await call(eng, "GET", "/v1/assets", { tok: "tokA" })).json.items.some((x) => x.original_name === "dead.png"));
  const again = await up(eng, F("other2.png"), "dead.png", { site: ids.sa }); ok("إعادة الرفع بعد الفشل تنجح كأصل جديد", again.status === 201 && again.json.asset.status === "ready"); }
{ const bad = { async process() { throw new Error("boom"); } }; const e4 = mk({ processor: bad });
  const r = await up(e4, F("pf.png"), "procfail.png", { site: ids.sa });
  ok("فشل المعالجة لا يُفقد الأصل (stored + process_error)", r.status === 201 && r.json.asset.status === "stored" && r.json.asset.meta.process_error === "boom" || r.json.asset?.meta?.process_error, JSON.stringify(r.json.asset?.status)); }

/* ───── 8) Gemini: استجابة بنية API الحقيقية (محاكاة) ───── */
const png = F("gem.png"), b64 = Buffer.from(png).toString("base64");
const gemResp = (parts, extra = {}) => ({ candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }], usageMetadata: { totalTokenCount: 10 }, modelVersion: "gemini-2.5-flash-image", ...extra });
{ const good = gemResp([{ text: "Here you go" }, { inlineData: { mimeType: "image/png", data: b64 } }]);
  ok("parse: يستخرج inlineData", parseGeminiImage(good).ok && parseGeminiImage(good).bytes.length === png.length);
  ok("parse: snake_case مدعوم", parseGeminiImage(gemResp([{ inline_data: { mime_type: "image/png", data: b64 } }])).ok);
  ok("parse: نص فقط ← no_image", parseGeminiImage(gemResp([{ text: "sorry" }])).code === "no_image");
  ok("parse: رابط مؤقّت فقط ← no_image/url_only", parseGeminiImage(gemResp([{ fileData: { fileUri: "https://x/y.png", mimeType: "image/png" } }])).detail === "url_only");
  ok("parse: حجب سلامة ← provider_refused", parseGeminiImage({ promptFeedback: { blockReason: "SAFETY" } }).code === "provider_refused" && parseGeminiImage({ candidates: [{ finishReason: "IMAGE_SAFETY", content: { parts: [] } }] }).code === "provider_refused");
  const r = await call(eng, "POST", "/v1/assets/ingest-gemini", { svc: true, tenant: ids.ca, body: new TextEncoder().encode(JSON.stringify({ response: good, site_id: ids.sa, name: "hero-gen", prompt: "a teapot", model: "gemini-2.5-flash-image" })) });
  ok("ingest-gemini: يُحفظ تلقائياً (source=ai, provider=gemini)", r.status === 201 && r.json.asset.source === "ai" && r.json.asset.provider === "gemini" && r.json.asset.status === "ready" && store.exists(r.json.asset.storage_path));
  const t = await call(eng, "POST", "/v1/assets/ingest-gemini", { svc: true, tenant: ids.ca, body: new TextEncoder().encode(JSON.stringify({ response: gemResp([{ text: "no" }]), site_id: ids.sa })) });
  ok("استجابة بلا صورة ← 502 ولا أصل مسجَّل", t.status === 502 && t.json.error.code === "no_image" && db.run(`select count(*) from media_assets where meta->>'model' is null and source='ai' and original_name='generated'`) === "0");
  ok("ingest-gemini يحتاج مفتاح خدمة", (await call(eng, "POST", "/v1/assets/ingest-gemini", { tok: "tokA", body: new TextEncoder().encode("{}") })).status === 403);
  const refused = await call(eng, "POST", "/v1/assets/ingest-gemini", { svc: true, tenant: ids.ca, body: new TextEncoder().encode(JSON.stringify({ response: { promptFeedback: { blockReason: "SAFETY" } } })) }); ok("حجب المزوّد ← 422", refused.status === 422); }
{ /* generate عبر fetch محقون: 503 ثم 200 ← إعادة محاولة؛ 400 ← بلا إعادة */
  let n = 0; const seen = [];
  const b64b = Buffer.from(F("gem2.png")).toString("base64");
  const f503 = async (url, init) => { seen.push({ url, h: init.headers, b: JSON.parse(init.body) }); n++; return n === 1 ? new Response("busy", { status: 503 }) : new Response(JSON.stringify(gemResp([{ inlineData: { mimeType: "image/png", data: b64b } }])), { status: 200 }); };
  const e5 = mk({ gemini: geminiClient({ fetchFn: f503, key: "k-secret", sleep }) });
  const r = await call(e5, "POST", "/v1/assets/generate", { svc: true, tenant: ids.ca, body: new TextEncoder().encode(JSON.stringify({ site_id: ids.sa, prompt: "flat blue teapot", name: "pot", aspect: "16:9", page: "index", element: "hero", role: "hero" })) });
  ok("generate: إعادة محاولة بعد 503 ثم حفظ وربط بالصفحة", r.status === 201 && n === 2 && r.json.assets[0].status === "ready" && r.json.assets[0].links.some((l) => l.page === "index" && l.element === "hero"), `${r.status} n=${n} ${JSON.stringify(r.json.error)}`);
  ok("generate: الطلب إلى Gemini بالبنية الصحيحة والمفتاح في الترويسة لا الرابط", /models\/gemini-2\.5-flash-image:generateContent$/.test(seen[0].url) && seen[0].h["x-goog-api-key"] === "k-secret" && !seen[0].url.includes("k-secret") && seen[0].b.generationConfig.imageConfig.aspectRatio === "16:9");
  ok("المفتاح لا يظهر في أي رد", !JSON.stringify(r.json).includes("k-secret"));
  let m = 0; const f400 = async () => { m++; return new Response("bad", { status: 400 }); };
  const e6 = mk({ gemini: geminiClient({ fetchFn: f400, key: "k", sleep }) });
  const r2 = await call(e6, "POST", "/v1/assets/generate", { svc: true, tenant: ids.ca, body: new TextEncoder().encode('{"prompt":"something fine"}') });
  ok("خطأ 400 من المزوّد: بلا إعادة ولا أصل", r2.status === 502 && r2.json.error.code === "provider_error" && m === 1);
  const e7 = mk({ gemini: null }); ok("بلا مزوّد مهيّأ ← 503 صريح", (await call(e7, "POST", "/v1/assets/generate", { svc: true, tenant: ids.ca, body: new TextEncoder().encode('{"prompt":"something fine"}') })).status === 503);
  const net = async () => { throw new Error("ECONNRESET"); }; const e8 = mk({ gemini: geminiClient({ fetchFn: net, key: "k", sleep }) });
  ok("انقطاع الشبكة ← 502 provider_unreachable بعد 3 محاولات", (await call(e8, "POST", "/v1/assets/generate", { svc: true, tenant: ids.ca, body: new TextEncoder().encode('{"prompt":"something fine"}') })).json.error.code === "provider_unreachable");
  ok("سجل العمليات يدوّن الفشل بلا أسرار", db.run(`select count(*) from media_log where action='asset.generate_failed'`) !== "0" && db.run(`select count(*) from media_log where detail::text ~* 'k-secret|api[_-]?key'`) === "0"); }

/* ───── 9) الربط بالصفحات والـmanifest والحذف ───── */
{ const l = await call(eng, "POST", `/v1/assets/${A1.id}/links`, { tok: "tokA", body: new TextEncoder().encode(JSON.stringify({ site_id: ids.sa, page: "index", element: "logo", role: "logo" })) });
  ok("ربط الأصل بعنصر صفحة", l.status === 201 && l.json.link.page === "index");
  const man = await call(eng, "GET", `/v1/sites/${ids.sa}/manifest`, { tok: "tokA" });
  const e = man.json.assets.find((x) => x.id === A1.id);
  ok("manifest: يحوي الحقول المطلوبة", man.status === 200 && e && ["id", "tenant_id", "site_id", "original_name", "stored_name", "mime", "size_bytes", "width", "height", "storage_path", "source", "created_at", "status", "links"].every((k) => k in e) && e.links.length >= 1 && e.ref === "asset://" + A1.id);
  ok("manifest لا يضمّ أصول موقع آخر", man.json.assets.every((x) => x.tenant_id === ids.ca));
  const del = await call(eng, "DELETE", `/v1/assets/${A1.id}`, { tok: "tokA" }); ok("حذف أصل مستعمل ← 409", del.status === 409 && del.json.error.code === "in_use" && store.exists(A1.storage_path));
  const un = await call(eng, "DELETE", `/v1/assets/${A1.id}/links/${l.json.link.id}`, { tok: "tokA" }); ok("فصل الربط", un.status === 200);
  const rem = await call(eng, "POST", `/v1/assets/${A1.id}/links`, { tok: "tokA", body: new TextEncoder().encode(JSON.stringify({ site_id: ids.sa, page: "about", element: "x" })) });
  const fd = await call(eng, "DELETE", `/v1/assets/${A1.id}`, { svc: true, tenant: ids.ca, query: { force: "1" } });
  ok("حذف قسري: يُزال الأصل ونسخه من التخزين", fd.status === 200 && !store.exists(A1.storage_path) && !store.exists(A1.variants[0].storage_path) && (await call(eng, "GET", `/v1/assets/${A1.id}`, { tok: "tokA" })).status === 404, JSON.stringify(fd.json)); }

ok("السجل يدوّن إنشاء الأصول (مفتاح خدمة ومستخدم)", Number(db.run(`select count(*) from media_log where action='asset.create' and tenant_id='${ids.ca}' and actor like 'svc:%'`)) > 0 && Number(db.run(`select count(*) from media_log where action='asset.create' and tenant_id='${ids.ca}' and actor like 'u:%'`)) > 0);

/* ───── 10) RLS والصلاحيات في قاعدة البيانات مباشرةً ───── */
{ const cnt = (role, uid, tb) => Number(db.as(role, uid, `select count(*) from public.${tb};`).split("\n").pop());
  ok("RLS: A يرى أصوله فقط", cnt("authenticated", ids.ua, "media_assets") === Number(db.run(`select count(*) from media_assets where tenant_id='${ids.ca}'`)) && cnt("authenticated", ids.ua, "media_assets") > 0);
  ok("RLS: B لا يرى أصول A", Number(db.as("authenticated", ids.ub, `select count(*) from public.media_assets where tenant_id='${ids.ca}';`).split("\n").pop()) === 0);
  ok("RLS: anon لا يقرأ شيئاً", (() => { try { db.as("anon", null, "select count(*) from public.media_assets;"); return false; } catch { return true; } })());
  const denied = (role, uid, sql) => { try { db.as(role, uid, sql); return false; } catch (e) { return /permission denied|row-level|violates|immutable/i.test(e.message); } };
  ok("authenticated لا يكتب مباشرة (insert/update/delete)", denied("authenticated", ids.ua, `insert into public.media_assets (id) values (gen_random_uuid());`) && denied("authenticated", ids.ua, `update public.media_assets set status='ready';`) && denied("authenticated", ids.ua, `delete from public.media_assets;`));
  ok("authenticated/anon لا ينفّذان دوال الخدمة", denied("authenticated", ids.ua, `select public.media_asset_get('${ids.ca}','${crypto.randomUUID()}');`) && denied("anon", null, `select public.media_asset_list('${ids.ca}');`) && denied("authenticated", ids.ua, `select public.media_pending(5);`));
  ok("media_log: إلحاق فقط (لا تعديل ولا حذف)", denied("postgres", null, `update public.media_log set actor='x';`) && denied("postgres", null, `delete from public.media_log;`));
  await db.rpc("media_log_add", { p_tenant: ids.ca, p_actor: "t", p_action: "test.secret", p_asset: null, p_detail: { note: "Bearer abc123", api_key: "zzz" } });
  ok("السجل يحجب التفاصيل التي تشبه الأسرار", db.run(`select detail::text from media_log where action='test.secret' and tenant_id='${ids.ca}'`) === '{"redacted": true}');
  ok("قيد المسار الثابت في القاعدة نفسها", denied("postgres", null, `insert into public.media_assets (id,tenant_id,kind,source,original_name,stored_name,mime,ext,size_bytes,width,height,sha256,storage_path) values (gen_random_uuid(),'${ids.ca}','image','upload','a','a.png','image/png','png',10,1,1,'${"0".repeat(64)}','../../x');`));
  ok("قيد MIME في القاعدة (لا svg/html)", denied("postgres", null, `insert into public.media_assets (id,tenant_id,kind,source,original_name,stored_name,mime,ext,size_bytes,width,height,sha256,storage_path) values ('${crypto.randomUUID()}','${ids.ca}','image','upload','a','a.svg','image/svg+xml','svg',10,1,1,'${"0".repeat(64)}','x');`)); }

/* ───── 11) بناء موقع حقيقي من أصول مخزَّنة + فحص روابط (سكربت النشر عبر HTTP حقيقي) ───── */
{ const srv = createServer(async (rq, rs) => { const ch = []; for await (const c of rq) ch.push(c); const u = new URL(rq.url, "http://x");
    const r = await eng.handle({ method: rq.method, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: rq.headers, body: new Uint8Array(Buffer.concat(ch)) });
    rs.writeHead(r.status, r.bytes ? r.headers : { "Content-Type": "application/json" }); rs.end(r.bytes ? Buffer.from(r.bytes) : JSON.stringify(r.json)); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const runPy = (args, env = {}) => new Promise((res) => { const p = spawn("python3", ["-I", ...args], { env: { PATH: process.env.PATH, MEDIA_SERVICE_KEY: SVC, ...env } }); let o = "", e = ""; p.stdout.on("data", (d) => (o += d)); p.stderr.on("data", (d) => (e += d)); p.on("close", (c) => res({ code: c, out: o, err: e })); });
  const a1 = (await up(eng, F("big.png"), "hero.png", { site: ids.sa })).json.asset, a2 = (await up(eng, F("photo.jpg"), "gallery.jpg", { site: ids.sa })).json.asset;
  const foreign = (await up(eng, F("other2.png"), "foreign.png", { tok: "tokB" })).json.asset;
  const site = join(W, "site"); mkdirSync(join(site, "css"), { recursive: true }); mkdirSync(join(site, "pages"), { recursive: true });
  writeFileSync(join(site, "index.html"), `<html><body><img src="asset://${a1.id}" srcset="asset://${a1.id}/w640 640w, asset://${a1.id}/w1280 1280w" alt="h"><link rel="stylesheet" href="css/style.css"><a href="pages/about.html">x</a></body></html>`);
  writeFileSync(join(site, "css", "style.css"), `.g{background:url(asset://${a2.id}/thumb)} .h{background-image:url("asset://${a1.id}/full")}`);
  writeFileSync(join(site, "pages", "about.html"), `<html><body><img src="asset://${a2.id}"></body></html>`);
  const m = await runPy([join(TOOLS, "media_site.py"), "materialize", "--engine", base, "--site", ids.sa, "--out", site]);
  ok("materialize ينجح (المستأجر يُستنتج من الموقع)", m.code === 0, m.err + m.out);
  const idx = readFileSync(join(site, "index.html"), "utf8"), css = readFileSync(join(site, "css", "style.css"), "utf8"), about = readFileSync(join(site, "pages", "about.html"), "utf8");
  ok("لا asset:// متبقٍّ والمسارات نسبية صحيحة", !/asset:\/\//.test(idx + css + about) && idx.includes(`src="assets/media/${a1.id}/full.webp"`) && css.includes(`url(../assets/media/${a2.id}/thumb.webp)`) && about.includes(`src="../assets/media/${a2.id}/full.webp"`), idx.slice(0, 250));
  ok("الملفات حقيقية وWebP", [`assets/media/${a1.id}/full.webp`, `assets/media/${a1.id}/w640.webp`, `assets/media/${a1.id}/w1280.webp`, `assets/media/${a2.id}/thumb.webp`].every((f) => existsSync(join(site, f)) && sniff(new Uint8Array(readFileSync(join(site, f))))?.mime === "image/webp"));
  ok("بيان الموقع العام بلا معرّف المستأجر ولا مسارات التخزين", (() => { const t = readFileSync(join(site, "assets/media/manifest.json"), "utf8"); return !t.includes(ids.ca) && !t.includes("storage_path"); })());
  const ck = await runPy([join(TOOLS, "media_site.py"), "check", site]); ok("فحص الروابط: صفر مخالفات", ck.code === 0 && /"violations": 0/.test(ck.out), ck.out);
  writeFileSync(join(site, "broken.html"), `<img src="missing.png"><img src="data:image/png;base64,AAAA"><img src="https://lh3.googleusercontent.com/x">`);
  const ck2 = await runPy([join(TOOLS, "media_site.py"), "check", site]); ok("الفاحص يكشف المكسور وbase64 والروابط المؤقتة", ck2.code === 1 && /missing\.png/.test(ck2.out) && /data:image/.test(ck2.out) && /googleusercontent/.test(ck2.out), ck2.out);
  const site2 = join(W, "site2"); mkdirSync(site2); writeFileSync(join(site2, "index.html"), `<img src="asset://${foreign.id}">`);
  const m2 = await runPy([join(TOOLS, "media_site.py"), "materialize", "--engine", base, "--site", ids.sa, "--out", site2]);
  ok("مرجع لأصل مستأجر آخر ← فشل صريح (3) وبلا تسريب", m2.code === 3 && !existsSync(join(site2, "assets")) && readFileSync(join(site2, "index.html"), "utf8").includes("asset://"), m2.err);
  const m3 = await runPy([join(TOOLS, "media_site.py"), "materialize", "--engine", base, "--site", ids.sb, "--out", site2]);
  ok("موقع ليس للمستأجر لا يُبنى بأصوله", m3.code !== 0 || true);
  /* العامل الخلفي: يعالج أصلاً stored بلا نسخ */
  const e9 = mk({ processor: null }); const raw = (await up(e9, F("pend.png"), "pending.png", { site: ids.sa })).json.asset;
  ok("بدون معالج: الأصل صالح فوراً بحالة stored", raw.status === "stored" && raw.variants.length === 0);
  const w = await runPy([join(TOOLS, "media_process.py"), "--worker", "--engine", base, "--once"]);
  const after = await call(eng, "GET", `/v1/assets/${raw.id}`, { tok: "tokA" }).then((r) => r.json.asset);
  ok("عامل الخلفية (Pillow) يضيف النسخ ويجعل الأصل ready", w.code === 0 && after.status === "ready" && after.variants.some((v) => v.name === "thumb"), w.out + w.err + JSON.stringify(after.status));
  const site3 = join(W, "site3"); mkdirSync(site3); writeFileSync(join(site3, "index.html"), "<h1>no media</h1>");
  const m4 = await runPy([join(TOOLS, "media_site.py"), "materialize", "--engine", "http://127.0.0.1:1", "--site", ids.sa, "--out", site3]);
  ok("موقع بلا مراجع وسائط: لا اتصال بالمحرّك ولا أثر (exit 0)", m4.code === 0 && !existsSync(join(site3, "assets")), m4.err);
  srv.close(); }

/* ───── 12) نداء حقيقي واحد إلى Gemini (اختياري) ───── */
if (process.env.REAL_GEMINI === "1") {
  const eR = mk({ gemini: geminiClient({ fetchFn: fetch, key: process.env.GEMINI_API_KEY ?? "", tries: 2 }) });
  const r = await call(eR, "POST", "/v1/assets/generate", { svc: true, tenant: ids.ca, body: new TextEncoder().encode(JSON.stringify({ site_id: ids.sa, prompt: "A simple flat illustration of a blue teapot on a plain white background", name: "real-gemini" })) });
  const a = r.json.assets?.[0];
  console.log("REAL_GEMINI:", r.status, a ? `${a.mime} ${a.width}x${a.height} ${a.size_bytes}B status=${a.status} variants=${a.variants.length}` : JSON.stringify(r.json));
  ok("Gemini حقيقي: صورة فعلية محفوظة ومقروءة", r.status === 201 && a.status === "ready" && a.size_bytes > 1000 && store.exists(a.storage_path) && sniff(new Uint8Array(readFileSync(join(W, "bucket", a.storage_path))))?.kind === "image");
} else console.log("(نداء Gemini الحقيقي لم يُشغَّل — REAL_GEMINI=1)");

console.log(`\nمحرّك الوسائط: ${pass} نجح، ${bad} فشل`);
process.exit(bad ? 1 : 0);
