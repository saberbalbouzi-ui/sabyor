#!/usr/bin/env python3
"""يجهّز صور بطاقات الرئيسية من الأصول المولَّدة بخلفية شفافة (PNG RGBA) إلى img/home/*.webp.
الاستعمال: python3 scripts/sabyor/prep-home-art.py <مجلد-الصور>   (يتطلب numpy وPillow؛ أسماء الملفات كما في حزمة التصميم)
ينظّف ضجيج الشفافية الضعيفة، ويقصّ إلى حدود العنصر مع هامش بسيط، ويصغّر إلى دقة العرض (×2 للشاشات الكثيفة)
ويحدّث content/home-art.json (أبعاد width/height). شعارات المقارنة (wp/elementor/woo/canva) لا تُمسّ."""
import json, pathlib, sys
import numpy as np
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE / "img" / "home"
SRC = {"hero": "hero-devices", "commerce": "sabyor-commerce-mockup", "web": "sabyor-web-mockup", "pagebuilder": "sabyor-page-builder",
       "studio": "sabyor-studio", "scout": "sabyor-scout", "verify": "sabyor-verify", "robot": "ai-robot", "shield": "security-shield",
       "cta": "cta-growth-laptop"}
LONG = {"hero": 1200, "commerce": 900, "web": 900, "pagebuilder": 800, "studio": 760, "scout": 760, "verify": 700, "robot": 560, "shield": 560, "cta": 800}   # أطول ضلع بالبكسل

def prep(im, long_side):
    a = np.array(im.convert("RGBA")); al = a[..., 3]
    al = np.where(al <= 5, 0, al)                                  # ضجيج الشفافية شبه الصفرية
    a[..., 3] = al
    ys, xs = np.where(al > 12)
    x0, x1, y0, y1 = max(xs.min() - 6, 0), min(xs.max() + 7, a.shape[1]), max(ys.min() - 6, 0), min(ys.max() + 7, a.shape[0])
    out = Image.fromarray(a[y0:y1, x0:x1], "RGBA")
    s = long_side / max(out.size)
    return out.resize((max(1, round(out.width * s)), max(1, round(out.height * s))), Image.LANCZOS) if s < 1 else out

def main(d):
    d = pathlib.Path(d); dims = json.loads((HERE / "content" / "home-art.json").read_text(encoding="utf-8"))
    for k, name in SRC.items():
        f = d / f"{name}.png"; assert f.exists(), f
        o = prep(Image.open(f), LONG[k]); o.save(OUT / f"{k}.webp", "WEBP", quality=88, alpha_quality=92, method=6)
        dims[k] = [o.width, o.height]; print(k, o.size, (OUT / f"{k}.webp").stat().st_size // 1024, "KB")
    (HERE / "content" / "home-art.json").write_text(json.dumps(dims, indent=1) + "\n", encoding="utf-8")
    print("OK", len(SRC), "صورة")
if __name__ == "__main__": main(sys.argv[1])
