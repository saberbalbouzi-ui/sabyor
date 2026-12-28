#!/usr/bin/env python3
"""SABYOR Media Engine — معالج الصور (Pillow). مصدر منطق المعالجة الوحيد: يستعمله الاختبار وعامل الخلفية وسكربت النشر.

الأوضاع:
  media_process.py --stdin                       يقرأ صورة من stdin ويطبع JSON {variants:[{name,width,height,b64}]} (يستعمله اختبار المحرّك)
  media_process.py --worker --engine URL         يعالج الأصول «stored» بلا نسخ عبر واجهة المحرّك (مفتاح الخدمة من MEDIA_SERVICE_KEY) — للتشغيل من cron/CI
  media_process.py --worker --engine URL --once  دورة واحدة ثم يخرج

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


def worker(engine: str, key: str, once: bool) -> int:
    engine = engine.rstrip("/")
    done = failed = 0
    while True:
        try:
            items = json.loads(_http("GET", engine + "/v1/pending?limit=25", key, "00000000-0000-0000-0000-000000000000"))["items"]
        except Exception as e:  # noqa: BLE001
            print("pending_failed", type(e).__name__, file=sys.stderr)
            items = []
        for it in items:
            t, a = it["tenant_id"], it["id"]
            try:
                src = _http("GET", f"{engine}/v1/assets/{a}/content", key, t)
                for v in process(src):
                    _http("POST", f"{engine}/v1/assets/{a}/variants/{v['name']}", key, t, v["bytes"], "image/webp")
                _http("POST", f"{engine}/v1/assets/{a}/ready", key, t, b"{}", "application/json")
                done += 1
            except Exception as e:  # noqa: BLE001
                failed += 1
                print("asset_failed", a[:8], type(e).__name__, file=sys.stderr)
        if once or not items:
            break
    print(json.dumps({"processed": done, "failed": failed}))
    return 0 if failed == 0 else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stdin", action="store_true")
    ap.add_argument("--worker", action="store_true")
    ap.add_argument("--engine", default=os.environ.get("MEDIA_API_URL", ""))
    ap.add_argument("--once", action="store_true")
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
        return worker(a.engine, key, a.once)
    ap.print_help()
    return 2


if __name__ == "__main__":
    sys.exit(main())
