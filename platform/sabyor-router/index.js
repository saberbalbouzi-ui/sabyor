// موزّع Sabyor: يحدّد الحساب/الموقع من اسم المضيف عبر tenancy_route (دالة علنية تعيد النوع والحالة فقط).
// الحالة الراهنة بصدق: لوحة التاجر لا تُخدَم بعد. موقع نشط له source بصيغة sb:<uuid> يُقدَّم محتواه الثابت من حاوية Storage العلنية tenants/<uuid>/ (معرّف الموقع من tenancy_route فقط، لا من الطلب)؛
// وما عدا ذلك: المضيف المعروف يعرض صفحة «قيد الإعداد» والمجهول 404.
// الجذر وwww وorigin يمرّون إلى الأصل (Pages) دون لمس. أي فشل في البحث ⇒ 503 بلا تخزين (لا تخمين).
const TTL = 20_000, UNKNOWN_TTL = 8_000, MEMO_MAX = 500, memo = new Map();
const PASS = h => ["", "www", "origin"].includes(h);

const T = {
  ar: { dir: "rtl", setup: ["قيد الإعداد", "هذا العنوان محجوز لموقع تاجر على Sabyor وما زال قيد التجهيز."], dash: ["لوحة التاجر قيد التجهيز", "لوحة الإدارة الخاصة بهذا الموقع لم تُفعَّل بعد. يمكنك متابعة طلبك من حسابك على Sabyor."],
    nf: ["العنوان غير مسجّل", "لا يوجد موقع بهذا العنوان على Sabyor."], gone: ["تم إغلاق هذا الموقع", "أُغلق الموقع صاحب هذا العنوان."], arch: ["الموقع مؤرشف", "أُرشف هذا الموقع لعدم النشاط، ويمكن لصاحبه استعادته من حسابه."],
    err: ["تعذّر التحقق الآن", "حدث خلل مؤقت. أعد المحاولة بعد قليل."], cta: "الذهاب إلى Sabyor", acct: "حسابي ومواقعي" },
  fr: { dir: "ltr", setup: ["En cours de préparation", "Cette adresse est réservée à la boutique d'un marchand Sabyor, encore en préparation."], dash: ["Tableau de bord en préparation", "Le tableau de bord de ce site n'est pas encore activé. Suivez votre demande depuis votre compte Sabyor."],
    nf: ["Adresse inconnue", "Aucun site n'existe à cette adresse sur Sabyor."], gone: ["Site fermé", "Le site de cette adresse a été fermé."], arch: ["Site archivé", "Ce site a été archivé pour inactivité; son propriétaire peut le restaurer depuis son compte."],
    err: ["Vérification impossible", "Incident temporaire. Réessayez dans un instant."], cta: "Aller sur Sabyor", acct: "Mon compte et mes sites" },
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const langOf = req => /^\s*fr/i.test(req.headers.get("accept-language") || "") ? "fr" : "ar";

export function page(lang, key, status, official, extra = {}) {
  const t = T[lang], [h, p] = t[key];
  const acct = key === "dash" || key === "setup" ? `<a class="b2" href="${esc(official)}/${lang}/account/sites/">${t.acct}</a>` : "";
  const html = `<!doctype html><html lang="${lang}" dir="${t.dir}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">` +
    `<title>${esc(h)} — Sabyor</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0b;color:#f4f4f4;font:16px/1.6 system-ui,sans-serif;text-align:center;padding:24px}` +
    `main{max-width:420px}h1{font-size:24px;margin:0 0 10px}p{font-size:15px;opacity:.8;margin:0 0 22px}.b,.b2{display:inline-block;padding:12px 22px;border-radius:14px;font-size:15px;text-decoration:none;margin:4px}` +
    `.b{background:linear-gradient(#effe17,#e2fe17);color:#1f2123;font-weight:700}.b2{border:1px solid #444;color:#f4f4f4}small{display:block;margin-top:26px;font-size:13px;opacity:.5}</style>` +
    `<body><main><h1>${esc(h)}</h1><p>${esc(p)}</p><a class="b" href="${esc(official)}/${lang}/">${t.cta}</a>${acct}<small>Sabyor</small></main></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", "x-content-type-options": "nosniff", ...extra } });
}

export async function lookup(host, env, now = Date.now()) {
  const m = memo.get(host); if (m && now - m.t < m.ttl) { memo.delete(host); memo.set(host, m); return m.v; }
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/tenancy_route`, { method: "POST", headers: { apikey: env.SUPABASE_KEY, "content-type": "application/json" }, body: JSON.stringify({ p_host: host }) });
  if (!r.ok) throw new Error("lookup_" + r.status);
  const v = await r.json(); if (!v || typeof v.kind !== "string") throw new Error("lookup_shape");
  memo.set(host, { t: now, v, ttl: v.kind === "unknown" ? UNKNOWN_TTL : TTL });
  while (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value);
  return v;
}

// ---- تقديم المواقع المنشورة (sb:<uuid> ← tenants/<uuid>/...) ----
const MIME = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", json: "application/json", webmanifest: "application/manifest+json",
  txt: "text/plain; charset=utf-8", xml: "application/xml", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", pdf: "application/pdf" };
export const siteIdOf = r => { const m = /^sb:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(String((r && r.source) || "")); return r && r.status === "active" && m ? m[1] : null; };
// مسار الطلب ← مسار نسبي آمن داخل مجلد الموقع، أو null (ممنوع/غير معروف). لا ".." ولا ملفات مخفية ولا امتداد غير معروف (php/env/sql... ⇒ 404).
export function relPath(pathname) {
  let d; try { d = decodeURIComponent(pathname); } catch (_) { return null; }
  if (/[\\\u0000-\u001f\u007f]/.test(d) || d.includes("//")) return null;
  const segs = d.split("/").filter((x, i, a) => !(x === "" && i === 0)); const last = segs[segs.length - 1] ?? "";
  const dir = d.endsWith("/") || last === "" || !last.includes(".");
  const parts = dir ? segs.filter(x => x !== "") : segs;
  if (parts.some(x => x === "." || x === ".." || x.startsWith("."))) return null;
  const rel = dir ? [...parts, "index.html"].join("/") : parts.join("/");
  return MIME[rel.slice(rel.lastIndexOf(".") + 1).toLowerCase()] ? rel : null;
}
async function serve(req, id, url, env, lang, official) {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD", "cache-control": "no-store" } });
  const rel = relPath(url.pathname); if (!rel) return page(lang, "nf", 404, official);
  const get = async f => fetch(`${env.SUPABASE_URL}/storage/v1/object/public/tenants/${id}/${f.split("/").map(encodeURIComponent).join("/")}`, { method: "GET" });
  let up, status = 200, file = rel;
  try {
    up = await get(rel);
    if (up.status === 400 || up.status === 404) { if (rel !== "404.html") { const nf = await get("404.html"); if (nf.ok) { up = nf; status = 404; file = "404.html"; } else return page(lang, "nf", 404, official); } else return page(lang, "nf", 404, official); }
    else if (!up.ok) throw new Error("storage_" + up.status);
  } catch (_) { return page(lang, "err", 503, official, { "retry-after": "30" }); }
  const ext = file.slice(file.lastIndexOf(".") + 1).toLowerCase();
  const h = { "content-type": MIME[ext], "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "strict-transport-security": "max-age=31536000",
    "cache-control": status === 404 ? "no-store" : ext === "html" ? "public, max-age=60" : "public, max-age=3600" };
  const len = up.headers.get("content-length"); if (len) h["content-length"] = len;
  return new Response(req.method === "HEAD" ? null : up.body, { status, headers: h });
}

// ---- مسار core v1: مخرجات Platform Core ذات الإصدارات (source = core:<project>) ----
// الموزّع يوقّع كل طلب (HMAC) ويوكّله إلى بوّابة Platform Core؛ الإصدارات والتراجع والكاش (ETag/no-cache) يقرّرها المنشأ. غياب CORE_GATEWAY_URL/SECRET ⇒ فشل مغلق 503 (لا قراءة من مكان آخر).
// ملفات ثابتة فقط (GET/HEAD)؛ الدوال /api تحتاج v2. لا نمرّر من العميل سوى accept/accept-language/if-none-match؛ ولا نُرجع من المنشأ إلا ترويسات معروفة.
const CORE_RE = /^core:([a-z0-9][a-z0-9-]{1,38}[a-z0-9])$/, CORE_TIMEOUT_MS = 8000, coreTimeout = env => Math.min(30000, Math.max(500, Number(env.CORE_TIMEOUT_MS) || CORE_TIMEOUT_MS));
export const coreIdOf = r => { const m = CORE_RE.exec(String((r && r.source) || "")); return r && r.status === "active" && m ? m[1] : null; };
export function safeCorePath(pathname) {
  let d; try { d = decodeURIComponent(pathname); } catch (_) { return false; }
  return !(/[\\\u0000-\u001f\u007f]/.test(d) || d.includes("//") || d.split("/").some(x => x === ".." || x === "."));
}
const b64u = buf => { let b = ""; for (const c of new Uint8Array(buf)) b += String.fromCharCode(c); return btoa(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
export async function signCore(secret, { method, project, host, path, ts }) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`v1\n${method.toUpperCase()}\n${project}\n${host}\n${path}\n${ts}`)));
}
async function serveCore(req, project, url, env, lang, official, host) {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD", "cache-control": "no-store" } });
  const fail = () => page(lang, "err", 503, official, { "retry-after": "30" });
  if (!env.CORE_GATEWAY_URL || !env.CORE_GATEWAY_SECRET) return fail();
  if (!safeCorePath(url.pathname)) return page(lang, "nf", 404, official);
  const path = url.pathname + url.search, ts = String(Math.floor(Date.now() / 1000));
  // Cloudflare Access (Service Token خاص بالموزّع): يُرسَل فقط إن ضُبط الاثنان؛ ضبط أحدهما فقط = إعداد ناقص ← فشل مغلق. HMAC أعلاه يبقى قائماً ولا يُستبدل بـAccess.
  const aid = env.CORE_ACCESS_CLIENT_ID, asec = env.CORE_ACCESS_CLIENT_SECRET; if (!!aid !== !!asec) return fail();
  const h = new Headers({ "x-sabyor-project": project, "x-sabyor-host": host, "x-sabyor-ts": ts, "x-sabyor-sig": await signCore(env.CORE_GATEWAY_SECRET, { method: req.method, project, host, path, ts }) });
  for (const k of ["accept", "accept-language", "if-none-match"]) { const v = req.headers.get(k); if (v) h.set(k, v); }
  if (aid && asec) { h.set("cf-access-client-id", aid); h.set("cf-access-client-secret", asec); }
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), coreTimeout(env)); let up;
  try { up = await fetch(String(env.CORE_GATEWAY_URL).replace(/\/+$/, "") + path, { method: req.method, headers: h, redirect: "manual", signal: ac.signal }); } catch (_) { return fail(); } finally { clearTimeout(timer); }
  const ct = up.headers.get("content-type") || "";
  if (up.status === 404) { if (/^text\/plain/i.test(ct)) return page(lang, "nf", 404, official); }
  else if (up.status !== 200 && up.status !== 304) return fail();
  const o = { "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "strict-transport-security": "max-age=31536000" };
  for (const k of ["content-type", "cache-control", "etag", "content-length"]) { const v = up.headers.get(k); if (v) o[k] = v; }
  if (up.status === 404) o["cache-control"] = "no-store";
  return new Response(req.method === "HEAD" || up.status === 304 ? null : up.body, { status: up.status, headers: o });
}

// ---- مسار الحافة (خيار B): source = core:<project>:<version> (البادئة الرسمية الوحيدة؛ core:<project> بلا إصدار = جسر الاختبار A) — يُخدَم من مخزن الكائنات مباشرة، بلا أي اتصال بمضيف البناء ----
// الإصدار غير قابل للتعديل (المنشأ يكتب البيان .deploy.json آخراً)، والمؤشر هو tenancy_route.source؛ التراجع = تغيير المؤشر (≤ 20ث). منطق التحليل مطابق لـhosting.serveVersion (اختبار تكافؤ).
const ED_RE = /^core:([a-z0-9][a-z0-9-]{1,38}[a-z0-9]):(v[0-9a-z]{4,12}-[0-9a-f]{8})$/, EDGE_MANIFESTS = new Map();
export const edgeOf = r => { const m = r && r.status === "active" ? ED_RE.exec(String(r.source || "")) : null; return m ? { project: m[1], version: m[2] } : null; };
export function edgePath(raw) {
  let p = String(raw || "/").split("#")[0].split("?")[0];
  if (/%00|%2e%2e|%2f|%5c|\\|\0/i.test(p) || p.includes("//")) return null;
  try { p = decodeURIComponent(p); } catch (_) { return null; }
  if (p.includes("\0") || p.includes("\\") || /[\u0000-\u001f]/.test(p) || !p.startsWith("/")) return null;
  const out = []; for (const s of p.split("/").slice(1)) { if (s === "..") return null; if (s !== ".") out.push(s); } return "/" + out.join("/");
}
// الحاوية sites خاصة: القراءة بمفتاح anon فقط (لا مفتاح خدمة هنا أبداً)؛ سياسة RLS في القاعدة تسمح فقط بإصدارات published. JWT قديم يحتاج Authorization؛ المفتاح الجديد (sb_publishable_…) يكفيه apikey.
const edgeHeaders = env => { const k = String(env.SUPABASE_KEY || ""); return /^eyJ/.test(k) ? { apikey: k, authorization: "Bearer " + k } : { apikey: k }; };
// مقارنة ضعيفة لـIf-None-Match (RFC 9110 §13.1.2): حافة Cloudflare تُضعف ETag القوي إلى W/"…" عند الضغط، فيعود المتصفح بالصيغة الضعيفة؛ المقارنة الصارمة كانت تمنع 304 دائماً. تقبل القائمة و*.
export const etagMatches = (inm, etag) => { if (!inm) return false; const norm = t => String(t).trim().replace(/^W\//, ""); const mine = norm(etag); return String(inm).split(",").some(t => { const v = norm(t); return v === "*" || v === mine; }); };
const edgeHashed = p => /[.-][A-Za-z0-9_-]{8,}\.(js|css|mjs|woff2?|png|jpe?g|webp|avif|svg|map)$/.test(p) || (/\/assets\//.test(p) && /\.(js|css|woff2?)$/.test(p));
async function serveEdge(req, e, url, env, lang, official) {
  const hdr = { "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "strict-transport-security": "max-age=31536000" };
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD", "cache-control": "no-store" } });
  const fail = () => page(lang, "err", 503, official, { "retry-after": "30" });
  const path = edgePath(url.pathname); if (path === null) return new Response("bad path", { status: 400, headers: { ...hdr, "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  const rel = path.slice(1); if (rel.split("/").some(s => s.startsWith(".")) && !rel.startsWith(".well-known/")) return page(lang, "nf", 404, official);
  const base = `${env.SUPABASE_URL}/storage/v1/object/authenticated/sites/${e.project}/v/${e.version}/`, enc = k => k.split("/").map(encodeURIComponent).join("/");
  const H = edgeHeaders(env);
  const mkey = e.project + ":" + e.version; let m = EDGE_MANIFESTS.get(mkey);
  if (!m) {
    let r; try { r = await fetch(base + ".deploy.json", { headers: H }); } catch (_) { return fail(); }
    if (r.status !== 200) return fail();
    try { m = await r.json(); } catch (_) { return fail(); }
    if (!m || !Array.isArray(m.files)) return fail();
    m = { spa: !!m.spa, files: new Map(m.files.map(f => [f.path, f])) }; if (EDGE_MANIFESTS.size >= 64) EDGE_MANIFESTS.delete(EDGE_MANIFESTS.keys().next().value); EDGE_MANIFESTS.set(mkey, m);
  }
  const cands = rel === "" ? ["index.html"] : path.endsWith("/") ? [rel + "index.html"] : [rel, rel + ".html", rel + "/index.html"];
  let hit = cands.find(c => m.files.has(c)), status = 200;
  if (!hit && m.spa && !/\.[A-Za-z0-9]{1,8}$/.test(rel)) hit = "index.html";
  if (!hit) { if (m.files.has("404.html")) { hit = "404.html"; status = 404; } else return page(lang, "nf", 404, official); }
  const f = m.files.get(hit), etag = `"${String(f.sha256).slice(0, 32)}"`;
  const cache = /html?$/.test(hit) ? "no-cache" : edgeHashed(hit) ? "public, max-age=31536000, immutable" : "public, max-age=3600";
  if (status === 200 && etagMatches(req.headers.get("if-none-match"), etag)) return new Response(null, { status: 304, headers: { ...hdr, "content-type": f.type, etag, "cache-control": cache } });
  let up; try { up = await fetch(base + enc(hit), { headers: H }); } catch (_) { return fail(); }
  if (up.status !== 200) { try { await up.arrayBuffer(); } catch (_) { /* */ } return fail(); }
  return new Response(req.method === "HEAD" ? null : up.body, { status, headers: { ...hdr, "content-type": f.type, etag, "cache-control": status === 404 ? "no-store" : cache, "content-length": String(f.size) } });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), host = url.hostname.toLowerCase(), pd = String(env.PLATFORM_DOMAIN || "sabyor.com").toLowerCase();
    const official = env.OFFICIAL_URL || `https://${pd}`, lang = langOf(req);
    if (host === pd) return fetch(req);
    if (host.endsWith("." + pd) && PASS(host.slice(0, -pd.length - 1))) return fetch(req);
    let r; try { r = await lookup(host, env); } catch (_) { return page(lang, "err", 503, official, { "retry-after": "30" }); }
    if (r.kind === "unknown") return page(lang, "nf", 404, official);
    if (r.kind === "gone") return page(lang, "gone", 410, official);
    if (r.kind === "redirect" && /^[a-z0-9-]{3,30}$/.test(r.to || "")) return Response.redirect(`https://${r.to}.${pd}${url.pathname}${url.search}`, 301);
    if (r.kind === "site" || r.kind === "account") {
      if (r.state === "archived") return page(lang, "arch", 410, official);
      if (r.state === "closed") return page(lang, "gone", 410, official);
      const dash = url.pathname === "/dashboard" || url.pathname.startsWith("/dashboard/");
      const sid = dash ? null : siteIdOf(r); if (sid) return serve(req, sid, url, env, lang, official);
      const cid = dash ? null : coreIdOf(r); if (cid) return serveCore(req, cid, url, env, lang, official, host);
      const eid = dash ? null : edgeOf(r); if (eid) return serveEdge(req, eid, url, env, lang, official);
      return page(lang, dash ? "dash" : "setup", 200, official);
    }
    return page(lang, "nf", 404, official);
  },
};
