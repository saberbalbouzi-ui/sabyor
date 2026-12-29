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
    u.setAttribute("href", "#" + (/^(up|down|trash|phone|desk|undo|spark|send|refresh|copy|edit|page)$/.test(name) ? "b-" : "w-") + name); s.appendChild(u); return s;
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
    if (!s) return { label: t("st.nosite"), tone: "mute" };
    var st = s.status || {};
    if (st.publishedRev == null) return { label: t("st.draft"), tone: "mute" };
    return st.dirty ? { label: t("st.changed"), tone: "warn" } : { label: t("st.published"), tone: "ok" };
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
  var WS_TABS = ["sites", "create", "import", "account"];
  function wsTab() { var h = String(location.hash || "").replace("#", ""); return WS_TABS.indexOf(h) >= 0 ? h : "sites"; }
  function wsShell(cur, body) {
    var w = el("div", "web-shell"), nav = el("nav", "web-tabs"); nav.setAttribute("aria-label", t("ws.title")); nav.setAttribute("role", "tablist");
    WS_TABS.forEach(function (k) {
      var a = el("a", "web-tab", t("ws.tabs." + k)); a.href = "#" + k; a.setAttribute("role", "tab"); a.setAttribute("aria-selected", k === cur ? "true" : "false"); if (k === cur) a.setAttribute("aria-current", "page"); nav.appendChild(a);
    }); w.appendChild(nav); w.appendChild(body); return w;
  }
  function showWs() {
    if (!CORE) { mount(state("", "alert", t("ws.notConfigured"))); return; }
    var cur = wsTab(); var body = el("div", "web-body"); mount(wsShell(cur, body)); loading(body);
    var done = function (n) { clear(body); body.appendChild(n); };
    if (cur === "sites") wsSites().then(done, function (e) { done(state("bad", "alert", errText(e))); });
    else if (cur === "create") done(wsCreate());
    else if (cur === "import") done(wsImport());
    else wsAccount().then(done, function (e) { done(state("bad", "alert", errText(e))); });
  }
  function dashHref(id, tab) { return url("website") + "?id=" + encodeURIComponent(id) + (tab ? "#" + tab : ""); }
  function builderHref(id, pg) { return url("builder") + "?site=" + encodeURIComponent(id) + (pg ? "&page=" + encodeURIComponent(pg) : ""); }

  function wsSites() {
    return call("GET", "/v1/projects").then(function (r) {
      var ps = r.projects || [];
      return Promise.all(ps.map(function (p) { return siteOrNull(p.id).then(function (s) { return { p: p, s: s }; }); })).then(function (items) {
        var w = head(t("ws.tabs.sites"), t("ws.sub"));
        if (!items.length) {
          var a = el("div", "bld-actions"); a.appendChild(link(t("ws.tabs.create"), "#create", "primary", "plus")); a.appendChild(link(t("ws.tabs.import"), "#import", "line", "doc"));
          w.appendChild(state("", "store", t("sites.empty"), t("sites.emptyText"), a)); return w;
        }
        var ul = el("ul", "bld-list"); ul.setAttribute("data-sites", "");
        items.forEach(function (it) {
          var li = el("li", "bld-card"), top = el("div", "bld-card-top"), idb = el("div", "bld-id"), st = siteState(it.s);
          li.setAttribute("data-site-id", it.p.id); idb.appendChild(el("h3", "", it.p.name)); var ad = el("p", "bld-addr"); ad.appendChild(bdi(it.p.id)); idb.appendChild(ad);
          top.appendChild(idb); top.appendChild(pill(st.label, st.tone)); li.appendChild(top);
          if (it.s && it.s.doc) li.appendChild(help(t("sites.pages", { n: it.s.doc.pages.length })));
          var acts = el("div", "bld-actions"); acts.appendChild(link(t("sites.dash"), dashHref(it.p.id), "primary", "grid"));
          if (it.s) acts.appendChild(link(t("sites.builder"), builderHref(it.p.id), "line", "browser"));
          li.appendChild(acts);
          if (it.s && it.s.status && it.s.status.publishedRev != null) liveUrl(it.p.id, it.s.status).then(function (u) { if (u) li.insertBefore(liveLink(u), acts); });
          ul.appendChild(li);
        });
        w.appendChild(ul); return w;
      });
    });
  }

  function wsCreate() {
    var w = head(t("cr.heading")), form = el("form", "bld-form"), created = null, sending = false, method = "ai", lang = A.meta("sabyor-lang") || "en", tpl = "landing", touched = false;
    form.noValidate = true; form.setAttribute("data-create-form", "");
    var name = input("text", "", 80), addr = input("text", "", 63); addr.setAttribute("dir", "ltr");
    addr.addEventListener("input", function () { touched = true; }); name.addEventListener("input", function () { if (!touched) addr.value = slugify(name.value); });
    form.appendChild(field("web-name", t("cr.name"), name)); form.appendChild(field("web-addr", t("cr.address"), addr, t("cr.addressHelp")));
    var lw = el("div", "bld-f"); lw.appendChild(el("p", "bld-lab", t("cr.lang")));
    lw.appendChild(chips([{ v: "ar", label: "AR" }, { v: "fr", label: "FR" }, { v: "en", label: "EN" }], lang, function (v) { lang = v; }, t("cr.lang"))); form.appendChild(lw);
    var mw = el("div", "bld-f"); mw.appendChild(el("p", "bld-lab", t("cr.method"))); var cards = el("div", "bld-methods"); cards.setAttribute("role", "group"); cards.setAttribute("aria-label", t("cr.method"));
    [["ai", "spark"], ["template", "page"], ["manual", "edit"]].forEach(function (m) {
      var c = el("button", "bld-m"); c.type = "button"; c.setAttribute("data-v", m[0]); c.appendChild(ico(m[1])); var tx = el("span", "tx"); tx.appendChild(el("b", "", t("cr.m." + m[0]))); tx.appendChild(el("span", "", t("cr.m." + m[0] + "_d"))); c.appendChild(tx);
      c.addEventListener("click", function () { method = m[0]; paint(); }); cards.appendChild(c);
    }); mw.appendChild(cards); form.appendChild(mw);
    var brief = textarea("", 5, 2000), bw = field("web-brief", t("cr.brief"), brief, t("cr.briefHelp")); form.appendChild(bw);
    var tw = el("div", "bld-f"); tw.appendChild(el("p", "bld-lab", t("cr.template")));
    tw.appendChild(chips(TEMPLATES.map(function (x) { return { v: x, label: t("cr.tpl." + x) }; }), tpl, function (v) { tpl = v; }, t("cr.template"))); form.appendChild(tw);
    function paint() {
      Array.prototype.forEach.call(cards.children, function (c) { c.setAttribute("aria-pressed", c.getAttribute("data-v") === method ? "true" : "false"); });
      bw.hidden = method !== "ai"; tw.hidden = method !== "template";
    } paint();
    var submit = button(t("cr.submit"), "primary", "plus"); submit.type = "submit"; form.appendChild(submit);
    form.addEventListener("submit", function (ev) {
      ev.preventDefault(); if (sending) return; flash("");
      var nm = name.value.trim(), id = addr.value.trim().toLowerCase(), bf = brief.value.trim();
      if (!nm) { flash(A.tr("builder.err.bad_request")); name.focus(); return; }
      if (!created && !SLUG_RE.test(id)) { flash(A.tr("builder.err.bad_project")); addr.focus(); return; }
      if (method === "ai" && (bf.length < 8 || bf.length > 2000)) { flash(A.tr("builder.err.bad_request")); brief.focus(); return; }
      sending = true; submit.disabled = true; submit.lastChild.textContent = t("cr.creating");
      var body = { source: method, language: lang, name: nm }; if (method === "ai") body.brief = bf; if (method === "template") body.template = tpl;
      var step = created ? Promise.resolve() : call("POST", "/v1/projects", { name: nm, id: id }).then(function () { created = id; });
      step.then(function () { return call("POST", P(created, "/site"), body); }).then(function () { location.href = dashHref(created); }, function (e) {
        sending = false; submit.disabled = false; submit.lastChild.textContent = t("cr.submit"); if (created) addr.disabled = true; flash(errText(e));
      });
    });
    w.appendChild(form); return w;
  }

  function wsImport() {
    var w = head(t("im.heading"), t("im.lead")), form = el("form", "bld-form"), kind = "wxr", created = null, busy = false, out = el("div");
    form.noValidate = true; form.setAttribute("data-import-form", "");
    var name = input("text", "", 80), addr = input("text", "", 63), file = input("file"), site = input("url", "", 500); addr.setAttribute("dir", "ltr"); site.setAttribute("dir", "ltr");
    file.accept = ".xml,application/xml,text/xml"; var touched = false;
    addr.addEventListener("input", function () { touched = true; }); name.addEventListener("input", function () { if (!touched) addr.value = slugify(name.value); });
    form.appendChild(field("im-name", t("im.name"), name)); form.appendChild(field("im-addr", t("im.address"), addr, t("cr.addressHelp")));
    var kw = el("div", "bld-f"); kw.appendChild(el("p", "bld-lab", t("im.kind")));
    kw.appendChild(chips([{ v: "wxr", label: t("im.k.wxr") }, { v: "url", label: t("im.k.url") }], kind, function (v) { kind = v; paint(); }, t("im.kind"))); form.appendChild(kw);
    var fw = field("im-file", t("im.file"), file), uw = field("im-url", t("im.url"), site); form.appendChild(fw); form.appendChild(uw);
    function paint() { fw.hidden = kind !== "wxr"; uw.hidden = kind !== "url"; } paint();
    var go = button(t("im.go"), "primary", "doc"); go.type = "submit"; form.appendChild(go); form.appendChild(help(t("im.note")));
    form.addEventListener("submit", function (ev) {
      ev.preventDefault(); if (busy) return; flash(""); clear(out);
      var nm = name.value.trim(), id = addr.value.trim().toLowerCase();
      if (!nm) { flash(A.tr("builder.err.bad_request")); name.focus(); return; }
      if (!created && !SLUG_RE.test(id)) { flash(A.tr("builder.err.bad_project")); addr.focus(); return; }
      if (kind === "wxr" && !(file.files && file.files[0])) { flash(A.tr("builder.err.bad_request")); file.focus(); return; }
      if (kind === "url" && !/^https:\/\/[^\s]+$/i.test(site.value.trim())) { flash(A.tr("builder.err.bad_request")); site.focus(); return; }
      busy = true; go.disabled = true; go.lastChild.textContent = t("im.analyzing");
      var make = created ? Promise.resolve() : call("POST", "/v1/projects", { name: nm, id: id }).then(function () { created = id; });
      make.then(function () {
        if (kind === "wxr") return file.files[0].arrayBuffer().then(function (buf) { return call("PUT", P(created, "/wordpress/upload?kind=wxr"), undefined, buf); });
        return call("POST", P(created, "/wordpress/imports"), { url: site.value.trim() });
      }).then(function (r) { busy = false; go.disabled = false; go.lastChild.textContent = t("im.go"); report(out, created, r); }, function (e) {
        busy = false; go.disabled = false; go.lastChild.textContent = t("im.go");
        var inf = e && e.info && e.info.details && e.info.details.import; if (inf) { report(out, created, { import: inf, report: null }); return; } flash(errText(e));
      });
    });
    w.appendChild(form); w.appendChild(out); return w;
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
      var plan = ps.length ? call("GET", P(ps[0].id)).then(function (p) { return p && p.usage && p.usage.plan; }, function () { return ""; }) : Promise.resolve("");
      return plan.then(function (pl) {
        row(t("ac.plan"), pl ? (A.tr("web.plan." + pl) || pl) : "—"); c.appendChild(dl);
        var acts = el("div", "bld-actions"); acts.appendChild(link(t("ac.settings"), url("account"), "line", "user")); c.appendChild(acts); w.appendChild(c);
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
      D = { id: id, project: a[0], rev: a[1] && a[1].rev, doc: a[1] && a[1].doc, status: a[1] && a[1].status, tab: dTab(), q: Promise.resolve() }; return D;
    });
  }
  function pageOf(slug) { var ps = D.doc ? D.doc.pages : []; for (var i = 0; i < ps.length; i++) if (ps[i].slug === slug) return ps[i]; return null; }
  function renderSite() {
    var w = el("div", "web-shell"), top = el("div", "web-dhead"), back = link(t("d.back"), url("webspace"), "sec", "chevi"); top.appendChild(back);
    var tt = el("div", "bld-id"); tt.appendChild(el("h2", "web-h2", D.project.project.name)); var ad = el("p", "bld-addr"); ad.appendChild(bdi(D.id)); tt.appendChild(ad); top.appendChild(tt);
    var st = siteState(D.doc ? { status: D.status } : null); top.appendChild(pill(st.label, st.tone)); w.appendChild(top);
    var nav = el("nav", "web-tabs"); nav.setAttribute("aria-label", D.project.project.name); nav.setAttribute("role", "tablist");
    TABS.forEach(function (k) { var a = el("a", "web-tab", t("d.tabs." + k)); a.href = "#" + k; a.setAttribute("role", "tab"); a.setAttribute("data-tab", k); a.setAttribute("aria-selected", k === D.tab ? "true" : "false"); nav.appendChild(a); });
    var bl = el("a", "web-tab web-tab-ext", t("d.tabs.builder")); bl.href = builderHref(D.id); bl.setAttribute("data-open-builder", ""); nav.appendChild(bl); w.appendChild(nav);
    D.panel = el("div", "web-body"); flashBox = el("p", "bld-flash"); flashBox.hidden = true; flashBox.setAttribute("role", "alert"); w.appendChild(flashBox); w.appendChild(D.panel); mount(w); paintTab();
  }
  function paintTab() {
    D.tab = dTab(); Array.prototype.forEach.call(root.querySelectorAll(".web-tab[data-tab]"), function (a) { a.setAttribute("aria-selected", a.getAttribute("data-tab") === D.tab ? "true" : "false"); });
    clear(D.panel); flash("");
    if (!D.doc && ["overview", "backups", "services"].indexOf(D.tab) < 0) { D.panel.appendChild(state("", "alert", t("d.noSite"), "", link(t("sites.builder"), builderHref(D.id), "primary", "browser"))); return; }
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
  function meter(k, m) {
    var li = el("li", "web-meter"), top = el("div", "top"); top.appendChild(el("span", "", A.tr("web.met." + k) || k.replace(/_/g, " ")));
    var lim = m.limit == null ? "∞" : String(m.limit); top.appendChild(bdi(String(m.used) + " / " + lim + (m.unit ? " " + (A.tr("web.unit." + (m.unit === "minutes" ? "min" : m.unit)) || m.unit) : ""))); li.appendChild(top);
    var bar = el("div", "bar"), fill = el("i"); fill.style.width = Math.max(0, Math.min(100, m.pct || 0)) + "%"; bar.appendChild(fill); li.appendChild(bar); return li;
  }
  function usageList(u) {
    var ks = u && u.metrics ? Object.keys(u.metrics) : []; if (!ks.length) return help(t("sv.empty"));
    var ul = el("ul", "web-meters"); ks.forEach(function (k) { ul.appendChild(meter(k, u.metrics[k])); }); return ul;
  }

  function tabOverview() {
    var c = card(""), dl = el("dl", "web-kv"); function row(k, v, node) { dl.appendChild(el("dt", "", k)); var d = el("dd"); if (node) d.appendChild(node); else d.textContent = v; dl.appendChild(d); }
    var st = siteState(D.doc ? { status: D.status } : null); var sp = el("span"); sp.appendChild(pill(st.label, st.tone)); row(t("ov.status"), "", sp);
    row(t("ov.address"), "", bdi(D.id)); if (D.doc) { row(t("ov.pages"), String(D.doc.pages.length)); row(t("ov.rev"), String(D.rev)); }
    c.appendChild(dl); var lb = el("div"); c.appendChild(lb); D.panel.appendChild(c);
    liveUrl(D.id, D.status).then(function (u) { lb.appendChild(u ? liveLink(u) : help(t("ov.notPublished"))); });
    var u = card(t("ov.usage")); u.appendChild(usageList(D.project.usage)); D.panel.appendChild(u);
    var q = card(t("ov.actions")), a = el("div", "bld-actions");
    if (D.doc) { a.appendChild(link(t("sites.builder"), builderHref(D.id), "primary", "browser")); a.appendChild(link(t("ov.goPublish"), "#publish", "line", "send")); }
    else a.appendChild(link(t("sites.builder"), builderHref(D.id), "primary", "browser"));
    q.appendChild(a); D.panel.appendChild(q);
  }

  function tabPages() {
    var c = card(t("pg.heading")); D.panel.appendChild(c);
    D.doc.pages.forEach(function (pg) {
      var row = el("div", "web-row"), ti = input("text", pg.title, 120); ti.setAttribute("data-page-title", pg.slug);
      row.appendChild(field("pg-" + pg.slug, t("pg.title"), ti)); var meta = el("p", "bld-help"); meta.appendChild(bdi("/" + (pg.slug === "index" ? "" : pg.slug))); meta.appendChild(doc.createTextNode(" · " + t("pg.sections", { n: (pg.sections || []).length }))); row.appendChild(meta);
      var a = el("div", "bld-actions");
      a.appendChild(button(t("pg.save"), "primary", "check", function () { patch([{ op: "set_meta", page: pg.slug, title: ti.value.trim() || pg.title }]).then(function (v) { if (v) flash(t("pg.saved"), "ok"); }, function (e) { flash(errText(e)); }); }));
      a.appendChild(link(t("pg.edit"), builderHref(D.id, pg.slug), "line", "browser"));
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
  function track(jobId, box) {
    var t0 = Date.now();
    function step() {
      return call("GET", P(D.id, "/jobs/" + encodeURIComponent(jobId))).then(function (r) {
        var j = r.job || r; clear(box); var line = el("p", "bld-job"); line.setAttribute("data-job", j.status);
        line.appendChild(pill(t("pu.job." + (j.status === "succeeded" ? "succeeded" : j.status === "running" ? "running" : j.status === "queued" ? "queued" : "failed")), j.status === "succeeded" ? "ok" : j.status === "running" || j.status === "queued" ? "warn" : "bad")); box.appendChild(line);
        if (["succeeded", "failed", "needs_secrets", "unsupported", "cancelled"].indexOf(j.status) >= 0) return j;
        if (Date.now() - t0 > 120000) throw apiErr("timeout", 504);
        return sleep(900).then(step);
      });
    } return step();
  }
  function dnsBlock(dns) {
    var b = el("div", "bld-dns"); b.setAttribute("data-dns", "");
    [["txt", dns && dns.txt, "value"], ["cname", dns && dns.cname, "target"]].forEach(function (x) {
      if (!x[1]) return; var r = el("div", "bld-rec"); r.appendChild(el("h4", "", t("dm." + x[0])));
      var n = el("p"); n.appendChild(el("span", "", t("dm.name") + ": ")); n.appendChild(bdi(x[1].name)); r.appendChild(n);
      var v = el("p"); v.appendChild(el("span", "", t("dm.value") + ": ")); v.appendChild(bdi(x[1][x[2]])); r.appendChild(v); b.appendChild(r);
    }); return b;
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
        D.q.then(function () { return call("POST", P(D.id, "/site/publish"), body); }).then(function (r) { return track(r.job.id, jobBox); }).then(function (job) {
          busy = false; pub.disabled = false; return refresh().then(function () { if (job.status === "succeeded") paintTab(); else { pub.lastChild.textContent = t("pu.republish"); flash(t("pu.job.failed")); } });
        }).catch(function (e) { busy = false; pub.disabled = false; pub.lastChild.textContent = t("pu.republish"); if (e.code === "unsupported_elements") showAck(ackBox, e, function () { run(true); }); else flash(errText(e)); });
      }
    }, function (e) { flash(errText(e)); });
    var dc = card(t("dm.heading")), list = el("div"); dc.appendChild(help(t("dm.lead")));
    var hi = input("text", "", 253); hi.setAttribute("dir", "ltr"); hi.placeholder = "example.com"; dc.appendChild(field("dm-host", t("dm.host"), hi));
    var add = button(t("dm.add"), "primary", "plus", function () {
      var h = hi.value.trim().toLowerCase(); if (!h) { hi.focus(); return; } add.disabled = true; flash("");
      call("POST", P(D.id, "/domains"), { host: h }).then(function () { hi.value = ""; add.disabled = false; render(); }, function (e) { add.disabled = false; flash(errText(e)); });
    }); dc.appendChild(add); dc.appendChild(list); D.panel.appendChild(dc); render();
    function render() {
      call("GET", P(D.id, "/domains")).then(function (r) {
        clear(list); var ds = (r.domains || []).filter(function (d) { return d.type === "custom"; }); if (!ds.length) { list.appendChild(help(t("dm.none"))); return; }
        ds.forEach(function (d) {
          var rec = el("div", "bld-dom"); rec.setAttribute("data-domain", d.host); var tp = el("div", "bld-card-top"); tp.appendChild(bdi(d.host)); tp.appendChild(pill(t("dm.st." + d.status) || d.status, d.status === "active" ? "ok" : "warn")); rec.appendChild(tp);
          if (d.status !== "active") call("POST", P(D.id, "/domains"), { host: d.host }).then(function (a) { if (a && a.dns) rec.appendChild(dnsBlock(a.dns)); }, function () { });
          var acts = el("div", "bld-actions"), msg = help("");
          if (d.status !== "active") acts.appendChild(button(t("dm.verify"), "line", "refresh", function () {
            call("POST", P(D.id, "/domains/" + encodeURIComponent(d.host) + "/verify")).then(function (v) { if (v && v.status === "pending_dns") msg.textContent = t("dm.missing", { n: (v.missing || []).length }); else render(); }, function (e) { flash(errText(e)); });
          }));
          acts.appendChild(button(t("dm.remove"), "sec", "trash", function () { if (!confirmAsk(t("dm.confirmRemove"))) return; call("DELETE", P(D.id, "/domains/" + encodeURIComponent(d.host))).then(render, function (e) { flash(errText(e)); }); }));
          rec.appendChild(acts); rec.appendChild(msg); list.appendChild(rec);
        });
      }, function (e) { flash(errText(e)); });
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
