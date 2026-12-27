#!/usr/bin/env python3
"""يقصّ أصول الرئيسية (صور البطاقات وشعارات المقارنة) من «حزمة الأصول البصرية» المعتمدة إلى img/home/*.webp.
الاستعمال: python3 scripts/sabyor/cut-home-art.py <مسار-حزمة-الأصول-1536x1024.png>
(الحزمة أعلى دقة من لقطة تصميم الصفحة؛ لو توفرت أصول أعلى دقة منفصلة فاستبدل الملف بالاسم نفسه ولا شيء آخر يتغير.)"""
import json, pathlib, sys
import numpy as np
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE / "img" / "home"
BOX = {  # الاسم: (يسار، أعلى، يمين، أسفل) من الحزمة 1536×1024 — هوامش جانبية ~6px كي لا يُقصّ أي ركن، وحدّ الهيرو الأيمن قبل خط الفاصل (x≈622)
    "hero": (88, 130, 618, 400), "commerce": (630, 170, 1054, 355), "web": (1078, 170, 1498, 355),
    "pagebuilder": (58, 435, 381, 604), "studio": (474, 440, 751, 604), "scout": (852, 435, 1116, 604), "verify": (1244, 432, 1461, 604),
    "robot": (82, 665, 271, 799), "shield": (362, 665, 531, 799), "cta": (628, 670, 916, 800),
    "wp": (1015, 695, 1095, 770), "elementor": (1143, 695, 1218, 770), "woo": (1268, 695, 1368, 770), "canva": (1400, 690, 1482, 770),
}

KEY = ("pagebuilder", "studio", "scout", "verify", "cta")   # خلفية داكنة صلبة
GLOW = ("robot", "shield")   # خلفية داكنة + توهّج أخضر: يُحوَّل التوهّج إلى شفافية تدريجية (لا مستطيل) مع بقاء جسم العنصر معتماً   # بطاقات بخلفية غير خضراء: تُزال الخلفية الداكنة المتصلة بالحافة (شفافية) لتندمج مع لون البطاقة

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

def key_glow(c):
    a = np.array(c.convert("RGB")).astype(np.float32); mx = a.max(axis=2); r, g, b = a[..., 0], a[..., 1], a[..., 2]
    cand = (mx < 44) | ((mx < 150) & (g >= r * 0.9) & (g >= b * 1.25))   # خلفية داكنة أو توهّج أخضر خافت (ليس جسم العنصر الساطع/الرمادي)
    bg = np.zeros_like(cand); bg[0, :] = cand[0, :]; bg[-1, :] = cand[-1, :]; bg[:, 0] = cand[:, 0]; bg[:, -1] = cand[:, -1]
    while True:
        n = bg | ((_shift(bg, 1, 0) | _shift(bg, -1, 0) | _shift(bg, 0, 1) | _shift(bg, 0, -1)) & cand)
        if (n == bg).all(): break
        bg = n
    ring = (_shift(bg, 1, 0) | _shift(bg, -1, 0) | _shift(bg, 0, 1) | _shift(bg, 0, -1)) & ~bg & (mx < 120)   # هالة الحافة
    bg = bg | ring
    al = np.where(bg, np.clip((mx - 50) / 80.0, 0, 1), 1.0).astype(np.float32)   # الخلفية الداكنة (<50) شفافة تماماً؛ التوهّج الأساطع فقط يبقى بشفافية تدريجية
    col = np.where(bg[..., None], np.clip(a / np.maximum(al[..., None], 0.4), 0, 255), a)   # فكّ جزئي للضرب المسبق (حدّ أدنى 0.4 كي لا تشتعل الألوان)
    out = Image.fromarray(col.astype(np.uint8)).convert("RGBA"); out.putalpha(Image.fromarray((al * 255).astype(np.uint8))); return out

def main(src):
    im = Image.open(src).convert("RGB"); assert im.size == (1536, 1024), im.size
    OUT.mkdir(parents=True, exist_ok=True); dims = {}
    for k, b in BOX.items():
        c = im.crop(b)
        if k in KEY: c = key_background(c)
        elif k in GLOW: c = key_glow(c)
        c.save(OUT / f"{k}.webp", "WEBP", quality=92, method=6); dims[k] = [c.width, c.height]
    (HERE / "content" / "home-art.json").write_text(json.dumps(dims, indent=1) + "\n", encoding="utf-8")
    print("OK", len(dims), "صورة")
if __name__ == "__main__": main(sys.argv[1])
