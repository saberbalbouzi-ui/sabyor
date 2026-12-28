// يبني موقعاً حقيقياً عبر Platform Core (API العميل) ويصدّر ملفات الإصدار الحيّ إلى tenants/<uuid>/ كما سيُنشر إلى حاوية Storage؛ ثم يضيف ملفات "ممنوعة" ليثبت أن الموزّع يرفضها.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os"; import { join, dirname } from "node:path";
const C = process.argv[2], OUT = process.argv[3], UUID = process.argv[4];
const { boot, mintToken, U } = await import(C + "/test/helpers/stack.mjs"); const { zipOf } = await import(C + "/test/helpers/zipbuilder.mjs");
const d = mkdtempSync(join(tmpdir(), "g7-site-")); const s = await boot(d, { accounts: { [U.A]: { plan: "pro", status: "active" } } }); const T = mintToken(U.A);
try {
  await s.api(T, "POST", "/v1/projects", { name: "g7-site", id: "g7-site" });
  const webp = Buffer.from("UklGRjoAAABXRUJQVlA4IC4AAACwAQCdASoIAAgAAUAmJaACdLoABDAAAP7x3I/4DdfFtMv/vYL/3YL/3YL/WwAA", "base64");
  const z = zipOf({ "index.html": "<!doctype html><html><head><meta charset=utf-8><link rel=stylesheet href=/css/app.css></head><body><h1>G7-HOME</h1><script src=/js/app.js></script></body></html>", "about/index.html": "<h1>G7-ABOUT</h1>", "css/app.css": "body{color:#111}", "js/app.js": "console.log('g7')", "img/logo.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>", "img/pic.webp": webp, "fonts/f.woff2": "wOF2....", "robots.txt": "User-agent: *", "404.html": "<h1>G7-CUSTOM-404</h1>", ".env": "X=1" });
  await s.api(T, "PUT", "/v1/projects/g7-site/upload", z, { "Content-Type": "application/zip" }); await s.api(T, "POST", "/v1/projects/g7-site/deployments", { subdomain: "g7-site" }); const r = await s.jobs.runOnce(); if (r.status !== "succeeded") throw new Error(JSON.stringify(r));
  const live = await s.hosting.live("g7-site"); const pre = `g7-site/.v/${live.version}/`; let n = 0;
  rmSync(join(OUT, UUID), { recursive: true, force: true });
  for (const k of await s.storage.list(pre)) { const rel = k.slice(pre.length); if (rel.startsWith(".")) continue; const o = await s.storage.get(k); const f = join(OUT, UUID, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, o.bytes); n++; }
  // ملفات ممنوعة موضوعة عمداً في المجلد (كأن عميلاً رفعها خارج Platform Core): يجب أن لا يخدمها الموزّع
  for (const [f, c] of [[".env", "SECRET-ENV"], [".git/config", "SECRET-GIT"], ["a.php", "<?php SECRET"], ["db.sql", "SECRET-SQL"], ["backup.bak", "SECRET-BAK"]]) { const p = join(OUT, UUID, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, c); }
  console.log("exported", n, "files from version", live.version);
} finally { await s.close(); rmSync(d, { recursive: true, force: true }); }
