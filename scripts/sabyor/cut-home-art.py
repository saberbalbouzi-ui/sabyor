#!/usr/bin/env python3
"""يقصّ أصول الرئيسية (صور البطاقات وشعارات المقارنة) من «حزمة الأصول البصرية» المعتمدة إلى img/home/*.webp.
الاستعمال: SABYOR_SEG_MODEL=<isnet-general-use.onnx> python3 scripts/sabyor/cut-home-art.py <مسار-حزمة-الأصول-1536x1024.png>  (يتطلب numpy وonnxruntime)
(الحزمة أعلى دقة من لقطة تصميم الصفحة؛ لو توفرت أصول أعلى دقة منفصلة فاستبدل الملف بالاسم نفسه ولا شيء آخر يتغير.)"""
import json, pathlib, sys
import numpy as np
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE / "img" / "home"
BOX = {  # الاسم: (يسار، أعلى، يمين، أسفل) من الحزمة 1536×1024 — هوامش جانبية ~6px كي لا يُقصّ أي ركن، وحدّ الهيرو الأيمن قبل خط الفاصل (x≈622)
    "hero": (88, 130, 618, 400), "commerce": (630, 170, 1054, 355), "web": (1078, 170, 1498, 355),
    "pagebuilder": (58, 435, 381, 599), "studio": (474, 440, 751, 599), "scout": (852, 435, 1116, 599), "verify": (1244, 432, 1461, 603),
    "robot": (82, 665, 271, 802), "shield": (362, 665, 531, 802), "cta": (628, 670, 916, 800),
    "wp": (1015, 695, 1095, 770), "elementor": (1143, 695, 1218, 770), "woo": (1268, 695, 1368, 770), "canva": (1400, 690, 1482, 770),
}

SEG_MODEL = pathlib.Path(__import__("os").environ.get("SABYOR_SEG_MODEL", "isnet-general-use.onnx"))   # ISNet (Apache-2.0)؛ يُنزَّل من rembg releases ولا يُحفظ في المستودع
KEEP_BG = ()   # أصول تبقى بخلفيتها
LOW = {"shield": 0.5, "robot": 0.3}   # عتبة قصّ أعلى لإسقاط بقايا حلقة التوهّج الباهتة حول العنصر

def cutout(c, sess, low=0.12):
    """يفصل العنصر عن الخلفية (شفافية حقيقية): يُحشى القصّ بلون حافته إلى مربع، يُستنتج القناع بـ ISNet، ثم يُخفَّف الحافّ ويُنظَّف."""
    from PIL import ImageFilter
    rgb = c.convert("RGB"); w, h = rgb.size; n = max(w, h) + 24
    arr = np.array(rgb); edge = np.concatenate([arr[0], arr[-1], arr[:, 0], arr[:, -1]]); bgc = tuple(int(x) for x in np.median(edge, axis=0))
    sq = Image.new("RGB", (n, n), bgc); ox, oy = (n - w) // 2, (n - h) // 2; sq.paste(rgb, (ox, oy))
    x = np.asarray(sq.resize((1024, 1024), Image.LANCZOS)).astype(np.float32) / 255.0
    x = ((x - np.array([0.485, 0.456, 0.406], np.float32)) / 1.0).transpose(2, 0, 1)[None].astype(np.float32)
    m = sess.run(None, {sess.get_inputs()[0].name: x})[0][0, 0]; m = (m - m.min()) / max(m.max() - m.min(), 1e-6)
    mk = Image.fromarray((m * 255).astype(np.uint8)).resize((n, n), Image.LANCZOS).crop((ox, oy, ox + w, oy + h))
    al = np.asarray(mk).astype(np.float32) / 255.0; al = np.clip((al - low) / (0.88 - low), 0, 1)   # تباين الحافة
    mk = Image.fromarray((al * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.7))   # إزالة هالة الخلفية 1px + تنعيم
    out = rgb.convert("RGBA"); out.putalpha(mk); return out

def main(src):
    im = Image.open(src).convert("RGB"); assert im.size == (1536, 1024), im.size
    import onnxruntime as ort; sess = ort.InferenceSession(str(SEG_MODEL), providers=["CPUExecutionProvider"])
    OUT.mkdir(parents=True, exist_ok=True); dims = {}
    for k, b in BOX.items():
        c = im.crop(b)
        if k not in KEEP_BG: c = cutout(c, sess, LOW.get(k, 0.12))
        c.save(OUT / f"{k}.webp", "WEBP", quality=92, method=6); dims[k] = [c.width, c.height]
    (HERE / "content" / "home-art.json").write_text(json.dumps(dims, indent=1) + "\n", encoding="utf-8")
    print("OK", len(dims), "صورة")
if __name__ == "__main__": main(sys.argv[1])
