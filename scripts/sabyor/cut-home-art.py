#!/usr/bin/env python3
"""يقصّ أصول الرئيسية (صور البطاقات وشعارات المقارنة) من «حزمة الأصول البصرية» المعتمدة إلى img/home/*.webp.
الاستعمال: python3 scripts/sabyor/cut-home-art.py <مسار-حزمة-الأصول-1536x1024.png>
(الحزمة أعلى دقة من لقطة تصميم الصفحة؛ لو توفرت أصول أعلى دقة منفصلة فاستبدل الملف بالاسم نفسه ولا شيء آخر يتغير.)"""
import json, pathlib, sys
import numpy as np
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE / "img" / "home"
BOX = {  # الاسم: (يسار، أعلى، يمين، أسفل) من الحزمة 1536×1024
    "hero": (95, 135, 630, 395), "commerce": (640, 170, 1048, 355), "web": (1085, 170, 1492, 355),
    "pagebuilder": (65, 435, 375, 600), "studio": (480, 440, 745, 600), "scout": (860, 435, 1110, 600), "verify": (1250, 432, 1455, 600),
    "robot": (90, 665, 265, 800), "shield": (370, 665, 525, 800), "cta": (635, 670, 910, 795),
    "wp": (1015, 695, 1095, 770), "elementor": (1143, 695, 1218, 770), "woo": (1268, 695, 1368, 770), "canva": (1400, 690, 1482, 770),
}

KEY = ("pagebuilder", "studio", "scout", "verify", "robot")   # بطاقات بخلفية غير خضراء: تُزال الخلفية الداكنة المتصلة بالحافة (شفافية) لتندمج مع لون البطاقة

def _shift(m, dy, dx):
    o = np.zeros_like(m)
    o[max(dy, 0):m.shape[0] + min(dy, 0), max(dx, 0):m.shape[1] + min(dx, 0)] = m[max(-dy, 0):m.shape[0] + min(-dy, 0), max(-dx, 0):m.shape[1] + min(-dx, 0)]
    return o

def key_background(c, thr=44):
    a = np.array(c.convert("RGB")).astype(np.int16); dark = a.max(axis=2) < thr
    bg = np.zeros_like(dark); bg[0, :] = dark[0, :]; bg[-1, :] = dark[-1, :]; bg[:, 0] = dark[:, 0]; bg[:, -1] = dark[:, -1]
    while True:   # انتشار من الحواف عبر البكسلات الداكنة المتصلة فقط
        n = bg | ((_shift(bg, 1, 0) | _shift(bg, -1, 0) | _shift(bg, 0, 1) | _shift(bg, 0, -1)) & dark)
        if (n == bg).all(): break
        bg = n
    al = (~bg).astype(np.float32)
    al = np.minimum(al, 1 - (_shift(bg, 1, 0) | _shift(bg, -1, 0) | _shift(bg, 0, 1) | _shift(bg, 0, -1)).astype(np.float32))   # توسيع 1px لإزالة هالة الحافة
    for _ in range(2):   # تنعيم الحافة
        al = (al + _shift(al, 1, 0) + _shift(al, -1, 0) + _shift(al, 0, 1) + _shift(al, 0, -1)) / 5
    out = c.convert("RGBA"); out.putalpha(Image.fromarray((al * 255).astype(np.uint8))); return out

def main(src):
    im = Image.open(src).convert("RGB"); assert im.size == (1536, 1024), im.size
    OUT.mkdir(parents=True, exist_ok=True); dims = {}
    for k, b in BOX.items():
        c = im.crop(b)
        if k in KEY: c = key_background(c)
        c.save(OUT / f"{k}.webp", "WEBP", quality=92, method=6); dims[k] = [c.width, c.height]
    (HERE / "content" / "home-art.json").write_text(json.dumps(dims, indent=1) + "\n", encoding="utf-8")
    print("OK", len(dims), "صورة")
if __name__ == "__main__": main(sys.argv[1])
