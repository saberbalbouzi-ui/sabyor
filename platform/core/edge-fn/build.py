#!/usr/bin/env python3
"""يجمّع حزمة دالة Edge «web» من مصدر Core نفسه (لا نسخة موازية) ويطبّق تعديلين مُعلَنين لبيئة Supabase Edge:
 1) pb.mjs: لا node:vm هناك ⇒ تشغيل شيفرة المحرّر الموثوقة بـFunction مع حجب أسماء بيئة التشغيل بمعاملات مظلِّلة.
 2) pb.mjs/compile.mjs: الملفات الثابتة لا تُقرأ من القرص ⇒ تُضمَّن كوحدة assets.mjs (نص المحرّر + الخط base64).
الاستعمال: build.py <مجلد-الإخراج>   ثم النشر عبر واجهة الإدارة (deploy.sh) — لا يُنشر شيء من هنا."""
import base64, json, os, re, shutil, sys
HERE = os.path.dirname(os.path.abspath(__file__)); CORE = os.path.dirname(HERE); SRC = os.path.join(CORE, "src")
dst = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "dist")
shutil.rmtree(dst, ignore_errors=True)
for rel in ["errors.mjs", "policy.mjs", "hosting.mjs", "storage.mjs", "edge.mjs", "zip.mjs", "importer.mjs", "detect.mjs", "domains.mjs", "adapters/cloudflare-ssl.mjs"] + ["wordpress/" + f for f in ["backup.mjs", "content.mjs", "elementor.mjs", "html.mjs", "index.mjs", "model.mjs", "plugins.mjs", "routes.mjs", "site.mjs", "sqldump.mjs", "theme.mjs", "verify.mjs", "xml.mjs", "zipwrite.mjs"]] + ["siteengine/" + f for f in ["engine.mjs", "routes.mjs", "pb.mjs", "schema.mjs", "compile.mjs", "ops.mjs", "templates.mjs", "blueprint.mjs", "llm.mjs", "llm-supabase.mjs"]]:
    os.makedirs(os.path.dirname(os.path.join(dst, "src", rel)), exist_ok=True); shutil.copy(os.path.join(SRC, rel), os.path.join(dst, "src", rel))
shutil.copy(os.path.join(HERE, "index.ts"), os.path.join(dst, "index.ts"))
shutil.copy(os.path.join(HERE, "doh.mjs"), os.path.join(dst, "src", "doh.mjs"))
os.makedirs(os.path.join(dst, "src", "tenancy"), exist_ok=True); shutil.copy(os.path.join(os.path.dirname(CORE), "tenancy", "src", "address.mjs"), os.path.join(dst, "src", "tenancy", "address.mjs"))   # domains.mjs يستورد منطق العناوين من platform/tenancy
pbsrc = open(os.path.join(CORE, "vendor/pb/pagebuilder.js"), encoding="utf-8").read()
font = base64.b64encode(open(os.path.join(CORE, "vendor/pb-assets/cairo-arabic.woff2"), "rb").read()).decode()
open(os.path.join(dst, "src/assets.mjs"), "w", encoding="utf-8").write("export const PB_SRC = " + json.dumps(pbsrc, ensure_ascii=False) + ";\nexport const FONT_B64 = \"" + font + "\";\n")
api = open(os.path.join(SRC, "api.mjs"), encoding="utf-8").read(); m = re.search(r"const STATUS_BY_CODE = (\{.*?\});", api); assert m, "STATUS_BY_CODE"
open(os.path.join(dst, "src/status.mjs"), "w", encoding="utf-8").write("export const STATUS_BY_CODE = " + m.group(1) + ";\n")
def patch(rel, fn):
    p = os.path.join(dst, "src", rel); s = open(p, encoding="utf-8").read(); n = fn(s); assert n != s, rel; open(p, "w", encoding="utf-8").write(n)
def pb(s):
    s = s.replace('import vm from "node:vm";\n', "").replace('import { readFileSync } from "node:fs";\n', 'import { PB_SRC } from "../assets.mjs";\n')
    s = re.sub(r"const HERE = [^\n]*\n", "", s).replace('const src = readFileSync(join(VENDOR, "pagebuilder.js"), "utf8")', "const src = PB_SRC")
    a = s.index("  sb.globalThis = sb; vm.createContext"); b = s.index("  return sb.__PB;")
    s = s[:a] + '''  sb.globalThis = sb;
  /* Supabase Edge بلا node:vm: الشيفرة موثوقة (نسخة المحرّر) والبيانات تُمرَّر معطيات فقط؛ تُظلَّل أسماء بيئة التشغيل فلا تصل إليها. */
  for (const n of ["Deno", "fetch", "XMLHttpRequest", "WebSocket", "process", "require", "importScripts", "window", "self", "document", "navigator", "location", "localStorage", "sessionStorage"]) if (!(n in sb)) sb[n] = undefined;
  const names = Object.keys(sb); new (Object.getPrototypeOf(function () {}).constructor)(...names, code)(...names.map((k) => sb[k]));
''' + s[b:]
    return s
def comp(s):
    s = s.replace('import { readFileSync } from "node:fs";\n', 'import { FONT_B64 } from "../assets.mjs";\n')
    return re.sub(r"const FONT_FILE = [^\n]*\n", "const FONT_FILE = Uint8Array.from(atob(FONT_B64), (c) => c.charCodeAt(0));\n", s)
patch("domains.mjs", lambda s: s.replace('"../../tenancy/src/address.mjs"', '"./tenancy/address.mjs"'))
patch("siteengine/pb.mjs", pb); patch("siteengine/compile.mjs", comp)
# crc32 من node:zlib غير مضمون في Edge ⇒ تنفيذ محلي مطابق (يُتحقَّق من تطابقه مع zlib.crc32 في الاختبار)
open(os.path.join(dst, "src/crc32.mjs"), "w", encoding="utf-8").write("""const T = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; }
export function crc32(data, init = 0) { let c = (init ^ 0xffffffff) >>> 0; for (let i = 0; i < data.length; i++) c = T[(c ^ data[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
""")
patch("zip.mjs", lambda s: s.replace('import { inflateRawSync, crc32 } from "node:zlib";', 'import { inflateRawSync } from "node:zlib";\nimport { crc32 } from "./crc32.mjs";'))
patch("wordpress/zipwrite.mjs", lambda s: s.replace('import { deflateRawSync, crc32 } from "node:zlib";', 'import { deflateRawSync } from "node:zlib";\nimport { crc32 } from "../crc32.mjs";'))
# استيراد الرابط يحتاج node:http/dns/net وحماية SSRF بتثبيت DNS ⇒ معطَّل على Edge بصدق (الواجهة تتلقى url_import_disabled)
open(os.path.join(dst, "src/wordpress/url.mjs"), "w", encoding="utf-8").write("""import { CoreError } from "../errors.mjs";
export const createSafeFetcher = () => null;
export async function importFromUrl() { throw new CoreError("url_import_disabled", "استيراد الرابط غير مُفعَّل على هذه المنصة"); }
""")
files = sorted(os.path.relpath(os.path.join(r, f), dst) for r, _, fs in os.walk(dst) for f in fs)
print(json.dumps({"out": dst, "files": len(files), "bytes": sum(os.path.getsize(os.path.join(dst, f)) for f in files)}))
