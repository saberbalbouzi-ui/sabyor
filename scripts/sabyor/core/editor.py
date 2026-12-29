"""صفحة المحرّر (account/editor/?id=&page=) × EN/FR/AR: تستضيف «مطوّر الصفحات» الحقيقي فوق Customer API لمنصة Core.
 - الحزمة pb.js تُولَّد من platform/core/vendor/pb (core/pbbundle.py) وتُحمَّل في هذه الصفحة وحدها.
 - واجهة المحرّر نفسها بنصوصه الأصلية (عربية)؛ ما تملكه هذه الصفحة (التحميل/الأخطاء/الرجوع) بثلاث لغات.
 - السياسة الأمنية أوسع من بقية صفحات الحساب لسبب واحد موثَّق: لوحة التصميم تعرض الصفحة في iframe srcdoc بسكربت الحركات (المُولَّد من المُصرِّف لا من المستند)
   وiframe srcdoc يرث سياسة الأب، فيلزم script-src 'unsafe-inline'. يقابله: كل نص في الصفحة يُنقّى من <script> ومعالجات on* وjavascript: في Core عند كل حفظ (sanitizePbPage)،
   والاتصال محصور بخدمة الحساب وخدمة المواقع. خطوط Google مسموحة هنا فقط لقائمة الخطوط في المحرّر (المواقع المنشورة تحمل خطها محلياً)."""
from urllib.parse import urlparse
from .config import CORE_URL, API_URL, rel_to
from .components import esc
from .sites import document, _chrome
from .account import NOSCRIPT


def editor_csp():
    origins = []
    for u in (API_URL, CORE_URL):
        if u:
            p = urlparse(u); o = f"{p.scheme}://{p.netloc}"
            if o not in origins: origins.append(o)
    return ("default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https:; media-src 'self' blob: https:; font-src 'self' data: https://fonts.gstatic.com; "
            f"connect-src 'self' {' '.join(origins) or chr(39) + 'none' + chr(39)} blob: data:; frame-src 'self' blob: data: about:; base-uri 'self'; form-action 'none'; object-src 'none'")


def render_editor_page(page, lang, ver_site, ver_acct):
    k = _chrome(page, lang, "editor"); title = k["a"]["title"]["editor"]
    main = f'''<main id="main" class="ws bld web">
<h1 id="pb-editor-title" class="sr">{esc(title)}</h1>
<section id="pb-editor-root" class="bld-app web-app" aria-live="polite" aria-busy="true"><noscript><p class="ws-msg">{esc(NOSCRIPT[lang])}</p></noscript></section>
</main>'''
    from .config import builder_content
    ed = k["a"].get("editor_ui") or {}
    return document(page, lang, ver_acct, main, "editor", False, title, "bld-page web-page", "", csp=editor_csp(),
                    scripts=("portal-auth.js", "portal-sites.js", "pb-host.js", "pb.js", "portal-editor.js"), css_extra=("builder.css", "webspace.css"),
                    i18n_extra={"builder": builder_content(lang), "editor": ed}, metas_extra={"sabyor-core": CORE_URL})
