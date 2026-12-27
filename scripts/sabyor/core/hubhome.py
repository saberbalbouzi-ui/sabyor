"""واجهة Sabyor (الصفحة الرئيسية الجديدة): نسخة المنتج (WEB/COMMERCE) + كل تطبيقات لوحة الإدارة مجمَّعة + كيف يعمل + بوابة الخدمات.
المصدر: content/hub-catalog.json (القائمة والمجموعات) + نصوص: content/tools.json (إضافات اللوحة، مولَّدة من اللوحة) وcontent/apps.json (Verify وScout)
وcontent/<lang>.json → hub (الباقي). لا أرقام مستخدمين ولا أسعار ولا تقييمات؛ العدّادات تُحسب من الكتالوج نفسه.
الصفحة الرئيسية القديمة (استوديو الخدمات) باقية كاملة في صفحة agency (/services/) وللرجوع إليها يكفي تبديل sections في pages.json."""
import json, pathlib
from .config import ACCOUNT, rel_to
from .components import esc, em, ic

_C = pathlib.Path(__file__).resolve().parent.parent / "content"
def _load(n): return json.loads((_C / n).read_text(encoding="utf-8"))
CAT, TOOLS, APPS = _load("hub-catalog.json"), _load("tools.json"), _load("apps.json")

def n_apps(): return len(CAT["apps"]) + len(CAT["editions"])
def n_tools(): return len(TOOLS["tools"])
def _fmt(s): return s.replace("{n}", str(n_apps())).replace("{t}", str(n_tools()))

def _lnk(lang, page, spec):
    pid, _, anc = spec.partition("#")
    return rel_to(lang, pid, page) + (("#" + anc) if anc else "")

def _start(lang, page):
    """وجهة «ابدأ»: مع صفحات الحساب ⇒ الدخول ثم «مواقعي» (data-gate يبدّله portal-nav إلى «مواقعي» إن وُجدت جلسة)، وإلا نموذج التواصل."""
    if ACCOUNT:
        return f'href="{rel_to(lang, "login", page)}?returnTo=sites" data-gate data-sites="{rel_to(lang, "sites", page)}"'
    return 'href="#contact"'

def _text(c, lang, a):
    """(الاسم، الوصف) لتطبيق بحسب مصدره."""
    if a["src"] == "addons":
        t = next(x for x in TOOLS["addons"] if x["id"] == a["id"])[lang]; return t["n"], t["d"]
    if a["src"] == "apps":
        t = APPS[lang]["items"][a["appid"]]; return t["name"], t["desc"]
    t = c["hub"]["items"][a["id"]]; return t["n"], _fmt(t["d"])

def _chips(c, a):
    ch = c["hub"]["apps"]["chip"]; out = ""
    out += f'<span class="hub-chip {"beta" if a["status"] == "beta" else "ok"}">{esc(ch["beta"] if a["status"] == "beta" else ch["available"])}</span>'
    if a.get("pro"): out += f'<span class="hub-chip pro">{esc(ch["pro"])}</span>'
    if a.get("mixed"): out += f'<span class="hub-chip pro">{esc(ch["mixed"])}</span>'
    return out

def hub_hero(c, A, ctx):
    page, lang = ctx; h = c["hub"]["hero"]
    tags = "".join(f'<li><a href="#{a}">{esc(_fmt(t))}</a></li>' for t, a in h["tags"])
    show = ["builder", "pagebuilder", "studio", "checkout", "verify", "scout", "agent", "speed", "naht"]
    byid = {a["id"]: a for a in CAT["apps"]}
    tiles = ""
    for k, i in enumerate(show):
        a = byid[i]; nm, _ = _text(c, lang, a)
        tiles += f'<li class="hm-t tone-{a["tone"]}" style="--k:{k}"><span class="hm-i">{ic(a["icon"])}</span><span class="hm-n">{esc(nm)}</span></li>'
    return f'''<section class="hero hub-hero" id="top" aria-labelledby="h-hero"><div class="wrap"><div class="grid">
<div class="hl"><p class="eyebrow rv">{esc(h["eyebrow"])}</p><h1 class="h1 rv" id="h-hero" style="--d:.06s">{em(h["title"])}</h1><p class="lead rv" style="--d:.12s">{esc(h["lead"])}</p>
<div class="cta-row rv" style="--d:.18s"><a class="btn primary" {_start(lang, page)}>{esc(h["cta"])}{ic("arrow", "arr")}</a><a class="btn ghost" href="#apps">{esc(h["cta2"])}</a></div>
<ul class="tags rv" style="--d:.24s">{tags}</ul></div>
<div class="hr rv" style="--d:.16s"><div class="hub-mosaic" role="img" aria-label="{esc(h["mosaic"])}"><ul aria-hidden="true">{tiles}</ul></div></div>
</div></div></section>'''

def _edition(c, lang, page, e):
    p = c["hub"]["products"][e["id"]]
    pts = "".join(f'<li>{ic("check")}<span>{esc(t)}</span></li>' for t in p["points"])
    href = _start(lang, page) if e["id"] == "web" else f'href="{_lnk(lang, page, e["link"])}"'
    return f'''<li class="rv"><article class="hub-ed tone-{e["tone"]}" id="product-{e["id"]}" aria-labelledby="h-ed-{e["id"]}">
<div class="ed-h"><span class="hub-ic">{ic(e["icon"])}</span><div><h3 id="h-ed-{e["id"]}">{esc(p["n"])}</h3><p class="ed-tag">{esc(p["tag"])}</p></div></div>
<p class="ed-d">{esc(p["d"])}</p><ul class="checks">{pts}</ul>
<a class="btn primary" {href}>{esc(p["cta"])}{ic("arrow", "arr")}</a></article></li>'''

def hub_products(c, A, ctx):
    page, lang = ctx; p = c["hub"]["products"]
    cards = "".join(_edition(c, lang, page, e) for e in CAT["editions"])
    return f'''<section class="sec" id="products" aria-labelledby="h-products"><div class="wrap">
<div class="head"><p class="eyebrow rv">{esc(p["eyebrow"])}</p><h2 class="h2 rv" id="h-products" style="--d:.06s">{em(p["title"])}</h2><p class="lead rv" style="--d:.12s">{esc(p["lead"])}</p></div>
<ul class="hub-eds">{cards}</ul></div></section>'''

def _card(c, lang, page, a, k):
    nm, d = _text(c, lang, a); h = c["hub"]["apps"]
    return f'''<li class="rv" style="--d:{.04 * (k % 6):.2f}s"><article class="hub-card tone-{a["tone"]}" id="app-{a["id"]}">
<div class="hc-h"><span class="hub-ic">{ic(a["icon"])}</span><div class="hc-c">{_chips(c, a)}</div></div>
<h4>{esc(nm)}</h4><p class="hc-d">{esc(d)}</p>
<a class="hc-more" href="{_lnk(lang, page, a["link"])}" aria-label="{esc(h["learn"])}: {esc(nm)}">{esc(h["learn"])}{ic("arrow", "arr")}</a></article></li>'''

def hub_apps(c, A, ctx):
    page, lang = ctx; h = c["hub"]["apps"]
    nav = "".join(f'<li><a href="#apps-{g}">{esc(h["groups"][g]["t"])}</a></li>' for g in CAT["groups"])
    body = ""; k = 0
    for g in CAT["groups"]:
        gi = h["groups"][g]; cards = ""
        for a in [x for x in CAT["apps"] if x["g"] == g]:
            cards += _card(c, lang, page, a, k); k += 1
        body += f'''<div class="grp" id="apps-{g}"><div class="gh rv"><span class="n" aria-hidden="true">{esc(gi["n"])}</span><h3>{esc(gi["t"])}</h3><p>{esc(gi["d"])}</p></div><ul class="hub-cards">{cards}</ul></div>'''
    return f'''<section class="sec band" id="apps" aria-labelledby="h-apps"><div class="wrap">
<div class="head"><p class="eyebrow rv">{esc(h["eyebrow"])}</p><h2 class="h2 rv" id="h-apps" style="--d:.06s">{em(h["title"])}</h2><p class="lead rv" style="--d:.12s">{esc(h["lead"])}</p></div>
<nav class="hub-gn rv" aria-label="{esc(h["groupsNav"])}"><ul class="tags">{nav}</ul></nav>{body}
<p class="hub-all rv"><a class="link" href="{rel_to(lang, "apps", page)}">{esc(h["browse"])}{ic("arrow", "arr")}</a></p></div></section>'''

def hub_how(c, A, ctx):
    h = c["hub"]["how"]
    steps = "".join(f'<li class="rv" style="--d:{.07 * k:.2f}s"><span class="hs-n" aria-hidden="true">{k + 1}</span><h3>{esc(s["t"])}</h3><p>{esc(s["d"])}</p></li>' for k, s in enumerate(h["steps"]))
    return f'''<section class="sec" id="how" aria-labelledby="h-how"><div class="wrap">
<div class="head"><p class="eyebrow rv">{esc(h["eyebrow"])}</p><h2 class="h2 rv" id="h-how" style="--d:.06s">{em(h["title"])}</h2></div>
<ol class="hub-steps">{steps}</ol></div></section>'''

def hub_services(c, A, ctx):
    page, lang = ctx; h = c["hub"]["services"]
    return f'''<section class="sec band" id="studio-services" aria-labelledby="h-hs"><div class="wrap"><div class="hub-svc rv">
<div><p class="eyebrow">{esc(h["eyebrow"])}</p><h2 class="h2" id="h-hs">{em(h["title"])}</h2><p class="lead">{esc(h["lead"])}</p></div>
<a class="btn ghost" href="{rel_to(lang, "agency", page)}">{esc(h["cta"])}{ic("arrow", "arr")}</a></div></div></section>'''

HUB_SECTIONS = {"hub_hero": hub_hero, "hub_products": hub_products, "hub_apps": hub_apps, "hub_how": hub_how, "hub_services": hub_services}
