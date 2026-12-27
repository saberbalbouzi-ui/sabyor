#!/usr/bin/env python3
"""يولّد ملفات اختبار حقيقية (صور بأنواعها + ملفات ممنوعة) في المجلد المعطى. الاستعمال: make-fixtures.py DIR"""
import io, os, sys
from PIL import Image

d = sys.argv[1]
os.makedirs(d, exist_ok=True)


def grad(w, h, alpha=False):
    im = Image.new("RGBA" if alpha else "RGB", (w, h))
    px = im.load()
    for y in range(h):
        for x in range(0, w, 1):
            px[x, y] = (x * 255 // w, y * 255 // h, 128, (255 if not alpha else (255 if (x // 40 + y // 40) % 2 else 90))) if alpha else (x * 255 // w, y * 255 // h, 128)
    return im


grad(1600, 900, alpha=True).save(f"{d}/big.png")
ex = Image.Exif(); ex[0x010F] = "TestCam"; ex[0x0110] = "Model-X"
grad(2400, 1600).save(f"{d}/photo.jpg", quality=88, exif=ex.tobytes())
grad(500, 300).save(f"{d}/small.webp", quality=80)
Image.new("P", (64, 64), 3).save(f"{d}/tiny.gif")
Image.new("RGB", (300, 200), (10, 120, 200)).save(f"{d}/other.png")
Image.new("RGB", (301, 200), (200, 120, 10)).save(f"{d}/other2.png")
for n, c in (("gem", (9, 99, 199)), ("gem2", (19, 119, 19)), ("pend", (99, 9, 99)), ("pf", (50, 50, 150))):
    Image.new("RGB", (320 + len(n), 240), c).save(f"{d}/{n}.png")
open(f"{d}/doc.pdf", "wb").write(b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")
open(f"{d}/evil.svg", "w").write('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' + " " * 40)
open(f"{d}/evil.html", "w").write("<html><script>alert(1)</script></html>" + " " * 40)
open(f"{d}/fake.png", "w").write("<html><body><script>alert(document.cookie)</script></body></html>" + " " * 40)   # امتداد صورة بمحتوى HTML
open(f"{d}/tiny.exe", "wb").write(b"MZ" + b"\x90\x00\x03" + b"\x00" * 200)
open(f"{d}/empty.bin", "wb").close()
open(f"{d}/truncated.pdf", "wb").write(b"%PDF-1.4\n" + b"x" * 50)                                       # PDF مبتور بلا %%EOF
open(f"{d}/bomb.png", "wb").write(bytes.fromhex("89504e470d0a1a0a0000000d49484452") + (60000).to_bytes(4, "big") + (60000).to_bytes(4, "big") + b"\x08\x06\x00\x00\x00" + b"\x00" * 64)   # أبعاد ضخمة (قنبلة فك الضغط)
with open(f"{d}/huge.bin", "wb") as fh:
    fh.write(b"\x89PNG\r\n\x1a\n" + b"\x00" * (11 * 1024 * 1024))
