"""SABYOR Web Workspace (account/webspace/) ولوحة الموقع الواحد (account/website/?id=) × EN/FR/AR.
واجهة العميل التشغيلية فوق Customer API لمنصة Core (مواقعي، إنشاء، استيراد، الحساب | نظرة عامة، صفحات، وسائط، تصميم، نشر ونطاقات، SEO، تواصل، مستخدمون، نسخ، خدمات).
 - هيكل ثابت فقط؛ كل الشاشات يرسمها portal-web.js (DOM بـtextContent). النصوص من content/web.json (+ أخطاء Core من content/builder.json).
 - Workspace العام منفصل عن لوحة الموقع الواحد: صفحتان بمعرّفين مختلفين وبيانات مختلفة؛ والربط بينهما بـ?id=.
 - السياسة الأمنية (CSP) هي نفسها لصفحة «مواقعي الإلكترونية»: الاتصال بخدمة الحساب وخدمة المواقع فقط؛ بلا سكربت مضمَّن.
 - عنوان خدمة المواقع من SABYOR_CORE_URL (فارغ ⇒ الصفحة تعرض «غير متاحة بعد» ولا تتصل بشيء)."""
from .config import CORE_URL, builder_content, web_content
from .components import esc
from .sites import document, _w, _chrome
from .account import acct_url, NOSCRIPT
from .builder import B_SPRITE, _csp


def render_web_page(page, lang, ver_site, ver_acct):
    w = web_content(lang); b = builder_content(lang); k = _chrome(page, lang, page["id"])
    site = page["id"] == "website"
    title = k["a"]["title"][page["id"]]
    sub = w["d"]["missing"] if site else w["ws"]["sub"]
    main = f'''{B_SPRITE}<main id="main" class="ws bld web">
<section class="bld-head" aria-labelledby="web-title"><p class="kick">{_w("grid")}<span>{esc(w["label"])}</span></p>
<h1 id="web-title">{esc(title)}</h1>{"" if site else f'<p class="sub">{esc(sub)}</p>'}</section>
<section id="web-app" class="bld-app web-app" data-web="{"site" if site else "ws"}" aria-live="polite" aria-busy="true"><noscript><p class="ws-msg">{esc(NOSCRIPT[lang])}</p></noscript></section>
</main>'''
    bar = (f'<a class="bi" href="{k["account"]}">{_w("user")}<span>{esc(k["w"]["bar"]["account"])}</span></a>'
           f'<a class="bi hot" href="{acct_url(lang, "workspace", page)}">{_w("home")}<span>{esc(k["w"]["menu"]["workspace"])}</span></a>')
    return document(page, lang, ver_acct, main, page["id"], True, sub, "bld-page web-page", bar, csp=_csp(),
                    scripts=("portal-auth.js", "portal-sites.js", "portal-web.js"), css_extra=("builder.css", "webspace.css"),
                    i18n_extra={"builder": b, "web": w}, metas_extra={"sabyor-core": CORE_URL})
