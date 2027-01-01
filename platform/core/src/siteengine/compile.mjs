/* مُصرِّف الموقع الثابت (Static Site Compiler): SiteDocument → ملفات HTML/CSS جاهزة للنشر عبر المسار الحقيقي (ZIP → pipeline → hosting/edge).
   - لا JavaScript في المخرج ولا طلبات خارجية (خطوط/CDN): الاتجاه RTL/LTR حسب اللغة، تجاوب بنقطة 720px من قيم d/m الموجودة في عناصر المطوّر.
   - كل نص يُهرَّب، كل HTML مُدخَل يمرّ من منقّي القائمة البيضاء نفسه الذي يستعمله استيراد WordPress، كل لون/رابط/رقم يُتحقَّق منه.
   - ما لا يدعمه هذا المُصرِّف (أنواع المطوّر المتقدمة، عناصر «الحر» المطلقة) لا يُخفى: يُسجَّل في report.unsupported بعدده ونوعه. */
import { CoreError } from "../errors.mjs";
import { escapeHtml as esc, sanitize } from "../wordpress/html.mjs";
import { cleanColor, cleanHref, COMPILED_TYPES, validateDocument } from "./schema.mjs";
import { renderPbPage } from "./pb.mjs";
import { SHADOW_CSS, TOKEN_VALUES } from "./tokens.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const enc = new TextEncoder(), MAX_PAGE = 1024 * 1024, DEV = ["d", "t", "m"];
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const num = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
/** قيمة بجهاز: scalar ⇒ للحاسوب فقط؛ {d,t,m} ⇒ الخاصة بالجهاز (الهاتف يرث اللوحي ثم الحاسوب كما في المطوّر). */
const own = (set, k, dev) => { const v = set[k]; return isObj(v) ? v[dev] : dev === "d" ? v : undefined; };
const eff = (set, k, dev) => { const v = set[k]; if (!isObj(v)) return dev === "d" ? v : undefined; if (v[dev] !== undefined) return v[dev]; return undefined; };
const FONTS = { cairo: "Cairo,Tahoma,'Segoe UI',system-ui,sans-serif", tajawal: "Tajawal,Tahoma,'Segoe UI',system-ui,sans-serif", system: "system-ui,-apple-system,'Segoe UI',Roboto,Tahoma,sans-serif" };
const WSLUG = (s) => encodeURI(s);
const pathOf = (slug) => (slug === "index" ? "/" : "/" + WSLUG(slug) + "/");
const fileOf = (slug) => (slug === "index" ? "index.html" : slug + "/index.html");

/* ───── قدرات D26 (MC-1..MC-5): كلها CSS فقط، وتطابق ما يُصرِّفه مُصرِّف المحرّر (vendor/pb) لنفس المفاتيح، وأضيق منه في القيم المقبولة. ─────
   لا إسقاط صامت: أي مفتاح أسلوب لا يدعمه هذا المُصرِّف يُسجَّل في report.unsupported/dropped (where:"style"). */
const BORDER_STYLES = ["solid", "dashed", "dotted", "double", "groove", "ridge", "inset", "outset"];
const TEXT_TRANSFORMS = ["uppercase", "capitalize", "none"];
/** مكدّسات الخطوط النظامية الثلاثة في قائمة المحرّر (نصوصها حرفية كما يخزّنها): بلا تنزيل خطوط. */
const FONT_STACKS = new Set(["Georgia,'Times New Roman',serif", "system-ui,sans-serif", "'Courier New',monospace"]);
const BG_SIZES = ["cover", "contain", "auto"], BG_POSITIONS = ["center", "top", "bottom", "left", "right"], FIT_VALUES = ["cover", "contain", "fill"];
/** لون بشفافية كما hexA في المحرّر: #rrggbb فقط يُحوَّل إلى rgba؛ غيره يبقى كما هو. */
const withOpacity = (c, a) => { a = num(a); const m = /^#([0-9a-f]{6})$/i.exec(c || ""); if (a === null || a >= 1 || !m) return c; const n = parseInt(m[1], 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp(a, 0, 1)})`; };
/** MC-2: الإطار كما في المحرّر — outline (لا يغيّر حجم العنصر) + border-width:0 عند سماكة موحّدة؛ قيمة واحدة لا تتبع الجهاز. سماكات الجهات المختلفة غير مدعومة (تُسجَّل). */
function borderDecl(set, note) {
  const w = isObj(set.bw) ? null : num(set.bw), bws = Array.isArray(set.bws) ? set.bws : [];
  const wA = [0, 1, 2, 3].map((i) => (bws[i] === "" || bws[i] == null || !Number.isFinite(Number(bws[i])) ? (w || 0) : Number(bws[i]))).map((x) => clamp(x, 0, 40));
  const bc = cleanColor(set.bc), st = BORDER_STYLES.includes(set.bs) ? set.bs : "solid", col = withOpacity(bc || "#ddd", set.bco), o = [];
  if (w !== null && w === 0 && !wA.some((x) => x > 0)) o.push("border-width:0");
  if (wA.some((x) => x > 0)) { if (wA.every((x) => x === wA[0])) o.push(`${w > 0 ? "border-width:0;" : ""}outline:${wA[0]}px ${st} ${col};outline-offset:0${bc ? ";border-color:" + col : ""}`); else note("bws"); }
  else if (bc) o.push(`border-color:${col}`);
  return o;
}
/** MC-3/MC-4: التحكم الطباعي للعنوان والنص فقط (الأزرار بلا ls/tt في المحرّر): ls بالبكسل لكل جهاز، tt وfst، وff من القائمة المغلقة. */
function typoDecl(set, dev, note) {
  const o = [], ls = own(set, "ls", dev); if (ls !== undefined && ls !== "") { const n = num(ls); if (n === null) note("ls"); else o.push(`letter-spacing:${clamp(n, -5, 40)}px`); }
  const tt = own(set, "tt", dev); if (tt !== undefined && tt !== "") { if (TEXT_TRANSFORMS.includes(tt)) o.push(`text-transform:${tt}`); else note("tt"); }
  const fst = own(set, "fst", dev); if (fst !== undefined && fst !== "") { if (fst === "italic" || fst === "normal") o.push(`font-style:${fst}`); else note("fst"); }
  const ff = own(set, "ff", dev); if (ff !== undefined && ff !== "") { const k = String(ff).replace(/\s*,\s*/g, ",").trim(); if (FONT_STACKS.has(k)) o.push(`font-family:${k}`); else note("ff"); }
  return o;
}
/** مسار صورة خلفية آمن لـurl(...): المراجع القانونية والجذرية وhttps فقط؛ أضيق من المحرّر (الذي يقبل http:/data:). مراجع asset:// لا تُحلّ داخل CSS فتُرفض وتُسجَّل. */
const bgImgSrc = (v, rep) => { v = String(v ?? "").trim(); if (!v || /^asset:\/\//.test(v)) return ""; const r = imgSrc(v, { assetRefs: new Set() }); return r && !/[\\()"'{};\s]/.test(r) ? r : ""; };

function boxCss(set, dev, note) {
  const o = [], c = (k) => cleanColor(own(set, k, dev));
  const px = (v, a = 0, b = 4000) => { const n = num(v); return n === null ? null : clamp(n, a, b); };
  const fs = px(own(set, "fs", dev), 8, 200); if (fs !== null) o.push(`font-size:${fs}px`);
  const fw = num(own(set, "fw", dev)); if (fw !== null && fw >= 100 && fw <= 900) o.push(`font-weight:${Math.round(fw / 100) * 100}`);
  const lh = num(own(set, "lh", dev)); if (lh !== null && lh >= 0.8 && lh <= 4) o.push(`line-height:${lh}`);
  const ta = own(set, "ta", dev) ?? own(set, "al", dev); if (["start", "center", "end", "left", "right", "justify"].includes(ta)) o.push(`text-align:${ta}`);
  if (dev === "d" ? set.color : isObj(set.color) && set.color[dev]) { const col = cleanColor(dev === "d" ? (isObj(set.color) ? set.color.d : set.color) : set.color[dev]); if (col) o.push(`color:${col}`); }
  const bg = cleanColor(dev === "d" ? (isObj(set.bg) ? set.bg.d : set.bg) : (isObj(set.bg) ? set.bg[dev] : undefined)); if (bg) o.push(`background:${bg}`);
  const rad = px(own(set, "rad", dev) ?? own(set, "brad", dev), 0, 200); if (rad !== null) o.push(`border-radius:${rad}px`);
  const pad = own(set, "pad", dev) ?? own(set, "bpad", dev); if (Array.isArray(pad) && pad.length === 4 && pad.every((x) => num(x) !== null)) o.push(`padding:${pad.map((x) => clamp(num(x), 0, 400) + "px").join(" ")}`);
  const mh = px(own(set, "mh", dev), 0, 2000); if (mh !== null) o.push(`min-height:${mh}px`);
  const sh = SHADOW_CSS[own(set, "shadow", dev)]; if (sh) o.push(`box-shadow:${sh}`);
  if (dev === "d") o.push(...borderDecl(set, note ?? (() => {})));
  return o;
}

/** يبني الصفحة الواحدة: {html, css rules, report}. */
function renderPage(doc, page, ctx) {
  const rules = []; let seq = 0, firstImg = true, firstSrc = "";
  const css = (sel, set, extra = [], note) => { for (const dev of DEV) { const d = boxCss(set, dev, note).concat(dev === "d" ? extra : []); if (d.length) rules.push({ dev, text: `${sel}{${d.join(";")}}` }); } };
  /* مفتاح أسلوب لا يدعمه هذا المُصرِّف: لا إسقاط صامت (يُسجَّل مرة لكل عنصر ومفتاح) */
  const mkNote = (where) => { const seen = new Set(); return (k) => { if (seen.has(k)) return; seen.add(k); ctx.report.unsupported["style:" + k] = (ctx.report.unsupported["style:" + k] || 0) + 1; ctx.report.dropped.push({ page: page.slug, type: "style:" + k, where }); }; };
  const rep = ctx.report;
  const widget = (w, pgslug) => {
    const s = w.set || {}, cls = "w" + (++seq), t = w.type;
    if (!COMPILED_TYPES.includes(t)) { rep.unsupported[t] = (rep.unsupported[t] || 0) + 1; rep.dropped.push({ page: page.slug, type: t, where: "widget" }); return ""; }
    const wnote = mkNote("widget"); css("." + cls, s, [], wnote);
    if (t === "heading" || t === "text") for (const dev of DEV) { const d = typoDecl(s, dev, wnote); if (d.length) rules.push({ dev, text: `.${cls}{${d.join(";")}}` }); }
    else for (const k of ["ls", "tt", "fst"]) if (s[k] !== undefined && s[k] !== "") wnote(k);      // المحرّر لا يعرضها لغير العنوان/النص: لا تصريف، ولا إسقاط صامت
    if (t === "image" && (FIT_VALUES.includes(s.fit) || num(own(s, "mh", "d")) !== null)) rules.push({ dev: "d", text: `.${cls}{width:100%;object-fit:${FIT_VALUES.includes(s.fit) ? s.fit : "cover"}}` });
    const open = `class="${cls}"`;
    if (t === "heading") { const tag = ["h1", "h2", "h3", "h4", "h5", "h6", "div", "p"].includes(s.tag) ? s.tag : "h2"; return `<${tag} ${open}>${esc(String(s.text ?? ""))}</${tag}>`; }
    if (t === "text") { const r = sanitize(s.html ?? ""); tally(rep, r.removed); return `<div ${open}>${r.html}</div>`; }
    if (t === "html") { const r = sanitize(s.code ?? ""); tally(rep, r.removed); return `<div ${open}>${r.html}</div>`; }
    if (t === "image") {
      const src = imgSrc(s.src, rep); if (!src) { rep.warnings.push(`صورة بلا مصدر صالح في ${pgslug}`); return ""; }
      const eager = firstImg; if (firstImg) firstSrc = src; firstImg = false; const wd = num(s.w ?? s.width), ht = num(s.h ?? s.height);
      return `<img ${open} src="${esc(src)}" alt="${esc(String(s.alt ?? ""))}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"${wd && ht ? ` width="${clamp(wd, 1, 5000)}" height="${clamp(ht, 1, 5000)}"` : ""}>`;
    }
    if (t === "button") { const href = cleanHref(s.link) || "#"; const bgc = cleanColor(s.bgc) || ctx.theme.primary, col = cleanColor(s.color) || "#ffffff"; rules.push({ dev: "d", text: `.${cls}{display:inline-block;background:${bgc};color:${col};text-decoration:none}` }); const rowCls = cls + "r"; for (const dv of ["d", "t", "m"]) { const ta = own(s, "ta", dv); if (["start", "center", "end", "left", "right"].includes(ta)) rules.push({ dev: dv, text: `.${rowCls}{text-align:${ta}}` }); } return `<div class="btnrow ${rowCls}"><a ${open} href="${esc(href)}"${/^https?:/i.test(href) ? ' rel="noopener noreferrer"' : ""}>${esc(String(s.text ?? ""))}</a></div>`; }
    if (t === "iconbox") { const ic = String(s.icon ?? ""), icon = ic && !/^(ic|img):/.test(ic) && [...ic].length <= 4 ? `<div class="ico">${esc(ic)}</div>` : ""; return `<div ${open}>${icon}<h3>${esc(String(s.title ?? ""))}</h3><p>${esc(String(s.text ?? ""))}</p></div>`; }
    if (t === "bullets") { const items = String(s.items ?? "").split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 40); return `<ul ${open}>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`; }
    if (t === "accordion") { const its = (Array.isArray(s.items) ? s.items : []).slice(0, 40); return `<div ${open}>${its.map((x, i) => `<details${s.first && i === 0 ? " open" : ""}><summary>${esc(String(x?.q ?? ""))}</summary><p>${esc(String(x?.a ?? ""))}</p></details>`).join("")}</div>`; }
    if (t === "counter") return `<div ${open}><div class="num">${esc(String(s.pre ?? ""))}${esc(String(num(s.n) ?? 0))}${esc(String(s.suf ?? ""))}</div><div class="lbl">${esc(String(s.label ?? ""))}</div></div>`;
    if (t === "testimonial") {
      const n = clamp(Math.round(num(s.stars) ?? 0), 0, 5), im = s.img ? imgSrc(s.img, rep) : "", tb = cleanColor(s.tbg); if (tb) rules.push({ dev: "d", text: `.${cls}{background:${tb}}` });
      return `<figure ${open}>${n ? `<div class="stars" role="img" aria-label="${n}/5">${"★".repeat(n)}</div>` : ""}<blockquote><p>${esc(String(s.text ?? ""))}</p></blockquote><figcaption>${im ? `<img src="${esc(im)}" alt="" loading="lazy" decoding="async" width="48" height="48">` : ""}<span><b>${esc(String(s.name ?? ""))}</b>${s.role ? `<small>${esc(String(s.role))}</small>` : ""}</span></figcaption></figure>`;
    }
    if (t === "gallery") {
      const list = String(s.imgs ?? "").split("\n").map((x) => imgSrc(x.trim(), rep)).filter(Boolean).slice(0, 24);
      if (!list.length) { rep.warnings.push(`معرض بلا صور في ${pgslug}: أُخفي من النشر حتى تُضاف صور في Builder`); rep.a11y.emptyGalleries++; return ""; }
      const cd = clamp(Math.round(num(own(s, "cols", "d")) ?? 3), 1, 6), ct = own(s, "cols", "t"), cm = own(s, "cols", "m"), gp = clamp(num(own(s, "gap", "d")) ?? 8, 0, 60), ratio = /^\d{1,2}\/\d{1,2}$/.test(String(s.ratio ?? "")) ? s.ratio : "4/3";
      rules.push({ dev: "d", text: `.${cls}{display:grid;grid-template-columns:repeat(${cd},1fr);gap:${gp}px}.${cls} img{width:100%;aspect-ratio:${ratio};object-fit:cover}` });
      if (num(ct)) rules.push({ dev: "t", text: `.${cls}{grid-template-columns:repeat(${clamp(Math.round(num(ct)), 1, 6)},1fr)}` }); if (num(cm)) rules.push({ dev: "m", text: `.${cls}{grid-template-columns:repeat(${clamp(Math.round(num(cm)), 1, 6)},1fr)}` });
      rep.a11y.imagesNoAlt += list.length; rep.a11y.galleryImages += list.length;   /* أداة المعرض في المحرّر بلا حقل alt لكل صورة: تُعدّ بلا بديل ويُفصَح عنها كحدّ معروف في qualityReport */
      return `<div ${open}>${list.map((u) => `<img src="${esc(u)}" alt="" loading="lazy" decoding="async">`).join("")}</div>`;
    }
    if (t === "table") {
      const R = String(s.tbl ?? "").split("\n").map((r) => r.trim()).filter(Boolean).slice(0, 40).map((r) => r.split("|").slice(0, 8).map((x) => esc(x.trim())));
      if (!R.length) return ""; const hd = s.thead !== false, c1 = cleanColor(s.thbg) || ctx.theme.dark, c2 = cleanColor(s.thc) || "#ffffff", bd = cleanColor(s.tbd) || "#d9d9d9";
      rules.push({ dev: "d", text: `.${cls} th{background:${c1};color:${c2}}.${cls} th,.${cls} td{border:1px solid ${bd}}${s.tzb !== false ? `.${cls} tbody tr:nth-child(even){background:rgba(0,0,0,.035)}` : ""}` });
      return `<div ${open} role="region" tabindex="0" aria-label="${esc(String(ctx.t.table))}"><table>${hd ? `<thead><tr>${R[0].map((x) => `<th scope="col">${x}</th>`).join("")}</tr></thead>` : ""}<tbody>${R.slice(hd ? 1 : 0).map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    }
    if (t === "spacer") return `<div ${open}></div>`;
    if (t === "divider") return `<hr ${open}>`;
    if (t === "anchor") { const id = String(s.id ?? s.name ?? "").replace(/[^\w\u0600-\u06ff-]+/gu, "-").slice(0, 40); return id ? `<a id="${esc(id)}"></a>` : ""; }
    if (t === "contact") {
      const c = doc.site.contact || {}, links = []; if (c.whatsapp) links.push(`<a class="cl" href="https://wa.me/${esc(c.whatsapp.replace(/\D/g, ""))}" rel="noopener noreferrer">${ctx.t.wa}</a>`); if (c.phone) links.push(`<a class="cl" href="tel:${esc(c.phone.replace(/[^\d+]/g, ""))}">${ctx.t.call}</a>`); if (c.email) links.push(`<a class="cl" href="mailto:${esc(c.email)}">${ctx.t.mail}</a>`);
      rep.warnings.push("نموذج الاتصال غير مدعوم في النشر الثابت: استُبدل بروابط تواصل (واتساب/هاتف/بريد) من إعدادات الموقع");
      return `<div ${open}><h3>${esc(String(s.title ?? ctx.t.contact))}</h3><p>${esc(String(s.desc ?? ""))}</p><div class="cls">${links.join("")}</div></div>`;
    }
    return "";
  };
  const secs = page.sections.map((sec, si) => {
    const s = sec.set || {}, cls = "s" + si, full = s.layout === "full"; let extra = [];
    const snote = mkNote("section"), g1 = cleanColor(s.grad1), g2 = cleanColor(s.grad2), gl = g1 && g2 ? `linear-gradient(${clamp(num(s.gradAng) ?? 180, 0, 360)}deg,${g1},${g2})` : "";
    /* MC-1: صورة خلفية كما يرسمها المحرّر — التدرّج (إن وُجد) فوق الصورة فيخفيها، لذا المحرك لا يولّد الاثنين معاً؛ التراكب الأصلي ovl/ovlOp */
    const bgi = s.bgImg ? bgImgSrc(s.bgImg, ctx.report) : ""; if (s.bgImg && !bgi) snote("bgImg");
    if (bgi) extra.push(`background-image:${gl ? gl + "," : ""}url("${bgi}")`, `background-size:${BG_SIZES.includes(s.bgSize) ? s.bgSize : "cover"}`, `background-position:${BG_POSITIONS.includes(s.bgPos) ? s.bgPos : "center"}`, "background-repeat:no-repeat");
    else if (gl) extra.push(`background:${gl}`);
    if (s.bgFixed) snote("bgFixed"); if (num(s.bga) !== null && num(s.bga) < 1) snote("bga"); if (num(s.bgOp) !== null && num(s.bgOp) < 1) snote("bgOp"); if (num(s.bgBlur) > 0) snote("bgBlur"); if (num(s.bgDark) > 0) snote("bgDark"); if (Array.isArray(s.radc) && s.radc.some((x) => num(x) > 0)) snote("radc");
    const ovl = cleanColor(s.ovl); if (s.ovl && !ovl) snote("ovl");
    const cw = clamp(num(isObj(s.cw) ? s.cw.d : s.cw) ?? 1140, 280, 2400); if (sec.cols.length) { rules.push({ dev: "d", text: `.${cls}>.in{max-width:${full ? "none" : cw + "px"}}` }); if (!full && cw === 1140) rules.push({ dev: "x", text: `.${cls}>.in{max-width:1320px}` }); }
    css("." + cls, s, extra, snote);
    if (ovl) { const oo = num(s.ovlOp); rules.push({ dev: "d", text: `.${cls}{position:relative}.${cls}::before{content:"";position:absolute;inset:0;background:${ovl};opacity:${oo === null ? 0.5 : clamp(oo, 0, 1)};pointer-events:none}.${cls}>.in{position:relative}` }); }
    /* خصائص التخطيط الأصلية في المحرّر (تُجسَّد فيها المتغيّرات والرموز): مسافة الأعمدة، محاذاتها العمودية، عكس الترتيب، عرض العمود بالنسبة المئوية */
    const gp = (dev) => { const n = num(own(s, "gap", dev)); return n === null ? null : clamp(n, 0, 120); }, gD = gp("d") ?? 20;
    for (const dev of DEV) { const o = []; const g = gp(dev); if (g !== null) o.push(`gap:${g}px`); const va = own(s, "va", dev); if (["flex-start", "center", "flex-end", "stretch"].includes(va)) o.push(`align-items:${va}`); if (dev === "d" && s.rev === true) o.push("flex-direction:row-reverse"); if (o.length) rules.push({ dev, text: `.${cls}>.in{${o.join(";")}}` }); }
    let partial = false;
    const cols = sec.cols.map((c, ci) => {
      const cs = c.set || {}, w = num(own(cs, "w", "d")), cc = `c${si}x${ci}`;
      if (w !== null && w >= 5 && w < 100) { partial = true; const b = (v, dv) => `calc(${clamp(v, 5, 100)}% - ${Math.round(((gp(dv) ?? gD) * (1 - clamp(v, 5, 100) / 100)) * 10) / 10}px)`; rules.push({ dev: "d", text: `.${cc}{flex:0 1 ${b(w, "d")}}` }); const wt = num(own(cs, "w", "t")), wm = num(own(cs, "w", "m")); rules.push({ dev: "t", text: `.${cc}{flex:0 1 ${wt !== null ? b(wt, "t") : w < 50 ? "calc(50% - 12px)" : "100%"}}` }); rules.push({ dev: "m", text: `.${cc}{flex:0 1 ${wm !== null ? b(wm, "m") : "100%"}}` }); }
      return `<div class="col ${cc}${w === 100 ? " wide" : ""}">${(c.widgets || []).map((wd) => widget(wd, page.slug)).join("")}</div>`;
    }).join("");
    if (partial) rules.push({ dev: "d", text: `.${cls}>.in{justify-content:center}` });
    if (Array.isArray(sec.free) && sec.free.length) for (const f of sec.free) { rep.unsupported["free:" + f.type] = (rep.unsupported["free:" + f.type] || 0) + 1; rep.dropped.push({ page: page.slug, type: "free:" + f.type, where: "free" }); }
    return `<section class="${cls}"><div class="in">${cols}</div></section>`;
  }).join("\n");
  if (!/<h1[\s>]/.test(secs)) rep.a11y.pagesWithoutH1++;
  return { body: secs, rules, firstSrc };
}
const tally = (rep, rm) => { for (const [k, v] of Object.entries(rm || {})) if (v) rep.sanitized[k] = (rep.sanitized[k] || 0) + v; };
function imgSrc(v, rep) {
  v = String(v ?? "").trim(); if (!v) return "";
  const a = /^asset:\/\/([A-Za-z0-9_-]{3,64})$/.exec(v); if (a) { rep.assetRefs.add(v); return v; }
  if (/^assets\/img\/pages\/m[0-9a-f]{16}\.(?:png|jpg|webp|gif)$/.test(v)) return "/" + v;      // المرجع القانوني لصور المشروع (يُلحَق ملفها عند النشر): جذري كي يصلح من أي صفحة
  if (/^\/(?!\/)[\w\u0600-\u06ff\-./%]+$/u.test(v)) return v;
  if (/^https:\/\/[^\s"'<>]+$/i.test(v)) return v;
  return "";
}
/** og:image فقط لصورة بمسار مطلق يُعرَف عنوانه الكامل؛ مراجع asset:// تُحلّ عند النشر فلا نخمّن عنوانها. */
const ogImage = (src, base) => { const u = /^https:\/\//i.test(src) ? src : base && /^\/(?!\/)/.test(src) ? base + src : ""; return u ? `<meta property="og:image" content="${esc(u)}">` : ""; };
/** بيانات منظَّمة أساسية (WebSite + Organization) من حقائق يملكها العميل فقط: الاسم واللغة والرابط والهاتف المُدخَل. كتلة بيانات لا تنفَّذ (ليست سكربتاً)؛ "<" مهرَّبة. */
function jsonLd(doc, url) {
  const c = doc.site.contact || {}, org = { "@type": "Organization", name: doc.site.name, ...(url ? { url } : {}), ...(c.phone ? { telephone: c.phone } : {}), ...(c.email ? { email: c.email } : {}) };
  const j = { "@context": "https://schema.org", "@graph": [{ "@type": "WebSite", name: doc.site.name, inLanguage: doc.site.lang, ...(url ? { url } : {}) }, org] };
  return `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`;
}
/** ميزانية أداء مبدئية (مرجعية لا بوابة قبول؛ تُعتمد أرقامها النهائية في V8 بعد قياس D22). الأساس: صفحة HTML ثابتة بلا JS وCSS واحد مشترك. */
export const PERF_BUDGET = Object.freeze({ provisional: true, pageHtmlBytes: 150 * 1024, cssBytes: 60 * 1024, jsBytes: 0, imagesNote: "الصور تُقاس عند النشر (لا ضغط ولا srcset بعد)" });
const I18N = { ar: { wa: "واتساب", call: "اتصال", mail: "بريد", contact: "تواصل معنا", home: "الرئيسية", nf: "الصفحة غير موجودة", back: "العودة للرئيسية", rights: "جميع الحقوق محفوظة", table: "جدول", skip: "تخطَّ إلى المحتوى", menu: "القائمة الرئيسية" }, fr: { wa: "WhatsApp", call: "Appeler", mail: "E-mail", contact: "Contactez-nous", home: "Accueil", nf: "Page introuvable", back: "Retour à l'accueil", rights: "Tous droits réservés", table: "Tableau", skip: "Aller au contenu", menu: "Menu principal" }, en: { wa: "WhatsApp", call: "Call", mail: "Email", contact: "Contact us", home: "Home", nf: "Page not found", back: "Back to home", rights: "All rights reserved", table: "Table", skip: "Skip to content", menu: "Main menu" } };

const BASE_CSS = (th, font) => `*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:${th.bg};color:${th.text};font-family:${font};font-size:${th.direction ? TOKEN_VALUES.scale[th.tokens?.scale]?.body ?? 16 : 16}px;line-height:1.7}img{max-width:100%;height:auto;display:block}a{color:${th.primary}}.in{margin:0 auto;display:flex;flex-wrap:wrap;gap:20px;align-items:stretch}.col{flex:1 1 280px;min-width:0}.col.wide{flex-basis:100%}section{padding:48px 20px}.hdr{background:${th.dark};color:#fff}.hdr .in{align-items:center;justify-content:space-between;padding:14px 20px;max-width:1140px;gap:12px}.hdr a{color:#fff;text-decoration:none;font-weight:700}.hdr{position:relative;z-index:20}.hdr .in{position:relative;flex-wrap:nowrap}.hdr .in>a:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.hdr nav{display:flex;gap:16px;flex-wrap:wrap}.hdr .mtg,.hdr .mbtn{display:none}@media(max-width:720px){.hdr .mbtn{display:flex;align-items:center;justify-content:center;width:44px;height:44px;margin-inline-start:auto;flex:none;cursor:pointer}.hdr .mtg{display:block;position:absolute;inset-inline-end:14px;top:50%;width:44px;height:44px;margin:0;transform:translateY(-50%);opacity:0;z-index:2;cursor:pointer}.hdr .mbtn i,.hdr .mbtn i::before,.hdr .mbtn i::after{display:block;width:22px;height:2px;background:#fff;border-radius:2px;transition:transform .15s ease}.hdr .mbtn i{position:relative}.hdr .mbtn i::before,.hdr .mbtn i::after{content:"";position:absolute;inset-inline-start:0}.hdr .mbtn i::before{top:-7px}.hdr .mbtn i::after{top:7px}.hdr .mtg:checked+.mbtn i{background:transparent}.hdr .mtg:checked+.mbtn i::before{top:0;transform:rotate(45deg)}.hdr .mtg:checked+.mbtn i::after{top:0;transform:rotate(-45deg)}.hdr .mtg:focus-visible+.mbtn{outline:2px solid #fff;outline-offset:2px;border-radius:8px}.hdr nav{display:none;position:absolute;inset-inline:0;top:100%;flex-direction:column;flex-wrap:nowrap;gap:0;background:${th.dark};padding:4px 20px 12px;box-shadow:0 12px 24px rgba(0,0,0,.28)}.hdr .mtg:checked~nav{display:flex}.hdr nav a{padding:13px 2px;border-bottom:1px solid rgba(255,255,255,.16)}.hdr nav a:last-child{border-bottom:0}}.ftr{background:${th.dark};color:#ddd;text-align:center;padding:24px 20px;font-size:14px}.btnrow{margin:8px 0}.btnrow a{padding:14px 32px;border-radius:12px;font-weight:800}.ico{font-size:40px}.num{font-size:44px;font-weight:800;color:${th.accent}}details{border:1px solid #0002;border-radius:10px;padding:10px 14px;margin:8px 0}summary{cursor:pointer;font-weight:700}.cls{display:flex;gap:10px;flex-wrap:wrap}.cl{padding:10px 18px;border-radius:10px;background:${th.primary};color:#fff;text-decoration:none}figure{margin:0;padding:20px;border-radius:16px;background:#fff;border:1px solid #0001}blockquote{margin:0 0 12px}blockquote p{margin:0}figcaption{display:flex;gap:10px;align-items:center}figcaption small{display:block;opacity:.75}figcaption img{width:48px;height:48px;border-radius:50%;object-fit:cover}.stars{color:${th.accent};letter-spacing:2px}.tb,[role=region]{overflow-x:auto}table{width:100%;border-collapse:collapse}th,td{padding:.6em .9em;text-align:start}.skip{position:absolute;inset-inline-start:8px;top:-60px;background:#fff;color:#000;padding:10px 16px;border-radius:8px;z-index:9;text-decoration:none}.skip:focus{top:8px}a:focus-visible,summary:focus-visible,[tabindex]:focus-visible{outline:3px solid ${th.accent};outline-offset:2px}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;animation:none!important;transition:none!important}}@media(prefers-reduced-motion:no-preference){.btnrow a,.hdr a{transition:transform .15s ease,opacity .15s ease}.btnrow a:hover{transform:translateY(-1px)}.hdr a:hover{opacity:.85}}`;


/* ───── صفحات المحرّر (pb:true): تُصرَّف بشيفرة المحرّر نفسها (pb.mjs) فيطابق المنشور ما يصدّره المحرّر. ───── */
const FONT_FILE = new Uint8Array(readFileSync(fileURLToPath(new URL("../../vendor/pb-assets/cairo-arabic.woff2", import.meta.url))));
/** عناصر المتجر: تُحفظ في المحرّر وتُصرَّف، لكنها تحتاج بيانات منتجات/سلة غير موجودة في موقع Sabyor العام، فلا تعمل بعد النشر. تُسجَّل ولا تُخفى. */
export const PB_STORE_ONLY = Object.freeze(["products", "orderorig", "pprice", "poffers", "pgallery", "pgal", "pcard", "addcart", "stock", "coupon", "shopcats", "herow", "sfoot", "sbar", "shdr", "tbadges"]);
/** سكربتات صفحة المتجر الأصلي التي يضيفها مصدّر المحرّر (بكسلات/حماية نسخ/أيقونات عائمة/بيانات منتجات): لا مكان لها في موقع عميل Sabyor. */
const STORE_SCRIPT = /<script\s+src="[^"]*assets\/js\/(?:site-i18n|anti-copy|lp-pixels|data|config|chrome|modern-icons|social-icons|float-icons)\.js[^"]*"[^>]*><\/script>|<script>\(function\(\)\{var b="[^"]*",L=function\(f,cb\)\{[\s\S]*?FloatIcons\.init[\s\S]*?<\/script>|<script>var REL="[^"]*";<\/script>|<link rel="icon" href="[^"]*assets\/img\/favicon\.png">/g;
function pbPageHtml(doc, pg, rep, navLinks) {
  const walkTypes = (n, f) => { if (Array.isArray(n)) n.forEach((x) => walkTypes(x, f)); else if (n && typeof n === "object") { if (typeof n.type === "string" && n.set) f(n.type); for (const k of ["cols", "widgets", "free"]) if (n[k]) walkTypes(n[k], f); } };
  const seen = {}; walkTypes(pg.sections, (t) => { if (PB_STORE_ONLY.includes(t)) seen[t] = (seen[t] || 0) + 1; });
  for (const [t, n] of Object.entries(seen)) { rep.unsupported["store:" + t] = (rep.unsupported["store:" + t] || 0) + n; rep.dropped.push({ page: pg.slug, type: "store:" + t, where: "pb" }); }
  const wa = doc.site.contact?.whatsapp || "";
  const tally = {}; let html = renderPbPage(pg, { base: "/", path: pathOf(pg.slug).replace(/^\//, ""), site: { name: doc.site.name, domain: "", wa }, tally }); if (tally.removed) { rep.sanitized["pb:active_code"] = (rep.sanitized["pb:active_code"] || 0) + tally.removed; rep.warnings.push("حُذف كود نشِط (سكربت/معالج حدث/javascript:) من صفحة «" + pg.slug + "»: " + tally.removed + " موضع"); }
  html = html.replace(STORE_SCRIPT, "");
  if (pg.header !== false && navLinks.length > 1) html = html.replace(/(<header class="pb-hdr"><div>[\s\S]*?<\/a>)/, `$1<nav class="pb-nav" style="display:flex;gap:14px;flex-wrap:wrap;margin-inline-start:auto">${navLinks.map((n) => `<a href="${esc(n.href)}" style="color:inherit;text-decoration:none;font-weight:700">${esc(n.label)}</a>`).join("")}</nav>`);
  rep.pbPages = (rep.pbPages || 0) + 1; return html;
}

/** يُصرِّف المستند كاملاً. opts: {baseUrl:"https://x.sabyor.com"}. يرمي bad_document إن لم يصحّ المستند. */
export function compileSite(input, { baseUrl = "" } = {}) {
  const doc = validateDocument(input), th = doc.site.theme, T = I18N[doc.site.lang], dir = doc.site.dir, font = FONTS[th.font] || FONTS.system;
  const base = String(baseUrl || "").replace(/\/+$/, ""); if (base && !/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(base)) throw new CoreError("bad_request", "baseUrl غير صالح");
  const report = { pages: doc.pages.length, files: 0, bytes: 0, unsupported: {}, dropped: [], unsupportedTotal: 0, warnings: [], sanitized: {}, assetRefs: new Set(), a11y: { emptyGalleries: 0, imagesNoAlt: 0, galleryImages: 0, pagesWithoutH1: 0 } };
  const files = new Map(), allRules = [];
  const nav = (doc.site.nav.length ? doc.site.nav : doc.pages.filter((p) => p.header !== false).slice(0, 8).map((p) => ({ label: p.slug === "index" ? T.home : p.title.slice(0, 30), href: pathOf(p.slug) })));
  const tgl = nav.length > 1 ? `<input type="checkbox" id="mtg" class="mtg" aria-label="${esc(T.menu)}" aria-controls="mnav"><label for="mtg" class="mbtn" aria-hidden="true"><i></i></label>` : "";
  const hdr = `<header class="hdr"><div class="in"><a href="/">${esc(doc.site.name)}</a>${tgl}<nav aria-label="${esc(T.menu)}" id="mnav">${nav.map((n) => `<a href="${esc(n.href)}">${esc(n.label)}</a>`).join("")}</nav></div></header>`;
  const ftr = `<footer class="ftr">© ${esc(doc.site.name)} — ${T.rights}</footer>`;
  const used = new Set();
  doc.pages.forEach((pg, pi) => {
    if (pg.pb) { const html = pbPageHtml(doc, pg, report, nav); if (html.length > MAX_PAGE) throw new CoreError("page_too_large", "ناتج الصفحة أكبر من الحد", { page: pg.slug, bytes: html.length }); const f = fileOf(pg.slug); if (used.has(f)) throw new CoreError("bad_document", "تعارض مسارات", { path: f }); used.add(f); files.set(f, enc.encode(html)); allRules.push({ d: [], t: [], m: [], x: [] }); return; }
    const ctx = { report, theme: th, t: T }; const r = renderPage(doc, pg, ctx);
    const scope = `.p${pi} `; const sc = (txt) => txt.replace(/(^|\})([.][A-Za-z0-9]+)/g, (m, a, b) => a + scope + b);
    const own = { d: [], t: [], m: [], x: [] }; for (const x of r.rules) own[x.dev].push(sc(x.text)); allRules.push(own);
    const title = esc(pg.seoTitle || pg.title) + (pg.slug === "index" || (pg.seoTitle || pg.title) === doc.site.name ? "" : " — " + esc(doc.site.name)), url = base ? base + pathOf(pg.slug) : "";
    const html = `<!doctype html>\n<html lang="${doc.site.lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>${pg.desc ? `<meta name="description" content="${esc(pg.desc)}">` : ""}${url ? `<link rel="canonical" href="${esc(url)}"><meta property="og:url" content="${esc(url)}">` : ""}<meta property="og:title" content="${esc(pg.seoTitle || pg.title)}">${pg.desc ? `<meta property="og:description" content="${esc(pg.desc)}">` : ""}<meta property="og:type" content="website"><meta name="theme-color" content="${esc(th.primary)}">${ogImage(r.firstSrc, base)}${jsonLd(doc, url)}<link rel="stylesheet" href="/assets/site.css"></head><body class="p${pi}" style="background:${esc(cleanColor(pg.bg) || th.bg)}"><a class="skip" href="#main">${esc(T.skip)}</a>${pg.header !== false ? hdr : ""}<main id="main">${r.body}</main>${pg.footer !== false ? ftr : ""}</body></html>\n`;
    if (html.length > MAX_PAGE) throw new CoreError("page_too_large", "ناتج الصفحة أكبر من الحد", { page: pg.slug, bytes: html.length });
    const f = fileOf(pg.slug); if (used.has(f)) throw new CoreError("bad_document", "تعارض مسارات", { path: f }); used.add(f); files.set(f, enc.encode(html));
  });
  const cssText = BASE_CSS(th, font) + "\n" + allRules.map((o) => o.d.join("\n")).join("\n") + `\n@media(min-width:1600px){${allRules.map((o) => o.x.join("")).join("")}}\n@media(max-width:1024px){${allRules.map((o) => o.t.join("")).join("")}}\n@media(max-width:720px){${allRules.map((o) => o.m.join("")).join("")}.in{gap:14px}section{padding:32px 16px}}\n`;
  files.set("assets/site.css", enc.encode(cssText));
  if (report.pbPages) files.set("assets/fonts/cairo-arabic.woff2", FONT_FILE);
  files.set("404.html", enc.encode(`<!doctype html><html lang="${doc.site.lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>404 — ${esc(doc.site.name)}</title><link rel="stylesheet" href="/assets/site.css"></head><body><section><div class="in"><div class="col"><h1>404</h1><p>${T.nf}</p><p><a href="/">${T.back}</a></p></div></div></section></body></html>\n`));
  files.set("robots.txt", enc.encode(`User-agent: *\nAllow: /\n${base ? `Sitemap: ${base}/sitemap.xml\n` : ""}`));
  if (base) files.set("sitemap.xml", enc.encode(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${doc.pages.map((p) => `<url><loc>${esc(base + pathOf(p.slug))}</loc></url>`).join("\n")}\n</urlset>\n`));
  { const sizes = [...files].filter(([f]) => f.endsWith(".html") && f !== "404.html").map(([f, b]) => ({ file: f, bytes: b.length })), css = files.get("assets/site.css")?.length || 0, largest = sizes.reduce((a, b) => (b.bytes > a.bytes ? b : a), { file: "", bytes: 0 });
      report.budget = { ...PERF_BUDGET, measured: { largestHtml: largest, cssBytes: css, jsBytes: 0 }, exceeded: [...(largest.bytes > PERF_BUDGET.pageHtmlBytes ? ["pageHtml:" + largest.file] : []), ...(css > PERF_BUDGET.cssBytes ? ["css"] : [])] }; }
  report.unsupportedTotal = report.dropped.length; report.dropped = report.dropped.slice(0, 200); report.files = files.size; report.bytes = [...files.values()].reduce((a, b) => a + b.length, 0); report.assetRefs = [...report.assetRefs];
  return { files, report, doc };
}
