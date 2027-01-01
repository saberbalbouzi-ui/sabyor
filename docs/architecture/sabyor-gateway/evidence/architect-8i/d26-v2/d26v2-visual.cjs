#!/usr/bin/env node
/* [D26-V2] تحقق بصري تكميلي لـMC-5 (fit + mh): المسارين (Builder بـpb:true و المُصرِّف الخفيف) لنفس المستند، بأبعاد صور مختلفة.
   لا يعدّل أي كود منتج. التشغيل: NODE_PATH=/opt/node-tools/node_modules node d26v2-visual.cjs <out_dir> */
"use strict";
const { chromium } = require("playwright"); const fs = require("fs"), path = require("path");
const ROOT = "/tmp/claude-0/s/432743840413/scratchpad/imp/work/platform/core/src/siteengine/", IMGS = "/tmp/claude-0/s/432743840413/scratchpad/v2/img";
const OUT = path.resolve(process.argv[2] || "out"); fs.mkdirSync(OUT, { recursive: true });
const IMG = { land: ["m0000000000000001.png", 800, 400], port: ["m0000000000000002.png", 400, 800], sq: ["m0000000000000003.png", 500, 500], wide: ["m0000000000000004.png", 1200, 300] };
const FITS = [undefined, "cover", "contain", "fill"], MHS = [undefined, 300, 700];
(async () => {
  const A = await import(ROOT + "architect/index.mjs"), { blueprintToDocument } = await import(ROOT + "blueprint.mjs"), { compileSite } = await import(ROOT + "compile.mjs");
  const BP = { site: { name: "N", tagline: "", lang: "en", contact: {} }, theme: { primary: "#157a55", accent: "#c8963e", dark: "#173f35" }, pages: [{ title: "P", slug: "index", desc: "d", sections: [{ kind: "hero", heading: "H", text: "T", items: [], cta: null, image: null }] }] };
  const DES = A.resolveDesign({ direction: "modern" });
  const mk = (img, fit, mh, pb) => {
    const doc = blueprintToDocument(A.composeBlueprintV3(structuredClone(BP), { design: DES }), { rng: () => 0.5, design: DES });
    const sc = doc.pages[0].sections[0]; sc.set = { layout: "boxed", cw: { d: 800 }, pad: { d: [0, 0, 0, 0] } };
    const set = { src: "assets/img/pages/" + IMG[img][0], alt: "t" }; if (fit) set.fit = fit; if (mh) set.mh = { d: mh };
    sc.cols = [{ id: "c1", set: {}, widgets: [{ id: "w0000001", type: "image", set }] }]; doc.pages[0].sections = [sc]; if (pb) doc.pages[0].pb = true; return doc;
  };
  const cases = []; for (const img of Object.keys(IMG)) for (const fit of FITS) for (const mh of MHS) cases.push({ img, fit, mh });
  const files = {};   // مسار افتراضي → Buffer، لكل (حالة، مسار)
  for (const [i, c] of cases.entries()) for (const v of ["light", "builder"]) {
    const r = compileSite(mk(c.img, c.fit, c.mh, v === "builder")); const m = new Map([...r.files].map(([f, b]) => ["/" + f, Buffer.from(b)]));
    for (const k of Object.keys(IMG)) m.set("/assets/img/pages/" + IMG[k][0], fs.readFileSync(path.join(IMGS, IMG[k][0])));
    files[i + ":" + v] = { m, drops: r.report.dropped.map((d) => d.type), unsupported: r.report.unsupported };
  }
  const br = await chromium.launch({ args: ["--no-sandbox"] }), res = [];
  for (const [i, c] of cases.entries()) {
    const row = { i, ...c, fit: c.fit || "(لا شيء)", mh: c.mh || 0, natural: IMG[c.img].slice(1) };
    for (const v of ["light", "builder"]) {
      const ctx = await br.newContext({ viewport: { width: +(process.env.VW || 1000), height: 1100 }, deviceScaleFactor: 1 }), p = await ctx.newPage(), F = files[i + ":" + v];
      await p.route("http://d26.test/**", (rt) => { const u = new URL(rt.request().url()); let pth = u.pathname; if (pth === "/") pth = "/index.html"; const b = F.m.get(pth); if (!b) return rt.fulfill({ status: 404, body: "" }); const ext = pth.split(".").pop(); rt.fulfill({ status: 200, contentType: { html: "text/html", css: "text/css", png: "image/png", woff2: "font/woff2" }[ext] || "application/octet-stream", body: b }); });
      await p.goto("http://d26.test/", { waitUntil: "load" }); await p.waitForTimeout(250);
      const m = await p.evaluate(() => { const im = document.querySelector("img.pb-im") || document.querySelector("section img"); if (!im) return null; const r = im.getBoundingClientRect(), cs = getComputedStyle(im), par = im.parentElement, pr = par.getBoundingClientRect(); return { boxW: +r.width.toFixed(1), boxH: +r.height.toFixed(1), x: Math.round(r.x), y: Math.round(r.y + scrollY), objectFit: cs.objectFit, heightCss: cs.height, wrapClass: par.className.slice(0, 30), wrapW: +pr.width.toFixed(1), wrapH: +pr.height.toFixed(1), wrapMinH: getComputedStyle(par).minHeight, loaded: im.complete && im.naturalWidth > 0 }; });
      row[v] = m; if (m) { const f = path.join(OUT, `c${String(i).padStart(2, "0")}-${v}.png`); await p.screenshot({ path: f, fullPage: true, clip: { x: m.x, y: m.y, width: Math.max(1, Math.min(+(process.env.VW || 1000), Math.round(m.boxW))), height: Math.max(1, Math.round(m.boxH)) } }); row[v].shot = path.basename(f); }
      row[v + "_drops"] = F.drops; await ctx.close();
    }
    res.push(row);
  }
  await br.close(); fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(res, null, 1)); console.log("cases", res.length);
})().catch((e) => { console.error(e); process.exit(1); });
