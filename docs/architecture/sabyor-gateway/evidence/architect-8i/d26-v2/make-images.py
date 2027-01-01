#!/usr/bin/env python3
"""[D26-V2] صور اختبار بأبعاد مختلفة (أفقي 800x400، عمودي 400x800، مربع 500x500، بانوراما 1200x300): أرباع ملوّنة + إطار أسود + دائرة بيضاء + قطر: القصّ يظهر في الإطار، والتمدد في استطالة الدائرة."""
from PIL import Image, ImageDraw
specs = {"land": (800, 400), "port": (400, 800), "sq": (500, 500), "wide": (1200, 300)}
names = {"land": "m0000000000000001", "port": "m0000000000000002", "sq": "m0000000000000003", "wide": "m0000000000000004"}
for k, (w, h) in specs.items():
    im = Image.new("RGB", (w, h), (235, 235, 235)); d = ImageDraw.Draw(im)
    for x0, y0, x1, y1, c in [(0, 0, w // 2, h // 2, (40, 90, 220)), (w // 2, 0, w, h // 2, (40, 170, 80)), (0, h // 2, w // 2, h, (240, 200, 30)), (w // 2, h // 2, w, h, (200, 40, 170))]: d.rectangle([x0, y0, x1, y1], fill=c)
    b = max(6, min(w, h) // 30); d.rectangle([0, 0, w - 1, h - 1], outline=(0, 0, 0), width=b)
    d.ellipse([w // 2 - min(w, h) // 4, h // 2 - min(w, h) // 4, w // 2 + min(w, h) // 4, h // 2 + min(w, h) // 4], outline=(255, 255, 255), width=b); d.line([0, 0, w, h], fill=(255, 255, 255), width=b // 2)
    im.save(names[k] + ".png")
