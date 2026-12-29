#!/usr/bin/env node
/* استعادة من نسخة احتياطية. dry-run افتراضياً (يعرض الخطة فقط). التطبيق: --apply --confirm=<ref المشروع>.
   النطاقات:  --site <site_id|sub>      موقع واحد (صف saas_sites + ربط الحافة + الإصدارات + الكائنات + المؤشر) عبر RPC الرسمية لا كتابة مباشرة
              --table <schema.table>     يُدرج الصفوف الناقصة فقط (ON CONFLICT DO NOTHING)؛ --overwrite يحدّث الصفوف الموجودة أيضاً
              --verify-only              يقرأ الأرشيف ويتحقق (sha256 وعدد الصفوف) بلا اتصال بالمشروع
   الاستعمال: node restore.mjs <backup.sbk[.enc]> [--site X | --table T | --verify-only] [--apply --confirm=REF]      البيئة: BACKUP_PASSPHRASE */
import { readFileSync } from "node:fs";
import { readArchive, unpack, restoreSite, planSiteRestore, insertSql } from "../../src/ops/backup.mjs";
import { liveBackend, REF, argv, opt, flag } from "./lib.mjs";
const file = argv.find((a) => !a.startsWith("--") && /\.sbk/.test(a)); if (!file) { console.error("مطلوب مسار ملف النسخة"); process.exit(2); }
let arch; try { arch = readArchive(unpack(new Uint8Array(readFileSync(file)), { passphrase: process.env.BACKUP_PASSPHRASE || "" })); } catch (e) { console.error("رفض:", e.message); process.exit(1); }
const m = arch.manifest; const info = { backupRef: m.ref, createdAt: m.createdAt, counts: m.counts };
if (flag("--verify-only")) { console.log(JSON.stringify({ ok: true, verified: "sha256 لكل الملفات وعدد الصفوف", ...info }, null, 1)); process.exit(0); }
const apply = flag("--apply"), confirm = opt("--confirm", "");
try {
  if (opt("--site")) { const be = apply ? await liveBackend() : null; const r = await restoreSite(arch, opt("--site"), be || { sql: async () => [], rpc: async () => ({}), storage: {} }, { apply, confirm, ref: REF }); console.log(JSON.stringify({ mode: apply ? "APPLY" : "DRY-RUN", ...info, ...r }, null, 1)); process.exit(r.verify && !r.verify.ok ? 1 : 0); }
  if (opt("--table")) {
    const t = opt("--table"), rows = arch.tables.get(t); if (!rows) throw new Error("الجدول غير موجود في النسخة"); const pk = (m.tables.find((x) => x.table === t) || {}).pk;
    if (!apply) { console.log(JSON.stringify({ mode: "DRY-RUN", table: t, rows: rows.length, pk, action: flag("--overwrite") ? "upsert" : "insert-missing" }, null, 1)); process.exit(0); }
    if (confirm !== REF) throw new Error("التطبيق يتطلب --confirm=<ref>"); if (!pk) throw new Error("جدول بلا مفتاح أساسي: غير مدعوم للاستعادة الآلية"); const be = await liveBackend(); let n = 0;
    for (let i = 0; i < rows.length; i += 100) { await be.sql(insertSql(t, rows.slice(i, i + 100), { pk, onConflict: flag("--overwrite") ? "update" : "nothing" })); n += Math.min(100, rows.length - i); }
    console.log(JSON.stringify({ mode: "APPLY", table: t, processed: n })); process.exit(0);
  }
  console.error("حدّد --site أو --table أو --verify-only"); process.exit(2);
} catch (e) { console.error("فشل:", e.message); process.exit(1); }
