/* Sabyor — SABYOR Web Workspace (account/web/) ولوحة الموقع الواحد (account/website/?id=): واجهة العميل التشغيلية فوق Customer API الحقيقي لـPlatform Core.
   - Workspace: مواقعي | إنشاء موقع | استيراد موقع (WordPress) | الحساب والفوترة. لوحة الموقع: 11 قسماً منفصلة عن Workspace.
   - لا وظائف وهمية: كل زر يستدعي نقطة موجودة فعلاً في Core؛ ما لا نقطة له يُعرض بحالة «غير متاح بعد» نصاً بلا زر.
   - الرمز: جلسة العميل نفسها (Authorization: Bearer) إلى عنوان meta sabyor-core؛ DOM بـtextContent فقط (لا innerHTML ببيانات). */
(function () {
  "use strict";
  var A = window.SabyorAuth, doc = document, NS = "http://www.w3.org/2000/svg";
  if (!A) return;
  var root = doc.getElementById("web-app"); if (!root) return;
  var KIND = root.getAttribute("data-web") === "site" ? "site" : "ws";
  var CORE = String(A.meta("sabyor-core") || "").replace(/\/+$/, "");
  var SLUG_RE = /^[a-z0-9][a-z0-9-]{2,62}$/;
  var TEMPLATES = ["landing", "store", "services", "restaurant"];

  function t(path, vars) {
    var s = A.tr("web." + path) || "";
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split("%" + k).join(String(vars[k])); });
    return s;
  }
  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function ico(name, cls) {
    var s = doc.createElementNS(NS, "svg"), u = doc.createElementNS(NS, "use");
    s.setAttribute("class", "wi" + (cls ? " " + cls : "")); s.setAttribute("aria-hidden", "true"); s.setAttribute("focusable", "false");
    u.setAttribute("href", "#" + (/^(up|down|trash|phone|desk|undo|spark|send|refresh|copy|edit|page|upload|image|brush|mail|users|history|card|wand|tpl|blank|wp|zip|code|db)$/.test(name) ? "b-" : "w-") + name); s.appendChild(u); return s;
  }
  function button(label, cls, icon, onclick) {
    var b = el("button", "btn " + (cls || "sec")); b.type = "button";
    if (icon) b.appendChild(ico(icon)); b.appendChild(el("span", "", label)); if (onclick) b.addEventListener("click", onclick); return b;
  }
  function link(label, href, cls, icon, ext) {
    var a = el("a", "btn " + (cls || "sec")); a.href = href; if (icon) a.appendChild(ico(icon)); a.appendChild(el("span", "", label));
    if (ext) { a.target = "_blank"; a.rel = "noopener noreferrer"; } return a;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  function confirmAsk(text) { try { return window.confirm(text); } catch (e) { return false; } }
  function sleep(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function slugify(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 63); }
  function url(id, rest) { return String(A.meta("sabyor-url-" + id) || "") + (rest || ""); }
  function mount(node) { clear(root); root.appendChild(node); root.setAttribute("aria-busy", "false"); }
  function pill(text, tone) { return el("span", "ws-pill t-" + tone, text); }
  function help(text) { return el("p", "bld-help", text); }
  function card(title) { var c = el("section", "bld-card2"); if (title) c.appendChild(el("h3", "", title)); return c; }
  function field(id, label, control, hint) {
    var w = el("div", "bld-f"), l = el("label", "", label); l.setAttribute("for", id); control.id = id; w.appendChild(l); w.appendChild(control);
    if (hint) { var h = el("p", "bld-help", hint); h.id = id + "-h"; control.setAttribute("aria-describedby", h.id); w.appendChild(h); } return w;
  }
  function input(type, value, max) { var i = el("input"); i.type = type || "text"; i.value = value || ""; if (max) i.maxLength = max; i.autocomplete = "off"; i.spellcheck = false; return i; }
  function textarea(value, rows, max) { var i = el("textarea"); i.value = value || ""; i.rows = rows || 3; if (max) i.maxLength = max; return i; }
  function state(kind, icon, title, text, action) {
    var s = el("div", "ws-state" + (kind ? " " + kind : "")), r = el("div", "ring"); r.appendChild(ico(icon || "store")); s.appendChild(r);
    s.appendChild(el("h3", "", title)); if (text) s.appendChild(el("p", "", text)); if (action) s.appendChild(action); return s;
  }
  function loading(into) { var w = el("div", "ws-skel"); w.appendChild(el("i")); w.appendChild(el("i")); w.setAttribute("role", "status"); w.appendChild(el("span", "sr", t("loading"))); if (into) { clear(into); into.appendChild(w); } else { mount(w); root.setAttribute("aria-busy", "true"); } }
  var flashBox = null;
  function flash(text, kind) {
    if (!flashBox || !flashBox.isConnected) return;
    clear(flashBox); if (!text) { flashBox.hidden = true; return; }
    flashBox.className = "bld-flash " + (kind || "bad"); flashBox.hidden = false; flashBox.textContent = text; flashBox.scrollIntoView && flashBox.scrollIntoView({ block: "nearest" });
  }
  function bdi(text) { var b = el("bdi", "", text); b.setAttribute("dir", "ltr"); return b; }

  /* ───── شبكة ───── */
  function apiErr(code, status, info) { var e = new Error(code); e.code = code; e.status = status || 0; e.info = info || null; return e; }
  function errText(e) { var c = e && e.code ? String(e.code) : "generic"; return A.tr("builder.err." + c) || A.tr("web.err." + c) || t("err.generic"); }
  function call(method, path, body, raw) {
    return A.session().then(function (s) {
      if (!s) { A.goLogin(); throw apiErr("unauthorized", 401); }
      var o = { method: method, headers: { "Authorization": "Bearer " + s.access_token }, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" };
      if (raw !== undefined) { o.headers["Content-Type"] = "application/octet-stream"; o.body = raw; }
      else if (body !== undefined) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
      return fetch(CORE + path, o).then(function (r) {
        return r.text().then(function (txt) {
          var j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = null; }
          if (r.ok) return j;
          var er = j && j.error ? j.error : {}, code = String(er.code || "http_" + r.status);
          if (r.status === 401) A.goLogin();
          throw apiErr(code, r.status, er);
        });
      }, function () { throw apiErr("network", 0); });
    });
  }
  function P(id, rest) { return "/v1/projects/" + encodeURIComponent(id) + (rest || ""); }
  function failScreen(e, retry) { var a = el("div", "bld-actions"); a.appendChild(button(t("retry"), "primary", "refresh", retry)); mount(state("bad", "alert", errText(e), "", a)); }
  function siteOrNull(id) { return call("GET", P(id, "/site")).then(null, function (e) { if (e.code === "site_not_found") return null; throw e; }); }
  function siteState(s) {
    if (!s) return { label: t("st.nosite"), tone: "mute", key: "draft" };
    var st = s.status || {};
    if (st.publishedRev == null) return { label: t("st.draft"), tone: "mute", key: "draft" };
    return st.dirty ? { label: t("st.changed"), tone: "warn", key: "changed" } : { label: t("st.published"), tone: "ok", key: "published" };
  }
  function liveUrl(id, st) {
    var pubs = (st && st.publishes) || []; if (!pubs.length || !pubs[pubs.length - 1].jobId) return Promise.resolve("");
    return call("GET", P(id, "/jobs/" + encodeURIComponent(pubs[pubs.length - 1].jobId))).then(function (r) {
      var u = r && r.job && r.job.result && r.job.result.url; return u && /^https:\/\/[a-z0-9.-]+(:\d+)?(\/.*)?$/i.test(u) ? u : "";
    }, function () { return ""; });
  }
  function liveLink(u) { var a = el("a", "bld-url"); a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer"; a.setAttribute("data-live-url", ""); a.appendChild(ico("ext")); a.appendChild(bdi(u.replace(/^https:\/\//, ""))); return a; }
  function chips(items, current, onPick, label) {
    var g = el("div", "bld-chips"); g.setAttribute("role", "group"); g.setAttribute("aria-label", label);
    items.forEach(function (it) {
      var c = el("button", "chip bld-chip", it.label); c.type = "button"; c.setAttribute("aria-pressed", it.v === current ? "true" : "false");
      c.addEventListener("click", function () { onPick(it.v); Array.prototype.forEach.call(g.children, function (x) { x.setAttribute("aria-pressed", x === c ? "true" : "false"); }); }); g.appendChild(c);
    }); return g;
  }
  function head(title, sub) {
    var w = el("div", "bld-wrap"); w.appendChild(el("h2", "web-h2", title)); if (sub) w.appendChild(help(sub));
    flashBox = el("p", "bld-flash"); flashBox.hidden = true; flashBox.setAttribute("role", "alert"); w.appendChild(flashBox); return w;
  }

  /* ═════════ Workspace ═════════ */
  var WS_TABS = ["home", "create", "import", "sites", "account"], WS_ICO = { home: "home", create: "plus", import: "upload", sites: "grid", account: "card" };
  function hashOf() { return String(location.hash || "").replace("#", ""); }
  function wsTab() { var h = hashOf(); return WS_TABS.indexOf(h) >= 0 ? h : "home"; }
  function dataHref(k) { return root.getAttribute("data-" + k) || ""; }
  function navItem(href, icon, label, active) { var a = el("a", "web-nav"); a.href = href; a.appendChild(ico(icon)); a.appendChild(el("span", "", label)); if (active) a.setAttribute("aria-current", "page"); return a; }
  function appShell(items, body, promo, label) {
    var w = el("div", "webapp"), side = el("aside", "web-side"), nav = el("nav", "web-navs"); nav.setAttribute("aria-label", label || t("ws.title"));
    items.forEach(function (n) { nav.appendChild(n); }); side.appendChild(nav); if (promo) side.appendChild(promo); w.appendChild(side); w.appendChild(body); return w;
  }
  function promoCard() {
    var h = dataHref("services"); if (!h) return null; var a = el("a", "web-promo"); a.href = h; a.appendChild(ico("spark")); a.appendChild(el("b", "", t("ws.promo.title"))); a.appendChild(el("span", "web-promo-go", t("ws.promo.cta"))); return a;
  }
  function showWs() {
    if (!CORE) { mount(state("", "alert", t("ws.notConfigured"))); return; }
    var cur = wsTab(), body = el("div", "web-main"); body.setAttribute("data-view", cur);
    var items = WS_TABS.map(function (k) { var a = navItem("#" + k, WS_ICO[k], t("ws.nav." + k), k === cur); a.setAttribute("data-nav", k); return a; });
    items.push(navItem(url("account"), "gear", t("ws.nav.settings"), false)); items.push(navItem(url("account") + "#support", "help", t("ws.nav.help"), false));
    mount(appShell(items, body, promoCard())); loading(body);
    var done = function (n) { clear(body); body.appendChild(n); }, bad = function (e) { done(state("bad", "alert", errText(e))); };
    if (cur === "create") done(wsCreate());
    else if (cur === "import") done(wsImport());
    else if (cur === "account") wsAccount().then(done, bad);
    else loadItems().then(function (items2) { done(cur === "home" ? viewHome(items2) : viewSites(items2)); }, bad);
  }
  function dashHref(id, tab) { return url("website") + "?id=" + encodeURIComponent(id) + (tab ? "#" + tab : ""); }
  function builderHref(id, pg, tab) { return url("builder") + "?site=" + encodeURIComponent(id) + (pg ? "&page=" + encodeURIComponent(pg) : "") + (tab ? "&tab=" + tab : ""); }
  function editorHref(id, pg) { return url("editor") + "?id=" + encodeURIComponent(id) + "&page=" + encodeURIComponent(pg || "index"); }      // المحرّر الحقيقي (pb)
  function safeColor(c, d) { return /^#[0-9a-f]{3,8}$/i.test(String(c || "")) ? c : d; }
  function when(ts) {
    var d = Number(ts) || Date.parse(ts); if (!d) return "";
    try {
      var rtf = new Intl.RelativeTimeFormat(A.meta("sabyor-lang") || doc.documentElement.lang || "en", { numeric: "auto" }), df = Math.round((d - Date.now()) / 1000), ab = Math.abs(df);
      return ab < 3600 ? rtf.format(Math.round(df / 60), "minute") : ab < 86400 ? rtf.format(Math.round(df / 3600), "hour") : rtf.format(Math.round(df / 86400), "day");
    } catch (e) { return ""; }
  }
  function liveFromJobs(id) {
    return call("GET", P(id, "/jobs")).then(function (r) {
      var js = (r.jobs || []).filter(function (j) { return j.status === "succeeded" && j.result && j.result.url; }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
      var u = js.length ? js[0].result.url : ""; return /^https:\/\/[a-z0-9.-]+(:\d+)?(\/.*)?$/i.test(u) ? u : "";
    }, function () { return ""; });
  }
  function loadItems() {
    return call("GET", "/v1/projects").then(function (r) {
      var ps = (r.projects || []).slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
      return Promise.all(ps.map(function (p) {
        return siteOrNull(p.id).then(function (s) {
          if (s) return { p: p, s: s, st: siteState(s) };
          return call("GET", P(p.id, "/versions")).then(function (v) { return (v.versions || []).some(function (x) { return x.live; }); }, function () { return false; }).then(function (live) {
            return { p: p, s: null, imported: true, st: live ? { label: t("st.published"), tone: "ok", key: "published" } : { label: t("card.empty"), tone: "mute", key: "draft" } };
          });
        });
      }));
    });
  }
  function siteCard(it) {
    var li = el("li", "web-sc"), th = el("div", "web-sc-th"), theme = it.s && it.s.doc && it.s.doc.site && it.s.doc.site.theme || {};
    li.setAttribute("data-site-id", it.p.id); th.style.background = "linear-gradient(135deg," + safeColor(theme.primary, "#1d7a4f") + "," + safeColor(theme.bg, "#0d1a14") + ")";
    th.appendChild(el("b", "", String(it.p.name || it.p.id).trim().charAt(0).toUpperCase())); th.appendChild(pill(it.st.label, it.st.tone)); li.appendChild(th);
    var bd = el("div", "web-sc-bd"); bd.appendChild(el("h3", "", it.p.name));
    var dom = el("p", "web-sc-dom"); dom.appendChild(bdi(it.p.id)); bd.appendChild(dom);
    var upd = it.s && it.s.updatedAt ? when(it.s.updatedAt) : ""; var meta = el("p", "web-sc-meta", upd ? t("card.updated", { when: upd }) : it.imported ? t("card.imported") : ""); bd.appendChild(meta);
    var acts = el("div", "bld-actions"); acts.appendChild(link(t("card.manage"), dashHref(it.p.id), "primary", "grid")); if (it.s) acts.appendChild(link(t("card.edit"), builderHref(it.p.id), "line", "edit")); bd.appendChild(acts); li.appendChild(bd);
    (it.s && it.s.status && it.s.status.publishedRev != null ? liveUrl(it.p.id, it.s.status) : it.imported && it.st.key === "published" ? liveFromJobs(it.p.id) : Promise.resolve("")).then(function (u) {
      if (u) { dom.textContent = ""; var a = liveLink(u); dom.appendChild(a); } else if (!it.imported) { dom.textContent = ""; dom.appendChild(doc.createTextNode(t("card.notPublished"))); }
    });
    return li;
  }
  function viewHome(items) {
    var w = el("div", "web-wrap"), hero = el("div", "web-hero"), r = el("div", "ring"); r.appendChild(ico("store")); hero.appendChild(r);
    var tx = el("div"); tx.appendChild(el("h2", "web-h1", t("ws.welcome"))); tx.appendChild(help(t("ws.welcomeSub"))); hero.appendChild(tx); w.appendChild(hero);
    if (!items.length) {
      var c = card(t("ws.first.title")); c.setAttribute("data-first", ""); c.appendChild(help(t("ws.first.text")));
      var ol = el("ol", "web-steps"); ["s1", "s2", "s3"].forEach(function (k, i) { var li = el("li"); li.appendChild(el("i", "", String(i + 1))); li.appendChild(el("span", "", t("ws.first." + k))); ol.appendChild(li); }); c.appendChild(ol);
      var a = el("div", "bld-actions"); a.appendChild(link(t("ws.first.title"), "#create", "primary", "plus")); a.appendChild(link(t("ws.nav.import"), "#import", "line", "upload")); c.appendChild(a); w.appendChild(c); return w;
    }
    var bigs = el("div", "web-bigs");
    [["create", "plus", "lime"], ["import", "upload", "dark"]].forEach(function (b) {
      var a = el("a", "web-big " + b[2]); a.href = "#" + b[0]; a.appendChild(ico(b[1])); a.appendChild(el("b", "", t("ws.big." + b[0]))); a.appendChild(el("span", "", t("ws.big." + b[0] + "D"))); bigs.appendChild(a);
    }); w.appendChild(bigs);
    var hd = el("div", "web-sec"); hd.appendChild(el("h3", "", t("ws.mine") + " (" + items.length + ")")); hd.appendChild(link(t("ws.viewAll"), "#sites", "sec", "chevi")); w.appendChild(hd);
    var ul = el("ul", "web-grid"); ul.setAttribute("data-sites", ""); items.slice(0, 6).forEach(function (it) { ul.appendChild(siteCard(it)); }); w.appendChild(ul); return w;
  }
  function viewSites(items) {
    var w = head(t("ws.mine") + " (" + items.length + ")", t("ws.sub"));
    if (!items.length) { var a = el("div", "bld-actions"); a.appendChild(link(t("ws.first.title"), "#create", "primary", "plus")); w.appendChild(state("", "store", t("sites.empty"), t("sites.emptyText"), a)); return w; }
    var q = input("search", "", 80); q.placeholder = t("ws.search"); q.setAttribute("aria-label", t("ws.search")); q.setAttribute("data-search", ""); var fl = "all", ul = el("ul", "web-grid"), none = help(t("ws.noMatch"));
    ul.setAttribute("data-sites", ""); none.hidden = true;
    var bar = el("div", "web-bar"); bar.appendChild(q); bar.appendChild(chips(["all", "published", "draft", "changed"].map(function (k) { return { v: k, label: t("ws.f." + k) }; }), fl, function (v) { fl = v; apply(); }, t("ws.mine"))); w.appendChild(bar);
    var cards = items.map(function (it) { var li = siteCard(it); ul.appendChild(li); return { it: it, li: li }; });
    function apply() {
      var s = q.value.trim().toLowerCase(), n = 0;
      cards.forEach(function (c) { var ok = (fl === "all" || c.it.st.key === fl) && (!s || (c.it.p.name + " " + c.it.p.id).toLowerCase().indexOf(s) >= 0); c.li.hidden = !ok; if (ok) n++; }); none.hidden = n > 0;
    } q.addEventListener("input", apply); w.appendChild(ul); w.appendChild(none); return w;
  }

  function backLink() { return link(t("cr.back"), "#home", "sec", "chevi"); }
  function wsCreate() {
    var w = el("div", "web-wrap"), host = el("div", "web-host"), method = "", lang = A.meta("sabyor-lang") || "en", tpl = "landing";
    flashBox = el("p", "bld-flash"); flashBox.hidden = true; flashBox.setAttribute("role", "alert");
    function stepOne() {
      clear(host); flash(""); host.appendChild(backLink()); host.appendChild(el("h2", "web-h1", t("cr.title"))); host.appendChild(help(t("cr.sub")));
      var cards = el("div", "web-mcs");
      [["ai", "wand"], ["template", "tpl"], ["manual", "blank"]].forEach(function (m) {
        var c = el("article", "web-mc"), r = el("div", "ring"); r.appendChild(ico(m[1])); c.appendChild(r); c.appendChild(el("h3", "", t("cr.m." + m[0]))); c.appendChild(el("p", "", t("cr.m." + m[0] + "_d")));
        var b = button(t("cr.go." + m[0]), "primary", "send", function () { method = m[0]; if (method === "ai") describeStart(); else stepTwo(); }); b.setAttribute("data-v", m[0]); c.appendChild(b); cards.appendChild(c);
      }); host.appendChild(cards);
      var im = el("p", "web-alt", t("cr.importHint") + " "); var a = el("a", "", t("cr.importLink")); a.href = "#import"; im.appendChild(a); host.appendChild(im);
    }
    function describeStart() {
      if (!window.SabyorDescribe) { clear(host); host.appendChild(backLink()); host.appendChild(flashBox); flash(t("err.generic")); return; }
      window.SabyorDescribe.start({ host: host, lang: lang, el: el, button: button, input: input, textarea: textarea, field: field, chips: chips, help: help, card: card, state: state, loading: loading, clear: clear, flash: flash, flashBox: flashBox, ico: ico,
        t: t, call: call, errText: errText, P: P, editorHref: editorHref, slugify: slugify, SLUG_RE: SLUG_RE, onBack: stepOne, onTemplate: function () { method = "template"; stepTwo(); } });
    }
    function stepTwo() {
      clear(host); flash(""); host.appendChild(button(t("cr.change"), "sec", "chevi", stepOne)); host.appendChild(el("h2", "web-h1", t("cr.m." + method))); host.appendChild(help(t("cr.m." + method + "_d"))); host.appendChild(flashBox);
      var form = el("form", "bld-form"), created = null, sending = false, touched = false; form.noValidate = true; form.setAttribute("data-create-form", ""); form.setAttribute("data-method", method);
      var name = input("text", "", 80), addr = input("text", "", 63); addr.setAttribute("dir", "ltr");
      addr.addEventListener("input", function () { touched = true; }); name.addEventListener("input", function () { if (!touched) addr.value = slugify(name.value); });
      form.appendChild(el("h3", "", t("cr.step2"))); form.appendChild(field("web-name", t("cr.name"), name)); form.appendChild(field("web-addr", t("cr.address"), addr, t("cr.addressHelp")));
      var lw = el("div", "bld-f"); lw.appendChild(el("p", "bld-lab", t("cr.lang")));
      lw.appendChild(chips([{ v: "ar", label: "AR" }, { v: "fr", label: "FR" }, { v: "en", label: "EN" }], lang, function (v) { lang = v; }, t("cr.lang"))); form.appendChild(lw);
      if (method === "template") { var tw = el("div", "bld-f"); tw.appendChild(el("p", "bld-lab", t("cr.template"))); tw.appendChild(chips(TEMPLATES.map(function (x) { return { v: x, label: t("cr.tpl." + x) }; }), tpl, function (v) { tpl = v; }, t("cr.template"))); form.appendChild(tw); }
      var submit = button(t("cr.submit"), "primary", "plus"); submit.type = "submit"; form.appendChild(submit);
      form.addEventListener("submit", function (ev) {
        ev.preventDefault(); if (sending) return; flash("");
        var nm = name.value.trim(), id = addr.value.trim().toLowerCase();
        if (!nm) { flash(A.tr("builder.err.bad_request")); name.focus(); return; }
        if (!created && !SLUG_RE.test(id)) { flash(A.tr("builder.err.bad_project")); addr.focus(); return; }
        sending = true; submit.disabled = true; submit.lastChild.textContent = t("cr.creating");
        var body = { source: method, language: lang, name: nm }; if (method === "template") body.template = tpl;
        var step = created ? Promise.resolve() : call("POST", "/v1/projects", { name: nm, id: id }).then(function () { created = id; });
        step.then(function () { return call("POST", P(created, "/site"), body); }).then(function () { location.href = editorHref(created, "index"); }, function (e) {   /* الإنشاء ينتهي في SABYOR Builder للمعاينة والتعديل؛ لوحة الموقع تبقى متاحة من داخله */
          sending = false; submit.disabled = false; submit.lastChild.textContent = t("cr.submit"); if (created) addr.disabled = true; flash(errText(e));
        });
      }); host.appendChild(form);
    }
    w.appendChild(host); stepOne(); return w;
  }

  var IMPORT_SRC = [["url", "link", 1], ["wxr", "wp", 1], ["backup", "zip", 1], ["sql", "db", 1], ["zip", "code", 1], ["github", "code", 0], ["other", "upload", 0]];
  var IMPORT_ACCEPT = { wxr: ".xml,application/xml,text/xml", backup: ".zip,application/zip", sql: ".sql,.txt,text/plain", zip: ".zip,application/zip" };
  function wsImport() {
    var w = el("div", "web-wrap"), host = el("div", "web-host"), out = el("div");
    flashBox = el("p", "bld-flash"); flashBox.hidden = true; flashBox.setAttribute("role", "alert");
    function stepOne() {
      clear(host); clear(out); flash(""); host.appendChild(backLink()); host.appendChild(el("h2", "web-h1", t("im.title"))); host.appendChild(help(t("im.sub")));
      var g = el("div", "web-srcs");
      var caps = String(A.meta("sabyor-core-caps") || "url,wxr,backup,sql,zip").split(",");   // ما تدعمه خدمة المواقع فعلاً؛ غيره يظهر «قريباً» لا زراً معطوباً
      IMPORT_SRC.forEach(function (s0) {
        var s = [s0[0], s0[1], s0[2] && caps.indexOf(s0[0]) >= 0 ? 1 : 0];
        var c = el(s[2] ? "button" : "div", "web-src" + (s[2] ? "" : " off")); c.setAttribute("data-src", s[0]);
        if (s[2]) c.type = "button"; else c.setAttribute("aria-disabled", "true");
        var r = el("div", "ring"); r.appendChild(ico(s[1])); c.appendChild(r); c.appendChild(el("b", "", t("im.src." + s[0]))); c.appendChild(el("span", "", t("im.src." + s[0] + "_d")));
        if (s[2]) c.appendChild(el("i", "web-src-go", t("im.pick"))); else c.appendChild(pill(t("im.soon"), "mute"));
        if (s[2]) c.addEventListener("click", function () { stepTwo(s[0]); }); g.appendChild(c);
      }); host.appendChild(g);
    }
    function stepTwo(kind) {
      clear(host); clear(out); flash(""); host.appendChild(button(t("im.back"), "sec", "chevi", stepOne)); host.appendChild(el("h2", "web-h1", t("im.src." + kind))); host.appendChild(help(t("im.src." + kind + "_d"))); host.appendChild(flashBox);
      var form = el("form", "bld-form"), created = null, busy = false, touched = false; form.noValidate = true; form.setAttribute("data-import-form", ""); form.setAttribute("data-kind", kind);
      var name = input("text", "", 80), addr = input("text", "", 63); addr.setAttribute("dir", "ltr");
      addr.addEventListener("input", function () { touched = true; }); name.addEventListener("input", function () { if (!touched) addr.value = slugify(name.value); });
      form.appendChild(field("im-name", t("im.name"), name)); form.appendChild(field("im-addr", t("im.address"), addr, t("cr.addressHelp")));
      var file = null, site = null;
      if (kind === "url") { site = input("url", "", 500); site.setAttribute("dir", "ltr"); form.appendChild(field("im-url", t("im.url"), site)); }
      else { file = input("file"); file.accept = IMPORT_ACCEPT[kind]; form.appendChild(field("im-file", t("im.fileAny"), file)); }
      var go = button(t("im.go"), "primary", "upload"); go.type = "submit"; form.appendChild(go); if (kind !== "zip") form.appendChild(help(t("im.note")));
      form.addEventListener("submit", function (ev) {
        ev.preventDefault(); if (busy) return; flash(""); clear(out);
        var nm = name.value.trim(), id = addr.value.trim().toLowerCase();
        if (!nm) { flash(A.tr("builder.err.bad_request")); name.focus(); return; }
        if (!created && !SLUG_RE.test(id)) { flash(A.tr("builder.err.bad_project")); addr.focus(); return; }
        if (file && !(file.files && file.files[0])) { flash(A.tr("builder.err.bad_request")); file.focus(); return; }
        if (site && !/^https:\/\/[^\s]+$/i.test(site.value.trim())) { flash(A.tr("builder.err.bad_request")); site.focus(); return; }
        busy = true; go.disabled = true; go.lastChild.textContent = t("im.analyzing");
        var done = function () { busy = false; go.disabled = false; go.lastChild.textContent = t("im.go"); };
        var make = created ? Promise.resolve() : call("POST", "/v1/projects", { name: nm, id: id }).then(function () { created = id; });
        make.then(function () {
          if (kind === "url") return call("POST", P(created, "/wordpress/imports"), { url: site.value.trim() });
          return file.files[0].arrayBuffer().then(function (buf) { return call("PUT", kind === "zip" ? P(created, "/upload") : P(created, "/wordpress/upload?kind=" + kind), undefined, buf); });
        }).then(function (r) { done(); if (kind === "zip") zipReport(out, created, r); else report(out, created, r); }, function (e) {
          done(); if (kind === "zip" && e.status === 422) { flash(t("im.zip.bad")); return; }
          var inf = e && e.info && e.info.details && e.info.details.import; if (inf) { report(out, created, { import: inf, report: null }); return; } flash(errText(e));
        });
      }); host.appendChild(form);
    }
    w.appendChild(host); w.appendChild(out); stepOne(); return w;
  }
  function zipReport(box, id, r) {
    clear(box); var rep = r && r.report || {}, c = card(t("im.zip.report")); c.setAttribute("data-zip-report", "");
    var ul = el("ul", "web-counts"); [[t("im.zip.files", { n: (Array.isArray(rep.files) ? rep.files.length : rep.files && typeof rep.files === "object" ? (rep.files.count != null ? rep.files.count : Object.keys(rep.files).length) : Number(rep.files) || 0) }), ""], [t("im.zip.risks", { n: (rep.risks || []).length }), ""]].forEach(function (x) { var li = el("li"); li.appendChild(el("span", "", x[0])); ul.appendChild(li); }); c.appendChild(ul);
    var jobBox = el("div"), pub = button(t("im.zip.publish"), "primary", "send", function () {
      pub.disabled = true; pub.lastChild.textContent = t("im.zip.publishing"); flash("");
      call("POST", P(id, "/deployments"), { env: "production", uploadId: r.uploadId, subdomain: id }).then(function (j) { return track(id, j.job.id, jobBox); }).then(function (job) {
        if (job.status !== "succeeded") { pub.disabled = false; pub.lastChild.textContent = t("im.zip.publish"); flash(t("pu.job.failed")); return; }
        clear(pub.parentNode); c.appendChild(el("p", "bld-ok", t("im.zip.done"))); var a = el("div", "bld-actions");
        var u = job.result && job.result.url; if (u && /^https:\/\//i.test(u)) a.appendChild(liveLink(u)); a.appendChild(link(t("im.open"), dashHref(id), "primary", "grid")); c.appendChild(a);
      }, function (e) { pub.disabled = false; pub.lastChild.textContent = t("im.zip.publish"); flash(errText(e)); });
    }); pub.setAttribute("data-zip-publish", ""); var acts = el("div", "bld-actions"); acts.appendChild(pub); c.appendChild(jobBox); c.appendChild(acts); box.appendChild(c);
  }
  function report(box, id, r) {
    clear(box); var imp = r && r.import || {}, sm = imp.summary || {}, c = card(t("im.report")); c.setAttribute("data-import-report", "");
    var tone = sm.status === "success" ? "ok" : sm.status === "failed" ? "bad" : "warn"; var top = el("div", "bld-card-top"); top.appendChild(pill(t("im.s." + (sm.status || "failed")), tone)); c.appendChild(top);
    var ul = el("ul", "web-counts"); ["imported", "partial", "skipped", "failed"].forEach(function (k) { var li = el("li"); li.appendChild(el("b", "", String(sm[k] == null ? 0 : sm[k]))); li.appendChild(el("span", "", t("im.n." + k))); ul.appendChild(li); }); c.appendChild(ul);
    if (sm.pages != null) c.appendChild(help(t("im.pages", { n: sm.pages })));
    var acts = el("div", "bld-actions");
    if (imp.status === "ready") {
      var ap = button(t("im.approve"), "primary", "send", function () {
        if (sm.status !== "success" && !confirmAsk(t("im.ackPartial"))) return; ap.disabled = true; ap.lastChild.textContent = t("im.approving");
        call("POST", P(id, "/wordpress/imports/" + encodeURIComponent(imp.id) + "/approve"), { acknowledgePartial: sm.status !== "success" }).then(function () {
          clear(acts); c.appendChild(el("p", "bld-ok", t("im.done"))); acts.appendChild(link(t("im.open"), dashHref(id), "primary", "grid")); c.appendChild(acts);
        }, function (e) { ap.disabled = false; ap.lastChild.textContent = t("im.approve"); flash(errText(e)); });
      }); ap.setAttribute("data-import-approve", ""); acts.appendChild(ap);
    } else if (imp.status === "failed") c.appendChild(el("p", "bld-flash", errText({ code: "import_failed" })));
    c.appendChild(acts); box.appendChild(c);
  }

  function wsAccount() {
    return Promise.all([A.session(), call("GET", "/v1/projects")]).then(function (a) {
      var s = a[0], ps = a[1].projects || [], w = head(t("ac.heading")), c = card("");
      var email = s && (s.email || (s.user && s.user.email)) || "";
      var dl = el("dl", "web-kv"); function row(k, v, ltr) { dl.appendChild(el("dt", "", k)); var d = el("dd"); d.appendChild(ltr ? bdi(v) : doc.createTextNode(v)); dl.appendChild(d); }
      row(t("ac.email"), email || "—", true); row(t("ac.sites"), String(ps.length));
      var plan = ps.length ? call("GET", P(ps[0].id)).then(function (p) { return p; }, function () { return null; }) : Promise.resolve(null);
      return plan.then(function (pj) {
        var pl = pj && pj.usage && pj.usage.plan;
        row(t("ac.plan"), pl ? (A.tr("web.plan." + pl) || pl) : "—"); c.appendChild(dl);
        var acts = el("div", "bld-actions"); acts.appendChild(link(t("ac.settings"), url("account"), "line", "user")); c.appendChild(acts); w.appendChild(c);
        if (pj && pj.usage) { var us = card(t("ov.usage")); us.appendChild(usageList(pj.usage)); w.appendChild(us); }
        var b = card(t("ac.billingTitle")); b.appendChild(help(t("ac.billingNA"))); w.appendChild(b); return w;
      });
    });
  }

  /* ═════════ لوحة الموقع الواحد ═════════ */
  var D = null, TABS = ["overview", "pages", "media", "design", "publish", "seo", "forms", "users", "backups", "services"];
  function dTab() { var h = String(location.hash || "").replace("#", ""); return TABS.indexOf(h) >= 0 ? h : "overview"; }
  function siteId() { var m = /[?&]id=([^&#]+)/.exec(location.search || ""); try { return m ? decodeURIComponent(m[1]) : ""; } catch (e) { return ""; } }
  function showSite() {
    var id = siteId(); if (!CORE) { mount(state("", "alert", t("ws.notConfigured"))); return; }
    if (!id || !SLUG_RE.test(id)) { var a = el("div", "bld-actions"); a.appendChild(link(t("d.back"), url("webspace"), "primary", "grid")); mount(state("", "alert", t("d.missing"), "", a)); return; }
    loading(); loadSite(id, false).then(renderSite, function (e) { failScreen(e, showSite); });
  }
  function loadSite(id) {
    return Promise.all([call("GET", P(id)), siteOrNull(id)]).then(function (a) {
      D = { id: id, project: a[0] && a[0].project ? a[0] : { project: a[0] || {} }, rev: a[1] && a[1].rev, updatedAt: a[1] && a[1].updatedAt, doc: a[1] && a[1].doc, status: a[1] && a[1].status, architect: a[1] && a[1].architect || null, tab: dTab(), q: Promise.resolve() }; return D;
    });
  }
  function pageOf(slug) { var ps = D.doc ? D.doc.pages : []; for (var i = 0; i < ps.length; i++) if (ps[i].slug === slug) return ps[i]; return null; }
  var TAB_ICO = { overview: "grid", pages: "doc", media: "image", design: "brush", publish: "globe", seo: "search", forms: "mail", users: "users", backups: "history", services: "sliders" };
  function renderSite() {
    var items = [navItem(url("webspace"), "chevi", t("d.nav.back"), false)]; items[0].classList.add("back");
    TABS.forEach(function (k) { var a = navItem("#" + k, TAB_ICO[k], t("d.tabs." + k), k === D.tab); a.setAttribute("data-tab", k); items.push(a); });
    var bl = navItem(editorHref(D.id), "browser", t("d.tabs.builder"), false); bl.classList.add("ext"); bl.setAttribute("data-builder-nav", ""); if (D.doc) items.push(bl);
    var main = el("div", "web-main"); flashBox = el("p", "bld-flash"); flashBox.hidden = true; flashBox.setAttribute("role", "alert");
    main.appendChild(dashHeader()); main.appendChild(flashBox); D.panel = el("div", "web-body"); main.appendChild(D.panel);
    mount(appShell(items, main, null, D.project.project.name)); paintTab();
  }
  function dashHeader() {
    var c = el("section", "web-dh"), theme = D.doc && D.doc.site && D.doc.site.theme || {}, th = el("div", "web-dh-th"), nm = D.project.project.name;
    th.style.background = "linear-gradient(135deg," + safeColor(theme.primary, "#1d7a4f") + "," + safeColor(theme.bg, "#0d1a14") + ")"; th.appendChild(el("b", "", String(nm || D.id).trim().charAt(0).toUpperCase())); c.appendChild(th);
    var info = el("div", "web-dh-info"), row = el("div", "web-dh-row"), st = siteState(D.doc ? { status: D.status } : null); row.appendChild(el("h2", "web-h1", nm)); row.appendChild(pill(D.doc ? st.label : t("card.imported"), D.doc ? st.tone : "mute")); info.appendChild(row);
    var dm = el("p", "web-sc-dom"); dm.appendChild(bdi(D.id)); info.appendChild(dm);
    var upd = D.doc && D.updatedAt ? when(D.updatedAt) : ""; if (upd) info.appendChild(el("p", "web-sc-meta", t("card.updated", { when: upd })));
    (D.doc ? (D.status && D.status.publishedRev != null ? liveUrl(D.id, D.status) : Promise.resolve("")) : liveFromJobs(D.id)).then(function (u) { if (u) { dm.textContent = ""; dm.appendChild(liveLink(u)); } });
    c.appendChild(info);
    if (D.doc) {
      var a = el("div", "bld-actions"), ed = link(t("d.openEditor"), editorHref(D.id), "primary", "edit"); ed.setAttribute("data-open-builder", ""); a.appendChild(ed);
      a.appendChild(link(t("d.preview"), builderHref(D.id, null, "preview"), "line", "browser")); c.appendChild(a);
    }
    return c;
  }
  function paintTab() {
    D.tab = dTab(); Array.prototype.forEach.call(root.querySelectorAll(".web-nav[data-tab]"), function (a) { if (a.getAttribute("data-tab") === D.tab) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    clear(D.panel); flash("");
    if (!D.doc && ["overview", "publish", "backups", "services"].indexOf(D.tab) < 0) { D.panel.appendChild(state("", "alert", t("d.noSite"), t("d.imported"))); return; }
    ({ overview: tabOverview, pages: tabPages, media: tabMedia, design: tabDesign, publish: tabPublish, seo: tabSeo, forms: tabForms, users: tabUsers, backups: tabBackups, services: tabServices })[D.tab]();
  }
  function patch(ops) {
    var run = function () {
      return call("PATCH", P(D.id, "/site"), { ops: ops, baseRev: D.rev }).then(function (v) { D.rev = v.rev; D.doc = v.doc; return v; }, function (e) {
        if (e.code === "rev_conflict") return call("GET", P(D.id, "/site")).then(function (v) { D.rev = v.rev; D.doc = v.doc; D.status = v.status; flash(A.tr("builder.err.rev_conflict")); paintTab(); return null; });
        throw e;
      });
    };
    D.q = D.q.then(run, run); return D.q;
  }
  function refresh() { return call("GET", P(D.id, "/site/status")).then(function (s) { D.status = s; return s; }); }
  function fmtNum(n) { try { return Number(n).toLocaleString(A.meta("sabyor-lang") || "en"); } catch (e) { return String(n); } }
  function fmtBytes(n) { var u = ["B", "KB", "MB", "GB", "TB"], i = 0, v = Number(n) || 0; while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; } return (i ? v.toFixed(v >= 100 ? 0 : 1) : String(Math.round(v))) + " " + u[i]; }
  function meter(k, m) {
    var li = el("li", "web-meter"), top = el("div", "top"); top.appendChild(el("span", "", A.tr("web.met." + k) || k.replace(/_/g, " ")));
    var by = m.unit === "bytes", f = by ? fmtBytes : fmtNum, lim = m.limit == null ? "∞" : f(m.limit); top.appendChild(bdi(f(m.used) + " / " + lim + (m.unit === "minutes" ? " " + t("unit.min") : ""))); li.appendChild(top);
    var bar = el("div", "bar"), fill = el("i"); fill.style.width = Math.max(0, Math.min(100, m.pct || 0)) + "%"; bar.appendChild(fill); li.appendChild(bar); return li;
  }
  function usageList(u) {
    var ks = u && u.metrics ? Object.keys(u.metrics) : []; if (!ks.length) return help(t("sv.empty"));
    var ul = el("ul", "web-meters"); ks.forEach(function (k) { ul.appendChild(meter(k, u.metrics[k])); }); return ul;
  }

  function tabOverview() {
    var stats = el("ul", "web-stats"); stats.setAttribute("data-stats", "");
    function stat(k, v) { var li = el("li"), b = el("b", "", String(v)); li.appendChild(b); li.appendChild(el("span", "", k)); stats.appendChild(li); return b; }
    if (D.doc) { stat(t("ov.pages"), D.doc.pages.length); stat(t("ov.rev"), D.rev); }
    var vb = stat(t("d.vers"), "—"); D.panel.appendChild(stats);
    call("GET", P(D.id, "/versions")).then(function (r) { vb.textContent = String((r.versions || []).length); }, function () { });
    if (D.doc && D.architect && D.architect.needsReview) {      /* مسودة مولَّدة من الوصف: تُراجَع قبل النشر؛ تُظهر ما ينقصها بصدق (لا اختلاق) */
      var ac = card(t("ov.arch.title")); ac.setAttribute("data-draft-review", ""); ac.appendChild(help(t("ov.arch.body")));
      var n = (D.architect.placeholders || []).length + ((D.architect.review && D.architect.review.items) || []).length;
      ac.appendChild(el("p", "bld-help", n ? t("ov.arch.count", { n: n }) : t("ov.arch.none")));
      if (D.architect.simulated) { var sm = el("p", "bld-flash warn", t("ov.arch.sim")); sm.setAttribute("data-simulated", ""); ac.appendChild(sm); }
      var ab = el("div", "bld-actions"); ab.appendChild(link(t("ov.arch.open"), editorHref(D.id, "index"), "primary", "edit")); ac.appendChild(ab); D.panel.appendChild(ac);
    }
    var hc = card(t("d.status")), hl = el("p", "web-health", ""); hc.appendChild(hl); D.panel.appendChild(hc);
    call("GET", P(D.id, "/health")).then(function (h) {
      if (!h || !h.live) { hl.textContent = t("d.health.none"); return; }
      hl.className = "web-health " + (h.ok ? "ok" : "bad"); hl.setAttribute("data-health", h.ok ? "ok" : "bad"); hl.appendChild(ico(h.ok ? "check" : "alert")); hl.appendChild(doc.createTextNode(" " + (h.ok ? t("d.health.ok") : t("d.health.bad"))));
    }, function (e) { hl.textContent = errText(e); });
    if (!D.doc) D.panel.appendChild(help(t("d.imported")));
    if (D.doc) { var q = card(t("ov.actions")), a = el("div", "bld-actions"); a.appendChild(link(t("ov.goPublish"), "#publish", "primary", "send")); a.appendChild(link(t("d.tabs.pages"), "#pages", "line", "doc")); q.appendChild(a); D.panel.appendChild(q); }
    var u = card(t("ov.usage")); u.classList.add("web-wide"); u.appendChild(usageList(D.project.usage)); D.panel.appendChild(u);
  }

  function tabPages() {
    var c = card(t("pg.heading")); D.panel.appendChild(c);
    D.doc.pages.forEach(function (pg) {
      var row = el("div", "web-row"), ti = input("text", pg.title, 120); ti.setAttribute("data-page-title", pg.slug);
      row.appendChild(field("pg-" + pg.slug, t("pg.title"), ti)); var meta = el("p", "bld-help"); meta.appendChild(bdi("/" + (pg.slug === "index" ? "" : pg.slug))); meta.appendChild(doc.createTextNode(" · " + t("pg.sections", { n: (pg.sections || []).length }))); row.appendChild(meta);
      var a = el("div", "bld-actions");
      a.appendChild(button(t("pg.save"), "primary", "check", function () { patch([{ op: "set_meta", page: pg.slug, title: ti.value.trim() || pg.title }]).then(function (v) { if (v) flash(t("pg.saved"), "ok"); }, function (e) { flash(errText(e)); }); }));
      a.appendChild(link(t("pg.edit"), editorHref(D.id, pg.slug), "line", "browser")); a.lastChild.setAttribute("data-edit-page", pg.slug);
      a.appendChild(link(t("pg.quick"), builderHref(D.id, pg.slug), "line", "edit")); a.lastChild.setAttribute("data-quick-edit", pg.slug);
      if (D.doc.pages.length > 1) a.appendChild(button(t("pg.remove"), "sec", "trash", function () { if (!confirmAsk(t("pg.confirmRemove"))) return; patch([{ op: "remove_page", page: pg.slug }]).then(function (v) { if (v) paintTab(); }, function (e) { flash(errText(e)); }); }));
      row.appendChild(a); c.appendChild(row);
    });
    var n = card(t("pg.add")), nt = input("text", "", 120), ns = input("text", "", 63); ns.setAttribute("dir", "ltr");
    n.appendChild(field("pg-new-title", t("pg.title"), nt)); n.appendChild(field("pg-new-slug", t("pg.slug"), ns));
    n.appendChild(button(t("pg.addDo"), "primary", "plus", function () {
      var sl = slugify(ns.value || nt.value); if (!nt.value.trim() || !sl) { flash(A.tr("builder.err.bad_request")); return; }
      patch([{ op: "add_page", title: nt.value.trim(), slug: sl }]).then(function (v) { if (v) paintTab(); }, function (e) { flash(errText(e)); });
    })); D.panel.appendChild(n);
  }

  function collectImages() {
    var out = []; D.doc.pages.forEach(function (pg) { (pg.sections || []).forEach(function (s) { (s.cols || []).forEach(function (col) { (col.widgets || []).forEach(function (wd) { if (wd.type === "image") out.push({ page: pg, widget: wd }); }); }); }); }); return out;
  }
  function tabMedia() {
    var c = card(t("md.heading")), imgs = collectImages(); D.panel.appendChild(c);
    if (!imgs.length) c.appendChild(help(t("md.empty")));
    imgs.forEach(function (it) {
      var row = el("div", "web-row web-media"), src = it.widget.set && it.widget.set.src ? String(it.widget.set.src) : "", th = el("div", "th");
      if (/^https:\/\//i.test(src)) { var im = el("img"); im.src = src; im.alt = ""; im.loading = "lazy"; im.decoding = "async"; im.referrerPolicy = "no-referrer"; th.appendChild(im); } else th.appendChild(ico("doc"));
      row.appendChild(th); var f = el("div", "f"); var p = el("p", "bld-help"); p.appendChild(bdi(src.slice(0, 80))); f.appendChild(p);
      var alt = input("text", (it.widget.set && it.widget.set.alt) || "", 200); f.appendChild(field("md-" + it.widget.id, t("md.alt"), alt));
      f.appendChild(button(t("md.save"), "primary", "check", function () { patch([{ op: "set_widget", page: it.page.slug, widget: it.widget.id, set: { alt: alt.value } }]).then(function (v) { if (v) flash(t("pg.saved"), "ok"); }, function (e) { flash(errText(e)); }); }));
      row.appendChild(f); c.appendChild(row);
    });
    c.appendChild(help(t("md.na")));
  }

  function tabDesign() {
    var th = D.doc.site.theme || {}, c = card(t("ds.heading")), name = input("text", D.doc.site.name, 80); D.panel.appendChild(c);
    c.appendChild(field("ds-name", t("ds.name"), name)); var cols = {};
    ["primary", "accent", "bg", "text", "dark"].forEach(function (k) { var i = input("color", th[k] || "#000000"); cols[k] = i; c.appendChild(field("ds-" + k, t("ds." + k), i)); });
    var fs = el("select"); ["cairo", "tajawal", "system"].forEach(function (f) { var o = el("option", "", f); o.value = f; if ((th.font || "cairo") === f) o.selected = true; fs.appendChild(o); }); c.appendChild(field("ds-font", t("ds.font"), fs));
    c.appendChild(button(t("ds.save"), "primary", "check", function () {
      var theme = { font: fs.value }; Object.keys(cols).forEach(function (k) { theme[k] = cols[k].value; });
      patch([{ op: "set_site", name: name.value.trim() || D.doc.site.name, theme: theme }]).then(function (v) { if (v) flash(t("pg.saved"), "ok"); }, function (e) { flash(errText(e)); });
    }));
  }

  function showAck(box, e, onGo) {
    clear(box); var d = e.info && e.info.details || {}, w = el("div", "bld-warn"); w.setAttribute("data-ack", ""); w.appendChild(el("h4", "", t("pu.ackTitle"))); w.appendChild(el("p", "", t("pu.ackText")));
    var ul = el("ul"); Object.keys(d.unsupported || {}).forEach(function (k) { ul.appendChild(el("li", "", t("pu.dropped", { n: d.unsupported[k], t: k }))); }); w.appendChild(ul);
    var a = el("div", "bld-actions"); a.appendChild(button(t("pu.ackConfirm"), "primary", "send", onGo)); w.appendChild(a); box.appendChild(w);
  }
  function track(id, jobId, box) {
    var t0 = Date.now();
    function step() {
      return call("GET", P(id, "/jobs/" + encodeURIComponent(jobId))).then(function (r) {
        var j = r.job || r; clear(box); var line = el("p", "bld-job"); line.setAttribute("data-job", j.status);
        line.appendChild(pill(t("pu.job." + (j.status === "succeeded" ? "succeeded" : j.status === "running" ? "running" : j.status === "queued" ? "queued" : "failed")), j.status === "succeeded" ? "ok" : j.status === "running" || j.status === "queued" ? "warn" : "bad")); box.appendChild(line);
        if (["succeeded", "failed", "needs_secrets", "unsupported", "cancelled"].indexOf(j.status) >= 0) return j;
        if (Date.now() - t0 > 120000) throw apiErr("timeout", 504);
        return sleep(900).then(step);
      });
    } return step();
  }
  function tabPublish() {
    var c = card(t("pu.heading")), jobBox = el("div"), ackBox = el("div"), urlBox = el("div"), busy = false; D.panel.appendChild(c);
    refresh().then(function (st) {
      var tone = st.publishedRev == null ? ["mute", t("pu.never")] : st.dirty ? ["warn", t("pu.pending")] : ["ok", t("pu.upToDate")]; var top = el("div", "bld-card-top"); top.appendChild(pill(tone[1], tone[0])); c.appendChild(top);
      c.appendChild(urlBox); c.appendChild(ackBox); c.appendChild(jobBox);
      liveUrl(D.id, st).then(function (u) { if (u) urlBox.appendChild(liveLink(u)); });
      var pub = button(st.publishedRev != null ? t("pu.republish") : t("pu.publish"), "primary", "send", function () { run(false); }); pub.setAttribute("data-web-publish", ""); c.appendChild(pub);
      function run(ack) {
        if (busy) return; busy = true; pub.disabled = true; clear(ackBox); flash(""); pub.lastChild.textContent = t("pu.publishing");
        var body = { env: "production", subdomain: D.id }; if (ack) body.acknowledgeDropped = true;
        D.q.then(function () { return call("POST", P(D.id, "/site/publish"), body); }).then(function (r) { return track(D.id, r.job.id, jobBox); }).then(function (job) {
          busy = false; pub.disabled = false; return refresh().then(function () { if (job.status === "succeeded") paintTab(); else { pub.lastChild.textContent = t("pu.republish"); flash(t("pu.job.failed")); } });
        }).catch(function (e) { busy = false; pub.disabled = false; pub.lastChild.textContent = t("pu.republish"); if (e.code === "unsupported_elements") showAck(ackBox, e, function () { run(true); }); else flash(errText(e)); });
      }
    }, function (e) { flash(errText(e)); });
    var dc = card(t("dm.heading")), list = el("div"); dc.appendChild(help(t("dm.lead")));
    var hi = input("text", "", 253); hi.setAttribute("dir", "ltr"); hi.placeholder = "www.example.com"; dc.appendChild(field("dm-host", t("dm.host"), hi, t("dm.hostHint")));
    var add = button(t("dm.add"), "primary", "plus", function () {
      var h = hi.value.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[\/?#].*$/, "").replace(/\.$/, ""); if (!h) { hi.focus(); return; }
      if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h)) { flash(errText({ code: "bad_domain" })); hi.focus(); return; }
      add.disabled = true; flash("");
      call("POST", P(D.id, "/domains"), { host: h }).then(function () { hi.value = ""; add.disabled = false; render(); }, function (e) { add.disabled = false; flash(errText(e)); });
    }); dc.appendChild(add); dc.appendChild(list); D.panel.appendChild(dc); render();
    function copyBtn(text) {
      return button(t("dm.copy"), "line", "copy", function (ev) {
        var b = ev.currentTarget, done = function () { b.lastChild.textContent = t("dm.copied"); setTimeout(function () { b.lastChild.textContent = t("dm.copy"); }, 1600); };
        try { navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); }); } catch (e) { fallbackCopy(text); done(); }
      });
    }
    function fallbackCopy(text) { var ta = el("textarea"); ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0"; doc.body.appendChild(ta); ta.select(); try { doc.execCommand("copy"); } catch (e) { } doc.body.removeChild(ta); }
    function recBlock(title, name, value, valueLabel) {
      var r = el("div", "bld-rec"); r.appendChild(el("h4", "", title));
      var n = el("p"); n.appendChild(el("span", "", t("dm.name") + ": ")); n.appendChild(bdi(name)); r.appendChild(n); r.appendChild(copyBtn(name));
      var v = el("p"); v.appendChild(el("span", "", valueLabel + ": ")); v.appendChild(bdi(value)); r.appendChild(v); r.appendChild(copyBtn(value)); return r;
    }
    function domCard(d, info, serving) {
      var st = (info && info.status) || d.status, rec = el("div", "bld-dom"); rec.setAttribute("data-domain", d.host); rec.setAttribute("data-status", st);
      var tp = el("div", "bld-card-top"); tp.appendChild(bdi(d.host)); tp.appendChild(pill(t("dm.st." + st) || st, st === "active" ? "ok" : st === "failed" ? "bad" : "warn")); rec.appendChild(tp);
      var reason = (info && info.reason) || d.reason, nk = st === "verified" && !serving ? "verifiedOff" : st === "pending_dns" && reason === "claim_expired" ? "claimExpired" : st;
      var nx = el("p", "bld-help", t("dm.next." + nk)); nx.setAttribute("data-next", nk); rec.appendChild(nx);
      if (st === "failed" && reason) { var rs = t("dm.reason." + reason); if (rs) rec.appendChild(el("p", "bld-help", rs)); }
      var dns = info && info.dns;
      if (dns && st !== "active") {
        var b = el("div", "bld-dns"); b.setAttribute("data-dns", "");
        if (dns.txt && st === "pending_dns") b.appendChild(recBlock(t("dm.step1"), dns.txt.name, dns.txt.value, t("dm.value")));
        if (dns.cname) { var cb = recBlock(t(serving ? "dm.step2" : "dm.step2opt"), dns.cname.name, dns.cname.target, t("dm.target")); b.appendChild(cb); }
        rec.appendChild(b); if (st === "pending_dns") rec.appendChild(help(t("dm.propagation")));
      }
      if (st === "active") {
        var live = el("div", "bld-actions"); live.appendChild(link(t("dm.open"), "https://" + d.host + "/", "primary", "globe", true)); rec.appendChild(live);
        if (info && info.sslNotAfter) rec.appendChild(help(t("dm.expires", { d: new Date(info.sslNotAfter).toISOString().slice(0, 10) })));
      }
      var acts = el("div", "bld-actions"), msg = help(""); msg.setAttribute("role", "status");
      if (st !== "active") acts.appendChild(button(t("dm.verify"), "line", "refresh", function () {
        msg.textContent = t("dm.checking");
        call("POST", P(D.id, "/domains/" + encodeURIComponent(d.host) + "/verify")).then(function (v) {
          if (v && v.status === "pending_dns") msg.textContent = v.lookupFailed ? t("dm.lookupFailed") : t("dm.missing", { n: (v.missing || []).length }); else render();
        }, function (e) { msg.textContent = ""; flash(errText(e)); });
      }));
      acts.appendChild(button(t("dm.remove"), "sec", "trash", function () { if (!confirmAsk(t("dm.confirmRemove"))) return; call("DELETE", P(D.id, "/domains/" + encodeURIComponent(d.host))).then(render, function (e) { flash(errText(e)); }); }));
      rec.appendChild(acts); rec.appendChild(msg);
      if (st === "ssl_pending") poll(rec, d.host, 0);
      return rec;
    }
    function poll(rec, host, n) {
      if (n >= 50) return;
      setTimeout(function () {
        if (!rec.isConnected) return;
        call("GET", P(D.id, "/domains/" + encodeURIComponent(host))).then(function (v) { if (v && v.status === "ssl_pending") poll(rec, host, n + 1); else render(); }, function () { poll(rec, host, n + 1); });
      }, 6000);
    }
    function render() {
      call("GET", P(D.id, "/domains")).then(function (r) {
        var serving = !!r.servingEnabled, ds = (r.domains || []).filter(function (d) { return d.type === "custom"; });
        if (!ds.length) { clear(list); list.appendChild(help(t("dm.none"))); return; }
        return Promise.all(ds.map(function (d) { return call("GET", P(D.id, "/domains/" + encodeURIComponent(d.host))).then(function (i) { return [d, i]; }, function () { return [d, null]; }); })).then(function (rows) {
          clear(list); rows.forEach(function (x) { list.appendChild(domCard(x[0], x[1], serving)); });
        });
      }).catch(function (e) { flash(errText(e)); });
    }
  }

  function tabSeo() {
    var c = card(t("seo.heading")); D.panel.appendChild(c);
    D.doc.pages.forEach(function (pg) {
      var row = el("div", "web-row"), st = input("text", pg.seoTitle || "", 120), ds = textarea(pg.desc || "", 3, 320); row.appendChild(el("h4", "", pg.title));
      row.appendChild(field("seo-t-" + pg.slug, t("seo.seoTitle"), st)); row.appendChild(field("seo-d-" + pg.slug, t("seo.desc"), ds));
      row.appendChild(button(t("seo.save"), "primary", "check", function () { patch([{ op: "set_meta", page: pg.slug, seoTitle: st.value.trim(), desc: ds.value.trim() }]).then(function (v) { if (v) flash(t("pg.saved"), "ok"); }, function (e) { flash(errText(e)); }); }));
      c.appendChild(row);
    });
  }

  function tabForms() {
    var ct = D.doc.site.contact || {}, c = card(t("fm.heading")); c.appendChild(help(t("fm.lead"))); D.panel.appendChild(c);
    var wa = input("text", ct.whatsapp || "", 20), em = input("email", ct.email || "", 120), ph = input("text", ct.phone || "", 24); [wa, em, ph].forEach(function (i) { i.setAttribute("dir", "ltr"); });
    c.appendChild(field("fm-wa", t("fm.whatsapp"), wa)); c.appendChild(field("fm-em", t("fm.email"), em)); c.appendChild(field("fm-ph", t("fm.phone"), ph));
    c.appendChild(button(t("fm.save"), "primary", "check", function () { patch([{ op: "set_site", contact: { whatsapp: wa.value.trim(), email: em.value.trim(), phone: ph.value.trim() } }]).then(function (v) { if (v) flash(t("pg.saved"), "ok"); }, function (e) { flash(errText(e)); }); }));
    var n = card(""); n.appendChild(help(t("fm.na"))); D.panel.appendChild(n);
  }

  function tabUsers() {
    var c = card(t("us.heading")); D.panel.appendChild(c);
    A.session().then(function (s) { var em = s && (s.email || (s.user && s.user.email)) || ""; var dl = el("dl", "web-kv"); dl.appendChild(el("dt", "", t("us.owner"))); var d = el("dd"); d.appendChild(bdi(em || "—")); dl.appendChild(d); c.insertBefore(dl, c.children[1] || null); });
    c.appendChild(help(t("us.na")));
  }

  function tabBackups() {
    var h = card(t("bk.heading")), v = card(t("bk.versions")); D.panel.appendChild(h); D.panel.appendChild(v);
    if (D.doc) call("GET", P(D.id, "/site/history")).then(function (r) {
      var hs = (r.history || []).slice().reverse(); if (!hs.length) { h.appendChild(help(t("bk.empty"))); return; } var ul = el("ul", "bld-vers");
      hs.slice(0, 30).forEach(function (x) {
        var li = el("li"); li.setAttribute("data-rev", x.rev); li.appendChild(bdi(t("bk.rev", { n: x.rev }) + (x.at ? " · " + String(x.at).slice(0, 16).replace("T", " ") : "")));
        if (x.rev !== D.rev && (r.snapshots || []).indexOf(x.rev) >= 0) li.appendChild(button(t("bk.restore"), "line", "undo", function () {
          if (!confirmAsk(t("bk.confirmRestore"))) return; call("POST", P(D.id, "/site/undo"), { toRev: x.rev }).then(function (r2) { D.rev = r2.rev; D.doc = r2.doc; paintTab(); }, function (e) { flash(errText(e)); });
        })); ul.appendChild(li);
      }); h.appendChild(ul);
    }, function (e) { h.appendChild(help(errText(e))); });
    call("GET", P(D.id, "/versions")).then(function (r) {
      var vs = (r.versions || []).slice().reverse(); if (!vs.length) { v.appendChild(help(t("bk.noVersions"))); return; } var ul = el("ul", "bld-vers");
      vs.forEach(function (x, i) {
        var li = el("li"); li.setAttribute("data-version", x.version); li.appendChild(bdi("v" + (vs.length - i) + " · " + String(x.version).slice(-8)));
        if (x.live) li.appendChild(pill(t("bk.live"), "ok")); else li.appendChild(button(t("bk.rollback"), "line", "undo", function () {
          if (!confirmAsk(t("bk.confirmRollback"))) return; call("POST", P(D.id, "/rollback"), { version: x.version }).then(function () { flash(t("bk.rolled"), "ok"); paintTab(); }, function (e) { flash(errText(e)); });
        })); ul.appendChild(li);
      }); v.appendChild(ul);
    }, function (e) { v.appendChild(help(errText(e))); });
  }

  function tabServices() {
    var u = card(t("sv.heading")); u.appendChild(usageList(D.project.usage)); D.panel.appendChild(u);
    var m = card(t("sv.modules")), ul = el("ul", "web-mods");
    [["site", 1], ["publish", 1], ["domains", 1], ["import", 1], ["data", 0]].forEach(function (x) { var li = el("li"); li.appendChild(el("span", "", t("sv.m." + x[0]))); li.appendChild(pill(x[1] ? t("sv.on") : t("sv.na"), x[1] ? "ok" : "mute")); ul.appendChild(li); });
    m.appendChild(ul); D.panel.appendChild(m);
  }

  /* ───── تشغيل ───── */
  if (KIND === "site") { showSite(); window.addEventListener("hashchange", function () { if (D && D.panel && D.panel.isConnected) paintTab(); }); }
  else { showWs(); window.addEventListener("hashchange", showWs); }
})();
