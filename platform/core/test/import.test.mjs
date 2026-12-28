import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { importProject } from "../src/importer.mjs";
import { readZip, safeEntryPath } from "../src/zip.mjs";
import { makeZip, zipOf } from "./helpers/zipbuilder.mjs";

const PKG_VITE_REACT = JSON.stringify({ name: "demo", scripts: { build: "vite build" }, dependencies: { react: "^18.0.0" }, devDependencies: { vite: "^5.0.0", "@vitejs/plugin-react": "^4.0.0" } });

test("1) ZIP ثابت (index.html فقط) ← static مدعوم", () => {
  const r = importProject(zipOf({ "index.html": "<h1>hi</h1>", "css/a.css": "a{}" }));
  assert.equal(r.ok, true); assert.equal(r.manifest.kind, "static"); assert.equal(r.manifest.framework, "static"); assert.equal(r.manifest.build.needed, false);
  assert.deepEqual(r.manifest.runtimeNeeds, ["static"]); assert.equal(r.files.size, 2);
});
test("2) مجلد غلاف وحيد داخل الأرشيف يُكتشف الجذر منه", () => {
  const r = importProject(zipOf({ "my-site/index.html": "x", "my-site/a.js": "1" }));
  assert.equal(r.ok, true); assert.equal(r.manifest.root, "my-site"); assert.ok(r.files.has("index.html"));
});
test("3) React/Vite: يُكتشف الإطار والبناء ومجلد المخرجات", () => {
  const r = importProject(zipOf({ "package.json": PKG_VITE_REACT, "package-lock.json": "{}", "index.html": "<div id=root></div>", "src/main.jsx": "console.log(import.meta.env.VITE_API_URL, import.meta.env.VITE_SUPABASE_URL)" , "vite.config.js": "export default { build: { outDir: 'out-x' } }" }));
  assert.equal(r.ok, true); const m = r.manifest;
  assert.equal(m.framework, "vite-react"); assert.equal(m.build.needed, true); assert.equal(m.build.outputDir, "out-x"); assert.equal(m.packageManager, "npm");
  assert.deepEqual(m.env.public, ["VITE_API_URL"]); assert.deepEqual(m.env.platform, ["VITE_SUPABASE_URL"]);
});
test("3b) Vite/Vue وNext static export مدعومان", () => {
  const vue = importProject(zipOf({ "package.json": JSON.stringify({ scripts: { build: "x" }, devDependencies: { vite: "5" }, dependencies: { vue: "3" } }), "index.html": "x" }));
  assert.equal(vue.manifest.framework, "vite-vue"); assert.equal(vue.ok, true);
  const nx = importProject(zipOf({ "package.json": JSON.stringify({ scripts: { build: "next build" }, dependencies: { next: "14" } }), "next.config.js": "module.exports={output:'export'}" }));
  assert.equal(nx.ok, true); assert.equal(nx.manifest.framework, "next-static"); assert.equal(nx.manifest.build.outputDir, "out");
});
test("4) مشروع غير مدعوم (Next بوضع الخادم / Express): رفض مع تفسير", () => {
  const nx = importProject(zipOf({ "package.json": JSON.stringify({ scripts: { build: "next build" }, dependencies: { next: "14" } }) }));
  assert.equal(nx.ok, false); assert.equal(nx.errors[0].code, "unsupported_project"); assert.equal(nx.errors[0].reason, "needs_container_runtime");
  const ex = importProject(zipOf({ "package.json": JSON.stringify({ scripts: { start: "node a.js" }, dependencies: { express: "4" } }), "a.js": "x" }));
  assert.equal(ex.ok, false); assert.match(ex.errors[0].message, /Node/); assert.equal(ex.manifest.kind, "unsupported");
  const empty = importProject(zipOf({ "README.txt": "x" }));
  assert.equal(empty.ok, false); assert.equal(empty.errors[0].code, "no_project");
});
test("5) أرشيف خبيث: تجاوز المسار، مسار مطلق، رابط رمزي، تكرار، تشفير", () => {
  for (const name of ["../evil.txt", "a/../../evil.txt", "/etc/passwd", "C:\\win\\x", "a\\..\\..\\b"]) {
    const r = importProject(makeZip([{ name: "index.html", data: "x" }, { name, data: "bad" }]));
    assert.equal(r.ok, false, name); assert.equal(r.errors[0].code, "zip_path_traversal", name);
  }
  assert.equal(importProject(makeZip([{ name: "index.html", data: "x" }, { name: "link", data: "/etc/passwd", mode: 0o120777 }])).errors[0].code, "zip_symlink");
  assert.equal(importProject(makeZip([{ name: "index.html", data: "x" }, { name: "INDEX.html", data: "y" }])).errors[0].code, "zip_duplicate");
  assert.equal(importProject(makeZip([{ name: "index.html", data: "x", flags: 1 }])).errors[0].code, "zip_encrypted");
  assert.equal(importProject(makeZip([{ name: "index.html", data: "x" }, { name: "n\0ul", data: "y" }])).errors[0].code, "zip_bad_path");
  assert.equal(importProject(makeZip([{ name: "dev", data: "", mode: 0o020666 }])).errors[0].code, "zip_special_file");
});
test("6) قنبلة ضغط: نسبة، حجم معلَن كاذب، مجموع", () => {
  const big = Buffer.alloc(40 * 1024 * 1024, 0);                                    // 40MB أصفار تُضغط لبضع KB
  const r = importProject(makeZip([{ name: "index.html", data: "x" }, { name: "zeros.bin", data: big }]));
  assert.equal(r.ok, false); assert.equal(r.errors[0].code, "zip_bomb");
  // حجم معلَن صغير لكن الفك يتجاوزه: لا يضخّم الذاكرة
  const lie = makeZip([{ name: "a.txt", data: Buffer.alloc(5_000_000, 65), usize: 10 }]);
  assert.throws(() => readZip(lie), (e) => ["zip_bomb", "zip_invalid"].includes(e.code));
  // مجموع كبير عبر ملفات متعدّدة مقبولة النسبة
  const noisy = Buffer.alloc(2_000_000); for (let i = 0; i < noisy.length; i++) noisy[i] = (i * 2654435761) >>> 24;
  const z = makeZip([...Array(4)].map((_, i) => ({ name: `f${i}.dat`, data: noisy })));
  assert.throws(() => readZip(z, { maxTotalBytes: 5_000_000 }), (e) => e.code === "zip_bomb");
  assert.throws(() => readZip(z, { maxEntries: 3 }), (e) => e.code === "zip_too_many_entries");
});
test("7) تلف: CRC خاطئ، ترويسة محلية تخالف الفهرس، ZIP مبتور، ليس ZIP", () => {
  assert.equal(importProject(makeZip([{ name: "index.html", data: "hello", crc: 123 }])).errors[0].code, "zip_crc");
  assert.equal(importProject(new Uint8Array(Buffer.from("not a zip at all, definitely not"))).errors[0].code, "zip_invalid");
  const z = zipOf({ "index.html": "hello" }); assert.equal(importProject(z.subarray(0, z.length - 10)).errors[0].code, "zip_invalid");
  assert.equal(importProject(new Uint8Array(0)).errors[0].code, "zip_invalid");
});
test("8) ملفات الأسرار تُسقط ولا تصل للملفات ولا للتقرير؛ الأمثلة تُقرأ أسماؤها فقط", () => {
  const r = importProject(zipOf({ "index.html": "x", ".env": "SECRET_TOKEN=supersecretvalue123", ".env.production": "A=1", ".env.example": "API_KEY=\nDB_URL=postgres://x\n# c\nexport TOKEN=abc", "keys/id_rsa": "x", "server.pem": "x", ".npmrc": "//registry:_authToken=zzz" }));
  assert.equal(r.ok, true);
  for (const k of [".env", ".env.production", "keys/id_rsa", "server.pem", ".npmrc"]) assert.equal(r.files.has(k), false, k);
  assert.ok(r.files.has(".env.example")); assert.deepEqual(r.manifest.env.required, ["API_KEY", "DB_URL", "TOKEN"]);
  const dump = JSON.stringify([r.manifest, r.report]); assert.ok(!dump.includes("supersecretvalue123") && !dump.includes("authToken=zzz"));
  assert.equal(r.report.excluded.secrets, 5);
});
test("9) سرّ داخل المصدر: يُستبعد الملف من النشر ولا تُكشف القيمة", () => {
  const key = "-----BEGIN RSA " + "PRIVATE KEY-----\nFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE\n-----END RSA " + "PRIVATE KEY-----";
  const aws = "const k = 'AKIAABCDEFGHIJKLMNOP';";
  const r = importProject(zipOf({ "index.html": "x", "src/a.js": aws, "src/b.js": key, "src/ok.js": "const x=1" }));
  assert.equal(r.ok, true); assert.deepEqual(r.manifest.publishExclude.sort(), ["src/a.js", "src/b.js"]);
  assert.ok(r.manifest.risks.some((x) => x.code === "secret_in_source" && x.level === "high"));
  assert.ok(!JSON.stringify([r.manifest, r.report]).includes("AKIAABCDEFGHIJKLMNOP"));
});
test("10) ملف تنفيذي ثنائي مرفوض ولو بامتداد مموَّه", () => {
  const elf = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(60)]);
  assert.equal(importProject(makeZip([{ name: "index.html", data: "x" }, { name: "logo.png", data: elf }])).errors[0].code, "executable_file");
  assert.equal(importProject(makeZip([{ name: "index.html", data: "x" }, { name: "tool.exe", data: "MZ text" }])).errors[0].code, "executable_file");
});
test("11) node_modules/.git/__MACOSX تُتجاهل بلا فكّ ولا عدّ ولا خطر", () => {
  const r = importProject(zipOf({ "index.html": "x", "node_modules/a/index.js": "x", ".git/config": "[core]", "__MACOSX/._index.html": "x", ".DS_Store": "x" }));
  assert.equal(r.ok, true); assert.equal(r.files.size, 1); assert.equal(r.report.excluded.ignored, 4);
});
test("12) Supabase: دوال وهجرات ← serverless/fullstack مع env", () => {
  const base = { "index.html": "x", "supabase/config.toml": "[x]", "supabase/functions/hello/index.ts": "Deno.serve(()=>new Response(Deno.env.get('STRIPE_KEY')))", "supabase/functions/_shared/c.ts": "x" };
  const s = importProject(zipOf(base)); assert.equal(s.manifest.kind, "serverless"); assert.deepEqual(s.manifest.supabase.functions, ["hello"]); assert.deepEqual(s.manifest.runtimeNeeds, ["static", "serverless"]); assert.deepEqual(s.manifest.env.required, ["STRIPE_KEY"]);
  const f = importProject(zipOf({ ...base, "supabase/migrations/20240101_a.sql": "create table t(id int);", "supabase/migrations/20240102_b.sql": "alter table t add c int;" }));
  assert.equal(f.manifest.kind, "fullstack"); assert.deepEqual(f.manifest.supabase.migrations, ["migrations/20240101_a.sql", "migrations/20240102_b.sql"]); assert.ok(f.manifest.runtimeNeeds.includes("database"));
});
test("13) مخاطر التبعيات: سكربتات دورة حياة، تبعية خارج السجل، بلا lockfile", () => {
  const r = importProject(zipOf({ "package.json": JSON.stringify({ scripts: { build: "vite build", postinstall: "node x.js" }, dependencies: { foo: "github:a/b", bar: "*" }, devDependencies: { vite: "5" } }), "index.html": "x" }));
  const codes = r.manifest.risks.map((x) => x.code);
  for (const c of ["lifecycle_script", "non_registry_dependency", "unpinned_dependency", "no_lockfile"]) assert.ok(codes.includes(c), c);
});
test("14) بيان قابل للتكرار: نفس المحتوى ← نفس البصمة، تغيّر ملف ← بصمة مختلفة", () => {
  const a = importProject(zipOf({ "index.html": "x", "a.js": "1" })), b = importProject(zipOf({ "a.js": "1", "index.html": "x" })), c = importProject(zipOf({ "index.html": "x", "a.js": "2" }));
  assert.equal(a.manifest.sha256, b.manifest.sha256); assert.notEqual(a.manifest.sha256, c.manifest.sha256);
});
test("15) safeEntryPath وحدات", () => {
  assert.equal(safeEntryPath("a//b/./c.txt").path, "a/b/c.txt"); assert.equal(safeEntryPath("dir/").isDir, true);
  assert.throws(() => safeEntryPath("x".repeat(300)), (e) => e.code === "zip_bad_path");
  assert.throws(() => safeEntryPath("a/" + "s".repeat(200)), (e) => e.code === "zip_bad_path");
});
