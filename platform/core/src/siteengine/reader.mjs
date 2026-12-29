/* قارئ المواقع (Website Reader): يحلّل موقعاً مرجعياً ويستخرج «بنيته» فقط (قائمة، عناوين، ألوان، خطوط، نبرة/لغة) ليغذّي المولّد.
   حدود حماية: http/https فقط، بلا بيانات اعتماد في الرابط، منافذ 80/443، كل مضيف يُحلّ عبر محلّل محقون وكل عنوان يُفحص بـisBlockedIp (SSRF)،
   إعادة التوجيه تُتبَّع يدوياً بحد 3 ويُعاد الفحص عند كل قفزة، حجم الاستجابة محدود، HTML فقط، بلا تنفيذ سكربتات (تحليل نصي بالـtokenizer نفسه).
   لا ينسخ المحتوى المحمي: يُخرج عناوين قصيرة (≤80 حرفاً) وأعداداً وألواناً، مع إشعار حقوق صريح. fetcher وresolveHost محقونان (لا شبكة في الاختبارات). */
import net from "node:net";
import { CoreError } from "../errors.mjs";
import { isBlockedIp } from "../egress.mjs";
import { tokenize, htmlToText } from "../wordpress/html.mjs";

export const READER_NOTICE = "استُخرجت بنية الموقع المرجعي فقط (قوائم/عناوين قصيرة/ألوان/خطوط). لا يُنسخ نص أو صور أو شعار؛ يجب أن يكون المحتوى النهائي أصلياً أو مرخَّصاً.";
export async function assertPublicUrl(raw, resolveHost) {
  let u; try { u = new URL(String(raw)); } catch { throw new CoreError("bad_url", "رابط غير صالح"); }
  if (!/^https?:$/.test(u.protocol)) throw new CoreError("bad_url", "الرابط يجب أن يكون http أو https");
  if (u.username || u.password) throw new CoreError("bad_url", "ممنوع وضع بيانات اعتماد في الرابط");
  if (u.port && !["80", "443"].includes(u.port)) throw new CoreError("bad_url", "منفذ غير مسموح");
  const host = u.hostname.replace(/^\[|\]$/g, ""); if (!host || /^localhost$/i.test(host) || /\.(local|internal|localhost)$/i.test(host)) throw new CoreError("blocked_host", "مضيف داخلي ممنوع");
  const ips = net.isIP(host) ? [host] : await resolveHost(host); if (!ips?.length) throw new CoreError("blocked_host", "تعذّر حلّ المضيف");
  for (const ip of ips) if (isBlockedIp(ip)) throw new CoreError("blocked_host", "المضيف يشير إلى عنوان داخلي/محجوز");
  return u;
}
const HEX = /#([0-9a-fA-F]{6})\b/g;
export async function readSite(url, { fetcher, resolveHost, maxBytes = 1_500_000, maxRedirects = 3 }) {
  if (typeof fetcher !== "function" || typeof resolveHost !== "function") throw new CoreError("reader_not_configured", "القارئ غير مهيّأ");
  let u = await assertPublicUrl(url, resolveHost), res = null;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    res = await fetcher(u.href, { redirect: "manual", headers: { Accept: "text/html" } });
    if ([301, 302, 303, 307, 308].includes(res.status)) { const loc = res.headers.get("location"); if (!loc || hop === maxRedirects) throw new CoreError("too_many_redirects", "إعادة توجيه مفرطة"); u = await assertPublicUrl(new URL(loc, u).href, resolveHost); continue; }
    break;
  }
  if (!res || res.status !== 200) throw new CoreError("fetch_failed", "تعذّر جلب الصفحة", { status: res?.status });
  if (!/^text\/html/i.test(res.headers.get("content-type") || "")) throw new CoreError("not_html", "المحتوى ليس HTML");
  const buf = new Uint8Array(await res.arrayBuffer()); if (buf.length > maxBytes) throw new CoreError("too_large", "الصفحة أكبر من الحد", { limit: maxBytes });
  const html = new TextDecoder("utf-8", { fatal: false }).decode(buf), toks = tokenize(html);
  const attr = (t, k) => (t.attrs.find(([x]) => x === k) || [])[1];
  let title = "", lang = "", inTitle = false, inStyle = false, navDepth = 0, cur = null, h = null; const menu = [], headings = [], fonts = new Set(), colors = new Map(), meta = {};
  for (const t of toks) {
    if (t.t === "open") {
      if (t.name === "html") lang = String(attr(t, "lang") || "").slice(0, 2).toLowerCase();
      if (t.name === "title") inTitle = true; if (t.name === "style") inStyle = true;
      if (t.name === "nav") navDepth++;
      if (t.name === "meta") { const n = attr(t, "name") || attr(t, "property"); if (n) meta[n] = String(attr(t, "content") || "").slice(0, 200); }
      if (t.name === "a" && navDepth > 0) cur = { label: "", href: String(attr(t, "href") || "").slice(0, 200) };
      if (/^h[1-3]$/.test(t.name)) h = { level: +t.name[1], text: "" };
      if (t.name === "link" && /fonts\.googleapis\.com/.test(attr(t, "href") || "")) for (const m of String(attr(t, "href")).matchAll(/family=([^:&]+)/g)) fonts.add(decodeURIComponent(m[1]).replace(/\+/g, " "));
      const st = attr(t, "style"); if (st) scanCss(st);
    } else if (t.t === "close") {
      if (t.name === "title") inTitle = false; if (t.name === "style") inStyle = false; if (t.name === "nav") navDepth = Math.max(0, navDepth - 1);
      if (t.name === "a" && cur) { if (cur.label && menu.length < 12) menu.push({ label: cur.label.slice(0, 40), href: cur.href }); cur = null; }
      if (/^h[1-3]$/.test(t.name) && h) { if (h.text.trim() && headings.length < 24) headings.push({ level: h.level, text: h.text.trim().slice(0, 80) }); h = null; }
    } else if (t.t === "text" && !t.rawtext) {
      const x = htmlToText(t.raw).replace(/\s+/g, " "); if (inTitle) title += x; if (cur) cur.label += x; if (h) h.text += x;
    } else if (t.t === "text" && t.rawtext) { if (inTitle) title += htmlToText(t.raw).replace(/\s+/g, " "); else if (inStyle) scanCss(t.raw); }
  }
  function scanCss(css) { for (const m of String(css).matchAll(HEX)) colors.set(m[1].toLowerCase(), (colors.get(m[1].toLowerCase()) || 0) + 1); for (const m of String(css).matchAll(/font-family\s*:\s*([^;}{]+)/gi)) { const f = m[1].split(",")[0].replace(/["']/g, "").trim(); if (f && f.length < 40 && !/^(inherit|initial|system-ui|sans-serif|serif)$/i.test(f)) fonts.add(f); } }
  const ranked = [...colors].filter(([c]) => !/^(fff|ffffff|000|000000)$/.test(c)).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c]) => "#" + c);
  if (meta["theme-color"] && /^#[0-9a-f]{6}$/i.test(meta["theme-color"])) ranked.unshift(meta["theme-color"].toLowerCase());
  const detected = lang || (/[\u0600-\u06ff]/.test(title + headings.map((x) => x.text).join(" ")) ? "ar" : "en");
  return { url: u.href, title: title.trim().slice(0, 120), lang: detected, dir: detected === "ar" ? "rtl" : "ltr", menu, headings, colors: [...new Set(ranked)].slice(0, 5), fonts: [...fonts].slice(0, 4), description: (meta.description || "").slice(0, 160), notice: READER_NOTICE };
}
