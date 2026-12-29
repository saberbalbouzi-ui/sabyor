/* قارئ النسخة الاحتياطية: ZIP (ملفات + تفريغ MySQL) ← {wxr?, sql?, media: Map, plugins[], themes[], notes}. يقرأ عبر readZip الموجود (حدود/مسارات/ZIP-bomb/روابط رمزية).
   لا يقرأ ولا يعرض wp-config.php ولا .htaccess ولا أي ملف أسرار؛ يُسجَّل استبعادها فقط. يدعم ZIP متداخلاً مستوى واحد بأسماء UpdraftPlus (uploads/plugins/themes/db). */
import { readZip, ZIP_LIMITS } from "../zip.mjs";
import { CoreError } from "../errors.mjs";
import { isSecretFile } from "../policy.mjs";

const SKIP = /(^|\/)(wp-config(-sample)?\.php|\.htaccess|\.user\.ini|php\.ini|error_log|debug\.log|\.git(\/|$)|node_modules\/)/i;
export function analyzeBackup(bytes, opts = {}) {
  const limits = { ...ZIP_LIMITS, ...(opts.limits || {}) };
  const z = readZip(bytes, limits), notes = [], excluded = { secrets: 0, config: 0 };
  const all = new Map(z.files), nested = [];
  for (const [p, u8] of [...all]) if (/\.zip$/i.test(p) && /uploads|plugins|themes|others/i.test(p)) { try { const nz = readZip(u8, limits); const tag = /uploads/i.test(p) ? "wp-content/uploads/" : /plugins/i.test(p) ? "wp-content/plugins/" : /themes/i.test(p) ? "wp-content/themes/" : "wp-content/"; for (const [np, nu] of nz.files) all.set((np.startsWith("wp-content/") ? "" : tag) + np, nu); all.delete(p); nested.push(p); } catch (e) { notes.push({ code: "nested_zip_unreadable", path: p, reason: e.code || "error" }); } }
  let wxr = null, sql = null; const media = new Map(), plugins = new Set(), themes = new Set(); let wxrPath = "", sqlPath = "";
  const dbCandidates = [];
  for (const [p0, u8] of all) {
    const p = p0.replace(/^\.\//, "");
    if (SKIP.test(p)) { excluded.config++; continue; } if (isSecretFile(p)) { excluded.secrets++; continue; }
    const m = /(?:^|\/)wp-content\/uploads\/(.+)$/.exec(p); if (m && !m[1].endsWith("/")) { if (!/^(cache|wpforms|backup|updraft|ithemes-security|wc-logs|wpo|et-cache)\b/i.test(m[1])) media.set(m[1], u8); continue; }
    const pl = /(?:^|\/)wp-content\/plugins\/([^/]+)\//.exec(p); if (pl) { plugins.add(pl[1].toLowerCase()); continue; }
    const th = /(?:^|\/)wp-content\/themes\/([^/]+)\//.exec(p); if (th) { themes.add(th[1]); continue; }
    if (/\.(sql|sql\.gz)$/i.test(p) || /(^|\/)(db|database|backup)[\w.-]*\.gz$/i.test(p) || /backup_[\w-]*db[\w.-]*\.gz$/i.test(p)) { dbCandidates.push([p, u8]); continue; }
    if (/\.xml$/i.test(p) && u8.length > 200) { const head = Buffer.from(u8.subarray(0, 4096)).toString("utf8"); if (/<rss[\s>]/.test(head) && /wp:wxr_version|xmlns:wp=/.test(head) && (!wxr || u8.length > wxr.length)) { wxr = u8; wxrPath = p; } }
  }
  for (const [p, u8] of dbCandidates.sort((a, b) => b[1].length - a[1].length)) { sql = u8; sqlPath = p; break; }
  if (dbCandidates.length > 1) notes.push({ code: "multiple_db_files", used: sqlPath, others: dbCandidates.map(([p]) => p).filter((p) => p !== sqlPath) });
  if (!wxr && !sql) throw new CoreError("backup_no_content", "لم يُعثر في الأرشيف على تفريغ قاعدة بيانات (.sql/.sql.gz) ولا ملف تصدير WXR");
  if (excluded.config) notes.push({ code: "config_files_excluded", count: excluded.config, message: "wp-config.php و.htaccess وأمثالها لم تُقرأ ولم تُنقل" });
  if (excluded.secrets) notes.push({ code: "secret_files_excluded", count: excluded.secrets });
  return { wxr, wxrPath, sql, sqlPath, media, plugins: [...plugins].sort(), themes: [...themes].sort(), nested, notes, stats: { entries: z.entries, mediaFiles: media.size, bytes: z.totalBytes } };
}
