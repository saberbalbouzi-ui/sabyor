const { chromium } = require("playwright"); const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.argv[2], OUT = process.argv[3], DIRS = fs.readdirSync(ROOT).filter((d) => fs.statSync(path.join(ROOT, d)).isDirectory());
const MIME = { ".html": "text/html", ".css": "text/css", ".png": "image/png", ".txt": "text/plain", ".xml": "application/xml" };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; let f = path.join(ROOT, p); const ref = /\/(\w+)\/index\.html/.exec(String(q.headers.referer || "")); if (!fs.existsSync(f) && ref) f = path.join(ROOT, ref[1], p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream" }); r.end(fs.readFileSync(f)); });
const VP = [["phone", 390, 844], ["tablet", 768, 1024], ["desktop", 1280, 900], ["xl", 1920, 1080]];
srv.listen(0, async () => {
  const port = srv.address().port, b = await chromium.launch(), res = [];
  fs.mkdirSync(OUT, { recursive: true });
  for (const d of DIRS) for (const [n, w, h] of VP) {
    const c = await b.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce" }), p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e))); p.on("requestfailed", (r) => errs.push("req " + r.url()));
    await p.goto(`http://127.0.0.1:${port}/${d}/index.html`); await p.waitForTimeout(250);
    const m = await p.evaluate(() => ({ overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, h1: document.querySelectorAll("h1").length, imgs: [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).length, trans: getComputedStyle(document.querySelector(".btnrow a")).transitionDuration }));
    await p.screenshot({ path: path.join(OUT, `${d}-${n}.png`), fullPage: true }); res.push({ d, n, ...m, errs: errs.length }); await c.close();
  }
  await b.close(); srv.close(); console.log(JSON.stringify(res));
});
