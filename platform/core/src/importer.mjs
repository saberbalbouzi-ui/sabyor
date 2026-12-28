/* محرّك الاستيراد: ZIP ← فحص سلامة ← اكتشاف الجذر والنوع ← عزل الأسرار ← بيان المشروع + تقرير توافق/مخاطر.
   لا ينفّذ أي شيء من المشروع ولا يكتب على القرص. */
import { readZip } from "./zip.mjs";
import { CoreError } from "./errors.mjs";
import { findRoot, detectProject } from "./detect.mjs";
import { isSecretFile, isEnvExample, execMagic, isExecutableExt, scanSecrets, isProbablyText } from "./policy.mjs";
import { createHash } from "node:crypto";

export const sha256Hex = (u8) => createHash("sha256").update(u8).digest("hex");

/** @returns {{ok:boolean, errors:Array, manifest?:object, files?:Map, report:object}} — الأخطاء الحاجبة لا ترمي: تُعاد منظَّمة. */
export function importProject(zipBytes, opts = {}) {
  const report = { warnings: [], quarantined: [], excluded: { secrets: 0, ignored: 0 }, stats: {} };
  const errors = [];
  let z;
  try { z = readZip(zipBytes, opts.limits); }
  catch (e) { if (e instanceof CoreError) return { ok: false, errors: [{ code: e.code, message: e.message, path: e.path }], report }; throw e; }
  report.excluded.ignored = z.skipped.ignored;
  const { root, candidates } = findRoot(z.files);
  if (root == null) {
    const code = candidates.length > 1 ? "multiple_projects" : "no_project";
    return { ok: false, errors: [{ code, message: candidates.length > 1 ? "عدّة مشاريع في الأرشيف؛ ارفع مشروعاً واحداً" : "لم يُعثر على مشروع (لا package.json ولا index.html ولا supabase)" }], report };
  }
  // ترشيح الملفات: اقتطاع الجذر، عزل الأسرار، رفض التنفيذيات
  const files = new Map(); const secretNames = [];
  for (const [p, u8] of z.files) {
    if (!p.startsWith(root)) continue;
    const rel = p.slice(root.length);
    if (isSecretFile(rel)) { report.excluded.secrets++; report.quarantined.push({ path: rel, reason: "secret_file" }); secretNames.push(rel); continue; }
    const magic = execMagic(u8);
    if (magic || isExecutableExt(rel)) { errors.push({ code: "executable_file", message: `ملف تنفيذي ثنائي مرفوض (${magic || "ext"})`, path: rel }); continue; }
    files.set(rel, u8);
  }
  if (errors.length) return { ok: false, errors, report };
  // مسح الأسرار داخل المصدر (لا قيم في التقرير)
  for (const [rel, u8] of files) {
    if (u8.length > 1_500_000 || !isProbablyText(u8) || isEnvExample(rel)) continue;
    if (!/\.(m?[jt]sx?|json|ya?ml|toml|html?|css|vue|svelte|md|txt|sql|ini|cfg|conf|env)$/i.test(rel) && rel.includes(".")) continue;
    const hits = scanSecrets(new TextDecoder().decode(u8));
    if (hits.length) { report.quarantined.push({ path: rel, reason: "secret_in_source", patterns: [...new Set(hits.map((h) => h.pattern))], lines: hits.slice(0, 5).map((h) => h.line) }); }
  }
  const manifest = detectProject(files, "");
  manifest.root = root.replace(/\/$/, "") || ".";
  manifest.publishExclude = report.quarantined.filter((q) => q.reason === "secret_in_source").map((q) => q.path);
  manifest.files = { count: files.size, bytes: [...files.values()].reduce((a, b) => a + b.length, 0) };
  manifest.sha256 = sha256Hex(new Uint8Array(Buffer.concat([...[...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, u]) => Buffer.concat([Buffer.from(p + "\0"), Buffer.from(sha256Hex(u) + "\n")]))])));
  if (secretNames.length) manifest.risks.push({ level: "info", code: "secret_files_dropped", message: `أُسقط ${secretNames.length} ملف أسرار (مثل .env) ولم يُستورد؛ أدخل قيمها عبر خزنة الأسرار` });
  for (const q of report.quarantined.filter((x) => x.reason === "secret_in_source")) manifest.risks.push({ level: "high", code: "secret_in_source", message: `نمط سرّ داخل ${q.path} (${q.patterns.join(", ")}) — استُبعد الملف من النشر؛ غيّر المفتاح وانقله إلى الخزنة`, path: q.path });
  report.stats = { zipEntries: z.entries, extractedBytes: z.totalBytes, files: files.size };
  report.compatibility = { supported: manifest.supported, kind: manifest.kind, framework: manifest.framework, reasons: manifest.reasons, runtimeNeeds: manifest.runtimeNeeds, risks: manifest.risks.map((r) => ({ level: r.level, code: r.code })) };
  if (!manifest.supported) errors.push(...manifest.reasons.map((r) => ({ code: "unsupported_project", reason: r.code, message: r.message })));
  return { ok: manifest.supported, errors, manifest, files, report };
}
