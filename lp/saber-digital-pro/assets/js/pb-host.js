/* مضيف «مطوّر الصفحات» داخل SABYOR: يوفّر للمحرّر (النسخة الحرفية مجلد vendor/pb في النواة) العقد الذي كان يجده في لوحة المتجر الأصلية،
   لكن فوق Customer API لمنصة Core بدل مستودع GitHub:
     GH.getFile/putFile      ← صفحات المستند (assets/pages/<slug>.json ↔ صفحة في SiteDocument، الحفظ بعملية replace_page مع baseRev)
     Admin.prepareImage/commitImage ← تصغير الصورة في المتصفح + رفعها إلى /site/media باسم من بصمة محتواها (المسار يُعرف قبل الرفع)
     SitePreview             ← نافذة معاينة (حاسوب/لوحي/هاتف)
   النشر الفعلي (HTML النهائي) يتم في الخادم بالمحرّك نفسه عند «نشر» من لوحة الموقع؛ كتابة lp/<slug>/index.html من المحرّر تُقبَل وتُهمَل عمداً.
   لا شيء هنا خاص بمتجر أليسوم. يُحمَّل قبل ملفات المحرّر. */
(function () {
  "use strict";
  var enc = new TextEncoder();
  var S = { call: null, project: "", doc: null, rev: 0, base: "", media: {}, listeners: [], alias: "home" };
  /* صفحة الموقع الرئيسية في Core تحمل slug «index» وملفها assets/pages/index.json يتصادم مع فهرس صفحات المحرّر (الاسم نفسه)؛ فيراها المحرّر باسم بديل ثابت ويُعاد الاسم عند الحفظ. */
  function toCore(slug) { return slug === S.alias ? "index" : slug; }
  function fromCore(slug) { return slug === "index" ? S.alias : slug; }
  function pickAlias(doc) { var taken = {}; (doc ? doc.pages : []).forEach(function (p) { taken[p.slug] = 1; }); var a = "home", n = 1; while (taken[a]) a = "home-" + (++n); return a; }
  function err(code, status, extra) { var e = new Error(code); e.status = status || 0; e.code = code; if (extra) e.info = extra; return e; }
  function b64enc(str) { return btoa(unescape(encodeURIComponent(str))); }
  function b64dec(b64) { return decodeURIComponent(escape(atob(String(b64 || "").replace(/\n/g, "")))); }
  function pageOf(slug) { var d = S.doc; if (!d) return null; for (var i = 0; i < d.pages.length; i++) if (d.pages[i].slug === slug) return d.pages[i]; return null; }
  function toast(m) { try { if (window.PBApp && window.PBApp.toast) window.PBApp.toast(m); } catch (e) { /* لا شيء */ } }

  /* ───── الإعدادات التي يقرؤها المحرّر (بلا متجر: لا منتجات ولا أقسام) ───── */
  window.CONFIG = window.CONFIG || { VERSION: "sabyor", SITE: { productPrefix: "", domain: "" }, BACKEND: "sabyor-core" };
  window.SITE_CFG = window.SITE_CFG || { name: "", domain: "", waNumber: "" };
  window.PHPAPI = { on: function () { return false; } };      // المسار الأحادي: ملف بملف عبر GH (لا إيداع مجمّع GitHub)

  /* ───── GH: نظام ملفات افتراضي فوق مستند الموقع ───── */
  var GH = {
    cfg: function () { return { token: "", owner: "", repo: "", branch: "" }; },      // token فارغ ⇒ commitMany يرجع false فيعمل المحرّر مسار الملف الواحد
    getFile: function (path) {
      path = String(path || "");
      var m = /^assets\/pages\/([a-z0-9\u0600-\u06ff-]+)\.json$/.exec(path);
      if (path === "assets/pages/index.json") {
        var rows = (S.doc ? S.doc.pages : []).map(function (p) { return { slug: fromCore(p.slug), thumb: "", title: p.title, updated: "", live: true }; });
        return Promise.resolve({ sha: "r" + S.rev, path: path, content: b64enc(JSON.stringify(rows)) });
      }
      if (m && m[1] !== "media" && m[1] !== "index") { var p = pageOf(toCore(m[1])); if (p) { var cp = JSON.parse(JSON.stringify(p)); cp.slug = m[1]; return Promise.resolve({ sha: "r" + S.rev, path: path, content: b64enc(JSON.stringify(cp)) }); } }
      if (path === "assets/pages/media.json") { var v = null; try { v = localStorage.getItem("sabyor_pb_media_" + S.project); } catch (e) { v = null; } if (v) return Promise.resolve({ sha: "m1", path: path, content: b64enc(v) }); }
      return Promise.reject(err("not_found", 404));
    },
    putFile: function (path, b64, sha, msg) {
      path = String(path || "");
      if (/^lp\//.test(path) || path === "assets/pages/index.json") return Promise.resolve({ content: { sha: "r" + S.rev } });      // الصفحة تُصرَّف في الخادم عند النشر
      if (path === "assets/pages/media.json") { try { localStorage.setItem("sabyor_pb_media_" + S.project, b64dec(b64)); } catch (e) { /* ممتلئ */ } return Promise.resolve({ content: { sha: "m1" } }); }
      var m = /^assets\/pages\/([a-z0-9\u0600-\u06ff-]+)\.json$/.exec(path);
      if (!m) return Promise.reject(err("bad_path", 400));
      var page; try { page = JSON.parse(b64dec(b64)); } catch (e) { return Promise.reject(err("bad_json", 400)); }
      var cs = toCore(m[1]), ops = [], exists = !!pageOf(cs);
      if (!exists) ops.push({ op: "add_page", slug: cs, title: String(page.title || cs) });
      ops.push({ op: "replace_page", page: cs, with: page });
      return S.call("PATCH", "/v1/projects/" + S.project + "/site", { ops: ops, baseRev: S.rev }).then(function (v) {
        S.doc = v.doc; S.rev = v.rev; S.listeners.forEach(function (f) { try { f(v); } catch (e) { /* لا شيء */ } });
        return { content: { sha: "r" + S.rev } };
      });
    }
  };
  window.GH = GH;

  /* ───── الصور: تصغير في المتصفح ثم رفع؛ الاسم = بصمة البايتات (يطابق ما يحسبه Core) فيُعرف المسار قبل الرفع ───── */
  function sha16(blob) { return blob.arrayBuffer().then(function (ab) { return crypto.subtle.digest("SHA-256", ab); }).then(function (d) { var h = ""; new Uint8Array(d).forEach(function (b) { h += ("0" + b.toString(16)).slice(-2); }); return h.slice(0, 16); }); }
  function canvasBlob(img, w, h, type, q) { var c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").drawImage(img, 0, 0, w, h); return new Promise(function (res) { c.toBlob(res, type, q); }); }
  function prepareImage(file, folder, prefix, opt) {
    opt = opt || {}; var max = +opt.max || 2000, q = opt.q || 0.85;
    return createImageBitmap(file).then(function (bm) {
      var k = Math.min(1, max / Math.max(bm.width, bm.height)), w = Math.max(1, Math.round(bm.width * k)), h = Math.max(1, Math.round(bm.height * k));
      return canvasBlob(bm, w, h, "image/webp", q).then(function (b) { return b && b.type === "image/webp" ? b : canvasBlob(bm, w, h, "image/png"); });
    }).then(function (blob) {
      var ext = blob.type === "image/webp" ? "webp" : "png";
      return sha16(blob).then(function (h) { return { path: "assets/img/pages/m" + h + "." + ext, blob: blob, ext: ext }; });
    });
  }
  function commitImage(p) {
    if (!S.call) return Promise.reject(err("not_ready", 0));
    return p.blob.arrayBuffer().then(function (ab) { return S.call("PUT", "/v1/projects/" + S.project + "/site/media", undefined, new Uint8Array(ab)); }).then(function (r) {
      if (r && r.path && r.path !== p.path) throw err("media_path_mismatch", 500, { expected: p.path, got: r.path });
      return r;
    });
  }
  function blobToBase64(blob) { return new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { res(String(fr.result).split(",")[1] || ""); }; fr.onerror = function () { res(""); }; fr.readAsDataURL(blob); }); }

  /* ───── Admin: ما يستعمله المحرّر فقط (كل ما يخص المنتجات/المتجر فارغ) ───── */
  window.Admin = {
    products: [], collections: [], categories: {}, localImg: {},
    prepareImage: prepareImage, commitImage: commitImage, blobToBase64: blobToBase64,
    uploadImageFile: function (file, folder, prefix, opt) { return prepareImage(file, folder, prefix, opt).then(function (p) { window.Admin.localImg[p.path] = URL.createObjectURL(p.blob); return commitImage(p).then(function () { return p.path; }); }); },
    tab: function () { }, publishDataJs: function () { return Promise.resolve(); }, renderProducts: function () { }, renderAll: function () { },
    checkout: null, allDeliveryCompanies: function () { return []; }, enabledCompanyKeys: function () { return []; }
  };

  /* ───── SitePreview: معاينة بحجم الجهاز ───── */
  var pv = null;
  function pvClose() { if (pv) { pv.remove(); pv = null; } }
  function pvOpen(src, o) {
    pvClose(); o = o || {};
    var w = document.createElement("div"); w.id = "sbr-preview"; w.setAttribute("role", "dialog"); w.style.cssText = "position:fixed;inset:0;z-index:100050;background:#0b1210;display:flex;flex-direction:column;font-family:inherit";
    var bar = document.createElement("div"); bar.style.cssText = "display:flex;gap:8px;align-items:center;padding:8px 12px;background:#10211a;color:#f1f5f2;flex-wrap:wrap";
    var ttl = document.createElement("b"); ttl.textContent = o.title || ""; ttl.style.marginInlineEnd = "auto"; bar.appendChild(ttl);
    var fr = document.createElement("iframe"); fr.style.cssText = "border:0;background:#fff;flex:1;align-self:center;width:100%;max-width:100%;transition:max-width .2s"; fr.setAttribute("title", o.title || "preview");
    function btn(label, fn) { var b = document.createElement("button"); b.type = "button"; b.textContent = label; b.style.cssText = "background:#1d3a2c;color:#f1f5f2;border:1px solid #2d5a44;border-radius:10px;padding:6px 12px;cursor:pointer;font:inherit"; b.onclick = fn; bar.appendChild(b); return b; }
    [["▭ 100%", "100%"], ["▯ 820", "820px"], ["▯ 390", "390px"]].forEach(function (d) { btn(d[0], function () { fr.style.maxWidth = d[1]; }); });
    if (o.edit) btn(o.editLabel || "←", function () { o.edit(); });
    btn("✕", pvClose);
    w.appendChild(bar); w.appendChild(fr); document.body.appendChild(w); pv = w;
    if (o.html !== undefined) fr.srcdoc = o.html; else fr.src = src;
  }
  window.SitePreview = { openHtml: function (html, o) { pvOpen(null, Object.assign({}, o, { html: html })); }, openUrl: function (u, o) { pvOpen(u, o); }, close: pvClose };

  /* ───── الربط بالمشروع ───── */
  window.PBHost = {
    /** call(method, path, body, raw) كما في portal-web.js. doc/rev من GET /site. */
    attach: function (o) {
      S.call = o.call; S.project = o.project; S.doc = o.doc; S.rev = o.rev; S.base = o.base || ""; S.alias = pickAlias(o.doc);
      window.SITE_CFG.name = (o.doc && o.doc.site && o.doc.site.name) || ""; window.SITE_CFG.waNumber = (o.doc && o.doc.site && o.doc.site.contact && o.doc.site.contact.whatsapp) || "";
    },
    /** اسم الصفحة كما يراه المحرّر (الرئيسية «index» ← بديل) وعكسه. */
    editorSlug: fromCore, coreSlug: toCore,
    onSaved: function (f) { S.listeners.push(f); },
    state: function () { return { rev: S.rev, doc: S.doc, project: S.project }; },
    /** يجلب صور المشروع المرفوعة سابقاً كروابط blob ليراها المحرّر (الطلبات تحتاج ترويسة التوثيق فلا تصلح روابط <img> المباشرة). */
    loadMedia: function () {
      return S.call("GET", "/v1/projects/" + S.project + "/site/media").then(function (l) {
        return Promise.all((l.files || []).slice(0, 150).map(function (f) {
          return S.call("GET", "/v1/projects/" + S.project + "/site/media/" + f.name).then(function (r) { var bin = atob(r.base64), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); window.Admin.localImg[f.path] = URL.createObjectURL(new Blob([u], { type: r.type })); }, function () { });
        }));
      });
    },
    setRev: function (rev, doc) { S.rev = rev; if (doc) S.doc = doc; }
  };
})();
