#!/usr/bin/env python3
"""SABYOR Media Engine × Static Builder: تحويل مراجع asset:// إلى ملفات حقيقية داخل مجلد الموقع قبل النشر، وفحص الروابط المكسورة.

  media_site.py materialize --engine URL --site SITE_UUID --out DIR [--tenant TENANT_UUID]
      يجلب manifest الموقع من المحرّك (مفتاح الخدمة MEDIA_SERVICE_KEY من البيئة)، يكتب الصور تحت DIR/assets/media/<asset-id>/ ويستبدل
      كل «asset://<id>[/variant]» في ملفات HTML/CSS/JS/JSON بمسار نسبي. مرجع لأصل غير موجود/غير مسموح ← فشل صريح (لا يُترك مرجع معلّق).
  media_site.py check DIR
      يفحص: ملفات محلية مفقودة، data:image، asset:// متبقٍّ، روابط مزوّد مؤقتة (blob: / googleusercontent / generativelanguage).

  media_site.py preflight [--engine URL]
      يتحقق من وجود الإعدادات والأسرار الثلاثة (يطبع «مضبوط/غير مضبوط» فقط، لا قيماً) ومن أن المحرّك يردّ على /health. 0 سليم · 2 ناقص أو غير متاح.
  media_site.py guard DIR
      للمواقع التي لا تُضبط لها أسرار المحرّك: يفشل (4) فقط إن كان في المجلد مرجع asset:// (فلا يُنشر مرجع معلّق)؛ بلا مراجع ← 0 دون أي اتصال (توافق المواقع القديمة).

publish-site.py --prune يحذف كل ما ليس في المجلد؛ لذلك يجب أن تُكتب الصور إلى المجلد قبل النشر (هذا ما تفعله materialize).
"""
import argparse, hashlib, json, os, re, sys, urllib.error, urllib.request, posixpath

TEXT_EXT = (".html", ".htm", ".css", ".js", ".json", ".xml", ".svg", ".txt")
REF = re.compile(r"asset://([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:/(full|thumb|w[0-9]{2,4}|original))?", re.I)
SKIP_DIRS = {".git", "node_modules"}


def _get(url, key, tenant, timeout=60):
    h = {"x-media-service-key": key, "x-tenant-id": tenant, "x-actor": "static-builder"}
    if os.environ.get("MEDIA_GATEWAY_BEARER"):
        h["Authorization"] = "Bearer " + os.environ["MEDIA_GATEWAY_BEARER"]
    with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=timeout) as r:
        return r.read()


def walk_text(root):
    for dp, dn, fn in os.walk(root):
        dn[:] = [d for d in dn if d not in SKIP_DIRS]
        for f in fn:
            if f.lower().endswith(TEXT_EXT):
                yield os.path.join(dp, f)


def materialize(engine, site, out, tenant):
    key = os.environ.get("MEDIA_SERVICE_KEY", "")
    if not key:
        print("MEDIA_SERVICE_KEY مطلوب", file=sys.stderr)
        return 2
    engine = engine.rstrip("/")
    files = list(walk_text(out))
    texts = {p: open(p, encoding="utf-8").read() for p in files}
    refs = {}
    for p, t in texts.items():
        for m in REF.finditer(t):
            refs.setdefault(m.group(1).lower(), set()).add((m.group(2) or "full").lower())
    if not refs:                                   # لا مراجع ← لا اتصال بالمحرّك ولا أي أثر (آمن لمواقع لا تستعمل الوسائط)
        print(json.dumps({"assets": 0, "files": 0}))
        return 0
    try:
        if not tenant:
            tenant = json.loads(_get(f"{engine}/v1/sites/{site}/tenant", key, "00000000-0000-0000-0000-000000000000"))["tenant_id"]
        man = json.loads(_get(f"{engine}/v1/sites/{site}/manifest", key, tenant))
    except urllib.error.HTTPError as e:
        print(f"المحرّك رفض الطلب ({e.code}): الموقع غير موجود أو غير مسموح أو المفتاح خاطئ", file=sys.stderr)
        return 3
    except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
        print(f"المحرّك غير متاح: {type(e).__name__}", file=sys.stderr)
        return 5
    assets = {a["id"].lower(): a for a in man["assets"] if a["status"] in ("stored", "ready")}
    used = {aid: v for aid, v in refs.items() if aid in assets}
    missing = {aid for aid in refs if aid not in assets}
    if missing:
        print("مراجع أصول غير موجودة أو غير مسموحة لهذا الموقع:", ", ".join(sorted(m[:8] for m in missing)), file=sys.stderr)
        return 3
    placed = {}   # (id, variant) -> مسار نسبي للجذر
    for aid, variants in used.items():
        a = assets[aid]
        have = {v["name"] for v in a["variants"]}
        for want in variants:
            if a["kind"] == "image" and want in have:
                name, ext, q = want, "webp", f"?variant={want}"
            elif a["kind"] == "image" and want in ("full", "original") and have:
                name, ext, q = "full", "webp", "?variant=full"
            elif want in ("full", "original") or not have:
                name, ext, q = "original", a["ext"], ""
            else:                                    # نسخة غير متوفرة ← الأقرب المتاح
                name, ext, q = ("full", "webp", "?variant=full") if "full" in have else ("original", a["ext"], "")
            rel = f"assets/media/{aid}/{name}.{ext}"
            dst = os.path.join(out, *rel.split("/"))
            if not os.path.exists(dst):
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                try:
                    data = _get(f"{engine}/v1/assets/{aid}/content{q}", key, tenant)
                except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
                    print(f"تعذّر جلب الأصل {aid[:8]}: {type(e).__name__}", file=sys.stderr)
                    return 5
                want_sha = a["sha256"] if name == "original" else next((v["sha256"] for v in a["variants"] if v["name"] == name), None)
                if want_sha and hashlib.sha256(data).hexdigest() != want_sha:
                    print(f"سلامة الأصل {aid[:8]}: البصمة لا تطابق السجل — رُفض", file=sys.stderr)
                    return 6
                with open(dst, "wb") as fh:
                    fh.write(data)
            placed[(aid, want)] = rel
    for p, t in texts.items():
        base = os.path.relpath(os.path.dirname(p), out).replace(os.sep, "/")
        def sub(m, base=base):
            rel = placed[(m.group(1).lower(), (m.group(2) or "full").lower())]
            return posixpath.relpath(rel, base)
        n = REF.sub(sub, t)
        if n != t:
            open(p, "w", encoding="utf-8").write(n)
    # بيان عام مبسّط (بلا معرّف المستأجر ولا مسارات التخزين الداخلية)
    pub = [{"id": aid, "mime": assets[aid]["mime"], "width": assets[aid]["width"], "height": assets[aid]["height"], "files": sorted(r for (i, _), r in placed.items() if i == aid)} for aid in sorted(used)]
    os.makedirs(os.path.join(out, "assets", "media"), exist_ok=True)
    with open(os.path.join(out, "assets", "media", "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump({"assets": pub}, fh, ensure_ascii=False, indent=1)
    print(json.dumps({"assets": len(pub), "files": len(set(placed.values()))}))
    return 0


ATTR = re.compile(r"""(?:src|href|poster|data-src)\s*=\s*["']([^"']+)["']|srcset\s*=\s*["']([^"']+)["']|url\(\s*["']?([^)"']+)["']?\s*\)""", re.I)
BAD = re.compile(r"data:image/|asset://|blob:|googleusercontent\.com|generativelanguage\.googleapis\.com|lh3\.", re.I)


def check(root):
    errs = []
    for p in walk_text(root):
        if not p.lower().endswith((".html", ".htm", ".css")):
            continue
        rel_p = os.path.relpath(p, root)
        t = open(p, encoding="utf-8").read()
        for m in BAD.finditer(t):
            errs.append(f"{rel_p}: مرجع ممنوع ({m.group(0)})")
        for m in ATTR.finditer(t):
            vals = [m.group(1), m.group(3)] + ([x.strip().split(" ")[0] for x in m.group(2).split(",")] if m.group(2) else [])
            for v in vals:
                if not v or v.startswith(("#", "mailto:", "tel:", "javascript:", "data:", "http://", "https://", "//", "{{")):
                    continue
                v = v.split("#")[0].split("?")[0]
                if not v:
                    continue
                tgt = os.path.join(root, v.lstrip("/")) if v.startswith("/") else os.path.normpath(os.path.join(os.path.dirname(p), v))
                if os.path.isdir(tgt):
                    tgt = os.path.join(tgt, "index.html")
                if not os.path.exists(tgt):
                    errs.append(f"{rel_p}: ملف مفقود ← {v}")
    for e in errs:
        print(e)
    print(json.dumps({"violations": len(errs)}))
    return 0 if not errs else 1


def preflight(engine):
    names = {"MEDIA_API_URL": bool(engine), "MEDIA_SERVICE_KEY": bool(os.environ.get("MEDIA_SERVICE_KEY")), "MEDIA_GATEWAY_BEARER": bool(os.environ.get("MEDIA_GATEWAY_BEARER"))}
    for k, v in names.items():
        print(f"{k}: {'مضبوط' if v else 'غير مضبوط'}")
    if not all(names.values()):
        return 2
    try:
        req = urllib.request.Request(engine.rstrip("/") + "/health", headers={"Authorization": "Bearer " + os.environ["MEDIA_GATEWAY_BEARER"]})
        with urllib.request.urlopen(req, timeout=20) as r:
            h = json.loads(r.read())
        print("health: 200", json.dumps({"processor": h.get("processor"), "generation": h.get("generation")}))
        return 0 if h.get("ok") else 2
    except Exception as e:  # noqa: BLE001
        print("health: فشل", type(e).__name__)
        return 2


def guard(root):
    hits = []
    for p in walk_text(root):
        if REF.search(open(p, encoding="utf-8", errors="replace").read()):
            hits.append(os.path.relpath(p, root))
    if hits:
        print("الموقع يحوي مراجع asset:// لكن أسرار محرّك الوسائط غير مضبوطة؛ لا يُنشر مرجع معلّق. الملفات:", ", ".join(hits[:10]), file=sys.stderr)
        return 4
    return 0


def main():
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest="cmd", required=True)
    m = sp.add_parser("materialize")
    m.add_argument("--engine", default=os.environ.get("MEDIA_API_URL", ""))
    m.add_argument("--site", required=True)
    m.add_argument("--out", required=True)
    m.add_argument("--tenant", default="")
    c = sp.add_parser("check")
    c.add_argument("dir")
    pf = sp.add_parser("preflight")
    pf.add_argument("--engine", default=os.environ.get("MEDIA_API_URL", ""))
    g = sp.add_parser("guard")
    g.add_argument("dir")
    a = ap.parse_args()
    if a.cmd == "materialize":
        if not a.engine:
            print("MEDIA_API_URL أو --engine مطلوب", file=sys.stderr)
            return 2
        return materialize(a.engine, a.site.lower(), a.out, a.tenant.lower())
    if a.cmd == "preflight":
        return preflight(a.engine)
    if a.cmd == "guard":
        return guard(a.dir)
    return check(a.dir)


if __name__ == "__main__":
    sys.exit(main())
