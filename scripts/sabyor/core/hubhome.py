"""الرئيسية الجديدة (واجهة Sabyor) حسب التصميم المعتمد من المالك — حرفياً: ترويسة، بطل + 4 مزايا، «منتجات SABYOR» (بطاقتان كبيرتان
+ ست بطاقات)، ثم شريط «ابدأ الآن».
المصدر: content/<lang>.json → home (النصوص بالثلاث لغات) + img/home/*.webp (مقصوصة من لقطة التصميم بـcut-home-art.py، تُنشر باسم dz-*.webp)
+ content/home-art.json (أبعاد الصور). لا أسعار ولا أرقام مستخدمين ولا تقييمات.
الصفحة الرئيسية القديمة (استوديو الخدمات) باقية كاملة في صفحة agency (/services/)؛ وللرجوع إليها بدّل sections في pages.json."""
import json, pathlib
from .config import ACCOUNT, LANGS, rel_to, content
from .components import esc, em, ic, rel, brand_img, SPRITE, apps_link, nav_items, contact_href, home_prefix

_HERE = pathlib.Path(__file__).resolve().parent.parent
ART = json.loads((_HERE / "content" / "home-art.json").read_text(encoding="utf-8"))

def asset_files():
    """{مسار نسبي من المخرج: بايتات}: صور الواجهة تُنشر مسطّحة (assets/img/dz-*.webp) كي تُختَم ببصمة المحتوى مع باقي الصور."""
    return {f"assets/img/dz-{k}.webp": (_HERE / "img" / "home" / f"{k}.webp").read_bytes() for k in ART}

def _img(A, k, alt="", cls="", eager=False):
    w, h = ART[k]
    load = 'fetchpriority="high" decoding="async"' if eager else 'loading="lazy" decoding="async"'
    return f'<img{(" class=" + chr(34) + cls + chr(34)) if cls else ""} src="{A}img/dz-{k}.webp" width="{w}" height="{h}" alt="{esc(alt)}" {load}>'

def _gate(lang, page):
    """«ابدأ/إنشاء حساب»: الزائر ⇒ صفحة التسجيل (بعدها يعود إلى الرئيسية)؛ المسجَّل ⇒ ينزل إلى بطاقات التطبيقات (data-gate يبدّله portal-nav). بلا حساب ⇒ صفحة التجارة."""
    if ACCOUNT:
        return f'href="{rel_to(lang, "register", page)}" data-gate data-sites="#products"'
    return f'href="{rel_to(lang, "ecommerce", page)}"'

APPS = {"web": ("webspace", "webspace"), "commerce": ("sites", "sites")}   # بطاقة ← (مفتاح returnTo، صفحة التطبيق)

def _app_attrs(lang, page, k, spec):
    """بطاقة تطبيق محمي: href الافتراضي (بلا JS/بلا جلسة) = الدخول مع returnTo؛ data-app-href = التطبيق نفسه (يبدّله portal-nav عند وجود جلسة، فلا وسيط بينهما)."""
    if ACCOUNT and k in APPS:
        rt, pid = APPS[k]
        return f'href="{rel_to(lang, "login", page)}?returnTo={rt}" data-app="{k}" data-app-href="{rel_to(lang, pid, page)}"'
    return f'href="{_lnk(lang, page, spec)}"'

def _lnk(lang, page, spec):
    pid, _, anc = spec.partition("#")
    return rel_to(lang, pid, page) + (("#" + anc) if anc else "")

# ───────── الترويسة (للرئيسية وحدها: page.hdr == "dz") ─────────
def dz_header(c, lang, page):
    A, L = rel(lang, page); h = c["home"]["hdr"]
    hp = home_prefix(lang, page); logo_href = hp or L[lang]
    NI = nav_items(c, lang, page)
    ORDER = ("en", "fr", "ar")
    pop = "".join(f'<a href="{L[l]}" data-lang-link hreflang="{l}" lang="{l}"' + (' aria-current="true"' if l == lang else "") + f'>{esc(content(l)["name"])}</a>' for l in ORDER)
    acct = plink = ""; start = ""
    if ACCOUNT:
        from .account import account_content
        a = account_content(lang); ui = a["ui"]; login = rel_to(lang, "login", page); account = rel_to(lang, "account", page); reg = rel_to(lang, "register", page)
        # زائر: «دخول» + «إنشاء حساب». مسجَّل (يبدّلهما portal-nav.js بقراءة الجلسة محلياً): اسم المستخدم مع قائمة صغيرة (إعدادات الحساب + خروج). الرئيسية نفسها للحالتين.
        acct = (f'<a class="dz-login" data-guest href="{login}">{esc(h["login"])}</a>'
                f'<details class="dz-me" data-member hidden><summary aria-label="{esc(h["user"])}"><span class="dz-av" data-av aria-hidden="true"></span><span class="dz-nm" data-name></span>{ic("chev")}</summary>'
                f'<div class="dz-pop" role="menu"><a role="menuitem" href="{account}">{ic("user")}<span>{esc(a["sites"]["menu"]["account"])}</span></a>'
                f'<button role="menuitem" type="button" data-signout>{ic("x")}<span>{esc(ui["signout"])}</span></button></div></details>')
        start = f'<a class="dz-start" data-guest href="{reg}">{ic("userplus")}<span>{esc(h["start"])}</span></a>'
        plink = (f'<a class="btn ghost sm acct-link" data-guest href="{login}">{esc(h["login"])}</a>'
                 f'<a class="btn ghost sm acct-link" data-member hidden href="{account}">{esc(ui["myaccount"])}</a>'
                 f'<button class="btn ghost sm acct-link" data-member hidden type="button" data-signout>{esc(ui["signout"])}</button>')
    else:
        start = f'<a class="dz-start" {_gate(lang, page)}>{ic("userplus")}<span>{esc(h["start"])}</span></a>'
    return f'''<body>
{SPRITE}
<a class="skip" href="#main">{esc(c["ui"]["skip"])}</a>
<header class="hdr dz-hdr" id="hdr"><div class="wrap in">
<div class="dz-side dz-l"><button class="menu-btn dz-menu" type="button" aria-expanded="false" aria-controls="panel" aria-label="{esc(c["ui"]["menuOpen"])}" data-open="{esc(c["ui"]["menuOpen"])}" data-close="{esc(c["ui"]["menuClose"])}">{ic("menu","b")}{ic("x","x")}</button>
<details class="dz-lang"><summary aria-label="{esc(c["ui"]["langLabel"])}"><span>{lang.upper()}</span>{ic("globe")}</summary><div class="dz-pop" role="group" aria-label="{esc(c["ui"]["langLabel"])}">{pop}</div></details></div>
<a class="logo" href="{logo_href}" aria-label="{esc(c["ui"]["home"])}">{brand_img(A)}</a>
<div class="dz-side dz-r">{acct}{start}</div>
</div></header>
<div class="panel dz-panel" id="panel" aria-hidden="true"><nav aria-label="{esc(c["ui"]["mainNav"])}">{"".join(f'<a href="{href}">{esc(lb)}{ic("arrow","arr")}</a>' for href, lb, sp in NI)}{apps_link(c, lang, page, arrow=True)}</nav>{plink}<a class="btn primary" href="{contact_href(lang, page)}">{esc(c["nav"]["cta"])}{ic("arrow","arr")}</a></div>
<main id="main">'''

# ───────── الأقسام ─────────
def _btn(cls, href_attr, label, icon, extra=""):
    return f'<a class="dz-btn {cls}" {href_attr}{extra}><span>{esc(label)}</span>{ic(icon, "arr" if icon == "arrow" else "")}</a>'

def dz_hero(c, A, ctx):
    page, lang = ctx; h = c["home"]["hero"]
    lines = "".join(f'<span>{em(t)}</span>' for t in h["title"].split("\n"))
    feats = "".join(f'<li class="rv" style="--d:{.05 * k:.2f}s"><span class="dz-fi">{ic(i)}</span><span class="dz-ft"><b>{esc(t)}</b><small>{esc(d)}</small></span></li>' for k, (i, t, d) in enumerate(h["features"]))
    return f'''<section class="dz-hero" id="top" aria-labelledby="h-hero"><div class="wrap"><div class="dz-hg">
<div class="dz-ht"><p class="dz-pill rv">{esc(h["pill"])}</p><h1 class="dz-h1 rv" id="h-hero" style="--d:.06s">{lines}</h1><p class="dz-lead rv" style="--d:.12s">{esc(h["lead"])}</p>
<div class="dz-cta rv" style="--d:.18s">{_btn("lime", 'href="#products"', h["cta"], "arrow")}{_btn("ghost", f'href="{rel_to(lang, "ecommerce", page)}"', h["cta2"], "play")}</div></div>
<div class="dz-ha rv" style="--d:.1s">{_img(A, "hero", h["alt"], eager=True)}</div></div>
<ul class="dz-feat" aria-label="{esc(h["featLabel"])}">{feats}</ul></div></section>'''

def _badge(t, cls=""):
    return f'<span class="dz-badge {cls}">{esc(t)}</span>' if t else ""

def _big(c, A, lang, page, k, e):
    """بطاقة كبيرة (Web/Commerce): الوسائط (صورة + زر) في بداية السطر والنص في نهايته؛ صندوق «يتضمن» وسطر «بديل عملي لـ…»."""
    p = c["home"]["cards"][k]
    logos = "".join(_img(A, l, "", "dz-lg") for l in e["logos"])
    return f'''<li class="rv"><article class="dz-c big {k}" id="p-{k}" aria-labelledby="h-{k}">{_badge(p["badge"])}
<div class="dz-m"><div class="dz-art">{_img(A, e["img"], p["alt"])}</div>{_btn("lime", _app_attrs(lang, page, k, e["link"]), p["cta"], "arrow", " data-stretch")}</div>
<div class="dz-x"><div class="dz-tt"><span class="dz-ic">{ic(e["icon"])}</span><h3 id="h-{k}">{esc(p["n"])}</h3></div><p class="dz-d">{esc(p["d"])}</p>
<div class="dz-inc"><span class="dz-incb">{esc(p["incl"])}</span><span class="dz-ic sm">{ic(e["inIcon"])}</span><span class="dz-incx"><b>{esc(p["inN"])}</b><small>{esc(p["inD"])}</small></span><span class="dz-chev">{ic("chev")}</span></div>
<div class="dz-alt"><span class="dz-at">{esc(p["alt2"])}</span><span class="dz-sep" aria-hidden="true"></span><span class="dz-logos">{logos}</span></div></div></article></li>'''

def _app(c, A, lang, page, k, e):
    """بطاقة تطبيق: صورة في بداية السطر ونص (أيقونة+اسم، وصف، [بديل عملي لـ…]، زر). تتحوّل إلى عمودية في البطاقة الضيّقة (container query)."""
    p = c["home"]["cards"][k]
    alt = (f'<div class="dz-alt one"><span class="dz-logos">{_img(A, e["logos"][0], "", "dz-lg")}</span><span class="dz-at">{esc(p["alt2"])}</span></div>') if e.get("logos") else ""
    return f'''<li class="rv"><article class="dz-c app {k} tone-{e["tone"]}" id="p-{k}" aria-labelledby="h-{k}">{_badge(p.get("badge", ""))}
<div class="dz-m"><div class="dz-art">{_img(A, e["img"], p["alt"])}</div></div>
<div class="dz-x"><div class="dz-tt"><span class="dz-ic">{ic(e["icon"])}</span><h3 id="h-{k}">{esc(p["n"])}</h3></div><p class="dz-d">{esc(p["d"])}</p>{alt}
{_btn("lime", f'href="{_lnk(lang, page, e["link"])}"', p["cta"], "arrow", " data-stretch")}</div></article></li>'''

def _info(c, A, lang, page, k, e):
    """بطاقة معلومات (المساعدون/الحماية): عنوان ووصف وثلاث شرائح؛ الوسائط على جهة (robot: النهاية، shield: البداية). البطاقة كلها رابط."""
    p = c["home"]["cards"][k]
    chips = "".join(f'<li>{ic(i)}<span>{esc(t)}</span></li>' for i, t in p["chips"])
    return f'''<li class="rv"><article class="dz-c info {k} tone-{e["tone"]}" id="p-{k}" aria-labelledby="h-{k}">{_badge(p.get("badge", ""), "mid")}
<div class="dz-m"><div class="dz-art">{_img(A, e["img"], p["alt"])}</div></div>
<div class="dz-x"><h3 id="h-{k}"><a href="{_lnk(lang, page, e["link"])}">{esc(p["n"])}</a></h3><p class="dz-d">{esc(p["d"])}</p><ul class="dz-chips">{chips}</ul></div></article></li>'''

CARDS = [  # (المفتاح، النوع، إعداد) — الترتيب الفيزيائي كالتصميم: يسار ثم يمين في الصفوف المزدوجة
    ("web", "big", {"icon": "monitor", "inIcon": "layers", "img": "web", "logos": ["wp", "elementor"], "link": "web"}),
    ("commerce", "big", {"icon": "cart", "inIcon": "form", "img": "commerce", "logos": ["woo"], "link": "ecommerce"}),
    ("pagebuilder", "app", {"icon": "layers", "img": "pagebuilder", "tone": "purple", "link": "ecommerce#tools"}),
    ("studio", "app", {"icon": "image", "img": "studio", "tone": "lime", "logos": ["canva"], "link": "ecommerce#tools"}),
    ("scout", "app", {"icon": "bars", "img": "scout", "tone": "teal", "link": "apps_scout"}),
    ("verify", "app", {"icon": "shield", "img": "verify", "tone": "purple", "link": "apps_verify"}),
    ("assistants", "info", {"img": "robot", "tone": "purple", "link": "ecommerce#tools"}),
    ("protect", "info", {"img": "shield", "tone": "lime", "link": "ecommerce#tools"}),
]

def dz_products(c, A, ctx):
    page, lang = ctx; p = c["home"]["products"]
    fn = {"big": _big, "app": _app, "info": _info}
    items = "".join(fn[kind](c, A, lang, page, k, e) for k, kind, e in CARDS)
    return f'''<section class="dz-sec" id="products" aria-labelledby="h-products"><div class="wrap">
<div class="dz-head"><p class="dz-pill rv">{esc(p["pill"])}</p><h2 class="dz-h2 rv" id="h-products" style="--d:.06s">{esc(p["title"])}</h2><p class="dz-lead rv" style="--d:.12s">{esc(p["lead"])}</p></div>
<ul class="dz-cards">{items}</ul></div></section>'''

def dz_cta(c, A, ctx):
    page, lang = ctx; t = c["home"]["cta"]
    return f'''<section class="dz-sec dz-endsec" id="start" aria-labelledby="h-start"><div class="wrap"><div class="dz-end rv">
<div class="dz-ex"><h2 class="dz-h2" id="h-start">{em(t["title"])}</h2><p class="dz-lead">{esc(t["lead"])}</p></div>
<a class="dz-btn lime big" {_gate(lang, page)}>{ic("userplus")}<span>{esc(t["cta"])}</span></a>
<div class="dz-ea">{_img(A, "cta", t["alt"])}</div></div></div></section>'''

HUB_SECTIONS = {"dz_hero": dz_hero, "dz_products": dz_products, "dz_cta": dz_cta}
