/* Sabyor — معالج «من وصف نشاطك» (From Description) داخل account/web/: يعرض الرحلة فقط؛ كل ذكاء الأسئلة والتحليل والاستراتيجية على الخادم (/v1/architect/*).
   لا يوجد هنا أي نص برومبت ولا مفاتيح ولا اتصال بنموذج؛ الحالة (state) كائن JSON صغير يُنقّيه الخادم في كل استدعاء.
   التوليد النهائي: POST /v1/projects/:id/site {source:"architect", state, briefHash, confirm:true} ثم فتح SABYOR Builder.
   DOM بـtextContent فقط. يُحمَّل قبل portal-web.js ويُستدعى منه عبر window.SabyorDescribe.start(ctx). */
(function () {
  "use strict";
  window.SabyorDescribe = { start: start };

  function start(c) {
    var el = c.el, host = c.host, doc = document;
    var S = { lang: c.lang || "en", name: "", addr: "", touched: false, fields: [], summary: "", helper: { offerings: "", audience: "", region: "" }, state: null, caps: null, profiles: [], created: null, pages: null, sending: false, faded: null };
    function t(k, v) { return c.t("cr.fd." + k, v); }
    function api(method, path, body) { return c.call(method, path, body); }
    function norm(s) { return String(s == null ? "" : s); }

    /* ───── هيكل ثابت: عنوان + شريط خطوات صادق + منطقة المحتوى ───── */
    var STEPS = ["basics", "describe", "questions", "review"];
    function frame(stepKey, title, sub) {
      c.clear(host); c.flash("");
      host.appendChild(c.button(t("back"), "sec", "chevi", function () { c.onBack(); }));
      var ol = el("ol", "web-steps fd-steps"); ol.setAttribute("aria-label", t("stepsLabel"));
      STEPS.forEach(function (k, i) { var li = el("li", k === stepKey ? "on" : ""); if (k === stepKey) li.setAttribute("aria-current", "step"); li.appendChild(el("i", "", String(i + 1))); li.appendChild(el("span", "", t("step." + k))); ol.appendChild(li); });
      host.appendChild(ol); host.appendChild(el("h2", "web-h1", title)); if (sub) host.appendChild(c.help(sub));
      if (S.caps && S.caps.simulated) { var sb = el("p", "bld-flash warn fd-sim"); sb.textContent = (S.caps.badge && (S.caps.badge[S.lang] || S.caps.badge.en)) || t("sim"); sb.setAttribute("data-simulated", ""); host.appendChild(sb); }
      host.appendChild(c.flashBox);
    }
    function busy(btn, on, label) { btn.disabled = !!on; if (btn.lastChild) btn.lastChild.textContent = label; }
    function failMsg(e) { return c.errText(e); }

    /* ───── 0) القدرات والمجالات ───── */
    function begin() {
      c.clear(host); host.appendChild(c.button(t("back"), "sec", "chevi", function () { c.onBack(); })); c.loading(host);
      api("GET", "/v1/architect/profiles?lang=" + encodeURIComponent(S.lang)).then(function (r) {
        S.caps = r; S.profiles = r.fields || [];
        if (!r.available) return unavailable();
        basics();
      }, function (e) { c.clear(host); host.appendChild(c.button(t("back"), "sec", "chevi", function () { c.onBack(); })); host.appendChild(c.flashBox); c.flash(failMsg(e)); });
    }
    function unavailable() {
      c.clear(host); host.appendChild(c.button(t("back"), "sec", "chevi", function () { c.onBack(); }));
      var a = c.button(t("useTemplate"), "primary", "tpl", function () { c.onTemplate(); }); a.setAttribute("data-fd-unavailable", "");
      host.appendChild(c.state("", "wand", t("unavailable"), t("unavailableD"), a));
    }

    /* ───── 1) الأساسيات ───── */
    function basics() {
      frame("basics", t("basicsTitle"), t("basicsHelp"));
      var f = el("form", "bld-form"); f.noValidate = true; f.setAttribute("data-fd-basics", "");
      var name = c.input("text", S.name, 80), addr = c.input("text", S.addr, 63); addr.setAttribute("dir", "ltr");
      name.addEventListener("input", function () { if (!S.touched) addr.value = c.slugify(name.value); });
      addr.addEventListener("input", function () { S.touched = true; });
      f.appendChild(c.field("web-name", t("name"), name, t("nameHint"))); f.appendChild(c.field("web-addr", t("address"), addr, t("addressHelp")));
      var lw = el("div", "bld-f"); lw.appendChild(el("p", "bld-lab", t("lang")));
      lw.appendChild(c.chips([{ v: "ar", label: "AR" }, { v: "fr", label: "FR" }, { v: "en", label: "EN" }], S.lang, function (v) { if (v !== S.lang) { S.name = name.value.trim(); S.addr = addr.value.trim().toLowerCase(); S.lang = v; S.state = null; S.caps = null; S.fields = []; refetch(); } }, t("lang")));
      f.appendChild(lw);
      var fw = el("div", "bld-f"); fw.appendChild(el("p", "bld-lab", t("fieldLabel"))); fw.appendChild(c.help(t("fieldHint")));
      var g = el("div", "bld-chips fd-fields"); g.setAttribute("role", "group"); g.setAttribute("aria-label", t("fieldLabel")); var max = S.caps.maxFields || 2;
      S.profiles.forEach(function (p) {
        var b = el("button", "chip bld-chip", p.label); b.type = "button"; b.setAttribute("data-field", p.id); b.setAttribute("aria-pressed", S.fields.indexOf(p.id) >= 0 ? "true" : "false");
        b.addEventListener("click", function () {
          var i = S.fields.indexOf(p.id);
          if (i >= 0) S.fields.splice(i, 1); else { if (S.fields.length >= max) S.fields.shift(); S.fields.push(p.id); }
          Array.prototype.forEach.call(g.children, function (x) { x.setAttribute("aria-pressed", S.fields.indexOf(x.getAttribute("data-field")) >= 0 ? "true" : "false"); });
        }); g.appendChild(b);
      }); fw.appendChild(g); f.appendChild(fw);
      var go = c.button(t("next"), "primary", "send"); go.type = "submit"; f.appendChild(go);
      f.addEventListener("submit", function (ev) {
        ev.preventDefault(); c.flash(""); S.name = name.value.trim(); S.addr = addr.value.trim().toLowerCase();
        if (!S.name) { c.flash(A().tr("builder.err.bad_request")); name.focus(); return; }
        if (!S.created && !c.SLUG_RE.test(S.addr)) { c.flash(A().tr("builder.err.bad_project")); addr.focus(); return; }
        busy(go, true, t("wait")); ensureState().then(describe, function (e) { busy(go, false, t("next")); c.flash(failMsg(e)); });
      }); host.appendChild(f);
    }
    function A() { return window.SabyorAuth; }
    function refetch() { c.clear(host); c.loading(host); api("GET", "/v1/architect/profiles?lang=" + encodeURIComponent(S.lang)).then(function (r) { S.caps = r; S.profiles = r.fields || []; basics(); }, function (e) { basics(); c.flash(failMsg(e)); }); }
    /** يبني الحالة من الأساسيات (يحفظ الإجابات اللاحقة إن لم تتغيّر اللغة والمجال) */
    function ensureState() {
      var same = S.state && S.state.lang === S.lang && JSON.stringify(S.state.answers.field || []) === JSON.stringify(S.fields);
      var p = same ? Promise.resolve(S.state) : api("POST", "/v1/architect/step", { action: "start", lang: S.lang }).then(function (r) { return r.state; }).then(function (st) {
        return S.fields.length ? api("POST", "/v1/architect/step", { state: st, action: "answer", id: "field", value: S.fields }).then(function (r) { return r.state; }) : st;
      });
      return p.then(function (st) { return api("POST", "/v1/architect/step", { state: st, action: "answer", id: "name", value: S.name }); }).then(function (r) { S.state = r.state; });
    }

    /* ───── 2) وصف النشاط + مساعد الكتابة + اقتراحات مستخرجة ───── */
    function describe() {
      frame("describe", t("describeTitle"), t("describeHelp"));
      var f = el("form", "bld-form"); f.noValidate = true; f.setAttribute("data-fd-describe", "");
      var ta = c.textarea(S.summary || norm(S.state.answers.summary), 6, 600); ta.setAttribute("data-fd-summary", "");
      f.appendChild(c.field("fd-summary", t("summaryLabel"), ta, t("summaryHint")));
      var cnt = el("p", "bld-help fd-count"); function upd() { cnt.textContent = t("count", { n: ta.value.length, max: 600 }); } ta.addEventListener("input", upd); upd(); f.appendChild(cnt);
      var tips = el("ul", "fd-tips"); f.appendChild(tips);
      var det = el("details", "fd-helper"); det.appendChild(el("summary", "", t("helperTitle"))); det.appendChild(c.help(t("helperHelp")));
      var of = c.textarea(S.helper.offerings, 3, 400), au = c.input("text", S.helper.audience, 120), rg = c.input("text", S.helper.region, 120);
      det.appendChild(c.field("fd-h-of", t("helperOfferings"), of, t("helperOfferingsHint"))); det.appendChild(c.field("fd-h-au", t("helperAudience"), au)); det.appendChild(c.field("fd-h-rg", t("helperRegion"), rg));
      var hb = c.button(t("helperGo"), "sec", "wand", function () {
        S.helper = { offerings: of.value, audience: au.value, region: rg.value }; busy(hb, true, t("wait")); c.flash("");
        api("POST", "/v1/architect/assist", { lang: S.lang, name: S.name, fields: S.fields, offerings: of.value.split(/[\n;,،؛]+/).map(function (x) { return x.trim(); }).filter(Boolean), audience: au.value, region: rg.value }).then(function (r) {
          ta.value = r.text; upd(); busy(hb, false, t("helperGo")); c.flash(t("helperDone"), "ok"); ta.focus();
        }, function (e) { busy(hb, false, t("helperGo")); c.flash(failMsg(e)); });
      }); hb.setAttribute("data-fd-assist", ""); det.appendChild(hb); f.appendChild(det);
      var sug = el("div", "fd-sug"); sug.hidden = true; sug.setAttribute("aria-live", "polite"); f.appendChild(sug);
      var go = c.button(t("next"), "primary", "send"); go.type = "submit"; f.appendChild(go);
      api("POST", "/v1/architect/analyze", { state: S.state, text: "", lang: S.lang }).then(function (r) { r.tips.forEach(function (x) { tips.appendChild(el("li", "", x)); }); }, function () { /* النصائح اختيارية */ });
      var stage = 0, found = null;
      f.addEventListener("submit", function (ev) {
        ev.preventDefault(); c.flash(""); S.summary = ta.value.trim();
        if (!S.summary) { c.flash(t("needSummary")); ta.focus(); return; }
        if (stage === 1) return apply();
        busy(go, true, t("analyzing"));
        api("POST", "/v1/architect/analyze", { state: S.state, text: S.summary, lang: S.lang }).then(function (r) {
          busy(go, false, t("next")); found = r; var warns = [];
          if (r.languageMismatch) warns.push(t("warnLang")); if (r.warnings.indexOf("contacts_in_text") >= 0) warns.push(t("warnContacts")); if (r.tooShort) warns.push(t("warnShort"));
          var list = r.suggestions.filter(function (x) { return !(x.kind === "field" && S.fields.indexOf(x.value) >= 0); });
          if (!warns.length && !list.length) return apply();
          stage = 1; go.lastChild.textContent = t("sugContinue"); c.clear(sug); sug.hidden = false;
          warns.forEach(function (w) { sug.appendChild(el("p", "bld-flash warn", w)); });
          if (list.length) { sug.appendChild(el("h3", "", t("sugTitle"))); sug.appendChild(c.help(t("sugHelp"))); }
          var boxes = [];
          list.forEach(function (x) {
            var lb = el("label", "fd-sg"), cb = el("input"); cb.type = "checkbox"; cb.checked = x.kind === "field" || x.kind === "offering"; cb.value = x.id; boxes.push(cb);
            lb.appendChild(cb); lb.appendChild(el("span", "fd-sgk", t("kind." + x.kind))); var v = el("bdi", "", x.label || x.value); lb.appendChild(v); sug.appendChild(lb);
          });
          found.boxes = boxes; sug.scrollIntoView && sug.scrollIntoView({ block: "nearest" });
        }, function (e) { busy(go, false, t("next")); c.flash(failMsg(e)); });
      });
      function apply() {
        busy(go, true, t("wait"));
        api("POST", "/v1/architect/step", { state: S.state, action: "answer", id: "summary", value: S.summary }).then(function (r) {
          S.state = r.state; var ids = found && found.boxes ? found.boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; }) : [];
          return ids.length ? api("POST", "/v1/architect/step", { state: S.state, action: "accept", ids: ids }) : r;
        }).then(function (r) { S.state = r.state; if (S.state.profileIds) S.fields = S.state.profileIds.slice(); questions(); }, function (e) { busy(go, false, t("next")); stage = 0; c.flash(failMsg(e)); });
      }
      host.appendChild(f);
    }

    /* ───── 3) أسئلة تدريجية تتكيّف مع المجال ───── */
    function questions(prefetched) {
      var p = prefetched ? Promise.resolve(prefetched) : api("POST", "/v1/architect/step", { state: S.state, action: "next" });
      c.clear(host); c.loading(host);
      p.then(function (r) {
        S.state = r.state;
        if (!r.questions.length) return review();
        frame("questions", t("qTitle"), t("qHelp"));
        var pr = el("div", "fd-prog"); var bar = el("i"); bar.style.width = r.progress.percent + "%"; pr.appendChild(bar); pr.setAttribute("role", "progressbar"); pr.setAttribute("aria-valuenow", String(r.progress.percent)); pr.setAttribute("aria-valuemin", "0"); pr.setAttribute("aria-valuemax", "100"); host.insertBefore(pr, c.flashBox);
        host.insertBefore(el("p", "bld-help", t("progress", { done: r.progress.done, total: r.progress.total })), c.flashBox);
        var f = el("form", "bld-form"); f.noValidate = true; f.setAttribute("data-fd-questions", ""); var getters = [];
        r.questions.forEach(function (q) { var g = control(q, f); getters.push(g); });
        var row = el("div", "fd-row");
        var go = c.button(t("cont"), "primary", "send"); go.type = "submit"; row.appendChild(go);
        if (r.canReview) row.appendChild(c.button(t("reviewNow"), "sec", "page", function () { review(); }));
        f.appendChild(row);
        f.addEventListener("submit", function (ev) {
          ev.preventDefault(); c.flash(""); busy(go, true, t("wait")); var chain = Promise.resolve(), bad = null;
          getters.forEach(function (g) {
            chain = chain.then(function () {
              var v = g.value(); if (g.skipped()) return api("POST", "/v1/architect/step", { state: S.state, action: "skip", id: g.q.id }).then(function (x) { S.state = x.state; });
              if (v === "" || v == null || (Array.isArray(v) && !v.length)) { if (g.q.required) { bad = g; throw { code: "bad_answer" }; } return api("POST", "/v1/architect/step", { state: S.state, action: "skip", id: g.q.id }).then(function (x) { S.state = x.state; }); }
              return api("POST", "/v1/architect/step", { state: S.state, action: "answer", id: g.q.id, value: v }).then(function (x) { S.state = x.state; });
            });
          });
          chain.then(function () { questions(); }, function (e) { busy(go, false, t("cont")); if (bad && bad.focus) bad.focus(); c.flash(failMsg(e)); });
        }); host.appendChild(f);
      }, function (e) { frame("questions", t("qTitle")); c.flash(failMsg(e)); });
    }
    /** عنصر إدخال لسؤال؛ يعيد {q,value(),skipped(),focus()} */
    function control(q, form) {
      var id = "fd-q-" + q.id, w, ctl, get, skipped = false, ph = (q.examples && q.examples[0]) || "";
      if (q.type === "text") { ctl = c.input("text", "", 200); if (ph) ctl.placeholder = ph; get = function () { return ctl.value.trim(); }; }
      else if (q.type === "longtext") { ctl = c.textarea("", 4, 600); if (ph) ctl.placeholder = ph; get = function () { return ctl.value.trim(); }; }
      else if (q.type === "list") { ctl = c.textarea("", 4, 600); ctl.placeholder = ph || t("listHint"); get = function () { return ctl.value.split(/[\n;,،؛]+/).map(function (x) { return x.trim(); }).filter(Boolean); }; }
      else {
        var sel = [], multi = q.type === "multi", max = q.max || 1; ctl = el("div", "bld-chips"); ctl.setAttribute("role", "group");
        (q.options || []).forEach(function (o) {
          var b = el("button", "chip bld-chip", o.label); b.type = "button"; b.setAttribute("data-opt", o.id); b.setAttribute("aria-pressed", "false");
          b.addEventListener("click", function () {
            var i = sel.indexOf(o.id);
            if (i >= 0) sel.splice(i, 1); else { if (!multi) sel = []; if (multi && sel.length >= max) sel.shift(); sel.push(o.id); }
            Array.prototype.forEach.call(ctl.children, function (x) { x.setAttribute("aria-pressed", sel.indexOf(x.getAttribute("data-opt")) >= 0 ? "true" : "false"); });
          }); ctl.appendChild(b);
        });
        get = function () { return multi ? sel.slice() : sel[0] || ""; };
      }
      w = c.field(id, q.label + (q.required ? "" : " " + t("optional")), ctl, q.hint || ""); w.setAttribute("data-q", q.id);
      if (!q.required) { var sk = el("label", "fd-skip"), cb = el("input"); cb.type = "checkbox"; cb.addEventListener("change", function () { skipped = cb.checked; }); sk.appendChild(cb); sk.appendChild(el("span", "", t("skip"))); w.appendChild(sk); }
      form.appendChild(w);
      return { q: q, value: get, skipped: function () { return skipped && !q.required; }, focus: function () { try { (ctl.focus ? ctl : ctl.firstChild).focus(); } catch (e) { /* لا شيء */ } } };
    }

    /* ───── 4) مراجعة الاستراتيجية والملخص وتأكيد التوليد ───── */
    function review() {
      c.clear(host); c.loading(host);
      api("POST", "/v1/architect/brief", { state: S.state }).then(function (r) {
        S.state = r.state; var b = r.brief; S.brief = b; renderReview(b);
      }, function (e) { frame("review", t("reviewTitle")); c.flash(failMsg(e)); if (e && e.code === "incomplete_brief") host.appendChild(c.button(t("editAnswers"), "sec", "chevi", function () { questions(); })); });
    }
    /** يعرض نص الملخص منسّقاً (عنوان/قوائم/اقتباس) بدل Markdown خام؛ DOM بـtextContent فقط */
    function briefView(text, dir) {
      var w = el("div", "fd-brief"); w.setAttribute("dir", dir || "auto"); var ul = null, lines = norm(text).split("\n");
      lines.forEach(function (ln, i) {
        if (i === 0 && /^#\s/.test(ln)) return; var m;
        if (/^-\s/.test(ln)) { if (!ul) { ul = el("ul", "fd-bl"); w.appendChild(ul); } ul.appendChild(el("li", "", ln.replace(/^-\s+/, ""))); return; }
        ul = null;
        if (/^".*"$/.test(ln)) { w.appendChild(el("blockquote", "fd-quote", ln.slice(1, -1))); return; }
        if ((m = /^([^:：]{1,40})\s*[:：]\s*(.*)$/.exec(ln))) { var row = el("p", "fd-kv"); row.appendChild(el("b", "", m[1])); if (m[2]) row.appendChild(doc.createTextNode(" " + m[2])); w.appendChild(row); return; }
        if (ln.trim()) w.appendChild(el("p", "", ln));
      }); return w;
    }
    function renderReview(b) {
      frame("review", t("reviewTitle"), t("reviewHelp"));
      var card = c.card(t("summaryTitle")); card.setAttribute("data-fd-review", ""); card.appendChild(briefView(b.text, b.dir));
      host.appendChild(card);
      var pc = c.card(t("pagesTitle")); pc.appendChild(c.help(t("pagesHelp"))); var ul = el("ul", "fd-pages"), want = {};
      b.pages.forEach(function (p) { want[p.id] = true; });
      b.pages.forEach(function (p) {
        var li = el("li"), lb = el("label", "fd-pg"), cb = el("input"); cb.type = "checkbox"; cb.checked = true; cb.value = p.id; cb.setAttribute("data-page", p.id); if (p.id === "index") cb.disabled = true;
        cb.addEventListener("change", function () { want[p.id] = cb.checked; refreshPages(); });
        lb.appendChild(cb); lb.appendChild(el("span", "", p.title || p.id)); if (p.suggested) lb.appendChild(el("em", "fd-sugb", t("suggested"))); li.appendChild(lb);
        if (p.sections && p.sections.length) { var sl = el("ul", "fd-secs"); sl.setAttribute("aria-label", t("sectionsOf")); p.sections.forEach(function (x) { sl.appendChild(el("li", "", x.label)); }); li.appendChild(sl); }
        ul.appendChild(li);
      }); pc.appendChild(ul); host.appendChild(pc);
      function refreshPages() {
        var ids = Object.keys(want).filter(function (k) { return want[k]; }); c.flash("");
        api("POST", "/v1/architect/step", { state: S.state, action: "pages", ids: ids }).then(function (r) { S.state = r.state; return review(); }, function (e) { c.flash(failMsg(e)); });
      }
      if (b.design) {
        var dc0 = c.card(t("designTitle")); dc0.setAttribute("data-fd-design", b.design.direction); dc0.appendChild(c.help(t("designHelp")));
        dc0.appendChild(el("h3", "fd-dir", b.design.label)); if (b.design.blurb) dc0.appendChild(el("p", "bld-help", b.design.blurb));
        var sw = el("div", "fd-sw"); sw.setAttribute("role", "img"); sw.setAttribute("aria-label", t("designPalette"));
        ["primary", "accent", "dark", "bg", "text"].forEach(function (k) { var i = el("i"); i.style.background = b.design.palette[k]; i.title = b.design.palette[k]; sw.appendChild(i); });
        dc0.appendChild(sw);
        var tg = el("p", "fd-tags"); tg.appendChild(el("span", "", t("designShape") + ": " + t("shape." + b.design.shape))); tg.appendChild(el("span", "", t("designDensity") + ": " + t("density." + b.design.density))); dc0.appendChild(tg);
        host.appendChild(dc0);
      }
      if (b.missing && b.missing.length) { var mc = c.card(t("missingTitle")); mc.appendChild(c.help(t("missingHelp"))); var ml = el("ul", "fd-missing"); b.missing.forEach(function (m) { ml.appendChild(el("li", "", m.label)); }); mc.appendChild(ml); host.appendChild(mc); }
      if (b.warnings && b.warnings.length) b.warnings.forEach(function (w) { host.appendChild(el("p", "bld-flash warn", t("warn." + w) || w)); });
      var dc = c.card(t("disclosureTitle")); dc.appendChild(el("p", "bld-help", b.disclosure && typeof b.disclosure === "object" ? (b.disclosure[S.lang] || b.disclosure.en || "") : String(b.disclosure || ""))); host.appendChild(dc);
      var f = el("form", "bld-form"); f.noValidate = true; f.setAttribute("data-fd-confirm", "");
      var addr = c.input("text", S.addr, 63); addr.setAttribute("dir", "ltr"); if (S.created) addr.disabled = true; addr.addEventListener("input", function () { S.touched = true; });
      f.appendChild(c.field("fd-addr", t("address"), addr, t("addressHelp")));
      var lb = el("label", "fd-confirm"), ck = el("input"); ck.type = "checkbox"; ck.setAttribute("data-fd-ok", ""); lb.appendChild(ck); lb.appendChild(el("span", "", t("confirm"))); f.appendChild(lb);
      var row = el("div", "fd-row"), go = c.button(t("generate"), "primary", "wand"); go.type = "submit"; go.setAttribute("data-fd-generate", ""); row.appendChild(go);
      row.appendChild(c.button(t("editAnswers"), "sec", "chevi", function () { questions(); })); row.appendChild(c.button(t("editDesc"), "sec", "edit", function () { describe(); })); f.appendChild(row);
      f.addEventListener("submit", function (ev) {
        ev.preventDefault(); c.flash(""); S.addr = addr.value.trim().toLowerCase();
        if (!S.created && !c.SLUG_RE.test(S.addr)) { c.flash(A().tr("builder.err.bad_project")); addr.focus(); return; }
        if (!ck.checked) { c.flash(t("needConfirm")); ck.focus(); return; }
        generate(b.briefHash);
      }); host.appendChild(f);
    }

    /* ───── 5) توليد ← فتح SABYOR Builder (لا شيء يُحفظ عند الفشل) ───── */
    function generate(hash) {
      if (S.sending) return; S.sending = true; c.clear(host);
      var box = el("div", "ws-state"); box.setAttribute("role", "status"); box.setAttribute("data-fd-generating", ""); box.appendChild(el("h3", "", t("generating"))); box.appendChild(el("p", "", t("generatingD"))); var sk = el("div", "ws-skel"); sk.appendChild(el("i")); sk.appendChild(el("i")); box.appendChild(sk); host.appendChild(box);
      var p = S.created ? Promise.resolve() : api("POST", "/v1/projects", { name: S.name, id: S.addr }).then(function () { S.created = S.addr; });
      p.then(function () { return api("POST", c.P(S.created, "/site"), { source: "architect", language: S.lang, name: S.name, state: S.state, briefHash: hash, confirm: true }); }).then(function () { S.sending = false; location.href = c.editorHref(S.created, "index"); }, function (e) {
        S.sending = false; failScreen(e, hash);
      });
    }
    function failScreen(e, hash) {
      c.clear(host); host.appendChild(c.button(t("back"), "sec", "chevi", function () { c.onBack(); }));
      var code = e && e.code ? String(e.code) : "generic", box = el("div", "ws-state bad"); box.setAttribute("data-fd-failed", code); box.appendChild(el("h3", "", t("failTitle")));
      box.appendChild(el("p", "", code === "architect_failed" ? t("failD") : failMsg(e))); if (code === "architect_failed") box.appendChild(el("p", "bld-help", t("failSafe")));
      var row = el("div", "fd-row");
      if (code === "brief_mismatch" || code === "bad_state") row.appendChild(c.button(t("reviewAgain"), "primary", "page", function () { review(); }));
      else row.appendChild(c.button(t("retry"), "primary", "refresh", function () { generate(hash); }));
      row.appendChild(c.button(t("editDesc"), "sec", "edit", function () { describe(); })); row.appendChild(c.button(t("useTemplate"), "sec", "tpl", function () { c.onTemplate(S.addr, S.name, S.lang); }));
      box.appendChild(row); host.appendChild(box);
    }
    begin();
  }
})();
