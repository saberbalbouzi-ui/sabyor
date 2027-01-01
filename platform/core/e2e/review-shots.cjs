/* فحص متصفح لحزمة المراجعة: كل صفحة من كل عيّنة على الهاتف والحاسوب: تجاوز أفقي، صور مكسورة، عدد h1، أخطاء صفحة/طلب، مع لقطات الرئيسية. الاستعمال: node review-shots.cjs <packDir> <outDir> */
const { chromium } = require("playwright"); const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.argv[2], OUT = process.argv[3], DIRS = fs.readdirSync(ROOT).filter((d) => fs.statSync(path.join(ROOT, d)).isDirectory()).sort();
const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".png": "image/png", ".txt": "text/plain", ".xml": "application/xml" };
const mk = (root) => http.createServer((q, r) => { let p = decodeURIComponent(q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; const f = path.join(root, p); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end("nf"); } r.setHeader("content-type", MIME[path.extname(f)] || "application/octet-stream"); r.end(fs.readFileSync(f)); });
const pagesOf = (d) => { const out = ["index.html"]; for (const e of fs.readdirSync(path.join(ROOT, d))) if (fs.existsSync(path.join(ROOT, d, e, "index.html")) && e !== "assets") out.push(e + "/index.html"); return out; };
const VP = [["phone", 390, 844], ["desktop", 1280, 900]];
(async () => {
  const b = await chromium.launch(), res = []; fs.mkdirSync(OUT, { recursive: true });
  for (const d of DIRS) {
    const srv = mk(path.join(ROOT, d)); await new Promise((ok) => srv.listen(0, ok)); const port = srv.address().port;
    for (const pg of pagesOf(d)) for (const [n, w, h] of VP) {
      const c = await b.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce" }), p = await c.newPage(), errs = [], bad = [];
      p.on("pageerror", (e) => errs.push(String(e))); p.on("response", (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) bad.push(r.status() + " " + r.url().replace(/^https?:\/\/[^/]+/, "")); });
      await p.goto(`http://127.0.0.1:${port}/${pg}`); await p.waitForTimeout(100);
      const m = await p.evaluate(() => ({ overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, h1: document.querySelectorAll("h1").length, broken: [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).length, imgs: document.images.length, lang: document.documentElement.lang, dir: document.documentElement.dir }));
      if (pg === "index.html") await p.screenshot({ path: path.join(OUT, `${d}-${n}.png`), fullPage: true });
      res.push({ d, pg, n, ...m, errs: errs.length, bad404: bad.length, bad: bad.slice(0, 2) }); await c.close();
    }
    srv.close();
  }
  await b.close();
  const fails = res.filter((r) => r.overflow || r.h1 !== 1 || r.broken || r.errs || r.bad404);
  fs.writeFileSync(path.join(OUT, "_browser-check.json"), JSON.stringify({ runs: res.length, combos: DIRS.length, failures: fails, total: res }, null, 1));
  console.log(JSON.stringify({ runs: res.length, combos: DIRS.length, failCount: fails.length, withImages: res.filter((r) => r.imgs).length, fails: fails.slice(0, 8) }));
})();
