#!/usr/bin/env python3
"""SABYOR Media Engine — معالج الصور (Pillow). مصدر منطق المعالجة الوحيد: يستعمله الاختبار وعامل الخلفية وسكربت النشر.

الأوضاع:
  media_process.py --stdin                       يقرأ صورة من stdin ويطبع JSON {variants:[{name,width,height,b64}]} (يستعمله اختبار المحرّك)
  media_process.py --worker --engine URL         يحجز الأصول «stored» بلا نسخ بإيجار (POST /v1/claim) ويعالجها؛ مفتاح الخدمة من MEDIA_SERVICE_KEY. يتكرر حتى --max-seconds
  media_process.py --worker --engine URL --once  يستنزف الطابور ثم يخرج (للجدولة). 0 عادي · 3 المحرّك غير متاح · أصل معطوب لا يُفشل التشغيل (يُعاد بتأخير تصاعدي ثم يتوقف بعد 5 محاولات والأصل يبقى سليماً)

النسخ: full (WebP، أطول ضلع ≤ 2048) + w1280 + w640 (فقط إن كان الأصل أعرض منها؛ لا تكبير أبداً) + thumb (أطول ضلع ≤ 320).
الخصوصية: يُزال EXIF (الموقع/الكاميرا) ويُطبَّق اتجاه الصورة قبل الحفظ. لا يُعالَج GIF (قد يكون متحركاً) ولا PDF.
"""
import argparse, base64, io, json, os, sys, time, urllib.request, urllib.error
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 64_000_000
FULL_MAX, THUMB_MAX, WIDTHS = 2048, 320, (1280, 640)


def _save(im: Image.Image) -> bytes:
    out = io.BytesIO()
    im.save(out, "WEBP", quality=84, method=4, alpha_quality=92)
    return out.getvalue()


def _fit(im: Image.Image, max_side=None, max_w=None) -> Image.Image:
    w, h = im.size
    k = 1.0
    if max_side and max(w, h) > max_side:
        k = min(k, max_side / max(w, h))
    if max_w and w > max_w:
        k = min(k, max_w / w)
    if k >= 1.0:
        return im
    return im.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)


def process(data: bytes) -> list[dict]:
    im = Image.open(io.BytesIO(data))
    im.load()
    if getattr(im, "is_animated", False):
        raise ValueError("animated_not_supported")
    im = ImageOps.exif_transpose(im)
    im = im.convert("RGBA" if ("A" in im.getbands() or im.mode in ("P", "LA")) else "RGB")
    out = []

    def add(name, img):
        b = _save(img)
        out.append({"name": name, "width": img.width, "height": img.height, "bytes": b})

    add("full", _fit(im, max_side=FULL_MAX))
    for w in WIDTHS:
        if im.width > w:
            add(f"w{w}", _fit(im, max_w=w))
    add("thumb", _fit(im, max_side=THUMB_MAX))
    return out


def _http(method, url, key, tenant, body=None, ctype=None, timeout=60):
    h = {"x-media-service-key": key, "x-tenant-id": tenant, "x-actor": "media-worker"}
    if os.environ.get("MEDIA_GATEWAY_BEARER"):                       # بوابة Supabase تتطلب Authorization (anon) قبل الدالة
        h["Authorization"] = "Bearer " + os.environ["MEDIA_GATEWAY_BEARER"]
    if ctype:
        h["Content-Type"] = ctype
    req = urllib.request.Request(url, data=body, headers=h, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


NIL = "00000000-0000-0000-0000-000000000000"
RETRY_HTTP = {429, 500, 502, 503, 504}


def _retry(fn, tries=3, base=1.0, sleep=time.sleep):
    """إعادة محاولة لأخطاء الشبكة المؤقتة فقط (429/5xx/انقطاع). أخطاء 4xx الأخرى نهائية."""
    for n in range(tries):
        try:
            return fn()
        except urllib.error.HTTPError as e:
            if e.code not in RETRY_HTTP or n == tries - 1:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if n == tries - 1:
                raise
        sleep(base * 2 ** n)


def _process_one(engine, key, it, sleep=time.sleep):
    t, a = it["tenant_id"], it["id"]
    src = _retry(lambda: _http("GET", f"{engine}/v1/assets/{a}/content", key, t), sleep=sleep)
    for v in process(src):
        _retry(lambda v=v: _http("POST", f"{engine}/v1/assets/{a}/variants/{v['name']}", key, t, v["bytes"], "image/webp"), sleep=sleep)


def worker(engine: str, key: str, once: bool, name: str = "", limit: int = 10, lease: int = 300, interval: float = 15.0, max_seconds: float = 0, sleep=time.sleep) -> int:
    """يحجز دفعات بإيجار ثم يعالجها. الأصل الأصلي لا يُمسّ: أي فشل يترك الأصل «stored» صالحاً مع تأخير تصاعدي، وبعد 5 محاولات يتوقف التكرار.
    مات العامل قبل الإنهاء؟ ينتهي الإيجار فيُعاد حجز الأصل. الخروج: 0 عادي، 3 المحرّك غير متاح (لا يفشل التشغيل بسبب أصل واحد معطوب)."""
    engine = engine.rstrip("/")
    name = (name or f"w{os.getpid()}")[:40]
    done = failed = 0
    t0 = time.time()
    while True:
        try:
            body = json.dumps({"worker": name, "limit": limit, "lease": lease}).encode()
            items = json.loads(_retry(lambda: _http("POST", engine + "/v1/claim", key, NIL, body, "application/json"), sleep=sleep))["items"]
        except Exception as e:  # noqa: BLE001
            print("claim_failed", type(e).__name__, file=sys.stderr)
            print(json.dumps({"processed": done, "failed": failed, "engine_unreachable": True}))
            return 3
        for it in items:
            t, a = it["tenant_id"], it["id"]
            try:
                _process_one(engine, key, it, sleep)
                res = {"worker": name, "ok": True}
                done += 1
            except Exception as e:  # noqa: BLE001
                res = {"worker": name, "ok": False, "error": (type(e).__name__ + ":" + str(e))[:150]}
                failed += 1
                print("asset_failed", a[:8], type(e).__name__, file=sys.stderr)
            try:
                _retry(lambda: _http("POST", f"{engine}/v1/assets/{a}/done", key, t, json.dumps(res).encode(), "application/json"), sleep=sleep)
            except Exception as e:  # noqa: BLE001  — فقدان «done» آمن: ينتهي الإيجار ويُعاد الحجز
                print("done_failed", a[:8], type(e).__name__, file=sys.stderr)
        if once and not items:
            break
        if not items:
            if max_seconds and time.time() - t0 + interval > max_seconds:
                break
            sleep(interval)
        elif max_seconds and time.time() - t0 > max_seconds:
            break
        elif once and len(items) < limit:
            break
    print(json.dumps({"processed": done, "failed": failed}))
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stdin", action="store_true")
    ap.add_argument("--worker", action="store_true")
    ap.add_argument("--engine", default=os.environ.get("MEDIA_API_URL", ""))
    ap.add_argument("--once", action="store_true", help="يستنزف الطابور ثم يخرج (للجدولة)")
    ap.add_argument("--name", default="", help="اسم العامل (للإيجار والمراقبة)")
    ap.add_argument("--limit", type=int, default=10)
    ap.add_argument("--lease", type=int, default=300)
    ap.add_argument("--interval", type=float, default=15.0, help="انتظار بين الدورات في الوضع المستمر")
    ap.add_argument("--max-seconds", type=float, default=0, help="سقف زمن التشغيل المستمر (0 = بلا سقف)")
    a = ap.parse_args()
    if a.stdin:
        try:
            vs = process(sys.stdin.buffer.read())
        except Exception as e:  # noqa: BLE001
            print(json.dumps({"error": type(e).__name__ + ":" + str(e)[:80]}))
            return 2
        print(json.dumps({"variants": [{"name": v["name"], "width": v["width"], "height": v["height"], "b64": base64.b64encode(v["bytes"]).decode()} for v in vs]}))
        return 0
    if a.worker:
        key = os.environ.get("MEDIA_SERVICE_KEY", "")
        if not a.engine or not key:
            print("MEDIA_API_URL و MEDIA_SERVICE_KEY مطلوبان", file=sys.stderr)
            return 2
        return worker(a.engine, key, a.once, a.name, a.limit, a.lease, a.interval, a.max_seconds)
    ap.print_help()
    return 2


if __name__ == "__main__":
    sys.exit(main())
