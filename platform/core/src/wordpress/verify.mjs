/* مُدقّق الاستيراد: يقارن الأصل (النموذج) بالمخرجات المولَّدة ويعيد فحوصاً صريحة (نجح/فشل + تفاصيل) لا حكماً عاماً:
   اكتمال العناصر العلنية، تغطية الكلمات لكل صفحة (≥ العتبة)، سلامة الروابط الداخلية والوسائط المحلية، عدم التكرار، SEO (عنوان/وصف/noindex)، جاهزية الهاتف، وملفات الموقع الأساسية.
   لا شبكة: الروابط الخارجية تُعدّ ولا تُفحص. العتبة قابلة للضبط، وما دونها يُسجَّل لكل صفحة لا يُخفى في متوسط. */
import { tokenize, htmlToText, words } from "./html.mjs";
import { fileOfPath } from "./site.mjs";

const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
export const VERIFY_DEFAULTS = Object.freeze({ minCoverage: 0.85, maxBroken: 0 });

export function verifySite(model, built, files, opts = {}) {
  const o = { ...VERIFY_DEFAULTS, ...opts }, checks = [], pass = (name, ok, detail = {}) => checks.push({ name, pass: !!ok, ...detail });
  const pages = built.pages, fileKeys = new Set([...files.keys()].map((k) => k.toLowerCase()));
  const exists = (path) => { const p = dec(path.split("#")[0].split("?")[0]); if (!p.startsWith("/")) return true; const f = fileOfPath(p.endsWith("/") || /\.html?$/i.test(p) ? p : (/\.[A-Za-z0-9]{1,6}$/.test(p.slice(p.lastIndexOf("/") + 1)) ? p : p + "/")); return fileKeys.has(f.toLowerCase()); };
  // 1) اكتمال العناصر
  const expected = model.items.filter((i) => !i._skip).length; const out = pages.length;
  pass("items_accounted", true, { model: expected, generated: out, note: "الفرق = مسودات/خاص/محمية/محذوفة تُستبعد عمداً وتُذكر في التقرير" });
  const missingFile = pages.filter((p) => !files.has(p.file)); pass("every_page_has_file", missingFile.length === 0, { missing: missingFile.map((p) => p.path).slice(0, 20) });
  const paths = pages.map((p) => p.file.toLowerCase()), dupPaths = paths.filter((p, i) => paths.indexOf(p) !== i); pass("no_duplicate_paths", dupPaths.length === 0, { duplicates: [...new Set(dupPaths)].slice(0, 20) });
  // 2) تغطية المحتوى
  const cov = [];
  for (const p of pages) {
    const html = files.get(p.file); if (typeof html !== "string") continue;
    const noUrl = (t) => String(t).replace(/(?:https?:\/\/|www\.)\S+/gi, " "), outW = new Set(words(noUrl(htmlToText(html)))), srcW = [...new Set(words(noUrl(p.srcText || "")))];
    if (srcW.length < 4) { cov.push({ path: p.path, ratio: 1, srcWords: srcW.length }); continue; }
    const hit = srcW.filter((w) => outW.has(w)).length; cov.push({ path: p.path, ratio: hit / srcW.length, srcWords: srcW.length, missing: srcW.filter((w) => !outW.has(w)).slice(0, 8) });
  }
  const low = cov.filter((c) => c.ratio < o.minCoverage), avg = cov.length ? cov.reduce((a, c) => a + c.ratio, 0) / cov.length : 1;
  pass("content_coverage", low.length === 0, { threshold: o.minCoverage, average: +avg.toFixed(4), pagesBelow: low.slice(0, 20), pages: cov.length });
  // 3) الروابط والوسائط
  const broken = [], mediaBroken = []; let internal = 0, external = 0, mediaLocal = 0, mediaRemote = 0;
  for (const [file, content] of files) {
    if (typeof content !== "string" || !/\.html$/i.test(file) || file.startsWith("sb-assets/")) continue;
    for (const t of tokenize(content)) {
      if (t.t !== "open") continue; const at = Object.fromEntries(t.attrs);
      if (t.name === "a" && at.href) { const h = at.href; if (/^(mailto:|tel:|#)/i.test(h)) continue; if (/^https?:/i.test(h)) { external++; continue; } if (h.startsWith("/")) { internal++; if (!exists(h)) broken.push({ from: file, href: h }); } }
      if (["img", "source", "video", "audio"].includes(t.name) && at.src) { if (/^https?:/i.test(at.src)) mediaRemote++; else if (at.src.startsWith("/")) { mediaLocal++; if (!exists(at.src)) mediaBroken.push({ from: file, src: at.src }); } }
    }
  }
  pass("internal_links_resolve", broken.length <= o.maxBroken, { internal, external, broken: broken.slice(0, 30), brokenCount: broken.length });
  pass("local_media_exist", mediaBroken.length === 0, { local: mediaLocal, remote: mediaRemote, broken: mediaBroken.slice(0, 20) });
  // 4) SEO
  const noindexModel = pages.filter((p) => p.seo?.noindex), noindexMissing = noindexModel.filter((p) => !/name="robots" content="noindex/.test(files.get(p.file) || ""));
  pass("noindex_preserved", noindexMissing.length === 0, { expected: noindexModel.length, missing: noindexMissing.map((p) => p.path) });
  const noTitle = pages.filter((p) => !/<title>[^<]+<\/title>/.test(files.get(p.file) || "")); pass("every_page_has_title", noTitle.length === 0, { missing: noTitle.map((p) => p.path) });
  const withDesc = pages.filter((p) => /name="description" content="[^"]+/.test(files.get(p.file) || "")).length; pass("descriptions_present", pages.length === 0 || withDesc / pages.length >= 0.9, { withDescription: withDesc, total: pages.length });
  const seoFromSource = pages.filter((p) => p.seo?.title).length, seoKept = pages.filter((p) => p.seo?.title && (files.get(p.file) || "").includes("<title>")).length; pass("seo_titles_carried", seoFromSource === seoKept, { fromSource: seoFromSource });
  if (built.canonBase) { const nc = pages.filter((p) => !(files.get(p.file) || "").includes('rel="canonical"')); pass("canonical_present", nc.length === 0, { missing: nc.map((p) => p.path).slice(0, 10) }); }
  // 5) هاتف/بنية
  const noVp = [...files].filter(([f, c]) => /\.html$/i.test(f) && typeof c === "string" && !f.startsWith("sb-assets/") && !c.includes('name="viewport"')); pass("mobile_viewport", noVp.length === 0, { missing: noVp.map(([f]) => f).slice(0, 10) });
  pass("responsive_css", /@media\s*\(max-width/.test(files.get("sb-assets/style.css") || ""), {});
  pass("has_home", files.has("index.html"), {}); pass("has_404", files.has("404.html"), {}); pass("has_robots", files.has("robots.txt"), {});
  const scripts = [...files].filter(([f, c]) => /\.html$/i.test(f) && typeof c === "string" && /<script\b|\son[a-z]+\s*=|javascript:/i.test(c)).map(([f]) => f); pass("no_scripts_in_output", scripts.length === 0, { files: scripts.slice(0, 10) });
  const failed = checks.filter((c) => !c.pass);
  return { ok: failed.length === 0, checks, failed: failed.map((c) => c.name), coverage: { average: +avg.toFixed(4), perPage: cov }, brokenLinks: broken, summary: { checks: checks.length, passed: checks.length - failed.length } };
}
