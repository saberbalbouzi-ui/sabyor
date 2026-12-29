"""حزمة منشئ الصفحات للمتصفح: تضمّ ملفات platform/core/vendor/pb (23 ملفاً بترتيب بنائها الأصلي) في ملف واحد assets/js/pb.js
بعد ثلاث تعديلات نصية معلنة هنا وتُتحقَّق (كل واحد يجب أن يحدث مرة واحدة بالضبط وإلا يفشل البناء)؛ ملفات المصدر نفسها لا تُعدَّل.
لا يُحمَّل إلا في صفحة account/editor/."""
import hashlib, json
from .config import HERE

VENDOR = HERE.parent.parent / "platform" / "core" / "vendor" / "pb"
HOST_LIBS = HERE.parent.parent / "platform" / "core" / "vendor" / "pb-host"
# (الملف، النص الأصلي، البديل): تعليق يذكر نطاق المتجر الأصلي يمنع فحص الحزمة (alyssumdz.com لا يظهر إلا كرابط لوحة الإدارة).
PATCHES = [("pagebuilder-editor.js", "alyssumdz.com/produit/<slug>", "example.com/produit/<slug>")]

def _manifest():
    return json.loads((VENDOR / "MANIFEST.json").read_text(encoding="utf-8"))

def bundle() -> bytes:
    m = _manifest(); parts = ["/* مولَّد: scripts/sabyor/core/pbbundle.py من مجلد vendor/pb في النواة (مصدره مستودع المتجر @%s). لا تعدّله يدوياً. */" % m["source_commit"][:9]]
    libs = sorted(HOST_LIBS.glob("*.js")) if HOST_LIBS.exists() else []
    for f in libs: parts.append("/* host-lib: %s */\n%s" % (f.name, f.read_text(encoding="utf-8")))
    for ent in m["files"]:
        src = (VENDOR / ent["file"]).read_bytes()
        assert hashlib.sha256(src).hexdigest() == ent["sha256"], "تغيّر ملف المحرّر عن سجله: " + ent["file"]
        s = src.decode("utf-8")
        for fn, old, new in PATCHES:
            if fn == ent["file"]:
                assert s.count(old) == 1, "نقطة التعديل غير موجودة مرة واحدة: " + old; s = s.replace(old, new)
        assert "</script>" not in s, ent["file"]
        parts.append(s)
    return ("\n".join(parts) + "\n").encode("utf-8")

def version() -> str:
    return hashlib.md5(bundle()).hexdigest()[:8]
