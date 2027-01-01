#!/usr/bin/env python3
"""[D26-V2] لوحة مقارنة: صفوف = (صورة، mh)، أعمدة = (fit × مسار). تحقق فقط."""
import json, sys, os
from PIL import Image, ImageDraw
base = sys.argv[1]; outp = sys.argv[2]
res = json.load(open(os.path.join(base, "results.json"))); idx = {(x["img"], x["fit"], x["mh"]): x for x in res}
TH = 150; pad = 6; cols = [(f, v) for f in ["cover", "contain", "fill"] for v in ["light", "builder"]]
rows = [(i, m) for i in ["land", "port", "sq", "wide"] for m in [300, 700]]
def th(path):
    im = Image.open(path).convert("RGB"); s = min(TH / im.height, 200 / im.width); return im.resize((max(1, int(im.width * s)), max(1, int(im.height * s))))
W = 8 + len(cols) * (200 + pad) + 110; H = 30 + len(rows) * (TH + pad + 14) + 8
sheet = Image.new("RGB", (W, H), (250, 250, 250)); d = ImageDraw.Draw(sheet)
for ci, (f, v) in enumerate(cols): d.text((110 + ci * (200 + pad), 8), f"{f}/{'light' if v == 'light' else 'Builder'}", fill=(0, 0, 0))
for ri, (i, m) in enumerate(rows):
    y = 30 + ri * (TH + pad + 14); d.text((4, y + TH // 2), f"{i} mh={m}", fill=(0, 0, 0))
    for ci, (f, v) in enumerate(cols):
        x = 110 + ci * (200 + pad); t = th(os.path.join(base, idx[(i, f, m)][v]["shot"])); sheet.paste(t, (x, y)); d.rectangle([x, y, x + t.width, y + t.height], outline=(160, 160, 160))
sheet.save(outp); print(sheet.size)
