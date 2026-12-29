/* اختبار حي لاستيراد WordPress عبر دالة «web» (حسابات/مواقع مؤقتة تُنظَّف بعده). */
const fs = require("fs"), SB = process.env.SB_URL, ANON = process.env.SB_ANON, PW = process.env.TEST_PW, FX = process.env.FIX, FN = SB + "/functions/v1/web";
let pass = 0, fail = 0; const bad = [];
const ok = (c, n, x) => { if (c) { pass++; console.log("  ✓", n); } else { fail++; bad.push(n); console.log("  ✗", n, x === undefined ? "" : JSON.stringify(x).slice(0, 400)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function login(e) { const r = await fetch(SB + "/auth/v1/token?grant_type=password", { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: e, password: PW }) }); return (await r.json()).access_token; }
async function api(tok, m, p, body, raw) { const h = { Authorization: "Bearer " + tok }; let b; if (raw) { h["content-type"] = "application/octet-stream"; b = raw; } else if (body !== undefined) { h["content-type"] = "application/json"; b = JSON.stringify(body); } const t0 = Date.now(); const r = await fetch(FN + p, { method: m, headers: h, body: b }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {} return { s: r.status, j, ms: Date.now() - t0 }; }
async function live(host, mark, secs = 60) { for (let i = 0; i < secs / 3; i++) { const r = await fetch(`https://${host}/?cb=${Date.now()}`).catch(() => null); if (r && r.status === 200) { const t = await r.text(); if (t.includes(mark)) return { ok: true, body: t }; } await sleep(3000); } return { ok: false }; }
(async () => {
  const A = await login("webtest-a@sabyor-test.invalid"), B = await login("webtest-b@sabyor-test.invalid");
  const xml = fs.readFileSync(FX + "/english.xml"), ar = fs.readFileSync(FX + "/site.xml"), gz = fs.readFileSync(FX + "/dump.sql.gz"), bk = fs.readFileSync(FX + "/backup.zip");
  console.log("1) تجهيز");
  ok((await api(A, "POST", "/v1/projects", { name: "WP أ", id: "wt-wp-a1" })).s === 201, "A ينشئ مشروعاً (موقع معتمد)");
  ok((await api(A, "POST", "/v1/projects", { name: "WP أ2", id: "wt-wp-a2" })).s === 201, "A ينشئ مشروعاً ثانياً");
  ok((await api(B, "POST", "/v1/projects", { name: "WP ب", id: "wt-wp-b1" })).s === 201, "B ينشئ مشروعه");
  console.log("2) رفع WXR وتقرير الاستيراد");
  const up = await api(A, "PUT", "/v1/projects/wt-wp-a1/wordpress/upload?kind=wxr", undefined, xml); ok(up.s === 201 && up.j.import?.status === "ready", `رفع WXR ⇒ جاهز (${up.ms}ms)`, up.j?.error || up.s);
  const iid = up.j?.import?.id; console.log("    ملخص:", JSON.stringify(up.j?.import?.summary || {}).slice(0, 220));
  const list = await api(A, "GET", "/v1/projects/wt-wp-a1/wordpress/imports"); ok(list.s === 200 && list.j.imports.length === 1, "قائمة الاستيرادات");
  const rep = await api(A, "GET", `/v1/projects/wt-wp-a1/wordpress/imports/${iid}`); ok(rep.s === 200 && rep.j.report, "تقرير مفصّل");
  const files = await api(A, "GET", `/v1/projects/wt-wp-a1/wordpress/imports/${iid}/preview`); ok(files.s === 200 && files.j.files.some((f) => f.path === "index.html"), "قائمة ملفات المعاينة تحوي index.html", files.j?.error);
  const pv = await api(A, "GET", `/v1/projects/wt-wp-a1/wordpress/imports/${iid}/preview/index.html`); ok(pv.s === 200 && /<html/i.test(pv.j.content || ""), "معاينة الصفحة الرئيسية");
  const homeText = (pv.j.content || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 40); const mark = (pv.j.content.match(/<title>([^<]{4,40})/) || [])[1] || homeText.slice(0, 20);
  console.log("3) العزل"); for (const [w, m, p, bd] of [["قراءة استيراد", "GET", `/v1/projects/wt-wp-a1/wordpress/imports/${iid}`], ["معاينة", "GET", `/v1/projects/wt-wp-a1/wordpress/imports/${iid}/preview/index.html`], ["اعتماد", "POST", `/v1/projects/wt-wp-a1/wordpress/imports/${iid}/approve`, {}], ["رفع", "PUT", "/v1/projects/wt-wp-a1/wordpress/upload?kind=wxr"], ["قائمة", "GET", "/v1/projects/wt-wp-a1/wordpress/imports"]]) { const r = await api(B, m, p, bd, m === "PUT" ? xml : undefined); ok(r.s === 404, `B لا يستطيع ${w} على مشروع A (404)`, r.s); }
  const cross = await api(B, "GET", `/v1/projects/wt-wp-b1/wordpress/imports/${iid}`); ok(cross.s === 404, "معرّف استيراد A غير مقروء من مشروع B");
  console.log("(انتظار 62ث لحدّ الرفع 4/دقيقة)"); await sleep(62000);
  console.log("4) رفض المدخلات"); {
    const bad1 = await api(A, "PUT", "/v1/projects/wt-wp-a2/wordpress/upload?kind=wxr", undefined, Buffer.from("not xml at all")); ok(bad1.s >= 400 && bad1.s < 500, "ملف ليس WXR مرفوض (4xx)", bad1.j?.error?.code);
    const bk1 = await api(A, "PUT", "/v1/projects/wt-wp-a2/wordpress/upload?kind=exe", undefined, xml); ok(bk1.s === 400, "نوع مجهول مرفوض", bk1.s);
    const u = await api(A, "POST", "/v1/projects/wt-wp-a2/wordpress/imports", { url: "https://example.com" }); ok(u.s >= 400 && u.s < 600 && /url_import_disabled|bad_request/.test(u.j?.error?.code || "") && u.s !== 500, "استيراد الرابط ⇒ معطَّل بصدق", u.j?.error);
    const big = await api(A, "PUT", "/v1/projects/wt-wp-a2/wordpress/upload?kind=wxr", undefined, Buffer.alloc(21 * 1024 * 1024, 65)); ok(big.s === 413, "ملف > 20MB ⇒ 413", big.s);
  }
  console.log("(انتظار 62ث)"); await sleep(62000);
  console.log("5) SQL ونسخة احتياطية"); {
    const s1 = await api(A, "PUT", "/v1/projects/wt-wp-a2/wordpress/upload?kind=sql", undefined, gz); ok(s1.s === 201 && s1.j.import.status === "ready", `تفريغ SQL مضغوط (${s1.ms}ms)`, s1.j?.error || s1.s);
    const b1 = await api(A, "PUT", "/v1/projects/wt-wp-a2/wordpress/upload?kind=backup", undefined, bk); ok(b1.s === 201 && b1.j.import.status === "ready", `نسخة احتياطية ZIP (${b1.ms}ms)`, b1.j?.error || b1.s);
    await api(A, "DELETE", `/v1/projects/wt-wp-a2/wordpress/imports/${b1.j?.import?.id}`); await api(A, "DELETE", `/v1/projects/wt-wp-a2/wordpress/imports/${s1.j?.import?.id}`);
  }
  console.log("(انتظار 62ث)"); await sleep(62000);
  console.log("5ب) موقع بروابط عربية"); {
    const au = await api(A, "PUT", "/v1/projects/wt-wp-a2/wordpress/upload?kind=wxr", undefined, ar); ok(au.s === 201, "رفع WXR عربي (التحويل ينجح)", au.j?.error);
    const aa = await api(A, "POST", `/v1/projects/wt-wp-a2/wordpress/imports/${au.j?.import?.id}/approve`, { acknowledgePartial: true }); ok(aa.s === 422 && aa.j?.error?.code === "path_not_supported" && aa.j.error.details?.paths?.length, "نشره ⇒ رفض واضح path_not_supported مع قائمة المسارات (لا خطأ عام)", { s: aa.s, e: aa.j?.error });
    const st = await api(A, "GET", `/v1/projects/wt-wp-a2/wordpress/imports/${au.j?.import?.id}`); ok(st.s === 200 && st.j.import.status === "ready", "الاستيراد يبقى جاهزاً (لم يُعلَّم معتمداً)");
  }
  console.log("6) الاعتماد والنشر الحي"); {
    const sm = up.j.import.summary || {}, ap = await api(A, "POST", `/v1/projects/wt-wp-a1/wordpress/imports/${iid}/approve`, { acknowledgePartial: sm.status !== "success" }); ok(ap.s === 202 && ap.j.job?.status === "succeeded", `اعتماد ⇒ نشر (${ap.ms}ms)`, ap.j?.error || ap.s);
    const jobs = await api(A, "GET", "/v1/projects/wt-wp-a1/jobs"); const j0 = jobs.j?.jobs?.[0]; ok(jobs.s === 200 && j0 && j0.status === "succeeded" && /^https:\/\/wt-/.test(j0.result?.url || ""), "قائمة المهام تحوي رابط الموقع (للواجهة)", jobs.j);
    const jb = await api(A, "GET", `/v1/projects/wt-wp-a1/jobs/${ap.j?.job?.id}`); ok(jb.s === 200 && jb.j.job.result.url, "مهمة بمعرّفها");
    const host = new URL(j0.result.url).host; const lv = await live(host, mark); ok(lv.ok, `${host} يخدم المحتوى المستورد حياً`, { mark });
    if (lv.ok) { const sub = await fetch(`https://${host}/robots.txt`).then((r) => r.status); console.log("    robots.txt:", sub); }
    const ap2 = await api(A, "POST", `/v1/projects/wt-wp-a1/wordpress/imports/${iid}/approve`, { acknowledgePartial: true }); ok(ap2.s >= 400 && ap2.s < 500, "اعتماد ثانٍ لنفس الاستيراد مرفوض", ap2.s);
    const del = await api(A, "DELETE", `/v1/projects/wt-wp-a1/wordpress/imports/${iid}`); ok(del.s >= 400 && del.s < 500, "استيراد معتمد لا يُحذف", del.s);
    const vs = await api(A, "GET", "/v1/projects/wt-wp-a1/versions"); ok(vs.s === 200 && vs.j.versions.some((v) => v.live), "الإصدار الحي مسجَّل");
  }
  console.log("\nالنتيجة:", pass, "نجح /", fail, "فشل"); if (bad.length) console.log("الفاشل:", bad); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("CRASH", e); process.exit(2); });
