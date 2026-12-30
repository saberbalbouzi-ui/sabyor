/* Sabyor — حالة الحساب في الصفحات العامة (تُحقن فقط حين يكون علم SABYOR_ACCOUNT مفعَّلاً عند البناء).
   يقرأ وجود الجلسة فقط محلياً (لا يتحقق عبر الشبكة؛ التحقق الفعلي في الصفحة المحمية نفسها وفي الخادم):
   - الرئيسية: الزائر يرى «دخول» و«إنشاء حساب» ([data-guest])؛ المسجَّل يرى اسمه مع قائمة صغيرة (إعدادات الحساب + خروج) ([data-member])، والمحتوى نفسه للحالتين.
   - بطاقات التطبيقات ([data-app]): href الافتراضي = الدخول مع returnTo (يعمل بلا JS)؛ مع جلسة يصبح data-app-href = التطبيق مباشرة بلا صفحة وسيطة.
   - الخروج ([data-signout]): يمسح الجلسة محلياً وينهيها في الخادم (best-effort) ثم تعود الواجهة إلى وضع الزائر دون إعادة تحميل.
   - بقية الصفحات العامة: رابط «دخول/مواقعي» ([data-acct]) كما كان. */
(function () {
  "use strict";
  var q = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  if (!q("[data-acct],[data-gate],[data-acct-href],[data-guest],[data-member],[data-app]").length) return;
  var SK = "sabyor_session", RTK = "sabyor_rt", PANEL = "alyssum_sb_session";
  function meta(n) { var m = document.querySelector('meta[name="' + n + '"]'); return m ? String(m.getAttribute("content") || "") : ""; }
  function session() {
    var now = Math.floor(Date.now() / 1000), found = null;
    ["localStorage", "sessionStorage"].forEach(function (k) {
      try {
        var s = JSON.parse(window[k].getItem(SK) || "null");
        if (s && s.access_token && (Number(s.expires_at) > now || s.refresh_token)) found = found || s;   // منتهية بلا refresh ⇒ لا جلسة
      } catch (e) { /* لا شيء */ }
    });
    return found;
  }
  function label(s) {
    var n = String((s && s.name) || "").trim(); if (n) return n;
    var m = String((s && s.email) || "").split("@")[0]; return m || "";
  }
  function initials(t) {
    var w = String(t || "").trim().split(/[\s._-]+/).filter(Boolean);
    return (w.length > 1 ? w[0].charAt(0) + w[1].charAt(0) : String(t || "").trim().slice(0, 2)).toUpperCase();
  }
  function apply() {
    var s = session(), has = !!s;
    q("[data-acct]").forEach(function (a) {
      a.textContent = a.getAttribute(has ? "data-l-my" : "data-l-in") || a.textContent;
      a.setAttribute("href", a.getAttribute(has ? "data-account" : "data-login") || a.getAttribute("href"));
    });
    q("[data-acct-href]").forEach(function (a) { a.setAttribute("href", a.getAttribute(has ? "data-account" : "data-login") || a.getAttribute("href")); });
    q("[data-acct-me]").forEach(function (a) { a.hidden = !has; });
    q("[data-guest]").forEach(function (a) { a.hidden = has; });
    q("[data-member]").forEach(function (a) { a.hidden = !has; });
    var nm = label(s);
    q("[data-name]").forEach(function (e) { e.textContent = nm; });
    q("[data-av]").forEach(function (e) { e.textContent = initials(nm); });
    q("[data-gate]").forEach(function (a) { var u = a.getAttribute("data-sites"); if (!a.hasAttribute("data-g0")) a.setAttribute("data-g0", a.getAttribute("href") || ""); a.setAttribute("href", has && u ? u : a.getAttribute("data-g0")); });
    q("[data-app]").forEach(function (a) { if (!a.hasAttribute("data-a0")) a.setAttribute("data-a0", a.getAttribute("href") || ""); a.setAttribute("href", has ? (a.getAttribute("data-app-href") || a.getAttribute("data-a0")) : a.getAttribute("data-a0")); });
  }
  function signOut() {
    var s = session(), api = meta("sabyor-api"), key = meta("sabyor-key");
    ["localStorage", "sessionStorage"].forEach(function (k) { try { window[k].removeItem(SK); window[k].removeItem(RTK); window[k].removeItem(PANEL); } catch (e) { /* لا شيء */ } });
    apply();
    if (s && api) { try { fetch(api + "/auth/v1/logout", { method: "POST", headers: { Authorization: "Bearer " + s.access_token, apikey: key }, credentials: "omit", keepalive: true }).catch(function () { /* لا شيء */ }); } catch (e) { /* لا شيء */ } }
  }
  document.addEventListener("click", function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest("[data-signout]") : null;
    if (!t) return; ev.preventDefault();
    var d = t.closest("details"); if (d) d.open = false;
    signOut();
  });
  window.addEventListener("storage", function (ev) { if (ev.key === SK || ev.key === null) apply(); });
  window.addEventListener("pageshow", function (ev) { if (ev.persisted) apply(); });   // الرجوع من تطبيق بعد خروج ⇒ لا حالة قديمة
  apply();
})();
