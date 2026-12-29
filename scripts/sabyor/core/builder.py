"""صفحة «مواقعي الإلكترونية» (account/builder/ × EN/FR/AR): واجهة العميل لإنشاء موقع وتحريره ومعاينته ونشره وربط نطاقه عبر Customer API لمنصة Core.
القشرة (الشريط العلوي والقائمة والشريط السفلي) مشتركة مع «مواقعي»/«مساحة عملي» عبر sites.document().
 - هيكل ثابت فقط؛ كل الشاشات يرسمها portal-builder.js (DOM بـtextContent، لا innerHTML ببيانات). النصوص من content/builder.json (تُدمج في JSON الصفحة وحدها).
 - لا JS مضمَّن. استثناء موثَّق في CSP هذه الصفحة وحدها: style-src يسمح بـ'unsafe-inline' كي يُعرَض معاينة الموقع داخل iframe معزول (sandbox بلا سكربت، srcdoc) —
   تُورَّث سياسة الصفحة إلى srcdoc، والموقع المُصرَّف يحمل style مضمَّناً؛ script-src يبقى 'self' بلا استثناء. وimg-src يسمح بـhttps: لصور المعاينة.
 - عنوان خدمة المواقع من SABYOR_CORE_URL (فارغ ⇒ الصفحة تعرض «غير متاح بعد» ولا تتصل بشيء)."""
from urllib.parse import urlparse

from .config import API_URL, CORE_URL, builder_content
from .components import esc
from .sites import document, _w, _ic, _chrome
from .account import acct_url, NOSCRIPT

# رموز خاصة بهذه الصفحة وحدها (لا تُضاف إلى سبرايت بقية الصفحات): viewBox 24، خطّية بـcurrentColor
_B = {
    "up": '<path d="m6 14 6-6 6 6"/>',
    "down": '<path d="m6 10 6 6 6-6"/>',
    "trash": '<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l.8 12.500h9.400L17.500 7M10 11v5M14 11v5"/>',
    "phone": '<rect x="7" y="2.500" width="10" height="19" rx="2.400"/><path d="M11 18.500h2"/>',
    "desk": '<rect x="3" y="4.500" width="18" height="12" rx="2"/><path d="M9 20h6M12 16.500V20"/>',
    "undo": '<path d="M9 7 4.500 11.500 9 16"/><path d="M5 11.500h9a5 5 0 0 1 0 10h-2"/>',
    "spark": '<path d="m12 3 1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800z"/><path d="m18.500 16 .7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
    "send": '<path d="M21 3 10.500 13.500M21 3l-6.500 18-4-7.500L3 9.500z"/>',
    "refresh": '<path d="M20 11a8 8 0 0 0-14-4.500L4 8.500M4 4v4.500h4.500M4 13a8 8 0 0 0 14 4.500l2-2M20 20v-4.500h-4.500"/>',
    "copy": '<rect x="8.500" y="8.500" width="11" height="11" rx="2"/><path d="M15.500 8.500V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.500a2 2 0 0 0 2 2h2.500"/>',
    "edit": '<path d="M4 20h4l10.500-10.500a2.100 2.100 0 0 0-3-3L5 17z"/><path d="m14 7.500 2.500 2.500"/>',
    "page": '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 15.500h5"/>',
}
B_SPRITE = ('<svg class="sprite" aria-hidden="true" focusable="false" width="0" height="0"><defs>'
            + "".join(f'<symbol id="b-{k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{v}</symbol>' for k, v in _B.items())
            + '</defs></svg>')


def _csp():
    """سياسة هذه الصفحة: الاتصال بخدمة الحساب وخدمة المواقع فقط؛ المعاينة في iframe بلا سكربت (srcdoc). انظر الاستثناء الموثَّق أعلاه."""
    api = urlparse(API_URL); origins = [f"{api.scheme}://{api.netloc}"]
    if CORE_URL:
        u = urlparse(CORE_URL); o = f"{u.scheme}://{u.netloc}"
        if o not in origins: origins.append(o)
    return ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; "
            f"connect-src {' '.join(origins)}; frame-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'")


def render_builder_page(page, lang, ver_site, ver_acct):
    b = builder_content(lang); k = _chrome(page, lang, "builder")
    # الأصل الذي يُعاد إليه الزائر بعد الدخول: هذه الصفحة نفسها (returnTo=builder)
    main = f'''{B_SPRITE}<main id="main" class="ws bld">
<section class="bld-head" aria-labelledby="bld-title"><p class="kick">{_ic("layers", "wi")}<span>{esc(b["label"])}</span></p>
<h1 id="bld-title">{esc(b["title"])}</h1><p class="sub">{esc(b["sub"])}</p></section>
<section id="bld-app" class="bld-app" data-bld aria-live="polite" aria-busy="true"><noscript><p class="ws-msg">{esc(NOSCRIPT[lang])}</p></noscript></section>
</main>'''
    bar = (f'<a class="bi" href="{k["account"]}">{_w("user")}<span>{esc(k["w"]["bar"]["account"])}</span></a>'
           f'<a class="bi hot" href="{acct_url(lang, "workspace", page)}">{_w("home")}<span>{esc(k["w"]["menu"]["workspace"])}</span></a>')
    return document(page, lang, ver_acct, main, "builder", True, b["sub"], "bld-page", bar, csp=_csp(),
                    scripts=("portal-auth.js", "portal-sites.js", "portal-builder.js"), css_extra=("builder.css",),
                    i18n_extra={"builder": b}, metas_extra={"sabyor-core": CORE_URL})
