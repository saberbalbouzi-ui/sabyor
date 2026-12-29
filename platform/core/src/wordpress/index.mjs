/* واجهة الاستيراد الموحّدة: analyzeWordPress({kind, bytes|url, options, fetcher}) ← {ok, files(Map), report, summary} بلا أي كتابة على القرص أو الشبكة (ما عدا الجالب المُحقَن لنوع url).
   الأنواع: wxr (ملف تصدير)، sql (تفريغ MySQL/‏.gz)، backup (ZIP بملفات + تفريغ، يشمل uploads)، url (موقع منشور). الناتج مشروع ثابت جاهز ليُحزَم ZIP ويمرّ في خط الأنابيب نفسه. */
import { CoreError } from "../errors.mjs";
import { readZip } from "../zip.mjs";
import { modelFromWxr, modelFromDb } from "./model.mjs";
import { decodeDump, parseDump } from "./sqldump.mjs";
import { buildSite } from "./site.mjs";
import { verifySite } from "./verify.mjs";
import { analyzeBackup } from "./backup.mjs";
import { importFromUrl } from "./url.mjs";
export { toZip } from "./zipwrite.mjs";
export { createSafeFetcher } from "./url.mjs";

export const KINDS = Object.freeze(["wxr", "sql", "backup", "url"]);
export const LIMITATIONS = Object.freeze([
  "لا تطابق بصري 100%: المحتوى (نصوص، صور، روابط، SEO) هو المسار الموثوق؛ التصميم يُقرَّب بقالب SABYOR المتجاوب، وعناصر Elementor المدعومة فقط تُحوَّل (وغير المدعوم يُسجَّل بنوعه وعدده).",
  "الإضافات الديناميكية (نماذج، متاجر WooCommerce، حجوزات، سلايدرات، عضويات، تعدد لغات) لا تُحوَّل آلياً؛ يُذكر بديلها داخل SABYOR أو الحاجة لإعادة بنائها.",
  "الاستضافة الثابتة لا تدعم 301: تُنشأ صفحات تحويل meta-refresh مع canonical للمسارات التي تغيّرت، وروابط ?p=ID لا يمكن خدمتها.",
  "استيراد الرابط يقرأ المحتوى العلني فقط (REST العام أو خريطة الموقع أو الروابط): لا مسودات ولا قوائم محمية ولا مستخدمين ولا تعليقات.",
  "التعليقات والمستخدمون وكلمات المرور لا تُنقل أبداً؛ تُعدّ التعليقات فقط.",
  "كل سكربت JavaScript ونموذج وiframe غير موثوق في المحتوى المستورد يُحذف (موقع ثابت آمن)؛ المحذوف يُحصى في التقرير.",
  "الصور غير الموجودة في الحزمة تبقى روابط مباشرة إلى الموقع الأصلي وتتعطل حين يُوقَف؛ ارفع نسخة احتياطية تشمل wp-content/uploads لنقلها فعلياً.",
  "لا بحث داخل الموقع ولا RSS ولا تعليقات في الموقع الناتج.",
]);
const text = (u8) => { const t = Buffer.from(u8).toString("utf8"); return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t; };
function dbModel(bytes, dump, notes) { const parsed = parseDump(decodeDump(bytes, dump), dump); if (!parsed.prefix) throw new CoreError("dump_no_wordpress", "التفريغ لا يحوي جداول WordPress (…_posts)"); if (parsed.multisite) notes.push({ code: "multisite_detected", message: "شبكة مواقع متعددة: يُستورد الموقع الرئيسي فقط؛ صدّر كل موقع فرعي على حدة." }); if (parsed.stats.errors) notes.push({ code: "dump_rows_skipped", errors: parsed.stats.errors, samples: parsed.stats.errorSamples }); return modelFromDb(parsed); }
const fromZipMedia = (bytes, limits) => { const z = readZip(bytes, limits), m = new Map(); for (const [p, u] of z.files) { const r = /(?:^|\/)wp-content\/uploads\/(.+)$/.exec(p); if (r) m.set(r[1], u); else if (!/(^|\/)wp-content\//.test(p)) m.set(p, u); } return m; };

export async function analyzeWordPress({ kind, bytes, url, options = {}, fetcher } = {}) {
  if (!KINDS.includes(kind)) throw new CoreError("bad_request", "نوع استيراد غير معروف (wxr|sql|backup|url)");
  const t0 = Date.now(); let model, media = new Map(), crawl = null, extraNotes = [], backup = null;
  try {
    if (kind === "wxr") { need(bytes?.length, "لا ملف"); model = modelFromWxr(text(bytes), { xml: options.xml }); if (options.mediaZip) media = fromZipMedia(options.mediaZip, options.zipLimits); }
    else if (kind === "sql") { need(bytes?.length, "لا ملف"); model = dbModel(bytes, options.dump, extraNotes); }
    else if (kind === "backup") {
      need(bytes?.length, "لا ملف"); backup = analyzeBackup(bytes, { limits: options.zipLimits });
      extraNotes = [...backup.notes]; model = backup.wxr ? modelFromWxr(text(backup.wxr), { xml: options.xml }) : dbModel(backup.sql, options.dump, extraNotes);
      media = backup.media;
      if (!model.plugins.length && backup.plugins.length) model.plugins = backup.plugins.map((slug) => ({ slug, file: slug, active: null }));
      if (backup.themes.length && !model.theme.stylesheet) model.theme = { ...model.theme, stylesheet: backup.themes[0], installed: backup.themes };
    } else { need(url, "لا رابط"); const r = await importFromUrl(url, { fetcher, limits: options.urlLimits, maxPages: options.maxPages, fetchMedia: options.fetchMedia !== false }); model = r.model; media = r.media; crawl = r.crawl; }
  } catch (e) {
    if (e instanceof CoreError) throw e;
    if (e?.code === "not_wxr") throw new CoreError("not_wxr", "الملف ليس تصدير WordPress (WXR) صالحاً");
    if (typeof e?.code === "string" && /^(xml_|dump_|sql_)/.test(e.code)) throw new CoreError(e.code, String(e.message || e.code).slice(0, 200));
    throw new CoreError("import_failed", "تعذّرت قراءة المصدر: " + String(e?.message || e).slice(0, 160));
  }
  const built = buildSite(model, { media, canonicalBase: options.canonicalBase || "", includeDrafts: !!options.includeDrafts, extraHosts: options.extraHosts || [], lang: options.lang || "", now: options.now ?? Date.now() });
  const verify = verifySite(model, built.built, built.files, options.verify);
  const report = { ...built.report, verify: { ok: verify.ok, failed: verify.failed, checks: verify.checks, coverage: { average: verify.coverage.average, lowPages: verify.coverage.perPage.filter((c) => c.ratio < (options.verify?.minCoverage ?? 0.85)).slice(0, 50) }, brokenLinks: verify.brokenLinks.slice(0, 100) }, source: { kind, siteUrl: model.source.siteUrl, name: model.source.name, language: model.source.language, generator: model.source.generator, theme: model.theme?.stylesheet || model.theme?.template || "" }, crawl, backup: backup ? { entries: backup.stats.entries, mediaFiles: backup.stats.mediaFiles, plugins: backup.plugins.length, themes: backup.themes } : null, limitations: LIMITATIONS, durationMs: Date.now() - t0 };
  report.notes = [...report.notes, ...extraNotes, ...(model.notes || [])];
  if (!verify.ok && report.summary.status === "success") report.summary.status = "partial";
  const summary = { status: report.summary.status, kind, items: report.summary.items, pages: report.summary.pages, imported: report.items.imported.length, partial: report.items.partial.length, skipped: report.items.skipped.length, failed: report.items.failed.length, media: { copied: report.media.copied, hotlinked: report.media.hotlinked.length, rejected: report.media.rejected.length }, redirects: report.redirects.length, plugins: report.plugins.length, verifyOk: verify.ok, files: built.files.size };
  return { ok: report.summary.status !== "failed", files: built.files, report, summary, model: { items: model.items.length, attachments: model.attachments.length, terms: model.terms.length, menus: model.menus.length } };
}
function need(c, m) { if (!c) throw new CoreError("bad_request", m); }
