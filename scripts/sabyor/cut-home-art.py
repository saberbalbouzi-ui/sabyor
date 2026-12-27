#!/usr/bin/env python3
"""يقصّ أصول الرئيسية (صور البطاقات وشعارات المقارنة) من لقطة التصميم المعتمد (design reference) إلى img/home/*.webp.
الاستعمال: python3 scripts/sabyor/cut-home-art.py <مسار-اللقطة-1024x1536.png>
الصور المقصوصة بدقة اللقطة نفسها؛ استبدلها بأصول أعلى دقة بالاسم نفسه حين تتوفر (لا شيء آخر يتغير)."""
import json, pathlib, sys
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE / "img" / "home"
BOX = {  # الاسم: (يسار، أعلى، يمين، أسفل) من لقطة 1024×1536
    "hero": (62, 62, 556, 302), "web": (538, 478, 890, 630), "commerce": (548, 727, 898, 856),
    "pagebuilder": (316, 948, 505, 1060), "studio": (806, 934, 972, 1066), "scout": (336, 1098, 488, 1204), "verify": (820, 1098, 982, 1206),
    "robot": (46, 1228, 176, 1368), "shield": (858, 1236, 988, 1366), "cta": (55, 1398, 317, 1512),
    "wp": (103, 625, 142, 660), "elementor": (155, 625, 196, 660), "woo": (151, 857, 209, 891), "canva": (746, 999, 794, 1046),
}
PATCH = [("shield", (856, 1322, 886, 1356), (862, 1262)), ("pagebuilder", [(316, 948), (346, 948), (347, 968), (339, 1004), (316, 1004)], (320, 1012))]   # يمحو بقايا شريحة «سرعة وأداء» المجاورة من قصّ الدرع (لون من نقطة مرجعية في اللقطة)
def main(src):
    im = Image.open(src).convert("RGB"); assert im.size == (1024, 1536), im.size
    OUT.mkdir(parents=True, exist_ok=True); dims = {}
    for k, r, ref in PATCH:
        from PIL import ImageDraw
        d = ImageDraw.Draw(im); (d.polygon(r, fill=im.getpixel(ref)) if isinstance(r, list) else d.rectangle(r, fill=im.getpixel(ref)))
    for k, b in BOX.items():
        c = im.crop(b); c.save(OUT / f"{k}.webp", "WEBP", quality=92, method=6); dims[k] = [c.width, c.height]
    (HERE / "content" / "home-art.json").write_text(json.dumps(dims, indent=1) + "\n", encoding="utf-8")
    print("OK", len(dims), "صورة")
if __name__ == "__main__": main(sys.argv[1])
