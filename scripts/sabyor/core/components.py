"""مكوّنات HTML المشتركة لبوابة Sabyor: رموز، شعار، head/JSON-LD، ترويسة، رأس قسم، صور، تذييل.
منطق مُنتَقَل حرفياً من build.py القديم (P0)؛ الوحيد الجديد: معاملات `page` (مدخل السجل) لبناء المسارات/الروابط بدل ثوابت الصفحة الرئيسية — وتُنتج للصفحة home البايتات نفسها."""
import html, json, posixpath, re

from .config import HERE, BASE, LANGS, NAME, WA, WA_SHOW, EMAIL, content, page_dir, page_url, home_prefix, rel_to, _json_if_exists

def esc(s): return html.escape(str(s), quote=True)
def em(s):  return re.sub(r"\*([^*]+)\*", r"<em>\1</em>", esc(s))
def plain(s): return re.sub(r"\*([^*]+)\*", r"\1", str(s))

ICONS = {
 "user": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.5-3.6 3.5-5.8 7-5.8s6.5 2.2 7 5.8"/></g>',
 "userplus": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="8.5" r="3.6"/><path d="M3.5 20c.5-3.6 3.2-5.8 6.5-5.8 1.3 0 2.4.3 3.4.8M18 14.5v6M15 17.5h6"/></g>',
 "play": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M10.2 8.8v6.4l5.2-3.2z" fill="currentColor"/></g>',
 "rocket": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14.6 4.2c3.1.2 5.1 2.2 5.2 5.3-1.3 3.8-4 6.4-7.5 8.2l-4.3-4.3c1.8-3.500 4.400-6.600 6.600-9.200z"/><circle cx="14.6" cy="9.4" r="1.5"/><path d="M8.2 12.300 4.600 13.200l2.100-3.800 3.300-.5M11.700 16l-.9 3.600 3.800-2.100.5-3.300M6.800 17.200c-1.500.1-2.300 1.200-2.300 2.400 1.200 0 2.300-.8 2.400-2.300z"/></g>',
 "monitor": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="12" rx="2.6"/><path d="M9 20h6M12 16.500V20"/></g>',
 "cart": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.200h2.400l2.200 10a1.700 1.700 0 0 0 1.700 1.300h7.400a1.700 1.700 0 0 0 1.700-1.300L19.900 8H6.100"/><circle cx="9.800" cy="19.300" r="1.300"/><circle cx="16.800" cy="19.300" r="1.300"/></g>',
 "chev": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9.500l6 6 6-6"/></g>',
 "cloudup": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7.500 18.200A4.600 4.600 0 0 1 6.800 9a6 6 0 0 1 11.500 1.700 3.800 3.800 0 0 1-.8 7.500"/><path d="M12 17.500v-6M9.600 13.800 12 11.400l2.400 2.400"/></g>',
 "pen": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l1.100-4.300L16.300 4.500a1.800 1.800 0 0 1 2.600 0l.6.600a1.800 1.800 0 0 1 0 2.600L8.300 18.900z"/><path d="M14.600 6.300l3.100 3.100"/></g>',
 "bars": '<path d="M5.500 20v-6M12 20V6M18.500 20v-9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
 "arrow": '<path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
 "check": '<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
 "plus": '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
 "menu": '<path d="M4 8h16M4 16h16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
 "x": '<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
 "wa": '<path d="M12 3.2a8.7 8.7 0 0 0-7.5 13.1L3.3 20.7l4.5-1.2A8.7 8.7 0 1 0 12 3.2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 8.3c.2-.4.5-.4.8-.4l.6 1.4c0 .3-.5.8-.7 1 .6 1.2 1.6 2.1 2.8 2.7.3-.3.7-.9 1-.9l1.4.7c0 .4-.2 1.2-1 1.5-1.8.6-5.8-1.8-6.2-4.5 0-.6.4-1.1 1.3-1.5z" fill="currentColor"/>',
 "mail": '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M4 7.5l8 6 8-6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
 "info": '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 11v5M12 8v.1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
 "compass": '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M15.5 8.5l-2 5-5 2 2-5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
 "globe": '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M3.8 12h16.4M12 3.5c2.6 2.5 3.8 5.3 3.8 8.5s-1.2 6-3.8 8.5c-2.6-2.5-3.8-5.3-3.8-8.5s1.2-6 3.8-8.5z" fill="none" stroke="currentColor" stroke-width="1.5"/>',
 "layers": '<path d="M12 4l8.5 4.5L12 13 3.5 8.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M3.5 12.5L12 17l8.5-4.5M3.5 16.5L12 21l8.5-4.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/>',
 "funnel": '<path d="M4 5h16l-6 7.5V19l-4-2v-4.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
 "shield": '<path d="M12 3.5l7 2.8v5.4c0 4.2-2.9 7.3-7 8.8-4.1-1.5-7-4.6-7-8.8V6.3z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.8 12.2l2.4 2.4 4-4.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
 "team": '<circle cx="8.5" cy="9" r="3" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="16.5" cy="10" r="2.4" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M3 19c.4-3 2.8-4.8 5.5-4.8S13.600 16 14 19M14.500 15.200c.7-.2 1.300-.3 2-.3 2.200 0 4 1.300 4.500 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
 "store": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5L5.4 5h13.2L20 9.5M4 9.5c0 1.5 1.2 2.7 2.7 2.7s2.7-1.2 2.7-2.7c0 1.5 1.2 2.7 2.6 2.7s2.7-1.2 2.7-2.7c0 1.5 1.2 2.7 2.6 2.7M5.5 12.2V19h13v-6.8M10 19v-4h4v4"/></g>',
 "layout": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 9.5h16M9.5 9.5V20"/></g>',
 "page": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10.5A.5.5 0 0 1 6.5 20V4a.5.5 0 0 1 .5-.5z"/><path d="M14 3.5V8h4.5M9 12.5h6M9 16h4"/></g>',
 "spark": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 16.5v3M17 18h3"/></g>',
 "copy": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/></g>',
 "image": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l4.5-4.5 3.5 3.5 3-3 5 5"/></g>',
 "tag": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.4 1.4 0 0 1 0 2l-6.2 6.2a1.4 1.4 0 0 1-2 0z"/><circle cx="8.2" cy="8.2" r="1.3"/></g>',
 "form": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/></g>',
 "chat": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 3.5V16H6.5A2.5 2.5 0 0 1 4 13.5z"/></g>',
 "search": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></g>',
 "bolt": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M13 3L5.5 13.2h5.2L10 21l8.5-10.5h-5.4z"/></g>',
 "lock": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></g>',
 "bot": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="8" width="15" height="11" rx="3.5"/><path d="M12 8V5.2M9.5 13.2v.1M14.5 13.2v.1M9.5 16.2h5"/><circle cx="12" cy="4.2" r="1"/></g>',
 "mic": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5M9 20.5h6"/></g>',
 "help": '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5A2.5 2.5 0 0 1 14.4 10c0 1.6-2.4 1.8-2.4 3.3M12 16.6v.1"/></g>',
}
def ic(name, cls="i"):
    return f'<svg class="{cls}" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="#i-{name}"/></svg>'
SPRITE = '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>' + "".join(f'<symbol id="i-{k}" viewBox="0 0 24 24">{v}</symbol>' for k, v in ICONS.items()) + '</defs></svg>'
def brand_img(A, cls="logo-img"):
    """شعار Sabyor (صورة شفافة 279×90 مع نسخة 2x) — مقدَّم من صاحب المتجر؛ يُولَّد بـmake-brand.py إلى assets/brand/."""
    return (f'<img class="{cls}" src="{A}brand/sabyor-logo.webp" srcset="{A}brand/sabyor-logo.webp 1x, {A}brand/sabyor-logo@2x.webp 2x" '
            f'width="279" height="90" alt="" decoding="async">')

def icon_links(A):
    """أيقونة العلامة: favicon (ico/png) + apple-touch-icon."""
    return (f'<link rel="icon" href="{A}brand/favicon.ico" sizes="16x16 32x32 48x48"><link rel="icon" href="{A}brand/icon-32.png" type="image/png" sizes="32x32">'
            f'<link rel="icon" href="{A}brand/icon-192.png" type="image/png" sizes="192x192"><link rel="apple-touch-icon" href="{A}brand/apple-touch-icon.png" sizes="180x180"><link rel="manifest" href="{A}brand/sabyor.webmanifest">')

LOGO = '<svg class="mk" viewBox="0 0 34 34" aria-hidden="true" focusable="false"><rect x="1" y="1" width="32" height="32" rx="10" fill="none" stroke="rgba(255,255,255,.22)"/><path d="M23.200 11.200c-1.900-2.100-7.700-2.200-9.400.9-1.500 2.800 1 4.300 4 5 3.200.8 5.800 2.200 4.400 5.200-1.800 3.300-7.800 3-10 .6" fill="none" stroke="#c9ff2f" stroke-width="2.600" stroke-linecap="round"/><circle cx="26" cy="8" r="2" fill="#c9ff2f"/></svg>'

def rel(lang, page=None):
    """مسارات نسبية من صفحة (لغة + مسار الصفحة في السجل): (جذر الأصول، رابط كل لغة لهذه الصفحة).
    للصفحة home (المسار فارغ) تُنتج القيم نفسها التي كانت مكتوبة يدوياً: en → assets/ و ./ fr/ ar/ ..."""
    cur = page_dir(lang, page)
    r = lambda target: (posixpath.relpath(target or ".", cur or ".") + "/")
    return r("assets"), {l: r(page_dir(l, page)) for l in LANGS}

def _own_meta(c, page):
    """بيانات SEO الخاصة بصفحة غير الرئيسية (content[<id>].meta)، وإلا بيانات الرئيسية."""
    if page and page.get("apps") and "apps" in c:               # SABYOR APPS: بيانات SEO من content/apps.json
        m = dict(c["meta"]); m.update(c["apps"]["pages"][page["apps"]]["meta"]); return m
    if page and page.get("path", "").strip("/"):
        k = {"ecommerce": "ecom", "web": "sweb"}.get(page["id"], page["id"])
        if k in c and "meta" in c[k]:
            m = dict(c["meta"]); m.update(c[k]["meta"]); return m
    return c["meta"]

def jld(c, lang, page=None):
    url = page_url(lang, page)
    svcs = c["services"]["list"]
    org = {"@type": ["Organization", "ProfessionalService"], "@id": BASE + "/#org", "name": NAME, "url": BASE + "/", "email": EMAIL, "telephone": "+" + WA,
           "description": c["ld"]["orgDescription"], "areaServed": c["ld"]["areaServed"], "knowsLanguage": ["en", "fr", "ar"],
           "contactPoint": [{"@type": "ContactPoint", "contactType": "sales", "email": EMAIL, "telephone": "+" + WA, "availableLanguage": ["English", "French", "Arabic"]}],
           "makesOffer": [{"@type": "Offer", "itemOffered": {"@type": "Service", "name": s["name"], "description": s["short"], "provider": {"@id": BASE + "/#org"}, "serviceType": c["ld"]["serviceType"]}} for s in svcs]}
    own = _own_meta(c, page)
    webpage = {"@type": "WebPage", "@id": url + "#page", "url": url, "name": own["title"], "description": own["description"], "inLanguage": lang, "isPartOf": {"@id": BASE + "/#site"}, "about": {"@id": BASE + "/#org"}}
    site = {"@type": "WebSite", "@id": BASE + "/#site", "url": BASE + "/", "name": NAME, "inLanguage": ["en", "fr", "ar"], "publisher": {"@id": BASE + "/#org"}}
    faq = {"@type": "FAQPage", "@id": url + "#faq", "inLanguage": lang, "mainEntity": [{"@type": "Question", "name": q["q"], "acceptedAnswer": {"@type": "Answer", "text": q["a"]}} for q in c["faq"]["items"]]}
    graph = [org, site, webpage] + ([faq] if (page is None or "faq" in page.get("sections", [])) else [])   # الأسئلة الشائعة حيث يوجد قسمها (صفحة الخدمات)
    return json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, separators=(",", ":"))

# صفحة منصة التجارة تضمّ معاينتين حيّتين (iframe) من مجلد demo/ في الأصل نفسه: لا إطار من أي أصل آخر
FRAME_CSP = '<meta http-equiv="Content-Security-Policy" content="frame-src \'self\'">\n'

def head(c, lang, ver, page=None):
    A, L = rel(lang, page)
    m = _own_meta(c, page)
    t, d = m["title"], m["description"]
    og = f"{BASE}/assets/og-{lang}.jpg"
    pre = ['cairo-latin-wght-normal.woff2'] if lang != "ar" else ['cairo-arabic-wght-normal.woff2', 'cairo-latin-wght-normal.woff2']
    alts = "".join(f'<link rel="alternate" hreflang="{l}" href="{page_url(l, page)}">' for l in LANGS) + f'<link rel="alternate" hreflang="x-default" href="{page_url("en", page)}">'
    return f'''<!doctype html>
<html lang="{lang}" dir="{c["dir"]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{esc(t)}</title>
<meta name="description" content="{esc(d)}">
<link rel="canonical" href="{page_url(lang, page)}">
{alts}
<meta name="robots" content="{"index,follow,max-image-preview:large" if not page or page.get("indexable", True) else "noindex,follow"}">
{FRAME_CSP if page and page.get("id") == "ecommerce" else ""}<meta name="theme-color" content="#090b0a">
<meta name="color-scheme" content="dark">
<meta property="og:type" content="website"><meta property="og:site_name" content="{NAME}"><meta property="og:locale" content="{c["locale"]}">
{"".join(f'<meta property="og:locale:alternate" content="{content(l)["locale"]}">' for l in LANGS if l != lang)}
<meta property="og:title" content="{esc(m["ogTitle"])}"><meta property="og:description" content="{esc(m["ogDescription"])}">
<meta property="og:url" content="{page_url(lang, page)}"><meta property="og:image" content="{og}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="{esc(plain(c["hero"]["title"]))}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{esc(m["ogTitle"])}"><meta name="twitter:description" content="{esc(m["ogDescription"])}"><meta name="twitter:image" content="{og}">
{icon_links(A)}
{"".join(f'<link rel="preload" href="{A}fonts/{f}" as="font" type="font/woff2" crossorigin>' for f in pre)}
<link rel="stylesheet" href="{A}css/site.css?v={ver}">
<script>document.documentElement.classList.add("js")</script>
<script type="application/ld+json">{jld(c, lang, page)}</script>
</head>'''

def apps_link(c, lang, page=None, li=False, arrow=False, key="nav"):
    """رابط SABYOR Apps (/apps/) في الترويسة والقائمة والتذييل: مسار نسبي من rel_to (مركز التطبيقات صفحة واحدة؛ لا كتالوج موازٍ).
    في صفحات المركز نفسها (apps/…) يحمل aria-current حين تكون الصفحة هي /apps/ نفسها."""
    href = rel_to(lang, "apps", page)
    cur = ' aria-current="page"' if page and page.get("id") == "apps" else ""
    a = f'<a class="nav-apps" href="{href}"{cur}>{esc(c[key]["apps"])}{ic("arrow","arr") if arrow else ""}</a>'
    return f"<li>{a}</li>" if li else a

def contact_href(lang, page=None):
    """نموذج التواصل موجود في صفحة الخدمات (agency) وحدها؛ الرئيسية الجديدة (واجهة التطبيقات) لا تحمله."""
    return "#contact" if page and page.get("id") == "agency" else rel_to(lang, "agency", page) + "#contact"

def nav_items(c, lang, page=None):
    """عناصر التنقل: صفحة الخدمات (agency) تحتفظ بمراسيها الداخلية القديمة؛ كل ما عداها (الواجهة الجديدة وغيرها) يستعمل c["nav"]["hub"]
    (مرساة في الرئيسية أو رابط صفحة). يعيد [(href, label, spy_id|None)]."""
    if page and page.get("id") == "agency":
        return [(f'#{i["id"]}', i["label"], i["id"]) for i in c["nav"]["items"]]
    hp = home_prefix(lang, page); out = []
    for i in c["nav"]["hub"]:
        if "page" in i: out.append((rel_to(lang, i["page"], page), i["label"], None))
        else: out.append((f'{hp}#{i["id"]}', i["label"], i["id"]))
    return out

def agency_prefix(lang, page=None):
    """بادئة روابط خدمات الاستوديو (#svc-… و#grp-…) = صفحة الخدمات؛ فارغة داخلها."""
    return "" if (page and page.get("id") == "agency") else rel_to(lang, "agency", page)

def header(c, lang, page=None):
    if page and page.get("hdr") == "dz":
        from .hubhome import dz_header
        return dz_header(c, lang, page)
    A, L = rel(lang, page)
    hp = home_prefix(lang, page); logo_href = hp or L[lang]
    NI = nav_items(c, lang, page)
    nav = "".join(f'<a href="{h}"{(" data-spy=" + chr(34) + sp + chr(34)) if sp else ""}>{esc(lb)}</a>' for h, lb, sp in NI) + apps_link(c, lang, page)
    sw = "".join(f'<a href="{L[l]}" data-lang-link hreflang="{l}" lang="{l}" title="{esc(content(l)["name"])}"' + (' aria-current="true"' if l == lang else "") + f'>{l.upper()}</a>' for l in LANGS)
    return f'''<body>
{SPRITE}
<a class="skip" href="#main">{esc(c["ui"]["skip"])}</a>
<header class="hdr" id="hdr"><div class="wrap in">
<a class="logo" href="{logo_href}" aria-label="{esc(c["ui"]["home"])}">{brand_img(A)}</a>
<nav class="nav" aria-label="{esc(c["ui"]["mainNav"])}">{nav}</nav>
<div class="actions"><div class="lang" role="group" aria-label="{esc(c["ui"]["langLabel"])}">{sw}</div><a class="btn primary sm" href="{contact_href(lang, page)}">{esc(c["nav"]["cta"])}{ic("arrow","arr")}</a>
<button class="menu-btn" type="button" aria-expanded="false" aria-controls="panel" aria-label="{esc(c["ui"]["menuOpen"])}" data-open="{esc(c["ui"]["menuOpen"])}" data-close="{esc(c["ui"]["menuClose"])}">{ic("menu","b")}{ic("x","x")}</button></div>
</div></header>
<div class="panel" id="panel" aria-hidden="true"><nav aria-label="{esc(c["ui"]["mainNav"])}">{"".join(f'<a href="{h}">{esc(lb)}{ic("arrow","arr")}</a>' for h, lb, sp in NI)}{apps_link(c, lang, page, arrow=True)}</nav><a class="btn primary" href="{contact_href(lang, page)}">{esc(c["nav"]["cta"])}{ic("arrow","arr")}</a></div>
<main id="main">'''

def sh(n, hid, eyebrow, title, lead=""):
    """رأس قسم: رقم + عنوان صغير، ثم العنوان الكبير والمقدمة (قصيرة)."""
    return (f'<div class="sh"><p class="eyebrow rv"><span class="sn">{n:02d}</span>{esc(eyebrow)}</p><div class="st">'
            f'<h2 class="h2 rv" id="{hid}" style="--d:.06s">{em(title)}</h2>' + (f'<p class="lead rv" style="--d:.12s">{esc(lead)}</p>' if lead else "") + '</div></div>')

# ───────── الصور: WebP/AVIF متعددة العروض من make-images.py (images.json = الأسماء والعروض والأبعاد) ─────────
IMG = _json_if_exists(HERE / "images.json")

def pic(name, alt, sizes, A, eager=False, cls=""):
    """<picture> بمصدرَي AVIF وWebP وsrcset وأبعاد صريحة (لا CLS). الصورة العلوية (LCP) eager + fetchpriority، والباقي lazy."""
    m = IMG[name]; ws = m["widths"]
    ss = lambda ext: ", ".join(f"{A}img/{name}-{w}.{ext} {w}w" for w in ws)
    load = 'fetchpriority="high" decoding="async"' if eager else 'loading="lazy" decoding="async"'
    return (f'<picture><source type="image/avif" srcset="{ss("avif")}" sizes="{sizes}"><source type="image/webp" srcset="{ss("webp")}" sizes="{sizes}">'
            f'<img{(" class=" + chr(34) + cls + chr(34)) if cls else ""} src="{A}img/{name}-{ws[-1]}.webp" width="{m["w"]}" height="{m["h"]}" alt="{esc(alt)}" {load}></picture>')


def footer(c, lang, page=None):
    A, L = rel(lang, page); f = c["footer"]; hp = home_prefix(lang, page); logo_href = hp or L[lang]
    soc = _json_if_exists(HERE / "social.json")
    social_html = ("<ul class=\"soc\" aria-label=\"" + esc(f["social"]) + "\">" + "".join(f'<li><a href="{esc(u)}" target="_blank" rel="noopener noreferrer me">{esc(n)}</a></li>' for n, u in soc.items()) + "</ul>") if soc else ""
    ap = agency_prefix(lang, page)
    # الخدمات في الذيل: مجموعات بعناوين قصيرة وروابط على شكل أزرار صغيرة (بدل قائمة جمل طويلة)
    svc = "".join(f'<div class="fg"><h5>{esc(g["ft"])}</h5><ul class="chips">' + "".join(f'<li><a href="{ap}#svc-{s["id"]}">{esc(s["ft"])}</a></li>' for s in c["services"]["list"] if s["group"] == g["id"]) + '</ul></div>' for g in c["services"]["groups"])
    nav = "".join(f'<li><a href="{h}">{esc(lb)}</a></li>' for h, lb, sp in nav_items(c, lang, page))
    sw = "".join(f'<a href="{L[l]}" data-lang-link hreflang="{l}" lang="{l}" title="{esc(content(l)["name"])}"' + (' aria-current="true"' if l == lang else "") + f'>{l.upper()}</a>' for l in LANGS)
    return f'''</main>
<footer class="ft"><div class="wrap"><div class="top"><div class="about"><a class="logo" href="{logo_href}" aria-label="{esc(c["ui"]["home"])}">{brand_img(A)}</a><p>{esc(f["tagline"])}</p><div class="lang" role="group" aria-label="{esc(c["ui"]["langLabel"])}">{sw}</div></div>
<nav aria-label="{esc(c["ui"]["footerNav"])}"><h4>{esc(f["colCompany"])}</h4><ul>{nav}{apps_link(c, lang, page, li=True, key="footer")}<li><a href="{contact_href(lang, page)}">{esc(c["nav"]["cta"])}</a></li></ul></nav>
<div class="ct"><h4>{esc(f["colContact"])}</h4><ul><li><a href="https://wa.me/{WA}" target="_blank" rel="noopener noreferrer">{ic("wa")}<span>{esc(f["whatsapp"])} · <bdi dir="ltr">{WA_SHOW}</bdi></span></a></li><li><a href="mailto:{EMAIL}">{ic("mail")}<span><bdi dir="ltr">{EMAIL}</bdi></span></a></li></ul>{social_html}<p class="avail">{esc(f["availability"])}</p></div></div>
<nav class="fsvc" aria-label="{esc(f["colServices"])}"><h4>{esc(f["colServices"])}</h4><div class="fgs">{svc}</div></nav>
<div class="bot"><span>{esc(f["legal"])}</span><a href="#top">{esc(c["ui"]["backToTop"])} ↑</a></div></div></footer>
<script src="{A}js/site.js?v=JSVER" defer></script>
</body></html>'''

