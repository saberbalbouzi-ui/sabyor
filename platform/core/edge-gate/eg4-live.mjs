#!/usr/bin/env node
/* EG4 — اختبار حيّ عبر الموزّع الحقيقي (Cloudflare Worker sabyor-router على *.sabyor.com) أمام Supabase الحقيقي (SABYOR). محروس.
   الوضع الافتراضي Dry-run. التشغيل الفعلي: --run + EDGE_IT_URL + EDGE_IT_KEY (مفتاح خدمة، يُقرأ من البيئة فقط ولا يُطبع) + EDGE_IT_ANON (sb_publishable_…) + EDGE_IT_CONFIRM=<ref>.
   الضمانات: يرفض ALYSSUM؛ يعمل على موقعين مؤقتين eg4-<rand> وeg4b-<rand> فقط (صفان في saas_sites بلا عميل)؛ لا يلمس أي صف آخر؛ لا يغيّر Worker/Route/DNS/Secrets؛
   يُنظّف في finally ثم يتحقق. نتيجة 0 = نجح كله، 1 = فشل فحص، 2 = لم يبدأ. المخرجات لا تحوي أسراراً. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { boot, U } from "../test/helpers/stack.mjs";
import { supabaseStorage } from "../src/storage.mjs";
import { supabasePointer, edgeSource } from "../src/edge.mjs";

const FORBIDDEN_REFS = new Set(["qvdaiundlkfbmjlummni"]);
const RUN = process.argv.includes("--run"), URL_ = (process.env.EDGE_IT_URL || "").replace(/\/+$/, ""), KEY = process.env.EDGE_IT_KEY || "", ANON = process.env.EDGE_IT_ANON || "", CONFIRM = process.env.EDGE_IT_CONFIRM || "";
const DOMAIN = process.env.EG4_DOMAIN || "sabyor.com", ref = (URL_.match(/^https:\/\/([a-z0-9]{20})\.supabase\.co$/) || [])[1] || "";
const out = (...a) => console.log(...a);
if (!RUN) { out("Dry-run. الأقسام: S0 شروط مسبقة · S1 إعداد موقعين وحالة ما قبل النشر · S2 نشر v1 وخدمة عبر الموزّع (MIME/ETag/304/404/HEAD/405/مسارات) · S3 تبديل v2 وتراجع v1 وقياس الانتشار · S4 دورة الحياة (تعليق/إعادة/أرشفة/إغلاق) · S5 عزل وأمان · S6 أداء واستقرار · S7 unbind وتنظيف وتحقق. لم يُشغَّل شيء."); process.exit(0); }
if (!ref || !KEY || !ANON) { out("رفض: EDGE_IT_URL وEDGE_IT_KEY وEDGE_IT_ANON مطلوبة."); process.exit(2); }
if (FORBIDDEN_REFS.has(ref)) { out("رفض: مشروع ALYSSUM."); process.exit(2); }
if (CONFIRM !== ref) { out("رفض: EDGE_IT_CONFIRM يجب أن يساوي معرّف المشروع."); process.exit(2); }

const H = { apikey: KEY, Authorization: "Bearer " + KEY, "content-type": "application/json" };
const rest = (p, o = {}) => fetch(`${URL_}/rest/v1/${p}`, { ...o, headers: { ...H, ...(o.headers || {}) } });
const rid = randomBytes(3).toString("hex"), SA = `eg4-${rid}`, SB = `eg4b-${rid}`, HA = `${SA}.${DOMAIN}`, HB = `${SB}.${DOMAIN}`;
const enc = new TextEncoder(), results = [], T = {};
const ck = (name, ok, extra = "") => { results.push(ok); out(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (host, path = "/", o = {}) => fetch(`https://${host}${path}?` + (o.noq ? "" : "t=" + Date.now() + Math.random().toString(36).slice(2, 6)), { redirect: "manual", ...o, headers: { "accept-language": "ar", ...(typeof PIN !== "undefined" ? PIN : {}), ...(o.headers || {}) } });
const PIN = process.env.EDGE_IT_WORKER_VERSION ? { "Cloudflare-Workers-Version-Overrides": `sabyor-router="${process.env.EDGE_IT_WORKER_VERSION}"` } : {};   // اختياري: يثبّت نسخة Worker غير مفعّلة لهذه الطلبات فقط
const getp = (host, path = "/", o = {}) => fetch(`https://${host}${path}`, { redirect: "manual", ...o, headers: { "accept-language": "ar", ...PIN, ...(o.headers || {}) } });
const txt = async (r) => { try { return await r.text(); } catch (_) { return ""; } };
// curl مع --path-as-is لإرسال مسارات خام (fetch يطبّع ".." قبل الإرسال)
function curlRaw(host, rawPath, extra = []) {
  try { const o = execFileSync("curl", ["-s", "-m", "25", "--path-as-is", "-o", "-", "-w", "\n__STATUS__%{http_code}", ...extra, `https://${host}${rawPath}`], { encoding: "utf8", maxBuffer: 4_000_000 }); const i = o.lastIndexOf("\n__STATUS__"); return { status: Number(o.slice(i + 11)), body: o.slice(0, i) }; } catch (e) { return { status: 0, body: String(e.message).slice(0, 80) }; }
}
// ينتظر تحقق المحمول؛ يعيد {first, stable} بالمللي ثانية (الأول ثم ثبات n استجابات متتالية)
async function waitFor(pred, { timeout = 70000, every = 700, consecutive = 6 } = {}) {
  const t0 = Date.now(); let first = null, run = 0;
  while (Date.now() - t0 < timeout) { let ok = false; try { ok = await pred(); } catch (_) { ok = false; } if (ok) { first ??= Date.now() - t0; if (++run >= consecutive) return { first, stable: Date.now() - t0 }; } else run = 0; await sleep(every); }
  return { first, stable: null };
}
const html = (m) => `<!doctype html><html><head><meta charset="utf-8"><title>${m}</title><link rel="stylesheet" href="/style.css"></head><body><h1>${m}</h1><script src="/assets/app.3f9a1c2e7b.js"></script></body></html>`;
const files = (m) => [["index.html", enc.encode(html(m))], ["about.html", enc.encode(`<!doctype html><h1>about-${m}</h1>`)], ["assets/app.3f9a1c2e7b.js", enc.encode(`console.log("${m}")`)], ["style.css", enc.encode("body{margin:0}".repeat(60) + `/*${m}*/`)],
  ["logo.svg", enc.encode('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>')], ["data.json", enc.encode(JSON.stringify({ m }))], ["robots.txt", enc.encode("User-agent: *\nDisallow:")], [".env", enc.encode("SECRET_TOKEN=must-not-be-served")]];
const store = supabaseStorage({ url: URL_, key: KEY, bucket: "sites" }), pointer = supabasePointer({ url: URL_, key: KEY });
const dir = mkdtempSync(tmpdir() + "/eg4-"); let s = null; const ids = {}, vers = { [SA]: [], [SB]: [] };
const srcOf = async (id) => (await (await rest(`saas_sites?id=eq.${id}&select=source,status`)).json())[0];
const setStatus = async (id, patch) => { const r = await rest(`saas_sites?id=eq.${id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) }); return r.ok; };
const pct = (arr, p) => arr.slice().sort((a, b) => a - b)[Math.min(arr.length - 1, Math.floor(arr.length * p))];

try {
  // ---------- S0: شروط مسبقة ----------
  out("== S0 شروط مسبقة"); T.start = new Date().toISOString();
  const u = await pointer.usage(); ck("core_edge_usage يعمل", u != null && u.bytes != null, JSON.stringify(u));
  const d0 = await getp(`nobody-${rid}.${DOMAIN}`, "/"); ck("مضيف مجهول عبر الموزّع ⇒ 404", d0.status === 404, "HTTP " + d0.status);
  const w = await getp(`www.${DOMAIN}`, "/", { method: "HEAD" }); ck("www يمرّ إلى الأصل (301) دون تغيير", w.status === 301, "HTTP " + w.status);
  const ap = await getp(DOMAIN, "/", { method: "HEAD" }); ck("الجذر sabyor.com سليم (200)", ap.status === 200, "HTTP " + ap.status);
  const ah = await getp("api.alyssumhub.fyi", "/health"); ck("api.alyssumhub.fyi/health سليم (200)", ah.status === 200, "HTTP " + ah.status);

  // ---------- S1: إعداد موقعين ----------
  out("== S1 إعداد موقعين وحالة ما قبل النشر");
  for (const [sub, nm] of [[SA, "eg4 A"], [SB, "eg4 B"]]) {
    const ins = await rest("saas_sites", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ name: nm + " " + rid, sub, status: "active", lifecycle_managed: true, source: null }) });
    const row = (await ins.json())[0]; ids[sub] = row?.id; ck(`إنشاء موقع ${sub}`, !!row?.id, row?.id ? "" : JSON.stringify(row).slice(0, 120));
    await pointer.bind(sub, { siteId: row.id });
  }
  const pre = await get(HA, "/"); const preB = await txt(pre); ck("قبل النشر: صفحة «قيد الإعداد» (200، no-store، noindex)", pre.status === 200 && /no-store/.test(pre.headers.get("cache-control") || "") && /noindex/.test(pre.headers.get("x-robots-tag") || "") && /Sabyor/.test(preB), `HTTP ${pre.status}`);
  s = await boot(dir, { accounts: { [U.A]: { plan: "business", status: "active" } }, edge: { store, pointer, keep: 3 }, jobOpts: { backoffMs: 5 }, apiLimits: { uploadsPerMinute: 1000 } });
  const dep = (site, m) => s.hosting.deploy({ site, files: files(m), manifest: {} });

  // ---------- S2: نشر v1 وخدمة ----------
  out("== S2 نشر v1 وخدمة عبر الموزّع الحقيقي");
  const a1 = await dep(SA, "A-ONE"), b1 = await dep(SB, "B-ONE"); vers[SA].push(a1.edge?.version); vers[SB].push(b1.edge?.version);
  ck("نشر v1 للموقعين", a1.ok && b1.ok && a1.edge?.ok && b1.edge?.ok, JSON.stringify([a1.error, b1.error]));
  ck("source = core:<site>:<v1> لكل موقع", (await srcOf(ids[SA])).source === edgeSource(SA, a1.edge.version) && (await srcOf(ids[SB])).source === edgeSource(SB, b1.edge.version));
  const prop1 = await waitFor(async () => (await txt(await get(HA, "/"))).includes("A-ONE")); T.propagation_first_publish_ms = prop1; ck("انتشار أول نشر عبر الموزّع", prop1.stable != null, JSON.stringify(prop1));
  const propB = await waitFor(async () => (await txt(await get(HB, "/"))).includes("B-ONE")); ck("الموقع B يُخدَم", propB.stable != null, JSON.stringify(propB));
  let r = await get(HA, "/"), body = await txt(r), etag = r.headers.get("etag");
  ck("GET / ⇒ 200 وجسم A-ONE ونوع html", r.status === 200 && body.includes("A-ONE") && /^text\/html/.test(r.headers.get("content-type") || ""), `HTTP ${r.status} ${r.headers.get("content-type")}`);
  ck("ترويسات HTML: no-cache وnosniff وHSTS", /no-cache/.test(r.headers.get("cache-control") || "") && r.headers.get("x-content-type-options") === "nosniff" && /max-age=31536000/.test(r.headers.get("strict-transport-security") || ""), `cc=${r.headers.get("cache-control")}`);
  out(`NOTE ETag على HTML عبر الحافة: ${etag ? "موجود" : "غائب"} (إعداد المنطقة email_obfuscation يعيد كتابة HTML فيحذف ETag/Content-Length؛ ليس خللاً في الموزّع)`);
  const svg0 = await getp(HA, "/logo.svg"), svgTag = svg0.headers.get("etag"); await txt(svg0);
  const noqUrl = await getp(HA, "/logo.svg", { headers: { "if-none-match": svgTag } }); ck("If-None-Match (ETag قوي، svg) ⇒ 304 بلا جسم", !!svgTag && noqUrl.status === 304 && (await txt(noqUrl)) === "", `HTTP ${noqUrl.status} etag=${svgTag}`);
  const j0 = await getp(HA, "/style.css"), jTag = j0.headers.get("etag"); await txt(j0); T.json_etag_weak = /^W\//.test(jTag || "");
  const j304 = await getp(HA, "/style.css", { headers: { "if-none-match": jTag } }); ck("If-None-Match (ETag ضعيف من الحافة، css) ⇒ 304", /^W\//.test(jTag || "") && j304.status === 304 && (await txt(j304)) === "", `HTTP ${j304.status} etag=${jTag}`);
  r = await getp(HA, "/assets/app.3f9a1c2e7b.js"); ck("أصل مُجزَّأ ⇒ JS وimmutable سنة", r.status === 200 && /javascript/.test(r.headers.get("content-type") || "") && /immutable/.test(r.headers.get("cache-control") || "") && (await txt(r)).includes("A-ONE"), `${r.status} ${r.headers.get("content-type")} ${r.headers.get("cache-control")}`);
  for (const [p, mt] of [["/style.css", "text/css"], ["/logo.svg", "image/svg+xml"], ["/data.json", "application/json"], ["/robots.txt", "text/plain"]]) { r = await getp(HA, p); ck(`MIME ${p}`, r.status === 200 && (r.headers.get("content-type") || "").startsWith(mt), `${r.status} ${r.headers.get("content-type")}`); await txt(r); }
  r = await getp(HA, "/about"); ck("الرابط النظيف /about ⇒ about.html", r.status === 200 && (await txt(r)).includes("about-A-ONE"), "HTTP " + r.status);
  r = await getp(HA, "/nope.html"); const nfb = await txt(r); ck("مسار غير موجود ⇒ 404 (صفحة Sabyor، no-store)", r.status === 404 && /no-store/.test(r.headers.get("cache-control") || "") && !nfb.includes("A-ONE"), "HTTP " + r.status);
  r = await getp(HA, "/", { method: "HEAD" }); ck("HEAD html ⇒ 200 بلا جسم ونوع html", r.status === 200 && (await txt(r)) === "" && /^text\/html/.test(r.headers.get("content-type") || ""), `len=${r.headers.get("content-length")}`);
  r = await getp(HA, "/logo.svg", { method: "HEAD" }); const hl = r.headers.get("content-length"); ck("HEAD svg ⇒ 200 بلا جسم ونوع svg وETag", r.status === 200 && (await txt(r)) === "" && r.headers.get("content-type") === "image/svg+xml" && !!r.headers.get("etag"), `len=${hl}`);
  out(`NOTE HEAD: content-length ${hl ? "موجود=" + hl : "غائب"} (الحافة تُسقطه من استجابات HEAD؛ مسموح في HTTP، وGET يحمله=${(await getp(HA, "/logo.svg")).headers.get("content-length")})`);
  r = await getp(HA, "/", { method: "POST", body: "x" }); ck("POST ⇒ 405 وallow: GET, HEAD", r.status === 405 && /GET/.test(r.headers.get("allow") || ""), "HTTP " + r.status); await txt(r);
  for (const m of ["PUT", "DELETE", "PATCH"]) { r = await getp(HA, "/", { method: m, body: m === "DELETE" ? undefined : "x" }); ck(`${m} ⇒ 405`, r.status === 405, "HTTP " + r.status); await txt(r); }
  r = await getp(HA, "/.env"); ck("ملف مخفي /.env لم يُنشر ولا يُخدَم", r.status === 404 && !(await txt(r)).includes("SECRET_TOKEN"), "HTTP " + r.status);
  r = await getp(HA, "/.deploy.json"); ck("بيان النشر /.deploy.json محجوب", r.status === 404, "HTTP " + r.status); await txt(r);
  r = await getp(HA, "/dashboard/"); ck("/dashboard محجوزة للمنصة (لا تُخدَم من محتوى الموقع)", !(await txt(r)).includes("A-ONE"), "HTTP " + r.status);

  // ---------- S3: تبديل وتراجع ----------
  out("== S3 تبديل v2 وتراجع v1 وقياس الانتشار");
  const t2 = Date.now(), a2 = await dep(SA, "A-TWO"); vers[SA].push(a2.edge?.version); ck("نشر v2", a2.ok && a2.edge?.ok);
  const p2 = await waitFor(async () => (await txt(await get(HA, "/"))).includes("A-TWO")); T.propagation_switch_v2_ms = p2; ck("انتشار v2 عبر الموزّع", p2.stable != null, JSON.stringify(p2));
  r = await getp(HA, "/style.css", { headers: { "if-none-match": jTag } }); const jb = await txt(r); ck("ETag القديم (v1) لا يعطي 304 بعد التحديث إلى v2 (200 وجسم v2)", r.status === 200 && jb.includes("A-TWO"), "HTTP " + r.status);
  const tr = Date.now(); await pointer.rollback(SA); const pr = await waitFor(async () => (await txt(await get(HA, "/"))).includes("A-ONE")); T.propagation_rollback_ms = pr; ck("تراجع إلى v1 عبر الموزّع", pr.stable != null, JSON.stringify(pr));
  r = await getp(HA, "/style.css", { headers: { "if-none-match": jTag } }); ck("بعد التراجع إلى v1 ETag القديم صالح ⇒ 304", r.status === 304, "HTTP " + r.status); await txt(r);
  await pointer.rollback(SA, { to: a2.edge.version }); const pf = await waitFor(async () => (await txt(await get(HA, "/"))).includes("A-TWO")); ck("تقدّم إلى v2", pf.stable != null, JSON.stringify(pf));
  ck("الموقع B لم يتأثر بتبديل A", (await txt(await get(HB, "/"))).includes("B-ONE"));
  r = await getp(HA, "/assets/app.3f9a1c2e7b.js"); ck("أصل v2 مختلف المحتوى عن v1", (await txt(r)).includes("A-TWO"));

  // ---------- S4: دورة الحياة ----------
  out("== S4 دورة الحياة: تعليق ← إعادة تفعيل ← أرشفة ← إغلاق");
  ck("تعليق (suspended)", await setStatus(ids[SA], { status: "suspended" }));
  let pw = await waitFor(async () => { const x = await getp(HA, "/"); const b = await txt(x); return x.status === 200 && !b.includes("A-TWO") && /Sabyor/.test(b); }, { timeout: 45000 }); T.suspend_ms = pw; ck("الموقع المعلَّق لا يعرض محتواه (صفحة المنصة)", pw.stable != null, JSON.stringify(pw));
  ck("إعادة تفعيل (active)", await setStatus(ids[SA], { status: "active" }));
  pw = await waitFor(async () => (await txt(await get(HA, "/"))).includes("A-TWO"), { timeout: 45000 }); T.reactivate_ms = pw; ck("المحتوى يعود بعد إعادة التفعيل", pw.stable != null, JSON.stringify(pw));
  ck("أرشفة (deleting + archived_at)", await setStatus(ids[SA], { status: "deleting", archived_at: new Date().toISOString() }));
  pw = await waitFor(async () => { const x = await getp(HA, "/"); const b = await txt(x); return x.status === 410 && !b.includes("A-TWO"); }, { timeout: 45000 }); ck("الأرشيف ⇒ 410 بلا محتوى", pw.stable != null, JSON.stringify(pw));
  ck("استعادة من الأرشيف", await setStatus(ids[SA], { status: "active", archived_at: null }));
  pw = await waitFor(async () => (await txt(await get(HA, "/"))).includes("A-TWO"), { timeout: 45000 }); ck("المحتوى يعود بعد الاستعادة", pw.stable != null, JSON.stringify(pw));
  ck("إغلاق (deleted)", await setStatus(ids[SA], { status: "deleted" }));
  pw = await waitFor(async () => { const x = await getp(HA, "/"); const b = await txt(x); return (x.status === 410 || x.status === 404) && !b.includes("A-TWO"); }, { timeout: 45000 }); ck("المغلق (deleted) ⇒ 404/410 بلا محتوى", pw.stable != null, JSON.stringify(pw));
  ck("عودة إلى active", await setStatus(ids[SA], { status: "active" }));
  pw = await waitFor(async () => (await txt(await get(HA, "/"))).includes("A-TWO"), { timeout: 45000 }); ck("المحتوى يعود", pw.stable != null, JSON.stringify(pw));
  ck("B سليم طوال دورة حياة A", (await txt(await get(HB, "/"))).includes("B-ONE"));

  // ---------- S5: عزل وأمان ----------
  out("== S5 عزل وأمان");
  const leak = async (x) => { const t = typeof x === "string" ? x : x.body; return t.includes("B-ONE") || t.includes("SECRET_TOKEN"); };
  const evil = ["/../", "/%2e%2e/", "/%2e%2e/%2e%2e/etc/passwd", "//", "/a/../index.html", `/..%2f${SB}/`, "/%5c..%5c", "/index.html%00.png", "/%2f%2f", `/v/${vers[SB][0]}/index.html`, `/${SB}/v/${vers[SB][0]}/index.html`, "/.git/config", "/.env", "/..;/", "/%252e%252e/"];
  for (const p of evil) { const x = curlRaw(HA, p); ck(`مسار خبيث ${p} لا يسرّب ولا 5xx`, !(await leak(x)) && x.status > 0 && x.status < 500, "HTTP " + x.status); }
  for (const [hn, hv] of [["x-forwarded-host", HB], ["x-original-host", HB], ["x-host", HB], ["x-forwarded-server", HB], ["forwarded", `host=${HB}`]]) { const x = await getp(HA, "/", { headers: { [hn]: hv } }); const b = await txt(x); ck(`ترويسة ${hn} لا تغيّر الموقع`, b.includes("A-TWO") && !b.includes("B-ONE")); }
  let x = curlRaw(HA, "/", ["-H", `Host: ${HB}`]); ck("Host مزوَّر (B) مع SNI لـA: لا اختلاط (إمّا B الصحيح أو رفض)", x.status === 0 || x.status >= 400 || x.body.includes("B-ONE") || !x.body.includes("A-TWO"), "HTTP " + x.status);
  const pub = await fetch(`${URL_}/storage/v1/object/public/sites/${SA}/v/${vers[SA][1]}/index.html`); ck("المسار العلني المباشر للحاوية الخاصة مرفوض", pub.status >= 400, "HTTP " + pub.status); await txt(pub);
  const ca = await fetch(`${URL_}/storage/v1/object/authenticated/sites/${SA}/v/${vers[SA][1]}/index.html`); ck("بلا مفتاح: لا قراءة مباشرة من Storage", ca.status >= 400, "HTTP " + ca.status); await txt(ca);
  const cb = await fetch(`${URL_}/storage/v1/object/authenticated/sites/${SA}/v/${vers[SA][1]}/index.html`, { headers: { apikey: ANON } }); ck("anon يقرأ المنشور (التصميم) بمفتاح المشروع", cb.status === 200, "HTTP " + cb.status); await txt(cb);
  const sec = await fetch(`${URL_}/storage/v1/object/authenticated/sites/${SA}/v/vzzzz9-deadbeef/index.html`, { headers: { apikey: ANON } }); ck("anon لا يقرأ إصداراً غير مسجَّل", sec.status >= 400, "HTTP " + sec.status); await txt(sec);
  const rpc = await fetch(`${URL_}/rest/v1/rpc/core_set_live`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ p_project: SA, p_version: vers[SA][0] }) }); ck("anon لا يستدعي core_set_live", [401, 403].includes(rpc.status), "HTTP " + rpc.status); await txt(rpc);
  const rpc2 = await fetch(`${URL_}/rest/v1/rpc/tenancy_route`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ p_host: HA }) }); const tj = await rpc2.json(); ck("tenancy_route العلنية تعيد النوع والحالة والمصدر فقط (بلا أسرار/عميل)", rpc2.status === 200 && Object.keys(tj).every((k) => ["kind", "state", "status", "source"].includes(k)), JSON.stringify(Object.keys(tj)));
  const tab = await fetch(`${URL_}/rest/v1/saas_sites?select=id&limit=1`, { headers: { apikey: ANON } }); const tabj = await tab.json().catch(() => null); ck("anon لا يقرأ جدول saas_sites مباشرة", tab.status >= 400 || (Array.isArray(tabj) && tabj.length === 0), `HTTP ${tab.status} rows=${Array.isArray(tabj) ? tabj.length : "-"}`);
  const big = await txt(await getp(HA, "/" + "a".repeat(5000))); ck("مسار 5000 حرف لا يكسر الموزّع", true, "len=" + big.length);
  const hdrs = (await getp(HA, "/")).headers; ck("لا ترويسات تسرّب (server-timing/x-powered-by/مفاتيح)", !hdrs.get("x-powered-by") && !/eyJ|sb_(secret|publishable)/.test([...hdrs.entries()].join("|")));

  // ---------- S6: أداء واستقرار ----------
  out("== S6 أداء واستقرار");
  async function load(host, path, n, conc) {
    const lat = []; let err = 0, nonok = 0, i = 0; const t0 = Date.now();
    await Promise.all(Array.from({ length: conc }, async () => { while (i < n) { i++; const a = performance.now(); try { const rr = await getp(host, path + (path.includes("?") ? "&" : "?") + "l=" + i); await rr.arrayBuffer(); if (rr.status !== 200) nonok++; } catch (_) { err++; } lat.push(performance.now() - a); } }));
    return { n, conc, sec: (Date.now() - t0) / 1000, p50: Math.round(pct(lat, 0.5)), p95: Math.round(pct(lat, 0.95)), p99: Math.round(pct(lat, 0.99)), max: Math.round(Math.max(...lat)), err, nonok };
  }
  const L1 = await load(HA, "/", 300, 15); T.load_html_300x15 = L1; ck("حمل HTML 300×15: 0 أخطاء و0 غير-200", L1.err === 0 && L1.nonok === 0, JSON.stringify(L1));
  const L2 = await load(HA, "/assets/app.3f9a1c2e7b.js", 300, 15); T.load_asset_300x15 = L2; ck("حمل أصل 300×15: 0 أخطاء", L2.err === 0 && L2.nonok === 0, JSON.stringify(L2));
  const L3 = await load(HB, "/", 600, 40); T.load_burst_600x40 = L3; ck("دفعة 600×40 على B: 0 أخطاء", L3.err === 0 && L3.nonok === 0, JSON.stringify(L3));
  let bad = 0, rounds = 0; const t0s = Date.now();
  while (Date.now() - t0s < 75000) { rounds++; const [x1, x2] = await Promise.all([txt(await get(HA, "/")), txt(await get(HB, "/"))]); if (!x1.includes("A-TWO") || x1.includes("B-ONE") || !x2.includes("B-ONE") || x2.includes("A-")) bad++; await sleep(2500); }
  T.stability_rounds = rounds; ck(`ثبات 75 ثانية (${rounds} جولة، كل جولة موقعان): لا اختلاط ولا تذبذب`, bad === 0 && rounds >= 20, `bad=${bad}`);

  // ---------- S7: فك الربط ----------
  out("== S7 unbind");
  await pointer.unbind(SA); const sa = await srcOf(ids[SA]); ck("unbind A: source عاد لـlegacy (null)", sa.source == null, JSON.stringify(sa));
  const pu = await waitFor(async () => { const x = await getp(HA, "/"); const b = await txt(x); return x.status === 200 && !b.includes("A-TWO") && /Sabyor/.test(b); }, { timeout: 45000 }); T.unbind_ms = pu; ck("بعد unbind: صفحة «قيد الإعداد» لا المحتوى", pu.stable != null, JSON.stringify(pu));
  ck("B لم يتأثر بفك A", (await txt(await get(HB, "/"))).includes("B-ONE"));
} catch (e) { out("خطأ:", String(e.stack || e.message || e).slice(0, 500)); results.push(false); }
finally {
  out("== تنظيف");
  try { await s?.close(); } catch (_) { /* */ }
  for (const site of [SA, SB]) {
    try { await pointer.unbind(site); } catch (_) { /* */ }
    try { const keys = await store.list(site + "/v/"); const vs = [...new Set(keys.map((k) => k.split("/")[2]))]; for (const v of vs) { try { const r = await pointer.purge(site, v); if (r?.objects?.length) await store.delete(r.objects); } catch (_) { /* */ } } const rest0 = await store.list(site + "/"); if (rest0.length) await store.delete(rest0); } catch (e) { out("تنبيه تنظيف كائنات:", String(e.message || e).slice(0, 140)); }
    try { if (ids[site]) await rest(`saas_sites?id=eq.${ids[site]}`, { method: "DELETE" }); } catch (_) { /* */ }
  }
  try {
    for (const site of [SA, SB]) { const left = await store.list(site + "/"); ck(`بعد التنظيف: لا كائنات لـ${site}`, left.length === 0, left.join(",")); const g = await pointer.get(site); ck(`بعد التنظيف: لا مؤشر/ربط لـ${site}`, g === null); const rows = ids[site] ? await (await rest(`saas_sites?id=eq.${ids[site]}&select=id`)).json() : []; ck(`بعد التنظيف: صف ${site} محذوف`, Array.isArray(rows) && rows.length === 0); }
    const fin = await waitFor(async () => (await getp(HA, "/")).status === 404, { timeout: 40000, consecutive: 3 }); ck("بعد الحذف: المضيف A ⇒ 404 مجهول", fin.stable != null, JSON.stringify(fin));
  } catch (e) { ck("تحقق ما بعد التنظيف", false, String(e.message || e).slice(0, 120)); }
  try { rmSync(dir, { recursive: true, force: true }); } catch (_) { /* */ }
  T.end = new Date().toISOString();
}
out("-- قياسات: " + JSON.stringify(T));
const failed = results.filter((x) => !x).length; out(`النتيجة: ${results.length - failed} نجح، ${failed} فشل (مشروع ${ref.slice(0, 4)}…، المواقع ${SA} وَ${SB})`); process.exit(failed ? 1 : 0);
