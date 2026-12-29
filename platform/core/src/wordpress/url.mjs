/* قراءة موقع WordPress منشور عبر الرابط (محتوى عام فقط): واجهة REST العامة (/wp-json/wp/v2) إن وُجدت ← وإلا خرائط الموقع ← وإلا زحف روابط الصفحة الرئيسية.
   السلامة: لا يُجلَب إلا http/https على 80/443 بأسماء مضيفين (لا IP حرفي، لا localhost/.local/.internal)، ويُفحص كل عنوان IP يُحَلّ إليه الاسم ضد isBlockedIp قبل الاتصال ويُثبَّت العنوان المفحوص
   في الاتصال نفسه (لا إعادة حلّ ← لا DNS-rebinding)، وتُفحَص كل قفزة تحويل (≤5) من جديد، بحدود حجم/زمن/عدد صفحات، وAccept-Encoding: identity (لا ضغط ← لا قنبلة).
   الدالة جلب مُحقَنة (fetcher) فلا شبكة في الاختبارات. لا يقرأ شيئاً خاصاً: ما يحتاج دخولاً (قوائم، مسودات، مستخدمون) يتعذّر ويُذكر في التقرير. */
import http from "node:http";
import https from "node:https";
import dns from "node:dns/promises";
import net from "node:net";
import { isBlockedIp } from "../egress.mjs";
import { CoreError } from "../errors.mjs";
import { parseXml, kids, first } from "./xml.mjs";
import { emptyModel } from "./model.mjs";
import { tokenize, findElement, hasClass, attrOf, htmlToText, decodeHtmlEntities } from "./html.mjs";

export const URL_LIMITS = Object.freeze({ maxPages: 300, maxTotalBytes: 60 * 1024 * 1024, maxPageBytes: 5 * 1024 * 1024, maxMedia: 400, maxMediaBytes: 15 * 1024 * 1024, maxMediaTotal: 150 * 1024 * 1024, concurrency: 4, timeoutMs: 15000, maxRedirects: 5 });
const BAD_HOST = /(^|\.)(localhost|local|internal|localdomain|home|lan|corp)$/i;

/** يوسّع isBlockedIp للمنصة بأشكال IPv6 التي تحمل IPv4 داخلياً (mapped سداسي، NAT64، 6to4، Teredo، متوافق-IPv4) ونطاقات التوثيق؛ egress.mjs نفسه لا يُعدَّل هنا. */
function v6Bytes(ip) {
  let s = String(ip).toLowerCase().split("%")[0], tail = null; const m4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s); if (m4) { const o = m4[1].split(".").map(Number); s = s.slice(0, -m4[1].length) + ((o[0] << 8) | o[1]).toString(16) + ":" + ((o[2] << 8) | o[3]).toString(16); }
  const [a, b] = s.split("::"); if (s.split("::").length > 2) return null; const ha = a ? a.split(":") : [], hb = b !== undefined && b ? b.split(":") : []; if (b === undefined && ha.length !== 8) return null; const fill = b === undefined ? [] : Array(8 - ha.length - hb.length).fill("0"); const g = [...ha, ...fill, ...hb]; if (g.length !== 8) return null;
  const out = []; for (const x of g) { if (!/^[0-9a-f]{1,4}$/.test(x)) return null; const n = parseInt(x, 16); out.push(n >> 8, n & 255); } return out;
}
const dotted = (b, i) => `${b[i]}.${b[i + 1]}.${b[i + 2]}.${b[i + 3]}`;
export function ipBlocked(ip) {
  if (isBlockedIp(ip)) return true; if (!net.isIPv6(ip)) return false; const b = v6Bytes(ip); if (!b) return true;
  const z = (from, to) => b.slice(from, to).every((x) => x === 0);
  if (z(0, 10) && b[10] === 255 && b[11] === 255) return isBlockedIp(dotted(b, 12));          // ::ffff:a.b.c.d (بالشكل السداسي أيضاً)
  if (z(0, 12)) return true;                                                                    // ::/96 متوافق-IPv4 و::
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && z(4, 12)) return isBlockedIp(dotted(b, 12)); // NAT64 64:ff9b::/96
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) return true;           // 64:ff9b:1::/48 محلي
  if (b[0] === 0x20 && b[1] === 0x02) return isBlockedIp(dotted(b, 2));                          // 6to4
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0 && b[3] === 0) return true;                 // Teredo
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true;          // توثيق 2001:db8::/32
  return false;
}

/** يتحقق من الرابط ويحلّ الاسم ويعيد {url, address, family} بعد فحص كل العناوين. */
export async function validateTarget(raw, { resolve = (h) => dns.lookup(h, { all: true, verbatim: true }) } = {}) {
  let u; try { u = new URL(String(raw)); } catch { throw new CoreError("bad_url", "رابط غير صالح"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new CoreError("bad_url", "البروتوكول غير مسموح");
  if (u.username || u.password) throw new CoreError("bad_url", "لا بيانات اعتماد داخل الرابط");
  const port = u.port || (u.protocol === "https:" ? "443" : "80"); if (port !== "80" && port !== "443") throw new CoreError("ssrf_blocked", "منفذ غير مسموح");
  const host = u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, ""); if (!host || net.isIP(host) || BAD_HOST.test(host) || !host.includes(".")) throw new CoreError("ssrf_blocked", "مضيف غير مسموح");
  const addrs = await resolve(host); if (!addrs?.length) throw new CoreError("dns_failed", "تعذّر حلّ الاسم");
  for (const a of addrs) if (ipBlocked(a.address)) throw new CoreError("ssrf_blocked", "الاسم يُحَلّ إلى عنوان داخلي/محجوز");
  return { url: u, address: addrs[0].address, family: addrs[0].family || (net.isIPv6(addrs[0].address) ? 6 : 4) };
}
function nodeRequest({ url, address, family, headers, timeoutMs, maxBytes }) {
  return new Promise((ok, bad) => {
    const mod = url.protocol === "https:" ? https : http; let n = 0; const chunks = [];
    const req = mod.request({ host: url.hostname.replace(/^\[|\]$/g, ""), port: url.port || undefined, path: url.pathname + url.search, method: "GET", headers, timeout: timeoutMs, servername: net.isIP(url.hostname) ? undefined : url.hostname, lookup: (h, o, cb) => (o && o.all ? cb(null, [{ address, family }]) : cb(null, address, family)) }, (res) => {
      res.on("data", (d) => { n += d.length; if (n > maxBytes) { req.destroy(Object.assign(new Error("too_large"), { code: "too_large" })); } else chunks.push(d); });
      res.on("end", () => ok({ status: res.statusCode, headers: res.headers, bytes: new Uint8Array(Buffer.concat(chunks)) })); res.on("error", bad);
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { code: "timeout" }))); req.on("error", bad); req.end();
  });
}
/** جالب آمن: validate ← اتصال مثبّت ← تتبّع التحويلات يدوياً. request قابل للحقن للاختبار. */
export function createSafeFetcher({ resolve, request = nodeRequest, timeoutMs = URL_LIMITS.timeoutMs, maxBytes = URL_LIMITS.maxPageBytes, maxRedirects = URL_LIMITS.maxRedirects, userAgent = "SABYOR-Importer/1.0 (+https://sabyor.com)" } = {}) {
  return async function fetchSafe(raw, { accept = "*/*", maxBytes: mb = maxBytes } = {}) {
    let cur = raw;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const t = await validateTarget(cur, { resolve });
      let r; try { r = await request({ url: t.url, address: t.address, family: t.family, headers: { "user-agent": userAgent, accept, "accept-encoding": "identity" }, timeoutMs, maxBytes: mb }); }
      catch (e) { throw new CoreError(e.code === "too_large" ? "too_large" : e.code === "timeout" ? "timeout" : "fetch_failed", e.code === "too_large" ? "المورد أكبر من الحد" : "تعذّر الجلب"); }
      if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location) { cur = new URL(r.headers.location, t.url).href; continue; }
      return { status: r.status, url: t.url.href, headers: r.headers, bytes: r.bytes };
    }
    throw new CoreError("too_many_redirects", "تحويلات كثيرة");
  };
}

const text = (b) => Buffer.from(b).toString("utf8");
const sameHost = (a, b) => { try { const x = new URL(a).host.replace(/^www\./, ""), y = new URL(b).host.replace(/^www\./, ""); return x === y; } catch { return false; } };
function headInfo(html) {
  const toks = tokenize(html.slice(0, 200000)), o = { title: "", lang: "", generator: "", description: "", robots: "", ogImage: "", siteName: "", published: "", apiRoot: "" };
  for (let i = 0; i < toks.length; i++) { const t = toks[i]; if (t.t !== "open") continue; const at = Object.fromEntries(t.attrs);
    if (t.name === "html" && at.lang) o.lang = at.lang;
    if (t.name === "title" && !o.title) o.title = decodeHtmlEntities(html.slice(t.e, (toks[i + 1] || {}).s ?? t.e)).trim();
    if (t.name === "meta") { const k = (at.name || at.property || "").toLowerCase(); const v = at.content || ""; if (k === "generator" && !o.generator) o.generator = v; else if (k === "description") o.description = v; else if (k === "robots") o.robots = v; else if (k === "og:image") o.ogImage = o.ogImage || v; else if (k === "og:site_name") o.siteName = v; else if (k === "article:published_time") o.published = v; }
    if (t.name === "link" && /api\.w\.org/.test(at.rel || "")) o.apiRoot = at.href || ""; }
  return o;
}
function mainOf(html) {
  const toks = tokenize(html);
  const tests = [(t) => hasClass(t, "entry-content"), (t) => attrOf(t, "data-elementor-type") === "wp-page" || attrOf(t, "data-elementor-type") === "wp-post", (t) => t.name === "article", (t) => t.name === "main", (t) => attrOf(t, "role") === "main", (t) => attrOf(t, "id") === "content", (t) => t.name === "body"];
  for (const test of tests) { const f = findElement(html, (t) => t.t === "open" && test(t), toks); if (f && htmlToText(f.inner).length > 20) return f.inner; }
  return "";
}
function h1Of(inner) { const f = findElement(inner, (t) => t.name === "h1"); return f ? htmlToText(f.inner) : ""; }
function stripFirstH1(inner) { const f = findElement(inner, (t) => t.name === "h1"); return f ? inner.slice(0, f.start) + inner.slice(f.end) : inner; }
function navFromHtml(html, origin) {
  const toks = tokenize(html); const nav = findElement(html, (t) => t.t === "open" && t.name === "nav", toks); if (!nav) return null; const items = []; const seen = new Set();
  for (const t of tokenize(nav.inner)) { if (t.t !== "open" || t.name !== "a") continue; const href = attrOf(t, "href"); if (!href || href.startsWith("#")) continue; let u; try { u = new URL(href, origin); } catch { continue; } if (!/^https?:$/.test(u.protocol) || seen.has(u.href)) continue; seen.add(u.href); items.push({ id: items.length + 1, url: u.href, type: "custom", object: "custom", objectId: 0, parent: 0, order: items.length + 1, status: "publish", target: "", title: "" }); }
  if (!items.length) return null;
  // العناوين: نصوص الروابط بالترتيب
  let k = 0; const toks2 = tokenize(nav.inner); for (let i = 0; i < toks2.length && k < items.length; i++) { const t = toks2[i]; if (t.t === "open" && t.name === "a" && attrOf(t, "href") && !attrOf(t, "href").startsWith("#")) { let u; try { u = new URL(attrOf(t, "href"), origin); } catch { continue; } const it = items.find((x) => x.url === u.href && !x.title); if (it) { const end = toks2.findIndex((z, j) => j > i && z.t === "close" && z.name === "a"); it.title = htmlToText(nav.inner.slice(t.e, end > -1 ? toks2[end].s : t.e)); k++; } } }
  return { slug: "primary", name: "primary", items: items.filter((i) => i.title) };
}

/** مجموعة تنفيذ بتزامن محدود */
async function pool(list, n, fn) { const out = new Array(list.length); let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); } })); return out; }

export async function importFromUrl(rawUrl, { fetcher, limits = {}, maxPages, fetchMedia = true } = {}) {
  if (typeof fetcher !== "function") throw new CoreError("bad_request", "لا جالب مُمرَّر");
  const L = { ...URL_LIMITS, ...limits, ...(maxPages ? { maxPages } : {}) }; let bytes = 0, requests = 0; const errors = [];
  const get = async (u, o = {}) => { if (bytes > L.maxTotalBytes) throw new CoreError("too_large", "تجاوز حجم الاستيراد الكلي"); requests++; const r = await fetcher(u, { maxBytes: L.maxPageBytes, ...o }); bytes += r.bytes.length; return r; };
  const home = await get(rawUrl, { accept: "text/html,application/xhtml+xml" });
  if (home.status < 200 || home.status >= 300) throw new CoreError("url_unreachable", `الموقع أعاد حالة ${home.status}`);
  const homeHtml = text(home.bytes), info = headInfo(homeHtml), origin = new URL(home.url).origin;
  const isWp = /wordpress/i.test(info.generator) || !!info.apiRoot || /\/wp-content\//.test(homeHtml);
  const m = emptyModel("url"); const crawl = { mode: "", pages: 0, requests: 0, bytes: 0, errors, generator: info.generator, wordpress: isWp, truncated: false, menus: "none" };
  m.source = { kind: "url", siteUrl: origin, homeUrl: origin, name: info.siteName || (info.title.split(/\s[-–—|]\s/).pop() || "").trim() || new URL(origin).hostname, description: "", language: info.lang || "", generator: info.generator, wxrVersion: "" };
  const json = async (path) => { try { const r = await get(origin + path, { accept: "application/json" }); if (r.status !== 200 || !/json/.test(String(r.headers["content-type"] || ""))) return null; return { data: JSON.parse(text(r.bytes)), headers: r.headers }; } catch (e) { if (!(e instanceof CoreError) || ["too_large", "ssrf_blocked"].includes(e.code)) errors.push({ url: path, reason: e.code || "error" }); return null; } };
  // ---- REST العام
  const root = isWp ? await json("/wp-json/") : null; let restOk = false;
  if (root?.data?.name !== undefined || isWp) {
    if (root?.data) { m.source.name = String(root.data.name || m.source.name); m.source.description = String(root.data.description || ""); }
    const fetchAll = async (type, extra = "") => { const out = []; for (let pg = 1; pg <= 60 && out.length < L.maxPages; pg++) { const r = await json(`/wp-json/wp/v2/${type}?per_page=100&page=${pg}${extra}`); if (!r || !Array.isArray(r.data)) return pg === 1 ? null : out; out.push(...r.data); if (r.data.length < 100) break; } return out; };
    const pagesR = await fetchAll("pages", "&orderby=menu_order&order=asc"), postsR = await fetchAll("posts");
    if (pagesR || postsR) {
      restOk = true; crawl.mode = "rest";
      const cats = (await fetchAll("categories")) || [], tags = (await fetchAll("tags")) || [];
      for (const c of cats) m.terms.push({ id: c.id, taxonomy: "category", slug: c.slug, name: decodeHtmlEntities(c.name || ""), parent: cats.find((x) => x.id === c.parent)?.slug || "", description: "" });
      for (const t of tags) m.terms.push({ id: t.id, taxonomy: "post_tag", slug: t.slug, name: decodeHtmlEntities(t.name || ""), parent: "", description: "" });
      const medias = (await fetchAll("media")) || [];
      for (const a of medias) m.attachments.push({ id: a.id, url: a.source_url || "", file: "", mime: a.mime_type || "", title: a.title?.rendered || "", alt: a.alt_text || "", caption: htmlToText(a.caption?.rendered || ""), parent: a.post || 0 });
      const mk = (r, type) => { const y = r.yoast_head_json || {}, rb = y.robots || {}; return { id: r.id, type, status: "publish", slug: r.slug || "", title: decodeHtmlEntities(r.title?.rendered || ""), content: r.content?.rendered || "", excerpt: r.excerpt?.rendered || "", date: String(r.date || "").replace("T", " "), modified: String(r.modified || "").replace("T", " "), parent: r.parent || 0, menuOrder: r.menu_order || 0, link: r.link || "", password: r.content?.protected ? "x" : "", sticky: !!r.sticky, attachmentUrl: "", meta: { _thumbnail_id: String(r.featured_media || "") }, categories: (r.categories || []).map((id) => cats.find((c) => c.id === id)?.slug).filter(Boolean), tags: (r.tags || []).map((id) => tags.find((c) => c.id === id)?.slug).filter(Boolean), taxTerms: [], author: "", format: r.format || "", seo: y.title || y.description || rb.index ? { title: y.title || "", description: y.description || "", noindex: rb.index === "noindex", canonical: y.canonical || "", ogImage: y.og_image?.[0]?.url || "", plugin: "yoast" } : null }; };
      for (const r of pagesR || []) m.items.push(mk(r, "page")); for (const r of postsR || []) m.items.push(mk(r, "post")); m.items.forEach((i) => { if (!i.seo) delete i.seo; });
      if ((pagesR?.length || 0) + (postsR?.length || 0) >= L.maxPages) crawl.truncated = true;
      m.items = m.items.slice(0, L.maxPages * 2);
    }
  }
  // ---- بديل: خرائط الموقع ثم زحف الروابط
  if (!restOk) {
    const candidates = []; try { const rb = await get(origin + "/robots.txt"); if (rb.status === 200) for (const mm of text(rb.bytes).matchAll(/^\s*sitemap:\s*(\S+)/gim)) if (sameHost(mm[1], origin)) candidates.push(mm[1]); } catch { /* لا robots */ }
    for (const p of ["/wp-sitemap.xml", "/sitemap_index.xml", "/sitemap.xml", "/page-sitemap.xml", "/post-sitemap.xml"]) candidates.push(origin + p);
    const urls = new Set(), seenMaps = new Set(); let queue = [...new Set(candidates)].map((u) => [u, 0]);
    while (queue.length && seenMaps.size < 30 && urls.size < L.maxPages) { const [u, d] = queue.shift(); if (seenMaps.has(u)) continue; seenMaps.add(u); let r; try { r = await get(u, { accept: "application/xml,text/xml" }); } catch { continue; } if (r.status !== 200) continue; let doc; try { doc = parseXml(text(r.bytes)); } catch { continue; }
      if (doc.name === "sitemapindex" && d < 2) for (const s of kids(doc, "sitemap")) { const loc = first(s, "loc")?.text?.trim(); if (loc && sameHost(loc, origin)) queue.push([loc, d + 1]); }
      if (doc.name === "urlset") for (const s of kids(doc, "url")) { const loc = first(s, "loc")?.text?.trim(); if (loc && sameHost(loc, origin) && !/\.(jpe?g|png|gif|webp|pdf|zip|xml)$/i.test(loc)) urls.add(loc); } }
    crawl.mode = urls.size ? "sitemap" : "links";
    if (!urls.size) { urls.add(home.url); for (const t of tokenize(homeHtml)) { if (t.t === "open" && t.name === "a") { const h = attrOf(t, "href"); if (!h) continue; try { const u = new URL(h, home.url); if (/^https?:$/.test(u.protocol) && sameHost(u.href, origin) && !/\.(jpe?g|png|gif|webp|pdf|zip|xml|css|js)$/i.test(u.pathname) && !/\/(wp-admin|wp-login|feed|cart|checkout|my-account)/.test(u.pathname)) { u.hash = ""; urls.add(u.href); } } catch { /* رابط مكسور */ } } } }
    const list = [...urls].slice(0, L.maxPages); if (urls.size > list.length) crawl.truncated = true; let idn = 1;
    const pagesGot = await pool(list, L.concurrency, async (u) => { try { const r = await get(u, { accept: "text/html" }); if (r.status !== 200 || !/html/.test(String(r.headers["content-type"] || "html"))) return null; return { u: r.url, html: text(r.bytes) }; } catch (e) { errors.push({ url: u, reason: e.code || "error" }); return null; } });
    for (const pg of pagesGot) { if (!pg) continue; const hi = headInfo(pg.html), inner = mainOf(pg.html); if (!inner) { errors.push({ url: pg.u, reason: "no_content_area" }); continue; }
      const path = new URL(pg.u).pathname, isPost = !!hi.published || /\bsingle-post\b|\bpostid-/.test(pg.html.match(/<body[^>]*class="([^"]*)"/)?.[1] || ""), title = h1Of(inner) || hi.title.split(/\s[-–—|]\s/)[0].trim();
      m.items.push({ id: idn++, type: isPost ? "post" : "page", status: "publish", slug: decodeURIComponent(path.split("/").filter(Boolean).pop() || ""), title, content: stripFirstH1(inner), excerpt: "", date: hi.published ? hi.published.replace("T", " ").slice(0, 19) : "", modified: "", parent: 0, menuOrder: 0, link: pg.u, password: "", sticky: false, attachmentUrl: "", meta: {}, categories: [], tags: [], taxTerms: [], author: "", format: "", seo: { title: hi.title, description: hi.description, noindex: /noindex/i.test(hi.robots), canonical: "", ogImage: hi.ogImage, plugin: "" } }); }
  }
  const menu = navFromHtml(homeHtml, origin); if (menu) { m.menus.push(menu); crawl.menus = "parsed_from_home_nav"; }
  crawl.pages = m.items.length; if (!m.items.length) throw new CoreError("nothing_found", "لم يُعثر على محتوى عام قابل للاستيراد في هذا الرابط");
  m.notes.push({ code: "url_import_public_only", message: "قراءة المحتوى العلني فقط: المسودات والقوائم المحميّة والمستخدمون والتعليقات لا تُجلب." });
  // ---- الوسائط
  const media = new Map(); let mediaBytes = 0;
  if (fetchMedia) {
    const urls = new Set(); const addUrl = (s) => { if (!s) return; let u; try { u = new URL(decodeHtmlEntities(s), origin); } catch { return; } if (sameHost(u.href, origin) && /\/wp-content\/uploads\//.test(u.pathname)) urls.add(u.href); };
    for (const it of m.items) { for (const mm of String(it.content || "").matchAll(/(?:src|href|data-src)\s*=\s*["']([^"']+)["']/gi)) addUrl(mm[1]); for (const mm of String(it.content || "").matchAll(/srcset\s*=\s*["']([^"']+)["']/gi)) for (const part of mm[1].split(",")) addUrl(part.trim().split(/\s+/)[0]); const th = m.attachments.find((a) => String(a.id) === String(it.meta?._thumbnail_id)); if (th) addUrl(th.url); }
    const list = [...urls].slice(0, L.maxMedia); if (urls.size > list.length) crawl.truncated = true;
    await pool(list, L.concurrency, async (u) => { if (mediaBytes > L.maxMediaTotal) return; try { requests++; const r = await fetcher(u, { maxBytes: L.maxMediaBytes, accept: "image/*,*/*" }); if (r.status !== 200) { errors.push({ url: u, reason: "http_" + r.status }); return; } mediaBytes += r.bytes.length; const rel = decodeURIComponent(new URL(u).pathname.split("/wp-content/uploads/")[1]); media.set(rel, r.bytes); } catch (e) { errors.push({ url: u, reason: e.code || "error" }); } });
  }
  crawl.requests = requests; crawl.bytes = bytes; crawl.media = { fetched: media.size, bytes: mediaBytes };
  return { model: m, media, crawl };
}
