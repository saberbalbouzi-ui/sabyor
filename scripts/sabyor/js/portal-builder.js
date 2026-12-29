/* Sabyor — «مواقعي الإلكترونية» (account/builder/): واجهة العميل لإنشاء موقع (ذكاء اصطناعي | قالب | من الصفر) وتحريره ومعاينته ونشره وربط نطاقه.
   - تتحدث مع Customer API لمنصة Core (عنوانها من meta sabyor-core) برمز جلسة العميل نفسه (Authorization: Bearer)؛ لا مفاتيح هنا ولا credentials/cookies.
   - الشاشات: قائمة المواقع ← إنشاء ← محرّر بأربع تبويبات (المحتوى، المعاينة، النشر، النطاق). كل تعديل = عمليات PATCH مع baseRev؛ 409 ⇒ إعادة تحميل وتنبيه.
   - المعاينة: ملفات المُصرِّف تُجلب بالرمز نفسه وتُعرض في iframe معزول (sandbox بلا سكربت، srcdoc)؛ روابط الصفحات الداخلية تُعطَّل. ما يُسقطه المُصرِّف يظهر تحذيراً، ولا يُنشر إلا بإقرار صريح.
   - DOM يُبنى بـtextContent فقط (لا innerHTML ببيانات). لا نصوص خادم تُعرَض كما هي: كل رسالة من قاموس مفتاحه رمز الخطأ (builder.err.*). */
(function () {
  "use strict";
  var A = window.SabyorAuth, doc = document, NS = "http://www.w3.org/2000/svg";
  if (!A) return;
  var root = doc.getElementById("bld-app"); if (!root) return;
  var CORE = String(A.meta("sabyor-core") || "").replace(/\/+$/, "");
  var LANG = A.meta("sabyor-lang") || "en";
  var SLUG_RE = /^[a-z0-9][a-z0-9-]{2,62}$/;
  var TEMPLATES = ["landing", "store", "services", "restaurant"];

  /* ───── أدوات ───── */
  function t(path, vars) {
    var s = A.tr("builder." + path) || "";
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
  function iconBtn(label, icon, onclick) {
    var b = el("button", "bld-ib"); b.type = "button"; b.setAttribute("aria-label", label); b.title = label; b.appendChild(ico(icon)); b.addEventListener("click", onclick); return b;
  }
  function uid() { return "x" + Math.floor(Math.random() * Math.pow(36, 7)).toString(36).padStart(7, "0"); }
  function slugify(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 63); }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  function confirmAsk(text) { try { return window.confirm(text); } catch (e) { return false; } }
  function sleep(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function mount(node) { clear(root); root.appendChild(node); root.setAttribute("aria-busy", "false"); }

  var flashBox = null;
  function flash(text, kind) {
    if (!flashBox || !flashBox.isConnected) return;
    clear(flashBox); if (!text) { flashBox.hidden = true; return; }
    flashBox.className = "bld-flash " + (kind || "bad"); flashBox.hidden = false; flashBox.textContent = text;
  }
  function field(id, label, control, help) {
    var w = el("div", "bld-f"), l = el("label", "", label); l.setAttribute("for", id); control.id = id;
    w.appendChild(l); w.appendChild(control); if (help) { var h = el("p", "bld-help", help); h.id = id + "-h"; control.setAttribute("aria-describedby", h.id); w.appendChild(h); } return w;
  }
  function input(type, value, max) { var i = el("input"); i.type = type || "text"; i.value = value || ""; if (max) i.maxLength = max; i.autocomplete = "off"; i.spellcheck = false; return i; }
  function textarea(value, rows, max) { var i = el("textarea"); i.value = value || ""; i.rows = rows || 3; if (max) i.maxLength = max; return i; }
  function state(kind, icon, title, text, action) {
    var s = el("div", "ws-state" + (kind ? " " + kind : "")), r = el("div", "ring"); r.appendChild(ico(icon || "store")); s.appendChild(r);
    s.appendChild(el("h3", "", title)); if (text) s.appendChild(el("p", "", text)); if (action) s.appendChild(action); return s;
  }
  function loading() { var w = el("div", "ws-skel"); w.appendChild(el("i")); w.appendChild(el("i")); mount(w); root.setAttribute("aria-busy", "true"); }
  function pill(text, tone) { return el("span", "ws-pill t-" + tone, text); }

  /* ───── شبكة: Customer API ───── */
  function apiErr(code, status, info) { var e = new Error(code); e.code = code; e.status = status || 0; e.info = info || null; return e; }
  function errText(e) { var c = e && e.code ? String(e.code) : "generic"; return A.tr("builder.err." + c) || t("err.generic"); }
  function call(method, path, body) {
    return A.session().then(function (s) {
      if (!s) { A.goLogin(); throw apiErr("unauthorized", 401); }
      var o = { method: method, headers: { "Authorization": "Bearer " + s.access_token }, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" };
      if (body !== undefined) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
      return fetch(CORE + path, o).then(function (r) {
        return r.text().then(function (txt) {
          var j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = null; }
          if (r.ok) return j;
          var er = j && j.error ? j.error : {}, code = String(er.code || "http_" + r.status);
          if (r.status === 401) { A.goLogin(); }
          throw apiErr(code, r.status, er);
        });
      }, function () { throw apiErr("network", 0); });
    });
  }
  function P(id, rest) { return "/v1/projects/" + encodeURIComponent(id) + (rest || ""); }
  function failScreen(e, retry) {
    var a = el("div", "bld-actions");
    a.appendChild(button(t("retry"), "primary", "refresh", retry));
    mount(state("bad", "alert", errText(e), "", a));
  }

  /* ───── شاشة القائمة ───── */
  function frame(title) {
    var w = el("div", "bld-wrap"), h = el("div", "ws-sh"), h2 = el("h2"); h2.appendChild(ico("browser", "hi")); h2.appendChild(el("span", "", title)); h.appendChild(h2);
    flashBox = el("p", "bld-flash"); flashBox.hidden = true; flashBox.setAttribute("role", "alert");
    w.appendChild(h); w.appendChild(flashBox); return { wrap: w, head: h };
  }
  function siteState(s) {
    if (!s) return { label: t("list.noSite"), tone: "mute" };
    var st = s.status || {};
    if (st.publishedRev == null) return { label: t("list.draft"), tone: "mute" };
    return st.dirty ? { label: t("list.changed"), tone: "warn" } : { label: t("list.published"), tone: "ok" };
  }
  function showList() {
    loading();
    call("GET", "/v1/projects").then(function (r) {
      var ps = (r && r.projects) || [];
      return Promise.all(ps.map(function (p) {
        return call("GET", P(p.id, "/site")).then(function (s) { return { p: p, s: s }; }, function (e) { if (e.code === "site_not_found") return { p: p, s: null }; throw e; });
      }));
    }).then(function (items) {
      var f = frame(t("list.heading")); f.head.appendChild(button(t("create"), "primary", "plus", function () { showNew(null); }));
      f.head.lastChild.setAttribute("data-bld-create", "");
      if (!items.length) {
        var a = el("div", "bld-actions"); a.appendChild(button(t("createFirst"), "primary", "plus", function () { showNew(null); }));
        f.wrap.appendChild(state("", "browser", t("list.emptyTitle"), t("list.emptyText"), a)); mount(f.wrap); return;
      }
      var ul = el("ul", "bld-list");
      items.forEach(function (it) {
        var li = el("li", "ws-card bld-card"), nm = (it.s && it.s.doc && it.s.doc.site && it.s.doc.site.name) || it.p.name || it.p.id, sx = siteState(it.s);
        li.setAttribute("data-project", it.p.id);
        var top = el("div", "bld-card-top"), id = el("div", "bld-id");
        id.appendChild(el("h3", "", nm));
        var ad = el("p", "bld-addr"); ad.appendChild(el("span", "", t("list.address") + ": ")); var b = el("bdi", "", it.p.id); b.setAttribute("dir", "ltr"); ad.appendChild(b); id.appendChild(ad);
        top.appendChild(id); top.appendChild(pill(sx.label, sx.tone)); li.appendChild(top);
        var acts = el("div", "bld-actions");
        if (it.s) acts.appendChild(button(t("list.manage"), "line", "edit", function () { showEditor(it.p.id); }));
        else acts.appendChild(button(t("create"), "primary", "plus", function () { showNew(it.p); }));
        li.appendChild(acts); ul.appendChild(li);
      });
      f.wrap.appendChild(ul); mount(f.wrap);
    }, function (e) { failScreen(e, showList); });
  }

  /* ───── شاشة الإنشاء ───── */
  function showNew(existing) {
    var f = frame(t("new.title")), form = el("form", "bld-form"), method = "ai", lang = LANG, tpl = "landing", touched = !!existing, created = existing ? existing.id : null, sending = false;
    form.noValidate = true;
    var name = input("text", existing ? existing.name : "", 80); name.placeholder = t("new.namePh"); name.required = true;
    var addr = input("text", existing ? existing.id : "", 63); addr.setAttribute("dir", "ltr"); addr.placeholder = "my-website"; if (existing) addr.disabled = true;
    addr.addEventListener("input", function () { touched = true; });
    name.addEventListener("input", function () { if (!touched) addr.value = slugify(name.value); });
    form.appendChild(field("bld-name", t("new.name"), name)); form.appendChild(field("bld-addr", t("new.address"), addr, t("new.addressHelp")));

    function chips(items, current, onPick, label) {
      var g = el("div", "bld-chips"); g.setAttribute("role", "group"); g.setAttribute("aria-label", label);
      items.forEach(function (it) {
        var c = el("button", "chip bld-chip", it.label); c.type = "button"; c.setAttribute("data-v", it.v); c.setAttribute("aria-pressed", it.v === current ? "true" : "false");
        c.addEventListener("click", function () { onPick(it.v); Array.prototype.forEach.call(g.children, function (x) { x.setAttribute("aria-pressed", x === c ? "true" : "false"); }); }); g.appendChild(c);
      }); return g;
    }
    var lw = el("div", "bld-f"); lw.appendChild(el("p", "bld-lab", t("new.lang")));
    lw.appendChild(chips([{ v: "ar", label: "AR" }, { v: "fr", label: "FR" }, { v: "en", label: "EN" }], lang, function (v) { lang = v; }, t("new.lang"))); form.appendChild(lw);

    var mw = el("div", "bld-f"); mw.appendChild(el("p", "bld-lab", t("new.method")));
    var cards = el("div", "bld-methods"); cards.setAttribute("role", "group"); cards.setAttribute("aria-label", t("new.method"));
    var briefW, tplW;
    function paintMethod() {
      Array.prototype.forEach.call(cards.children, function (c) { c.setAttribute("aria-pressed", c.getAttribute("data-v") === method ? "true" : "false"); });
      briefW.hidden = method !== "ai"; tplW.hidden = method !== "template";
    }
    [["ai", "spark"], ["template", "page"], ["manual", "edit"]].forEach(function (m) {
      var c = el("button", "bld-m"); c.type = "button"; c.setAttribute("data-v", m[0]); c.appendChild(ico(m[1]));
      var tx = el("span", "tx"); tx.appendChild(el("b", "", t("new." + m[0] + ".t"))); tx.appendChild(el("span", "", t("new." + m[0] + ".d"))); c.appendChild(tx);
      c.addEventListener("click", function () { method = m[0]; paintMethod(); }); cards.appendChild(c);
    });
    mw.appendChild(cards); form.appendChild(mw);
    var brief = textarea("", 5, 2000); brief.placeholder = t("new.briefPh"); briefW = field("bld-brief", t("new.brief"), brief, t("new.briefHelp")); form.appendChild(briefW);
    tplW = el("div", "bld-f"); tplW.appendChild(el("p", "bld-lab", t("new.template")));
    tplW.appendChild(chips(TEMPLATES.map(function (x) { return { v: x, label: t("new.tpl." + x) }; }), tpl, function (v) { tpl = v; }, t("new.template"))); form.appendChild(tplW);
    paintMethod();

    var acts = el("div", "bld-actions"), submit = button(t("new.submit"), "primary", "plus"); submit.type = "submit"; submit.setAttribute("data-bld-submit", "");
    acts.appendChild(submit); acts.appendChild(button(t("new.cancel"), "sec", null, showList)); form.appendChild(acts);
    form.addEventListener("submit", function (ev) {
      ev.preventDefault(); if (sending) return; flash("");
      var nm = name.value.trim(), id = existing ? existing.id : addr.value.trim().toLowerCase(), bf = brief.value.trim();
      if (!nm) { flash(t("err.bad_request")); name.focus(); return; }
      if (!existing && !created && !SLUG_RE.test(id)) { flash(t("err.bad_project")); addr.focus(); return; }
      if (method === "ai" && (bf.length < 8 || bf.length > 2000)) { flash(t("err.bad_request")); brief.focus(); return; }
      sending = true; submit.disabled = true; submit.lastChild.textContent = t("new.creating");
      var body = { source: method, language: lang, name: nm }; if (method === "ai") body.brief = bf; if (method === "template") body.template = tpl;
      var step = created ? Promise.resolve() : call("POST", "/v1/projects", { name: nm, id: id }).then(function () { created = id; });
      step.then(function () { return call("POST", P(created, "/site"), body); }).then(function () { showEditor(created); }, function (e) {
        sending = false; submit.disabled = false; submit.lastChild.textContent = t("new.submit"); if (created) addr.disabled = true; flash(errText(e));
      });
    });
    f.wrap.appendChild(form); mount(f.wrap); name.focus();
  }

  /* ───── المحرّر ───── */
  var E = null;   // { id, rev, doc, status, notes, page, tab, q, saveEl, panel, tabs }
  var wantPage = "", wantTab = "", fromDash = false;
  function showEditor(id, tab) {
    loading();
    call("GET", P(id, "/site")).then(function (v) {
      E = { id: id, rev: v.rev, doc: v.doc, status: v.status || null, notes: v.notes || [], page: "index", tab: tab || wantTab || "content", q: Promise.resolve(), saveEl: null, panel: null, tabs: null, source: v.source };
      if (wantPage && pageOf(wantPage)) E.page = wantPage; wantPage = "";
      if (!pageOf(E.page)) E.page = E.doc.pages[0].slug;
      renderEditor();
    }, function (e) { failScreen(e, function () { showEditor(id, tab); }); });
  }
  function pageOf(slug) { for (var i = 0; i < E.doc.pages.length; i++) if (E.doc.pages[i].slug === slug) return E.doc.pages[i]; return null; }
  function pageFile(slug) { return slug === "index" ? "index.html" : slug + "/index.html"; }
  function setSave(kind) {
    if (!E || !E.saveEl) return; E.saveEl.textContent = kind === "saving" ? t("ed.saving") : kind === "saved" ? t("ed.saved") : ""; E.saveEl.setAttribute("data-s", kind || "");
  }
  function renderEditor() {
    var w = el("div", "bld-wrap"), head = el("div", "bld-ehead");
    head.appendChild(button(fromDash ? t("ed.backDash") : t("ed.back"), "sec", "chevi", fromDash ? function () { location.href = String(A.meta("sabyor-url-website") || "") + "?id=" + encodeURIComponent(E.id); } : showList));
    var ttl = el("div", "bld-et"); ttl.appendChild(el("h2", "", E.doc.site.name)); E.saveEl = el("span", "bld-save"); E.saveEl.setAttribute("role", "status"); ttl.appendChild(E.saveEl); head.appendChild(ttl);
    w.appendChild(head);
    flashBox = el("p", "bld-flash"); flashBox.hidden = true; flashBox.setAttribute("role", "alert"); w.appendChild(flashBox);
    var tabs = el("div", "bld-tabs"); tabs.setAttribute("role", "tablist"); E.tabs = tabs;
    ["content", "preview", "publish", "domain"].forEach(function (k) {
      var b = el("button", "bld-tab", t("ed.tabs." + k)); b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("data-tab", k); b.addEventListener("click", function () { selectTab(k); }); tabs.appendChild(b);
    });
    w.appendChild(tabs); E.panel = el("div", "bld-panel"); E.panel.setAttribute("role", "tabpanel"); w.appendChild(E.panel);
    mount(w); selectTab(E.tab);
  }
  function selectTab(k) {
    E.tab = k; flash("");
    Array.prototype.forEach.call(E.tabs.children, function (b) { b.setAttribute("aria-selected", b.getAttribute("data-tab") === k ? "true" : "false"); });
    clear(E.panel); ({ content: tabContent, preview: tabPreview, publish: tabPublish, domain: tabDomain })[k]();
  }

  /* عمليات التحرير: تسلسلية (طابور واحد) كي لا يصطدم المحرّر بنفسه */
  function patch(ops) {
    setSave("saving");
    var run = function () {
      return call("PATCH", P(E.id, "/site"), { ops: ops, baseRev: E.rev }).then(function (v) { E.rev = v.rev; E.doc = v.doc; setSave("saved"); return v; }, function (e) {
        setSave(""); if (e.code !== "rev_conflict") { flash(errText(e)); throw e; }
        return call("GET", P(E.id, "/site")).then(function (v) { E.rev = v.rev; E.doc = v.doc; E.status = v.status; if (!pageOf(E.page)) E.page = E.doc.pages[0].slug; flash(t("ed.conflict")); selectTab(E.tab); return null; });
      });
    };
    var p = E.q.then(run, run); E.q = p.then(function () { }, function () { }); return p;
  }
  function plain(html) { var d = new DOMParser().parseFromString("<body>" + String(html || "") + "</body>", "text/html"); return (d.body.textContent || "").replace(/\s+\n/g, "\n").trim(); }

  function secOf(page, sid) { for (var i = 0; i < page.sections.length; i++) if (page.sections[i].id === sid) return page.sections[i]; return null; }
  function newSection() {
    return { id: uid(), set: { layout: "boxed" }, cols: [{ id: uid(), set: {}, widgets: [{ id: uid(), type: "heading", set: { text: t("ed.newHeading"), tag: "h2" } }, { id: uid(), type: "text", set: { html: "<p>" + t("ed.newText").replace(/[&<>]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]; }) + "</p>" } }] }] };
  }

  /* حقل نصي يحفظ عند الخروج منه إن تغيّر */
  function saver(ctrl, current, build) {
    var last = current;
    ctrl.addEventListener("change", function () { var v = ctrl.value; if (v === last) return; var ops = build(v); if (!ops) { ctrl.value = last; return; } patch(ops).then(function (r) { if (r) last = v; }, function () { /* flash مضبوط في patch */ }); });
    return ctrl;
  }
  function widgetEditor(pg, sec, w) {
    var box = el("div", "bld-w"), tag = w.type, S = w.set || {}, base = { page: pg.slug, section: sec.id, widget: w.id };
    function setOp(k, mapv) { return function (v) { var o = {}; o[k] = mapv ? mapv(v) : v; return [{ op: "set_widget", page: base.page, section: base.section, widget: base.widget, set: o }]; }; }
    function row(label, ctrl) { var r = el("div", "bld-f"), l = el("label", "", label); var id = "w-" + w.id + "-" + label.length + "-" + Math.floor(Math.random() * 1e6); l.setAttribute("for", id); ctrl.id = id; r.appendChild(l); r.appendChild(ctrl); box.appendChild(r); }
    box.setAttribute("data-widget", tag);
    if (tag === "heading") { row(t("ed.heading"), saver(input("text", S.text || "", 300), S.text || "", function (v) { return [{ op: "set_text", page: base.page, section: base.section, widget: base.widget, text: v }]; })); }
    else if (tag === "text") { var p0 = plain(S.html); row(t("ed.text"), saver(textarea(p0, 4, 5000), p0, function (v) { return [{ op: "set_text", page: base.page, section: base.section, widget: base.widget, text: v }]; })); }
    else if (tag === "button") { row(t("ed.button"), saver(input("text", S.text || "", 120), S.text || "", setOp("text"))); var lk = input("text", S.link || "", 500); lk.setAttribute("dir", "ltr"); row(t("ed.link"), saver(lk, S.link || "", setOp("link"))); }
    else if (tag === "image") { var im = input("text", S.src || "", 500); im.setAttribute("dir", "ltr"); row(t("ed.image"), saver(im, S.src || "", setOp("src"))); row(t("ed.alt"), saver(input("text", S.alt || "", 200), S.alt || "", setOp("alt"))); }
    else if (tag === "iconbox") { row(t("ed.iconTitle"), saver(input("text", S.title || "", 200), S.title || "", setOp("title"))); row(t("ed.text"), saver(textarea(S.text || "", 3, 1000), S.text || "", setOp("text"))); }
    else if (tag === "bullets") { var cur = Array.isArray(S.items) ? S.items.join("\n") : String(S.items || ""); row(t("ed.bullets"), saver(textarea(cur, 4, 3000), cur, setOp("items"))); }
    else if (tag === "counter") { row(t("ed.counterNum"), saver(input("text", String(S.n == null ? "" : S.n), 12), String(S.n == null ? "" : S.n), setOp("n", function (v) { var n = Number(v); return isFinite(n) ? n : 0; }))); row(t("ed.counterLabel"), saver(input("text", S.label || "", 120), S.label || "", setOp("label"))); }
    else if (tag === "accordion") {
      var items = Array.isArray(S.items) ? S.items.map(function (x) { return { q: String(x.q || ""), a: String(x.a || "") }; }) : [];
      items.forEach(function (it, i) {
        function sv(key) { return function (v) { var n = items.map(function (x) { return { q: x.q, a: x.a }; }); n[i][key] = v; return [{ op: "set_widget", page: base.page, section: base.section, widget: base.widget, set: { items: n } }]; }; }
        var qi = input("text", it.q, 300), ai = textarea(it.a, 3, 2000); saver(qi, it.q, function (v) { var o = sv("q")(v); items[i].q = v; return o; }); saver(ai, it.a, function (v) { var o = sv("a")(v); items[i].a = v; return o; }); row(t("ed.iconTitle") + " " + (i + 1), qi); row(t("ed.text") + " " + (i + 1), ai);
      });
    } else { var ro = el("p", "bld-ro"); ro.appendChild(el("b", "", tag + " ")); ro.appendChild(el("span", "", t("ed.readonly"))); box.appendChild(ro); }
    return box;
  }

  function tabContent() {
    var panel = E.panel, pg = pageOf(E.page);
    /* الموقع */
    var c1 = el("section", "bld-card2"), nm = input("text", E.doc.site.name, 80);
    c1.appendChild(field("bld-sname", t("ed.siteName"), saver(nm, E.doc.site.name, function (v) { v = v.trim(); if (!v) return null; return [{ op: "set_site", name: v }]; }))); panel.appendChild(c1);
    /* الصفحات */
    var c2 = el("section", "bld-card2"); c2.appendChild(el("h3", "", t("ed.pages")));
    var sel = el("select"); E.doc.pages.forEach(function (p) { var o = el("option", "", p.slug === "index" ? t("ed.homePage") : p.title); o.value = p.slug; if (p.slug === E.page) o.selected = true; sel.appendChild(o); });
    sel.addEventListener("change", function () { E.page = sel.value; selectTab("content"); });
    var pr = el("div", "bld-row"); pr.appendChild(field("bld-pagesel", t("ed.pages"), sel));
    if (pg && pg.slug !== "index") pr.appendChild(button(t("ed.removePage"), "sec", "trash", function () {
      if (!confirmAsk(t("ed.confirmRemovePage"))) return; var slug = pg.slug;
      patch([{ op: "remove_page", page: slug }]).then(function (r) { if (r) { E.page = "index"; selectTab("content"); } }, function () { });
    }));
    c2.appendChild(pr);
    var np = el("div", "bld-row"), npi = input("text", "", 200); npi.placeholder = t("ed.pageTitle"); npi.setAttribute("aria-label", t("ed.addPage")); np.appendChild(npi);
    var npb = button(t("ed.addPage"), "sec", "plus", function () {
      var nmx = npi.value.trim(); if (!nmx) { npi.focus(); return; }
      var slug = slugify(nmx) || ("page-" + uid().slice(1, 5)), n = 2, base = slug; while (pageOf(slug)) slug = base + "-" + (n++);
      patch([{ op: "add_page", title: nmx, slug: slug, desc: "", sections: [newSection()] }]).then(function (r) { if (r) { E.page = slug; selectTab("content"); } }, function () { });
    }); npb.setAttribute("data-bld-addpage", ""); np.appendChild(npb); c2.appendChild(np);
    if (pg) {
      c2.appendChild(field("bld-ptitle", t("ed.pageTitle"), saver(input("text", pg.title, 200), pg.title, function (v) { return v.trim() ? [{ op: "set_meta", page: pg.slug, title: v.trim() }] : null; })));
      c2.appendChild(field("bld-pdesc", t("ed.pageDesc"), saver(textarea(pg.desc || "", 2, 320), pg.desc || "", function (v) { return [{ op: "set_meta", page: pg.slug, desc: v }]; })));
    }
    panel.appendChild(c2);
    /* الأقسام */
    var c3 = el("section", "bld-card2"); c3.appendChild(el("h3", "", t("ed.sections")));
    if (!pg || !pg.sections.length) c3.appendChild(el("p", "bld-help", t("ed.noSections")));
    if (pg) pg.sections.forEach(function (sec, si) {
      var card = el("div", "bld-sec"), bar = el("div", "bld-secbar"); card.setAttribute("data-section", sec.id);
      bar.appendChild(el("span", "bld-secn", String(si + 1)));
      var tools = el("div", "bld-inline");
      if (si > 0) tools.appendChild(iconBtn(t("ed.moveUp"), "up", function () { patch([{ op: "move_section", page: pg.slug, section: sec.id, to: si - 1 }]).then(function (r) { if (r) selectTab("content"); }, function () { }); }));
      if (si < pg.sections.length - 1) tools.appendChild(iconBtn(t("ed.moveDown"), "down", function () { patch([{ op: "move_section", page: pg.slug, section: sec.id, to: si + 1 }]).then(function (r) { if (r) selectTab("content"); }, function () { }); }));
      var rg = iconBtn(t("ed.regen"), "spark", function () { regenBox.hidden = !regenBox.hidden; if (!regenBox.hidden) regenIn.focus(); }); tools.appendChild(rg);
      tools.appendChild(iconBtn(t("ed.removeSection"), "trash", function () { if (!confirmAsk(t("ed.confirmRemoveSection"))) return; patch([{ op: "remove_section", page: pg.slug, section: sec.id }]).then(function (r) { if (r) selectTab("content"); }, function () { }); }));
      bar.appendChild(tools); card.appendChild(bar);
      var regenBox = el("div", "bld-regen"), regenIn = input("text", "", 600); regenIn.placeholder = t("ed.regenPrompt"); regenIn.setAttribute("aria-label", t("ed.regenPrompt")); regenBox.hidden = true;
      var go = button(t("ed.regenDo"), "primary", "spark", function () {
        var ins = regenIn.value.trim(); if (ins.length < 3) { regenIn.focus(); return; } go.disabled = true; setSave("saving");
        var run = function () { return call("POST", P(E.id, "/site/regenerate"), { page: pg.slug, section: sec.id, instruction: ins }).then(function (v) { E.rev = v.rev; E.doc = v.doc; setSave("saved"); selectTab("content"); }, function (e) { go.disabled = false; setSave(""); flash(errText(e)); }); };
        E.q = E.q.then(run, run);
      });
      regenBox.appendChild(regenIn); regenBox.appendChild(go); card.appendChild(regenBox);
      sec.cols.forEach(function (col) { col.widgets.forEach(function (w) { card.appendChild(widgetEditor(pg, sec, w)); }); });
      c3.appendChild(card);
    });
    if (pg) c3.appendChild(button(t("ed.addSection"), "sec", "plus", function () { patch([{ op: "add_section", page: pg.slug, section: newSection() }]).then(function (r) { if (r) selectTab("content"); }, function () { }); }));
    panel.appendChild(c3);
    /* السجل */
    var c4 = el("section", "bld-card2"), hb = button(t("ed.history"), "sec", "clock", function () { loadHistory(c4, hb); }); c4.appendChild(hb); panel.appendChild(c4);
  }
  function loadHistory(card, btn) {
    btn.disabled = true;
    call("GET", P(E.id, "/site/history")).then(function (h) {
      btn.hidden = true; var ul = el("ul", "bld-hist"), snaps = {}; (h.snapshots || []).forEach(function (n) { snaps[n] = true; });
      var rows = (h.history || []).slice().reverse();
      if (!rows.length) ul.appendChild(el("li", "bld-help", t("ed.historyEmpty")));
      rows.forEach(function (r) {
        var li = el("li"); li.appendChild(el("span", "", t("ed.revision", { n: r.rev }) + " · " + new Date(r.at).toLocaleString(LANG)));
        if (snaps[r.rev] && r.rev !== E.rev) li.appendChild(button(t("ed.restore"), "line", "undo", function () {
          if (!confirmAsk(t("ed.restore") + "?")) return; setSave("saving");
          call("POST", P(E.id, "/site/undo"), { toRev: r.rev }).then(function (v) { E.rev = v.rev; E.doc = v.doc; setSave("saved"); selectTab("content"); }, function (e) { setSave(""); flash(errText(e)); });
        }));
        ul.appendChild(li);
      }); card.appendChild(ul);
    }, function (e) { btn.disabled = false; flash(errText(e)); });
  }

  /* ───── المعاينة ───── */
  var WARN_MAP = [[/^نموذج الاتصال/, "pv.warnContact"], [/^صورة بلا مصدر/, "pv.warnImage"]];
  function warnText(w) { for (var i = 0; i < WARN_MAP.length; i++) if (WARN_MAP[i][0].test(w)) return t(WARN_MAP[i][1]); return LANG === "ar" ? w : t("pv.warnOther"); }
  function reportBlock(rep) {
    var box = el("div", "bld-report"); box.setAttribute("data-report", "");
    var line = el("p", "bld-help", t("pv.pages", { n: rep.pages }) + " · " + t("pv.files", { n: rep.files })); box.appendChild(line);
    var keys = Object.keys(rep.unsupported || {}), warns = (rep.warnings || []);
    if (!keys.length && !warns.length) { box.appendChild(el("p", "bld-ok", t("pv.warnNone"))); return box; }
    var wb = el("div", "bld-warn"); wb.appendChild(el("h4", "", t("pv.warnTitle")));
    var ul = el("ul");
    keys.forEach(function (k) { ul.appendChild(el("li", "", t("pv.dropped", { n: rep.unsupported[k], t: k }))); });
    var seen = {}; warns.forEach(function (w) { var x = warnText(w); if (!seen[x]) { seen[x] = 1; ul.appendChild(el("li", "", x)); } });
    wb.appendChild(ul); box.appendChild(wb); return box;
  }
  function buildPreviewDoc(htmlText, cssText) {
    var d = new DOMParser().parseFromString(htmlText, "text/html");
    Array.prototype.forEach.call(d.querySelectorAll('link[rel="stylesheet"]'), function (l) { var st = d.createElement("style"); st.textContent = cssText; l.parentNode.replaceChild(st, l); });
    Array.prototype.forEach.call(d.querySelectorAll("a[href]"), function (a) { var h = a.getAttribute("href") || ""; if (h.charAt(0) !== "#") a.removeAttribute("href"); });
    Array.prototype.forEach.call(d.querySelectorAll("script,base,meta[http-equiv]"), function (n) { n.parentNode.removeChild(n); });
    return "<!doctype html>" + d.documentElement.outerHTML;
  }
  function previewFile(path) { return call("GET", P(E.id, "/site/preview/" + path.split("/").map(encodeURIComponent).join("/"))); }
  function tabPreview() {
    var panel = E.panel, bar = el("div", "bld-pvbar"), device = "phone", ppage = E.page;
    var sel = el("select"); sel.setAttribute("aria-label", t("ed.pages")); E.doc.pages.forEach(function (p) { var o = el("option", "", p.slug === "index" ? t("ed.homePage") : p.title); o.value = p.slug; if (p.slug === ppage) o.selected = true; sel.appendChild(o); });
    var grp = el("div", "bld-chips"); grp.setAttribute("role", "group");
    var frameBox = el("div", "bld-frame is-phone"), repBox = el("div"), fr = null;
    [["phone", "phone", t("pv.mobile")], ["desk", "desk", t("pv.desktop")]].forEach(function (d) {
      var c = el("button", "chip bld-chip"); c.type = "button"; c.setAttribute("data-device", d[0]); c.setAttribute("aria-pressed", d[0] === device ? "true" : "false"); c.appendChild(ico(d[1])); c.appendChild(el("span", "", d[2]));
      c.addEventListener("click", function () { device = d[0]; frameBox.className = "bld-frame is-" + device; Array.prototype.forEach.call(grp.children, function (x) { x.setAttribute("aria-pressed", x === c ? "true" : "false"); }); }); grp.appendChild(c);
    });
    bar.appendChild(sel); bar.appendChild(grp); bar.appendChild(button(t("pv.refresh"), "sec", "refresh", load)); panel.appendChild(bar); panel.appendChild(repBox); panel.appendChild(frameBox);
    sel.addEventListener("change", function () { ppage = sel.value; load(); });
    function load() {
      clear(frameBox); frameBox.appendChild(el("p", "bld-help", t("pv.loading")));
      E.q.then(function () { return call("GET", P(E.id, "/site/preview")); }).then(function (r) {
        clear(repBox); repBox.appendChild(reportBlock(r.report || {}));
        return Promise.all([previewFile(pageFile(ppage)), previewFile("assets/site.css")]);
      }).then(function (x) {
        clear(frameBox); fr = el("iframe"); fr.setAttribute("sandbox", ""); fr.setAttribute("title", t("ed.tabs.preview")); fr.setAttribute("data-preview", ""); fr.setAttribute("loading", "eager");
        fr.srcdoc = buildPreviewDoc(x[0].body, x[1].body); frameBox.appendChild(fr);
      }, function (e) { clear(frameBox); frameBox.appendChild(el("p", "ws-msg", errText(e))); });
    }
    load();
  }

  /* ───── النشر ───── */
  function lastSub() { var p = (E.status && E.status.publishes) || []; for (var i = p.length - 1; i >= 0; i--) if (p[i].subdomain) return p[i].subdomain; return ""; }
  function refreshStatus() { return call("GET", P(E.id, "/site/status")).then(function (s) { E.status = s; return s; }); }
  function tabPublish() {
    var panel = E.panel, mainBox = el("div"); clear(panel); panel.appendChild(mainBox);
    refreshStatus().then(function (st) {
      var card = el("section", "bld-card2"), prev = lastSub(), ackBox = el("div"), jobBox = el("div"), urlBox = el("div");
      var tone = st.publishedRev == null ? ["mute", t("pub.never")] : st.dirty ? ["warn", t("pub.pending")] : ["ok", t("pub.upToDate")];
      var h = el("div", "bld-card-top"); h.appendChild(el("h3", "", t("pub.address"))); h.appendChild(pill(tone[1], tone[0])); card.appendChild(h);
      var pa = el("p", "bld-addr"), b = el("bdi", "", E.id); b.setAttribute("dir", "ltr"); pa.appendChild(b); card.appendChild(pa);
      card.appendChild(urlBox); card.appendChild(ackBox); card.appendChild(jobBox);
      var busy = false, pub = button(prev || st.publishedRev != null ? t("pub.republish") : t("pub.publish"), "primary", "send", function () { run(false); }); pub.setAttribute("data-bld-publish", "");
      card.appendChild(pub); mainBox.appendChild(card);
      showUrl(urlBox, st);
      function run(ack) {
        if (busy) return; busy = true; pub.disabled = true; clear(ackBox); flash(""); setPubLabel(true);
        var body = { env: "production", subdomain: E.id }; if (ack) body.acknowledgeDropped = true;       // العنوان = معرّف المشروع (ثابت منذ الإنشاء)
        E.q.then(function () { return call("POST", P(E.id, "/site/publish"), body); }).then(function (r) { return track(r.job.id, jobBox); }).then(function (job) {
          busy = false; pub.disabled = false; setPubLabel(false);
          return refreshStatus().then(function (s2) { if (job.status === "succeeded") { selectTab("publish"); } else { flash(job.result && job.result.error ? errText(job.result.error) : t("pub.job.failed")); } });
        }).catch(function (e) {
          busy = false; pub.disabled = false; setPubLabel(false);
          if (e.code === "unsupported_elements") { showAck(ackBox, e, function () { run(true); }); return; }
          flash(errText(e));
        });
      }
      function setPubLabel(on) { pub.lastChild.textContent = on ? t("pub.publishing") : (prev || (E.status && E.status.publishedRev != null) ? t("pub.republish") : t("pub.publish")); }
    }, function (e) { flash(errText(e)); });
    var vcard = el("section", "bld-card2"); panel.appendChild(vcard); loadVersions(vcard);
    panel.appendChild(el("p", "bld-help", t("pub.statusNote")));
  }
  function showUrl(box, st) {
    clear(box);
    var pubs = (st && st.publishes) || []; if (!pubs.length || !pubs[pubs.length - 1].jobId) return;
    call("GET", P(E.id, "/jobs/" + encodeURIComponent(pubs[pubs.length - 1].jobId))).then(function (r) {
      var url = r && r.job && r.job.result && r.job.result.url; if (!url || !/^https:\/\/[a-z0-9.-]+(:\d+)?(\/.*)?$/i.test(url)) return;
      var a = el("a", "bld-url"); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.setAttribute("data-live-url", ""); a.appendChild(ico("ext")); var s = el("bdi", "", url.replace(/^https:\/\//, "")); s.setAttribute("dir", "ltr"); a.appendChild(s); box.appendChild(a);
    }, function () { });
  }
  function showAck(box, e, onGo) {
    clear(box); var d = e.info && e.info.details || {}, w = el("div", "bld-warn"); w.setAttribute("data-ack", ""); w.appendChild(el("h4", "", t("pub.ackTitle"))); w.appendChild(el("p", "", t("pub.ackText")));
    var ul = el("ul"); Object.keys(d.unsupported || {}).forEach(function (k) { ul.appendChild(el("li", "", t("pv.dropped", { n: d.unsupported[k], t: k }))); }); w.appendChild(ul);
    var a = el("div", "bld-actions"); a.appendChild(button(t("pub.ackConfirm"), "primary", "send", function () { onGo(); })); a.appendChild(button(t("pub.ackCancel"), "sec", "edit", function () { selectTab("content"); })); w.appendChild(a); box.appendChild(w);
  }
  function track(jobId, box) {
    var t0 = Date.now();
    function step() {
      return call("GET", P(E.id, "/jobs/" + encodeURIComponent(jobId))).then(function (r) {
        var j = r.job || r; clear(box); var line = el("p", "bld-job"); line.setAttribute("data-job", j.status);
        line.appendChild(pill(t("pub.job." + (j.status === "succeeded" ? "succeeded" : j.status === "running" ? "running" : j.status === "queued" ? "queued" : j.status === "cancelled" ? "canceled" : "failed")), j.status === "succeeded" ? "ok" : j.status === "failed" || j.status === "unsupported" ? "bad" : "warn")); box.appendChild(line);
        if (["succeeded", "failed", "needs_secrets", "unsupported", "cancelled"].indexOf(j.status) >= 0) return j;
        if (Date.now() - t0 > 120000) throw apiErr("timeout", 504);
        return sleep(900).then(step);
      });
    }
    return step();
  }
  function loadVersions(card) {
    clear(card); card.appendChild(el("h3", "", t("pub.versions")));
    call("GET", P(E.id, "/versions")).then(function (r) {
      var vs = (r.versions || []).slice().reverse(), ul = el("ul", "bld-vers");
      if (!vs.length) { card.appendChild(el("p", "bld-help", t("pub.noVersions"))); return; }
      vs.forEach(function (v, i) {
        var li = el("li"); li.setAttribute("data-version", v.version); li.appendChild(el("bdi", "", t("pub.view", { n: vs.length - i }) + " · " + String(v.version).slice(-8)));
        if (v.live) li.appendChild(pill(t("pub.live"), "ok"));
        else li.appendChild(button(t("pub.rollback"), "line", "undo", function () {
          if (!confirmAsk(t("pub.confirmRollback"))) return; flash("");
          call("POST", P(E.id, "/rollback"), { version: v.version }).then(function () { flash(t("pub.rolledBack"), "ok"); loadVersions(card); }, function (e) { flash(errText(e)); });
        }));
        ul.appendChild(li);
      }); card.appendChild(ul);
    }, function (e) { card.appendChild(el("p", "ws-msg", errText(e))); });
  }

  /* ───── النطاق ───── */
  function dnsBlock(dns) {
    var b = el("div", "bld-dns"); b.setAttribute("data-dns", "");
    [["txt", dns && dns.txt, "value"], ["cname", dns && dns.cname, "target"]].forEach(function (x) {
      if (!x[1]) return; var r = el("div", "bld-rec"); r.appendChild(el("h4", "", t("dom." + x[0])));
      var n = el("p"); n.appendChild(el("span", "", t("dom.name") + ": ")); var nb = el("bdi", "", x[1].name); nb.setAttribute("dir", "ltr"); n.appendChild(nb); r.appendChild(n);
      var v = el("p"); v.appendChild(el("span", "", t("dom.value") + ": ")); var vb = el("bdi", "", x[1][x[2]]); vb.setAttribute("dir", "ltr"); v.appendChild(vb); r.appendChild(v); b.appendChild(r);
    }); return b;
  }
  function tabDomain() {
    var panel = E.panel, card = el("section", "bld-card2"), listBox = el("div"); panel.appendChild(card);
    card.appendChild(el("h3", "", t("dom.title"))); card.appendChild(el("p", "bld-help", t("dom.lead")));
    var hi = input("text", "", 253); hi.setAttribute("dir", "ltr"); hi.placeholder = t("dom.hostPh"); card.appendChild(field("bld-dom", t("dom.host"), hi));
    var add = button(t("dom.add"), "primary", "plus", function () {
      var h = hi.value.trim().toLowerCase(); if (!h) { hi.focus(); return; } add.disabled = true; flash("");
      call("POST", P(E.id, "/domains"), { host: h }).then(function () { hi.value = ""; add.disabled = false; render(); }, function (e) { add.disabled = false; flash(errText(e)); });
    }); add.setAttribute("data-bld-dom-add", ""); card.appendChild(add); card.appendChild(listBox);
    function render() {
      clear(listBox);
      call("GET", P(E.id, "/domains")).then(function (r) {
        var ds = (r.domains || []).filter(function (d) { return d.type === "custom"; });
        if (!ds.length) { listBox.appendChild(el("p", "bld-help", t("dom.none"))); return; }
        ds.forEach(function (d) {
          var li = el("div", "bld-dom"); li.setAttribute("data-domain", d.host);
          var top = el("div", "bld-card-top"), hb = el("bdi", "", d.host); hb.setAttribute("dir", "ltr"); top.appendChild(el("h4")); top.firstChild.appendChild(hb);
          top.appendChild(pill(t("dom.status." + d.status) || d.status, d.status === "active" ? "ok" : d.status === "failed" ? "bad" : "warn")); li.appendChild(top);
          var rec = el("div"); li.appendChild(rec);
          if (d.status !== "active") call("POST", P(E.id, "/domains"), { host: d.host }).then(function (a) { if (a && a.dns) rec.appendChild(dnsBlock(a.dns)); }, function () { });
          var acts = el("div", "bld-actions"), msg = el("p", "bld-help");
          if (d.status !== "active") acts.appendChild(button(t("dom.verify"), "line", "check", function () {
            msg.textContent = t("dom.checking");
            call("POST", P(E.id, "/domains/" + encodeURIComponent(d.host) + "/verify")).then(function (v) { if (v && v.status === "pending_dns") { msg.textContent = t("dom.missing", { n: (v.missing || []).length }); } else render(); }, function (e) { msg.textContent = errText(e); });
          }));
          acts.appendChild(button(t("dom.remove"), "sec", "trash", function () { if (!confirmAsk(t("dom.confirmRemove"))) return; call("DELETE", P(E.id, "/domains/" + encodeURIComponent(d.host))).then(render, function (e) { flash(errText(e)); }); }));
          li.appendChild(acts); li.appendChild(msg); listBox.appendChild(li);
        });
      }, function (e) { listBox.appendChild(el("p", "ws-msg", errText(e))); });
    }
    render();
  }

  /* ───── الإقلاع ───── */
  function start() {
    if (!CORE) { mount(state("", "browser", t("label"), t("notConfigured"))); return; }
    A.session().then(function (s) {
      if (!s) { A.goLogin(); return; }
      var m = /[?&]site=([a-z0-9-]{3,63})(?:&|#|$)/.exec(location.search || ""), pg = /[?&]page=([a-z0-9-]{1,63})(?:&|#|$)/.exec(location.search || "");   // رابط من لوحة الموقع (account/website/)
      var tb = /[?&]tab=(content|preview|publish|domain)(?:&|#|$)/.exec(location.search || "");
      if (m) { wantPage = pg ? pg[1] : ""; wantTab = tb ? tb[1] : ""; fromDash = true; showEditor(m[1]); return; }
      showList();
    });
  }
  start();
})();
