/* منشئ الصفحات (المحرّر) داخل Core: سلامة النسخة الحرفية، تصريف كل الأنواع بشيفرة المحرّر نفسها، تنقية الكود النشِط، دمجه في المُصرِّف والنشر. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { pbRuntime, renderPbPage, serverClean, stripActive, sanitizePbPage } from "../src/siteengine/pb.mjs";
import { compileSite, PB_STORE_ONLY } from "../src/siteengine/compile.mjs";
import { newDocument, validateDocument } from "../src/siteengine/schema.mjs";
import { applyOps } from "../src/siteengine/ops.mjs";
import { importProject } from "../src/importer.mjs";
import { buildZip } from "../src/siteengine/zipwrite.mjs";

const VENDOR = join(dirname(fileURLToPath(import.meta.url)), "../vendor/pb"), dec = new TextDecoder();
const widgetPage = (types, extra = {}) => ({ v: 1, title: "T", slug: "index", desc: "", bg: "#ffffff", ff: "", header: true, footer: true, css: "", sections: types.map((t, i) => ({ id: "s" + i, set: { layout: "boxed" }, cols: [{ id: "c" + i, set: {}, widgets: [{ id: "w" + i, type: t, set: JSON.parse(JSON.stringify(pbRuntime().WIDGETS[t].def || {})) }] }] })), ...extra });

test("PB1) النسخة الحرفية: كل ملف يطابق بصمة السجل، والترتيب كاملاً (23 ملفاً)", () => {
  const m = JSON.parse(readFileSync(join(VENDOR, "MANIFEST.json"), "utf8")); assert.equal(m.files.length, 23); assert.deepEqual(m.order.map((n) => n + ".js"), m.files.map((f) => f.file)); assert.match(m.source_commit, /^[0-9a-f]{40}$/);
  for (const f of m.files) { const b = readFileSync(join(VENDOR, f.file)); assert.equal(createHash("sha256").update(b).digest("hex"), f.sha256, f.file + " تغيّر عن النسخة المسجّلة"); assert.equal(b.length, f.bytes); }
});
test("PB2) كل أنواع المحرّر (43) تُصرَّف بشيفرة المحرّر نفسها دون خطأ", () => {
  const PB = pbRuntime(), types = PB.ORDER; assert.equal(types.length, 43);
  for (const t of types) { const html = renderPbPage(widgetPage([t]), { base: "/", site: { name: "م" } }); assert.match(html, /^<!DOCTYPE html>/); assert.ok(html.includes("pb-page"), t); assert.ok(/<\/html>\s*$/.test(html), t + " مبتور"); }
  const all = renderPbPage(widgetPage(types), { base: "/" }); assert.ok(all.length > 50000);
});
test("PB3) منقّي الخادم يطابق سلوك المحرّر على حالات هجومية ويترك المحتوى السليم", () => {
  const bad = ['<p onclick="x()">a<script>alert(1)</script></p>', '<a href="javascript:alert(1)">x</a>', '<a href=" JaVa\tScript:alert(1)">x</a>', "<img src=x onerror=alert(1)>", "<style>*{}</style><b>b</b>", "<svg><script>1</script></svg>", "<form><input></form>t", '<iframe src="//e"></iframe>'];
  for (const h of bad) assert.ok(!/<script|<iframe|<form|<style|\son\w+=|javascript:/i.test(serverClean(h)), h);
  assert.equal(serverClean("<p>مرحباً <b>بك</b></p>"), "<p>مرحباً <b>بك</b></p>"); assert.equal(serverClean("<div>سطر</div>"), "<p>سطر</p>"); assert.equal(serverClean("<p>a</p><p></p><p><br></p>"), "<p>a</p>");
});
test("PB4) الكود النشِط يُحذف من أي نص (html مخصص/CSS) ويُعدّ، ولا يمسّ الروابط السليمة", () => {
  const t = { n: 0 }; assert.equal(stripActive('<b onclick="x()">a</b><script>evil()</script><a href="javascript:z()">l</a>', t), '<b>a</b><a href="blocked:z()">l</a>'); assert.ok(t.n >= 3);
  const safe = '<a href="https://x.com/?online=1&one=2">ok</a>'; assert.equal(stripActive(safe), safe);
  const pg = widgetPage(["html"]); pg.sections[0].cols[0].widgets[0].set.code = '<div onmouseover="steal()">x</div><script>fetch("//evil")</script><img src=x onerror=alert(1)>'; pg.css = "</style><script>alert(1)</script>";
  const r = sanitizePbPage(pg); assert.ok(r.removed >= 4); const out = renderPbPage(pg, { base: "/" }); assert.ok(!/fetch\("\/\/evil"\)|steal\(\)|onerror=alert|<script>alert\(1\)/.test(out), "بقي كود نشِط في المخرج");
});
test("PB5) المُصرِّف: صفحة المحرّر تُنشَر بلا سكربتات المتجر ومع الخط، وتعبر فحص الاستيراد، وعناصر المتجر تُسجَّل ولا تُخفى", () => {
  const types = ["heading", "text", "image", "button", "counter", "accordion", "pprice", "orderorig"], pg = widgetPage(types), doc = validateDocument({ ...newDocument({ name: "موقع" }), pages: [{ ...pg, pb: true }] }), c = compileSite(doc, { baseUrl: "https://t.sabyor.com" });
  const html = dec.decode(c.files.get("index.html")); assert.ok(html.includes("pb-page") && html.includes("pb-hdr")); assert.ok(!/assets\/js\/(site-i18n|anti-copy|lp-pixels|data|config|chrome|modern-icons|social-icons|float-icons)\.js/.test(html), "بقي سكربت متجر"); assert.ok(!html.includes("FloatIcons"));
  assert.ok(c.files.has("assets/fonts/cairo-arabic.woff2")); assert.equal(c.report.pbPages, 1); assert.ok(c.report.unsupported["store:pprice"] && c.report.unsupported["store:orderorig"]); assert.ok(c.report.unsupportedTotal >= 2);
  for (const t of PB_STORE_ONLY) assert.ok(pbRuntime().ORDER.includes(t), t + " ليس من أنواع المحرّر"); const imp = importProject(buildZip(c.files)); assert.equal(imp.ok, true, JSON.stringify(imp.errors));
});
test("PB6) replace_page: الصفحة تُستبدل وتُوسَم pb والرابط من العملية، ويبقى باقي المستند، والأخطاء مرفوضة", () => {
  let doc = applyOps(newDocument({ name: "م" }), [{ op: "add_page", slug: "about", title: "عنّا" }]); const body = widgetPage(["heading", "text"], { slug: "evil-slug", title: "جديد" });
  doc = applyOps(doc, [{ op: "replace_page", page: "about", with: body }]); const p = doc.pages.find((x) => x.slug === "about"); assert.equal(p.pb, true); assert.equal(p.title, "جديد"); assert.equal(doc.pages.length, 2); assert.ok(!doc.pages.some((x) => x.slug === "evil-slug"));
  assert.throws(() => applyOps(doc, [{ op: "replace_page", page: "nope", with: body }]), /غير موجودة/); assert.throws(() => applyOps(doc, [{ op: "replace_page", page: "about", with: null }]), /مطلوب/);
  const nav = dec.decode(compileSite(doc).files.get("about/index.html")); assert.ok(nav.includes('class="pb-nav"'), "قائمة التنقل بين الصفحات لم تُحقن");
});
test("PB7) ff وcss تبقيان بعد تنقية، وما يخرج من وسم style أو @import يُحذف", () => {
  const pg = { ...widgetPage(["heading"]), ff: "Cairo, 'Tajawal'", css: ".x{color:red}@import url(//e/x.css);</style><script>1</script>" }, d = validateDocument({ ...newDocument({ name: "م" }), pages: [pg] }); assert.equal(d.pages[0].ff, "Cairo, 'Tajawal'"); assert.ok(d.pages[0].css.includes(".x{color:red}")); assert.ok(!/@import|<\/?style|<script/i.test(d.pages[0].css));
  assert.equal(validateDocument({ ...newDocument({ name: "م" }), pages: [{ ...pg, ff: "a;b{c}" }] }).pages[0].ff, "");
});
