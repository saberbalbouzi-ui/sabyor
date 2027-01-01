#!/usr/bin/env python3
"""[D26-V2] تحليل نتائج التحقق البصري: (1) تطابق Builder/الخفيف لكل حالة، (2) هل fit مؤثر بصرياً في كل مسار. تحقق فقط، لا يعدّل منتجاً."""
import json, sys, os
from PIL import Image
import numpy as np
base = sys.argv[1]; res = json.load(open(os.path.join(base, "results.json")))
L = lambda n: np.asarray(Image.open(os.path.join(base, n)).convert("RGB"), dtype=int)
idx = {(x["img"], x["fit"], x["mh"]): x for x in res}
def diff(a, b): return None if a.shape != b.shape else round(float(np.abs(a - b).mean()), 2)
rows = []; cnt = {"equal": 0, "box_differs": 0, "same_box_pixels_differ": 0}
for x in res:
    l, b = x["light"], x["builder"]; a, c = L(l["shot"]), L(b["shot"]); d = diff(a, c)
    if a.shape != c.shape: k = "box_differs"
    elif d is not None and d < 0.5: k = "equal"
    else: k = "same_box_pixels_differ"
    cnt[k] += 1
    rows.append({"img": x["img"], "fit": x["fit"], "mh": x["mh"], "natural": x["natural"], "light_box": [l["boxW"], l["boxH"]], "builder_box": [b["boxW"], b["boxH"]], "pixel_diff": d, "class": k})
eff = []
for img in ["land", "port", "sq", "wide"]:
    for mh in [0, 300, 700]:
        e = {"img": img, "mh": mh}
        for v in ["light", "builder"]:
            c, ct, f = (idx[(img, k, mh)] for k in ["cover", "contain", "fill"])
            dd = [diff(L(c[v]["shot"]), L(ct[v]["shot"])), diff(L(c[v]["shot"]), L(f[v]["shot"])), diff(L(ct[v]["shot"]), L(f[v]["shot"]))]
            e[v] = {"max_pixel_diff_between_fits": max(x for x in dd if x is not None) if any(x is not None for x in dd) else None, "effective": any(x is not None and x > 0.5 for x in dd)}
        eff.append(e)
json.dump({"cases": rows, "fit_effective": eff, "summary": cnt}, open(os.path.join(base, "analysis.json"), "w"), ensure_ascii=False, indent=1)
print(os.path.basename(base), cnt)
print("img   mh   light-effective  builder-effective")
for e in eff: print(f"{e['img']:5} {e['mh']:4} {str(e['light']['effective']):16} {str(e['builder']['effective'])}")
