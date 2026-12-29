/* اختبار حيّ متعدد العملاء لدالة «web» على مشروع SABYOR (حسابات ومواقع مؤقتة تُنظَّف بعده).
   المتغيرات: SB_URL, SB_ANON, TEST_PW, PAGES_DIR (مجلد doc-*.json). لا أسرار في الملف. */
const fs = require("fs"), crypto = require("crypto");
const SB = process.env.SB_URL, ANON = process.env.SB_ANON, PW = process.env.TEST_PW, DIR = process.env.PAGES_DIR || ".";
const FN = SB + "/functions/v1/web";
let pass = 0, fail = 0; const bad = [], timing = {};
const ok = (c, name, extra) => { if (c) { pass++; console.log("  ✓", name); } else { fail++; bad.push(name); console.log("  ✗", name, extra === undefined ? "" : JSON.stringify(extra).slice(0, 300)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function login(email) { const r = await fetch(SB + "/auth/v1/token?grant_type=password", { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email, password: PW }) }); const j = await r.json(); if (!j.access_token) throw new Error("login failed " + email + " " + r.status); return j.access_token; }
async function api(tok, method, path, body, raw) {
  const t0 = Date.now(); const h = tok ? { Authorization: "Bearer " + tok } : {}; let b;
  if (raw) { h["content-type"] = "application/octet-stream"; b = raw; } else if (body !== undefined) { h["content-type"] = "application/json"; b = JSON.stringify(body); }
  const r = await fetch(FN + path, { method, headers: h, body: b }); const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (_) { /* */ }
  (timing[method + " " + path.replace(/\/[a-z0-9-]{6,}/g, "/:id").split("?")[0]] ||= []).push(Date.now() - t0); return { s: r.status, j, ms: Date.now() - t0 };
}
const pageOf = (slug) => JSON.parse(fs.readFileSync(`${DIR}/doc-${slug}.json`, "utf8")).pages[0];
function withMarker(page, mark) { const p = JSON.parse(JSON.stringify(page)); let done = false; (function w(o) { if (done) return; if (Array.isArray(o)) o.forEach(w); else if (o && typeof o === "object") { if (o.type === "heading" && o.set && typeof o.set.text === "string") { o.set.text = mark; done = true; return; } Object.values(o).forEach(w); } })(p); p.title = mark; return p; }
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
async function live(host, mark, secs = 60) { for (let i = 0; i < secs / 3; i++) { const r = await fetch(`https://${host}/?cb=${Date.now()}`, { redirect: "manual" }).catch(() => null); if (r && r.status === 200) { const t = await r.text(); if (t.includes(mark)) return { ok: true, body: t, ms: i * 3 }; } await sleep(3000); } return { ok: false }; }

(async () => {
  const tk = { A: await login("webtest-a@sabyor-test.invalid"), B: await login("webtest-b@sabyor-test.invalid"), C: await login("webtest-c@sabyor-test.invalid") };
  const rnd = crypto.randomBytes(3).toString("hex"), M = (x) => `MARK${x}${rnd}`;
  console.log("1) المصادقة"); {
    ok((await api(null, "GET", "/v1/projects")).s === 401, "بلا رمز ⇒ 401");
    ok((await api("junk.token.x", "GET", "/v1/projects")).s === 401, "رمز مزوَّر ⇒ 401");
    ok((await fetch(FN + "/v1/projects", { method: "OPTIONS", headers: { origin: "https://sabyor.com", "access-control-request-method": "GET", "access-control-request-headers": "authorization" } })).status === 204, "CORS preflight ⇒ 204");
  }
  console.log("2) إنشاء المشاريع وربطها بالمواقع المعتمدة"); {
    ok((await api(tk.A, "GET", "/v1/projects")).j.projects.length === 0, "A يبدأ بلا مشاريع");
    ok((await api(tk.A, "POST", "/v1/projects", { name: "موقع أ1", id: "wt-proj-a1" })).s === 201, "A ينشئ مشروعاً 1");
    ok((await api(tk.A, "POST", "/v1/projects", { name: "موقع أ2", id: "wt-proj-a2" })).s === 201, "A ينشئ مشروعاً 2 (موقعه الثاني)");
    const third = await api(tk.A, "POST", "/v1/projects", { name: "ثالث", id: "wt-proj-a3" }); ok(third.s === 409 && third.j.error.code === "no_site_available", "A لا يتجاوز عدد مواقعه المعتمدة (409)", third.j);
    ok((await api(tk.B, "POST", "/v1/projects", { name: "موقع ب", id: "wt-proj-b1" })).s === 201, "B ينشئ مشروعه");
    ok((await api(tk.C, "POST", "/v1/projects", { name: "موقع ج", id: "wt-proj-c1" })).s === 201, "C ينشئ مشروعه");
    const dup = await api(tk.B, "POST", "/v1/projects", { name: "x", id: "wt-proj-a1" }); ok(dup.s >= 400 && dup.s < 500, "معرّف مستعمل عند غيره مرفوض", dup.j);
    const steal = await api(tk.B, "POST", "/v1/projects", { name: "x", id: "wt-proj-b9", site: "bbbbbbbb-0000-4000-8000-0000000000a1" }); ok(steal.s === 409, "B لا يربط مشروعاً بموقع A (site=A1)", steal.j);
    ok((await api(tk.B, "GET", "/v1/projects")).j.projects.map((p) => p.id).join() === "wt-proj-b1", "قائمة B تحوي مشروعه فقط");
    ok((await api(tk.A, "GET", "/v1/projects")).j.projects.length === 2, "قائمة A = مشروعاه فقط");
  }
  console.log("3) العزل بين العملاء"); {
    for (const [what, m, p, body] of [["قراءة مشروع", "GET", "/v1/projects/wt-proj-a1"], ["قراءة المستند", "GET", "/v1/projects/wt-proj-a1/site"], ["تعديل", "PATCH", "/v1/projects/wt-proj-a1/site", { ops: [], baseRev: 1 }], ["إنشاء موقع", "POST", "/v1/projects/wt-proj-a1/site", { source: "manual" }], ["معاينة", "GET", "/v1/projects/wt-proj-a1/site/preview"], ["وسائط", "GET", "/v1/projects/wt-proj-a1/site/media"], ["نشر", "POST", "/v1/projects/wt-proj-a1/site/publish", {}], ["إصدارات", "GET", "/v1/projects/wt-proj-a1/versions"], ["تراجع", "POST", "/v1/projects/wt-proj-a1/rollback", {}]]) {
      const r = await api(tk.B, m, p, body); ok(r.s === 404, `B لا يستطيع ${what} على مشروع A (404)`, { s: r.s, j: r.j });
    }
  }
  console.log("4) إنشاء المواقع وحفظ صفحة المحرّر الحقيقية"); {
    ok((await api(tk.A, "POST", "/v1/projects/wt-proj-a1/site", { source: "template", template: "landing", language: "ar", name: "أ1" })).s === 201, "A1: موقع من قالب");
    ok((await api(tk.A, "POST", "/v1/projects/wt-proj-a2/site", { source: "manual", language: "fr", name: "A2" })).s === 201, "A2: موقع يدوي");
    ok((await api(tk.B, "POST", "/v1/projects/wt-proj-b1/site", { source: "manual", language: "ar", name: "ب1" })).s === 201, "B1: موقع يدوي");
    ok((await api(tk.C, "POST", "/v1/projects/wt-proj-c1/site", { source: "manual", language: "en", name: "C1" })).s === 201, "C1: موقع يدوي");
    const dupSite = await api(tk.A, "POST", "/v1/projects/wt-proj-a1/site", { source: "manual" }); ok(dupSite.s === 409 || dupSite.s === 400, "إنشاء موقع ثانٍ لنفس المشروع مرفوض", dupSite.j);
    const cases = [["A", "wt-proj-a1", "memory-focus", M("A1")], ["A", "wt-proj-a2", "rdv", M("A2")], ["B", "wt-proj-b1", "memory-focus", M("B1")], ["C", "wt-proj-c1", "rdv", M("C1")]];
    for (const [u, id, pg, mark] of cases) {
      const cur = await api(tk[u], "GET", `/v1/projects/${id}/site`); const page = withMarker(pageOf(pg), mark);
      const r = await api(tk[u], "PATCH", `/v1/projects/${id}/site`, { ops: [{ op: "replace_page", page: "index", with: page }], baseRev: cur.j.rev });
      ok(r.s === 200 && r.j.rev === cur.j.rev + 1, `${id}: حفظ صفحة محرّر حقيقية (${r.ms}ms)`, r.j?.error || r.s);
    }
  }
  console.log("5) التزامن: حفظ متزامن بنفس baseRev"); {
    const cur = await api(tk.A, "GET", "/v1/projects/wt-proj-a1/site"), base = cur.j.rev;
    const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => api(tk.A, "PATCH", "/v1/projects/wt-proj-a1/site", { ops: [{ op: "replace_page", page: "index", with: withMarker(pageOf("memory-focus"), M("A1c" + i)) }], baseRev: base })));
    const okN = rs.filter((r) => r.s === 200).length, conf = rs.filter((r) => r.s === 409 && r.j.error.code === "rev_conflict").length;
    ok(okN === 1 && okN + conf === 6, `6 حفظات متوازية ⇒ واحد ينجح والباقي rev_conflict (نجح ${okN}، تعارض ${conf})`, rs.map((r) => r.s));
    const fin = await api(tk.A, "GET", "/v1/projects/wt-proj-a1/site"); ok(fin.j.rev === base + 1, "المراجعة تقدّمت مرة واحدة فقط (لا فقد تحديث)");
    await api(tk.A, "PATCH", "/v1/projects/wt-proj-a1/site", { ops: [{ op: "replace_page", page: "index", with: withMarker(pageOf("memory-focus"), M("A1")) }], baseRev: fin.j.rev });
  }
  console.log("6) الوسائط"); {
    const up = await api(tk.A, "PUT", "/v1/projects/wt-proj-a1/site/media", undefined, PNG); ok(up.s === 201 && /^assets\/img\/pages\/m[0-9a-f]{16}\.png$/.test(up.j.path || ""), "رفع PNG حقيقي", up.j);
    const nm = up.j?.name; ok((await api(tk.A, "GET", "/v1/projects/wt-proj-a1/site/media")).j.files.some((f) => f.name === nm), "ظهوره في القائمة");
    const g = await api(tk.A, "GET", `/v1/projects/wt-proj-a1/site/media/${nm}`); ok(g.s === 200 && Buffer.from(g.j.base64, "base64").equals(PNG), "قراءته بايتاً ببايت");
    ok((await api(tk.B, "GET", `/v1/projects/wt-proj-b1/site/media/${nm}`)).s === 404, "B لا يرى وسائط A حتى لو عرف الاسم");
    ok((await api(tk.A, "PUT", "/v1/projects/wt-proj-a1/site/media", undefined, Buffer.from("<svg onload=alert(1)></svg>"))).s === 415, "SVG/غير صورة مرفوض (415)");
    ok((await api(tk.A, "PUT", "/v1/projects/wt-proj-a1/site/media", undefined, Buffer.from("MZ\x90\x00 exe pretending", "binary"))).s === 415, "تنفيذي متنكّر مرفوض (415)");
    const big = Buffer.concat([PNG, Buffer.alloc(5.5 * 1024 * 1024)]); ok([413, 400].includes((await api(tk.A, "PUT", "/v1/projects/wt-proj-a1/site/media", undefined, big)).s), "صورة > 5MB مرفوضة");
  }
  console.log("7) المعاينة والأمان"); {
    const pv = await api(tk.A, "GET", "/v1/projects/wt-proj-a1/site/preview/index.html"); const body = JSON.stringify(pv.j);
    ok(pv.s === 200 && body.includes(M("A1")), "المعاينة تحوي نص A1", pv.s);
    const xss = withMarker(pageOf("memory-focus"), M("A1")); (function inj(o) { if (Array.isArray(o)) o.forEach(inj); else if (o && typeof o === "object") { if (o.type === "html") { o.set = { ...(o.set || {}), html: "<img src=x onerror=alert(9)><script>alert(8)</script>" }; } Object.values(o).forEach(inj); } })(xss);
    xss.sections.push({ id: "sx1", cols: [{ id: "cx1", w: 100, widgets: [{ id: "wx1", type: "html", set: { html: "<img src=x onerror=alert(9)><script>alert(8)</script>" } }] }] });
    const cur = await api(tk.A, "GET", "/v1/projects/wt-proj-a1/site"); const sv = await api(tk.A, "PATCH", "/v1/projects/wt-proj-a1/site", { ops: [{ op: "replace_page", page: "index", with: xss }], baseRev: cur.j.rev });
    const pv2 = JSON.stringify((await api(tk.A, "GET", "/v1/projects/wt-proj-a1/site/preview/index.html")).j); ok(sv.s === 200 && !/alert\(8\)|alert\(9\)|onerror=/.test(pv2), "كود نشِط في عنصر HTML يُنقَّى قبل الحفظ/المعاينة", sv.j?.error);
    const cur2 = await api(tk.A, "GET", "/v1/projects/wt-proj-a1/site"); await api(tk.A, "PATCH", "/v1/projects/wt-proj-a1/site", { ops: [{ op: "replace_page", page: "index", with: withMarker(pageOf("memory-focus"), M("A1")) }], baseRev: cur2.j.rev });
    const huge = withMarker(pageOf("memory-focus"), M("A1")); huge.css = "a{}".repeat(900000); const cur3 = await api(tk.A, "GET", "/v1/projects/wt-proj-a1/site"); const hr = await api(tk.A, "PATCH", "/v1/projects/wt-proj-a1/site", { ops: [{ op: "replace_page", page: "index", with: huge }], baseRev: cur3.j.rev }); ok(hr.s >= 400 && hr.s < 500, "مستند ضخم يُرفض بحدود Core (4xx)", hr.s);
  }
  console.log("8) النشر الحي عبر الموزّع الحقيقي"); {
    const pubs = {};
    for (const [u, id, mark] of [["A", "wt-proj-a1", M("A1")], ["A", "wt-proj-a2", M("A2")], ["B", "wt-proj-b1", M("B1")], ["C", "wt-proj-c1", M("C1")]]) {
      if (id === "wt-proj-a1") { const noack = await api(tk[u], "POST", `/v1/projects/${id}/site/publish`, {}); ok(noack.s >= 400 && noack.j?.error?.code === "unsupported_elements", "نشر صفحة فيها عناصر متجر بلا إقرار ⇒ يُمنع ويُسمّي العناصر", noack.j?.error?.code); }
      const r = await api(tk[u], "POST", `/v1/projects/${id}/site/publish`, { acknowledgeDropped: true }); ok(r.s === 202 && r.j.job?.status === "succeeded", `${id}: نشر (${r.ms}ms)`, r.j?.error || r.s); if (!r.j?.job) throw new Error("publish failed " + id + " " + JSON.stringify(r.j).slice(0, 200)); pubs[id] = r.j;
      const j = await api(tk[u], "GET", `/v1/projects/${id}/jobs/${r.j.job.id}`); ok(j.s === 200 && /^https:\/\/wt-/.test(j.j.job.result.url || ""), `${id}: رابط الموقع الحي`, j.j);
    }
    const hosts = { "wt-proj-a1": ["wt-a1.sabyor.com", M("A1")], "wt-proj-a2": ["wt-a2.sabyor.com", M("A2")], "wt-proj-b1": ["wt-b1.sabyor.com", M("B1")], "wt-proj-c1": ["wt-c1.sabyor.com", M("C1")] };
    const seen = {};
    for (const [id, [h, mark]] of Object.entries(hosts)) { const r = await live(h, mark); ok(r.ok, `${h} يخدم محتواه (بعد ${r.ms ?? "؟"}ث)`); seen[h] = r.body || ""; }
    for (const [h, body] of Object.entries(seen)) for (const [h2, [, mark2]] of Object.entries(hosts).map(([, v]) => [v[0], v])) if (h !== h2) ok(!body.includes(mark2), `${h} لا يحوي محتوى ${h2}`);
    const dedupe = await api(tk.B, "POST", "/v1/projects/wt-proj-b1/site/publish", { acknowledgeDropped: true }); ok(dedupe.s === 202 && dedupe.j.version === pubs["wt-proj-b1"].version, "إعادة نشر بلا تغيير ⇒ نفس الإصدار (لا تضخّم تخزين)", { a: dedupe.j.version, b: pubs["wt-proj-b1"].version });
  }
  console.log("9) نسخ جديدة + تراجع"); {
    const cur = await api(tk.B, "GET", "/v1/projects/wt-proj-b1/site"); await api(tk.B, "PATCH", "/v1/projects/wt-proj-b1/site", { ops: [{ op: "replace_page", page: "index", with: withMarker(pageOf("memory-focus"), M("B2")) }], baseRev: cur.j.rev });
    const st = await api(tk.B, "GET", "/v1/projects/wt-proj-b1/site/status"); ok(st.j.dirty === true, "الحالة: تغييرات غير منشورة");
    const p2 = await api(tk.B, "POST", "/v1/projects/wt-proj-b1/site/publish", { acknowledgeDropped: true }); ok(p2.s === 202, "نشر النسخة الثانية");
    ok((await live("wt-b1.sabyor.com", M("B2"))).ok, "الموقع يعرض النسخة الجديدة");
    const vs = await api(tk.B, "GET", "/v1/projects/wt-proj-b1/versions"); ok(vs.j.versions.length >= 2 && vs.j.versions.filter((v) => v.live).length === 1, "الإصدارات: اثنان على الأقل وواحد حيّ", vs.j);
    const prev = vs.j.versions.find((v) => v.previous); const rb = await api(tk.B, "POST", "/v1/projects/wt-proj-b1/rollback", { version: prev?.version }); ok(rb.s === 200, "تراجع إلى الإصدار السابق", rb.j);
    ok((await live("wt-b1.sabyor.com", M("B1"))).ok, "الموقع عاد للنسخة الأولى بعد التراجع");
    ok(!(await (await fetch("https://wt-a1.sabyor.com/?cb=" + Date.now())).text()).includes(M("B2")), "نشر B لم يتسرّب إلى A");
  }
  console.log("10) نشر متوازٍ على المشروع نفسه"); {
    const rs = await Promise.all([1, 2, 3].map(() => api(tk.C, "POST", "/v1/projects/wt-proj-c1/site/publish", { acknowledgeDropped: true }))); ok(rs.every((r) => r.s === 202 || r.s === 409 || r.s === 429), "ثلاث نشرات متوازية لا تنتج 500", rs.map((r) => r.s));
    ok((await live("wt-c1.sabyor.com", M("C1"))).ok, "الموقع سليم ويخدم بعد النشر المتوازي");
  }
  console.log("11) النطاق والخيارات غير المدعومة تُرفض بصدق"); {
    ok((await api(tk.A, "POST", "/v1/projects/wt-proj-a1/domains", { host: "example.com" })).s === 501, "نطاق مخصص ⇒ 501 not_supported");
    ok((await api(tk.A, "GET", "/v1/projects/wt-proj-a1/domains")).j.domains[0].host === "wt-a1.sabyor.com", "قائمة النطاقات تعرض نطاق المنصة");
  }
  console.log("\nالنتيجة:", pass, "نجح /", fail, "فشل"); if (bad.length) console.log("الفاشل:", bad);
  const med = (a) => { a = a.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
  console.log("زمن الاستجابة (وسيط ms / عدد):", Object.entries(timing).map(([k, v]) => `${k}: ${med(v)}/${v.length}`).join(" | "));
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("CRASH", e); process.exit(2); });
