/* صفحة المحرّر (account/editor/?id=<مشروع>&page=<slug>): تفتح «مطوّر الصفحات» الحقيقي (pb.js) على صفحة من مستند موقع المشروع.
   الحفظ عبر مضيف pb-host.js (replace_page على Core)؛ الإغلاق يعود إلى لوحة الموقع. لا منطق محرّر هنا. */
(function () {
  "use strict";
  var A = window.SabyorAuth, doc = document;
  if (!A) return;
  var root = doc.getElementById("pb-editor-root"); if (!root) return;
  var CORE = String(A.meta("sabyor-core") || "").replace(/\/+$/, ""), q = new URLSearchParams(location.search);
  var ID = q.get("id") || "", WANT = q.get("page") || "index";
  function t(k) { return A.tr("editor." + k) || k; }
  function say(msg, back) { root.textContent = ""; var p = doc.createElement("p"); p.className = "ws-msg"; p.textContent = msg; root.appendChild(p); if (back) { var a = doc.createElement("a"); a.className = "btn"; a.href = back; a.textContent = t("back"); root.appendChild(a); } root.setAttribute("aria-busy", "false"); }
  function websiteUrl() { var u = A.meta("sabyor-url-website") || "../website/"; return u + (ID ? "?id=" + encodeURIComponent(ID) : ""); }
  function call(method, path, body, raw) {
    return A.session().then(function (s) {
      if (!s) { A.goLogin(); throw new Error("unauthorized"); }
      var o = { method: method, headers: { "Authorization": "Bearer " + s.access_token }, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" };
      if (raw !== undefined) { o.headers["Content-Type"] = "application/octet-stream"; o.body = raw; } else if (body !== undefined) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
      return fetch(CORE + path, o).then(function (r) {
        return r.text().then(function (txt) {
          var j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = null; }
          if (r.ok) return j;
          var er = j && j.error ? j.error : {}, e2 = new Error(String(er.code || "http_" + r.status)); e2.code = String(er.code || "http_" + r.status); e2.status = r.status; if (r.status === 401) A.goLogin(); throw e2;
        });
      }, function () { var e3 = new Error("network"); e3.code = "network"; throw e3; });
    });
  }
  if (!CORE) return say(t("unavailable"), null);
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(ID)) return say(t("noid"), A.meta("sabyor-url-webspace") || "../webspace/");
  if (typeof PBApp === "undefined" || !window.PBHost) return say(t("broken"), websiteUrl());
  call("GET", "/v1/projects/" + ID + "/site").then(function (v) {
    var pg = null; v.doc.pages.forEach(function (p) { if (p.slug === WANT) pg = p; });
    if (!pg) return say(t("nopage"), websiteUrl());
    window.PBHost.attach({ call: call, project: ID, doc: v.doc, rev: v.rev });
    window.PBHost.loadMedia().catch(function () { });
    try { PBAdmin.refresh = function () { }; } catch (e) { /* واجهة قائمة الصفحات غير موجودة هنا */ }
    var close0 = PBApp.close.bind(PBApp);
    PBApp.close = function (force, cb) { return close0(force, function () { if (cb) try { cb(); } catch (e) { /* لا شيء */ } location.href = websiteUrl(); }); };
    root.setAttribute("aria-busy", "false"); root.textContent = "";
    var cp = JSON.parse(JSON.stringify(pg)); cp.slug = window.PBHost.editorSlug(pg.slug); PBApp.open(cp, cp.slug, false);
  }).then(null, function (e) { say(t(e && e.code === "site_not_found" ? "nosite" : "load") + (e && e.code ? " (" + e.code + ")" : ""), websiteUrl()); });
})();
