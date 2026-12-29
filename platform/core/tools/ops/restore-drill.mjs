#!/usr/bin/env node
/* تمرين استعادة حيّ محصور في موقع مؤقت واحد bk-<rand> (SABYOR فقط؛ يرفض ALYSSUM). الخطوات:
   1) إنشاء الموقع (صف saas_sites بلا عميل + ربط حافة) ونشر إصدارين v1 ثم v2 عبر الناشر الحقيقي، والتحقق من الخدمة عبر الموزّع sabyor-router
   2) لقطة بصمات لكل الجداول 3) نسخة احتياطية كاملة مشفّرة (backup.mjs) 4) حذف بيانات الموقع المؤقت وحده (فكّ الربط + purge + حذف الكائنات + حذف الصف) والتأكد أنه صار 404
   5) استعادة الموقع من النسخة (restore.mjs --site --apply --confirm) والتحقق: نفس المحتوى/ETag/المؤشر وبصمات الجداول الأخرى لم تتغير
   6) تنظيف كامل وفحص أن saas_sites عاد لبصمته الأصلية. الاستعمال: node restore-drill.mjs --run      المخرجات بلا أسرار. */
import { mkdtempSync, rmSync, statSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { randomBytes, createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { boot, U } from "../../test/helpers/stack.mjs";
import { supabasePointer } from "../../src/edge.mjs";
import { liveBackend, REF, sql, flag } from "./lib.mjs";

if (!flag("--run")) { console.log("Dry-run: يشغَّل بـ --run. يعمل على موقع مؤقت bk-<rand> فقط ويحذفه في النهاية."); process.exit(0); }
const here = dirname(fileURLToPath(import.meta.url)), DOMAIN = "sabyor.com", rid = randomBytes(3).toString("hex"), SITE = `bk-${rid}`, HOST = `${SITE}.${DOMAIN}`;
const be = await liveBackend(), store = be.storage, pointer = {};
const enc = new TextEncoder(), results = [], T = {}, out = (...a) => console.log(...a), sha = (b) => createHash("sha256").update(b).digest("hex");
const ck = (name, ok, extra = "") => { results.push(ok); out(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (path = "/") => { try { const r = await fetch(`https://${HOST}${path}?t=${Date.now()}${Math.random().toString(36).slice(2, 5)}`, { redirect: "manual", headers: { "accept-language": "ar" } }); const b = new Uint8Array(await r.arrayBuffer()); return { status: r.status, etag: r.headers.get("etag"), ct: r.headers.get("content-type"), body: b, sha: sha(b) }; } catch (e) { return { status: 0, error: String(e.cause?.code || e.name) }; } };
async function waitFor(pred, { timeout = 80000, every = 800, consecutive = 4 } = {}) { const t0 = Date.now(); let run = 0, first = null; while (Date.now() - t0 < timeout) { let ok = false; try { ok = await pred(); } catch (_) { /* */ } if (ok) { first ??= Date.now() - t0; if (++run >= consecutive) return { first, stable: Date.now() - t0 }; } else run = 0; await sleep(every); } return { first, stable: null }; }
const html = (m) => `<!doctype html><html><head><meta charset="utf-8"><title>${m}</title><link rel="stylesheet" href="/style.css"></head><body><h1>${m}</h1><script src="/assets/app.js"></script></body></html>`;
const files = (m) => [["index.html", enc.encode(html(m))], ["about.html", enc.encode(`<!doctype html><h1>about-${m}</h1>`)], ["assets/app.js", enc.encode(`console.log("${m}")`)], ["style.css", enc.encode("body{margin:0}")], ["data.json", enc.encode(JSON.stringify({ m }))]];
const TABLES = (await sql("select table_schema||'.'||table_name t from information_schema.tables where table_schema in ('public','platform_core') and table_type='BASE TABLE' order by 1")).map((r) => r.t);
/* المشروع مشترك مع أعمال متزامنة أخرى ⇒ بصمة الجدول الكاملة تتأثر بصفوف غيري. لذلك نأخذ بصمة كل صف (md5) ونتحقق أن كل صف كان موجوداً قبل التمرين ما زال بلا تغيير بعده
   (الصفوف الجديدة من غيري مسموحة وتُعدّ؛ والصفوف الخاصة بالموقع المؤقت bk-% تُستثنى). أي صف سابق اختلف/اختفى يُسمّى جدولُه في الفشل. */
const rowHashes = async () => { const o = {}; for (const t of TABLES) { if (t === "public.hub_secrets") continue; const where = /^platform_core\.edge_(versions|bind|live|log)$/.test(t) ? ` where coalesce(project,'') not like 'bk-%'` : t === "public.saas_sites" ? ` where coalesce(sub,'') not like 'bk-%'` : ""; const rows = await sql(`select md5(to_jsonb(x)::text) h from ${t} x${where}`); o[t] = new Set(rows.map((r) => r.h)); } return o; };
const missingFrom = (before, after) => Object.keys(before).map((t) => [t, [...before[t]].filter((h) => !after[t].has(h)).length]).filter(([, n]) => n > 0);
const addedBetween = (before, after) => Object.keys(before).map((t) => [t, [...after[t]].filter((h) => !before[t].has(h)).length]).filter(([, n]) => n > 0);
const run = (script, args, env = {}) => { const t = Date.now(); const r = spawnSync("node", [join(here, script), ...args], { encoding: "utf8", env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024, timeout: 280000 }); return { status: r.status, stdout: r.stdout || "", stderr: (r.stderr || "").replace(/\(node:\d+\)[^\n]*\n?/g, "").trim(), ms: Date.now() - t }; };
const PASS = randomBytes(18).toString("base64url"), BKDIR = mkdtempSync(tmpdir() + "/sbk-"); let s = null, siteId = null, svcKey = null, fpBefore = null;
const rest = (p, o = {}) => fetch(`${be.url}/rest/v1/${p}`, { ...o, headers: { "content-type": "application/json", ...(o.headers || {}), ...(svcKey ? { apikey: svcKey, authorization: "Bearer " + svcKey } : {}) } });
try {
  const keys = await (await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys?reveal=true`)).json(); svcKey = keys.find((k) => k.type === "secret" || k.name === "service_role").api_key;
  const ptr = supabasePointer({ url: be.url, key: svcKey }); Object.assign(pointer, ptr);
  out(`== مشروع ${REF.slice(0, 4)}… موقع مؤقت ${SITE}`);
  const [fp0] = await sql("select md5(coalesce(string_agg(to_jsonb(s)::text, '|' order by id), '')) m, count(*)::int n from public.saas_sites s"); T.saas_sites_fp_before = fp0.m + ":" + fp0.n;
  // 1) إنشاء ونشر
  const ins = await rest("saas_sites", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ name: "bk drill " + rid, sub: SITE, status: "active", lifecycle_managed: true, source: null }) }); siteId = (await ins.json())[0]?.id; ck("إنشاء الموقع المؤقت", !!siteId);
  await pointer.bind(SITE, { siteId });
  s = await boot(mkdtempSync(tmpdir() + "/bkc-"), { accounts: { [U.A]: { plan: "business", status: "active" } }, edge: { store, pointer, keep: 3 }, jobOpts: { backoffMs: 5 }, apiLimits: { uploadsPerMinute: 1000 } });
  const v1 = await s.hosting.deploy({ site: SITE, files: files("BK-ONE"), manifest: {} }), v2 = await s.hosting.deploy({ site: SITE, files: files("BK-TWO"), manifest: {} });
  ck("نشر v1 وv2", v1.ok && v2.ok && v1.edge?.ok && v2.edge?.ok, JSON.stringify([v1.error, v2.error])); T.versions = [v1.edge?.version, v2.edge?.version];
  const up = await waitFor(async () => { const r = await get("/"); return r.status === 200 && new TextDecoder().decode(r.body).includes("BK-TWO"); }); ck("الموقع يُخدَم عبر الموزّع (v2)", up.stable != null, JSON.stringify(up));
  const before = { idx: await get("/"), about: await get("/about.html"), js: await get("/assets/app.js") }; ck("لقطة المحتوى قبل النسخ (sha/ETag)", before.idx.status === 200 && before.about.status === 200 && before.js.status === 200 && !!before.js.etag, `js etag=${before.js.etag}; html etag=${before.idx.etag} (الموزّع لا يضع ETag على HTML: no-cache)`);
  const liveBefore = (await sql(`select version, prev_version, seq from platform_core.edge_live where project='${SITE}'`))[0]; ck("المؤشر: version=v2 وprev=v1", liveBefore?.version === v2.edge.version && liveBefore?.prev_version === v1.edge.version, JSON.stringify(liveBefore));
  // 2) بصمات + 3) نسخة
  fpBefore = await rowHashes(); T.tables_fingerprinted = Object.keys(fpBefore).length; T.rows_hashed_before = Object.values(fpBefore).reduce((a, x) => a + x.size, 0);
  const bk = run("backup.mjs", ["--out-dir", BKDIR], { BACKUP_PASSPHRASE: PASS, BACKUP_REQUIRE_ENCRYPTION: "1" }); let bkj = null; try { bkj = JSON.parse(bk.stdout); } catch (_) { /* */ }
  ck("النسخة الاحتياطية المشفّرة تمّت", bk.status === 0 && bkj?.ok && bkj.encrypted, bk.status === 0 ? `${bkj.sizeBytes}B، ${bkj.counts.tables} جدولاً/${bkj.counts.rows} صفاً/${bkj.counts.objects} كائناً، ${bk.ms}ms` : bk.stderr.slice(0, 200)); T.backup = bkj && { sizeBytes: bkj.sizeBytes, counts: bkj.counts, ms: bk.ms, createdAt: bkj.createdAt };
  const file = bkj?.file; if (file) { const raw = (await import("node:fs")).readFileSync(file); ck("الملف المشفّر لا يحوي نصاً مقروءاً من المحتوى", !raw.includes(Buffer.from("BK-TWO")) && !raw.includes(Buffer.from("saas_sites"))); const nopass = run("restore.mjs", [file, "--verify-only"], { BACKUP_PASSPHRASE: "wrong-pass-phrase-xx" }); ck("الاستعادة ترفض كلمة سر خاطئة", nopass.status === 1 && /خاطئة|تالف/.test(nopass.stderr), nopass.stderr.replace(/\s+/g, " ").slice(0, 80)); const ver = run("restore.mjs", [file, "--verify-only"], { BACKUP_PASSPHRASE: PASS }); ck("--verify-only يتحقق من sha256 وعدد الصفوف", ver.status === 0, ver.stdout.replace(/\s+/g, " ").slice(0, 100)); }
  // 4) حذف بيانات الموقع المؤقت وحده
  out("== حذف بيانات الموقع المؤقت (محاكاة فقدان)");
  await pointer.unbind(SITE); for (const k of [...new Set((await store.list(SITE + "/v/")).map((x) => x.split("/")[2]))]) { const r = await pointer.purge(SITE, k); if (r?.objects?.length) await store.delete(r.objects); }
  await rest(`saas_sites?id=eq.${siteId}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  const gone = await sql(`select (select count(*) from public.saas_sites where id='${siteId}')::int a, (select count(*) from platform_core.edge_bind where project='${SITE}')::int b, (select count(*) from platform_core.edge_live where project='${SITE}')::int c`); ck("بعد الحذف: لا صف ولا ربط ولا مؤشر", gone[0].a === 0 && gone[0].b === 0 && gone[0].c === 0, JSON.stringify(gone[0])); ck("بعد الحذف: لا كائنات في التخزين", (await store.list(SITE + "/")).length === 0);
  const dead = await waitFor(async () => (await get("/")).status === 404, { timeout: 60000, consecutive: 3 }); ck("الموقع المحذوف ⇒ 404 عبر الموزّع", dead.stable != null, JSON.stringify(dead));
  // 5) استعادة
  out("== استعادة الموقع من النسخة");
  const dry = run("restore.mjs", [file, "--site", SITE], { BACKUP_PASSPHRASE: PASS }); ck("dry-run: يعرض الخطة ولا يكتب", dry.status === 0 && /DRY-RUN/.test(dry.stdout) && (await sql(`select count(*)::int n from public.saas_sites where id='${siteId}'`))[0].n === 0);
  const noconf = run("restore.mjs", [file, "--site", SITE, "--apply"], { BACKUP_PASSPHRASE: PASS }); ck("--apply بلا --confirm مرفوض ولا يكتب", noconf.status === 1 && /confirm/.test(noconf.stderr) && (await sql(`select count(*)::int n from public.saas_sites where id='${siteId}'`))[0].n === 0);
  const t0 = Date.now(); const rs = run("restore.mjs", [file, "--site", SITE, "--apply", `--confirm=${REF}`], { BACKUP_PASSPHRASE: PASS }); T.restore_command_ms = rs.ms; let rj = null; try { rj = JSON.parse(rs.stdout); } catch (_) { /* */ }
  ck("الاستعادة --apply نجحت وتحقق ما بعدها", rs.status === 0 && rj?.applied && rj.verify?.ok, rs.status === 0 ? `${rj.actions.length} إجراء، ${rs.ms}ms، تحققات ${rj.verify.checks.filter((c) => c.ok).length}/${rj.verify.checks.length}` : (rs.stderr + rs.stdout).slice(0, 300)); if (rj) out("   إجراءات: " + rj.actions.join(" | ")); T.restore_verify = rj?.verify?.checks;
  const back = await waitFor(async () => { const r = await get("/"); return r.status === 200 && new TextDecoder().decode(r.body).includes("BK-TWO"); }); T.rto_total_ms = Date.now() - t0; T.propagation_after_restore_ms = back; ck("الموقع عاد يُخدَم عبر الموزّع", back.stable != null, JSON.stringify(back));
  const after = { idx: await get("/"), about: await get("/about.html"), js: await get("/assets/app.js") };
  for (const k of ["idx", "about", "js"]) ck(`المحتوى مطابق بعد الاستعادة: ${k}`, after[k].status === 200 && after[k].sha === before[k].sha && after[k].etag === before[k].etag && after[k].ct === before[k].ct, `sha ${after[k].sha?.slice(0, 10)} etag ${after[k].etag}`);
  const liveAfter = (await sql(`select version, prev_version from platform_core.edge_live where project='${SITE}'`))[0]; ck("المؤشر بعد الاستعادة: v2 / prev v1", liveAfter?.version === v2.edge.version && liveAfter?.prev_version === v1.edge.version, JSON.stringify(liveAfter));
  const src = (await sql(`select source from public.saas_sites where id='${siteId}'`))[0]?.source; ck("saas_sites.source = core:<site>:<v2>", src === `core:${SITE}:${v2.edge.version}`, src);
  const fpAfter = await rowHashes(); const lost = missingFrom(fpBefore, fpAfter); T.rows_added_by_others_meanwhile = addedBetween(fpBefore, fpAfter); ck(`كل الصفوف السابقة في كل الجداول (${T.rows_hashed_before} صفاً، ${T.tables_fingerprinted} جدولاً) ما زالت بلا تغيير بعد الاستعادة`, lost.length === 0, lost.map(([t, n]) => `${t}:${n}`).join(","));
  const rb = await s.hosting.rollback?.({ site: SITE }).catch(() => null); if (rb) ck("التراجع إلى v1 يعمل على الموقع المُستعاد (المؤشر السابق سليم)", rb.ok !== false, JSON.stringify(rb).slice(0, 100));
} catch (e) { ck("استثناء غير متوقع", false, String(e.stack || e).slice(0, 400)); }
finally {
  out("== تنظيف");
  try { await s?.close(); } catch (_) { /* */ }
  try { await pointer.unbind(SITE); } catch (_) { /* */ }
  try { for (const k of [...new Set((await store.list(SITE + "/v/")).map((x) => x.split("/")[2]))]) { try { const r = await pointer.purge(SITE, k); if (r?.objects?.length) await store.delete(r.objects); } catch (_) { /* */ } } } catch (_) { /* */ }
  try { if (siteId) await rest(`saas_sites?id=eq.${siteId}`, { method: "DELETE", headers: { Prefer: "return=minimal" } }); } catch (_) { /* */ }
  try {
    const left = await store.list(SITE + "/"); ck("بعد التنظيف: لا كائنات", left.length === 0, left.join(","));
    const [f] = await sql("select md5(coalesce(string_agg(to_jsonb(s)::text, '|' order by id), '')) m, count(*)::int n from public.saas_sites s"); T.saas_sites_fp_after = f.m + ":" + f.n; const fin2 = await rowHashes(); const lost2 = fpBefore ? missingFrom(fpBefore, fin2) : [["(لا لقطة سابقة)", 1]]; ck("بعد التنظيف: لا صف سابق تغيّر في أي جدول، ولا بقي صف للموقع المؤقت", lost2.length === 0 && (await sql(`select count(*)::int n from public.saas_sites where sub = '${SITE}'`))[0].n === 0, lost2.map(([t, n]) => `${t}:${n}`).join(",")); ck("بصمة saas_sites الكاملة عادت (إن لم يتدخل غيري)", T.saas_sites_fp_after === T.saas_sites_fp_before, `${T.saas_sites_fp_after} ≟ ${T.saas_sites_fp_before} (بصمة:عدد؛ اختلافها يعني نشاطاً متزامناً من غيري لا أثراً للتمرين إن نجح فحص الصفوف أعلاه)`);
    const o = (await sql(`select (select count(*) from platform_core.edge_bind where project='${SITE}')::int b, (select count(*) from platform_core.edge_live where project='${SITE}')::int l, (select count(*) from platform_core.edge_versions where project='${SITE}' and status<>'purged')::int v`))[0]; ck("بعد التنظيف: لا ربط/مؤشر/إصدارات نشطة", o.b === 0 && o.l === 0 && o.v === 0, JSON.stringify(o)); T.edge_versions_purged_rows_remain = (await sql(`select count(*)::int n from platform_core.edge_versions where project='${SITE}'`))[0].n;
    const fin = await waitFor(async () => (await get("/")).status === 404, { timeout: 60000, consecutive: 3 }); ck("المضيف المؤقت ⇒ 404 نهائياً", fin.stable != null, JSON.stringify(fin));
  } catch (e) { ck("تحقق ما بعد التنظيف", false, String(e.message || e).slice(0, 150)); }
  try { for (const f of readdirSync(BKDIR)) rmSync(join(BKDIR, f), { force: true }); rmSync(BKDIR, { recursive: true, force: true }); out("حُذفت نسخة التمرين المؤقتة من القرص"); } catch (_) { /* */ }
}
out("-- قياسات: " + JSON.stringify(T)); const failed = results.filter((x) => !x).length; out(`النتيجة: ${results.length - failed} نجح، ${failed} فشل (مشروع ${REF.slice(0, 4)}…، الموقع ${SITE})`); process.exit(failed ? 1 : 0);
