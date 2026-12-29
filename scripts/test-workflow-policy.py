#!/usr/bin/env python3
"""سياسة workflows (تعمل على كل دفعة، بلا شبكة): لا نشر تلقائي، ولا أسرار نشر، وبلا أي أثر لـBeta (أُزيلت).
القواعد (تفشل CI إن خُرقت):
 W1  لا workflow يُشغّل أدوات النشر (platform/*/tools/deploy.mjs) ولا wrangler deploy ولا Cloudflare API ولا أسرار Cloudflare (CF_API_TOKEN/CLOUDFLARE_*): النشر يدوي فقط بموافقة صريحة.
 W3  أي workflow بصلاحية contents: write لا يُشغَّل على push/pull_request إلا بـ push إلى main فقط.
 W4  tests.yml (الذي يعمل على كل فرع) بلا contents: write ولا أي سرّ (secrets.*) فلا يستطيع نشراً ولا دفعاً.
 W5  لا workflow يدفع إلى فرع غير الافتراضي بصيغة git push origin HEAD:<فرع> غير main/${GITHUB_REF_NAME}.
 W10 الاستثناء الوحيد من W1: deploy-sabyor.yml (نشر sabyor.com تلقائياً بقرار صاحب المنتج) بشروط صارمة: يعمل على push إلى main أو يدوياً فقط، contents:read فقط، سرّ واحد CLOUDFLARE_API_TOKEN، ولا يستدعي Cloudflare إلا بـwrangler pages deploy لمشروع sabyor وحده.
 W9  لا workflow يستعمل بيئة/أسرار/موارد Beta (alyssumdz-beta، BETA_*، موارد -beta، beta-release): Beta أُزيلت ولا تعود عبر CI.
"""
import glob, os, re, sys, yaml
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ok_n = fail_n = 0
DEPLOY_RX = r"tools/deploy\.mjs|wrangler\s+(deploy|publish)|api\.cloudflare\.com|CF_API_TOKEN|CLOUDFLARE_|CF_ACCOUNT_ID|CF_ZONE_ID"
BETA_RX = r"alyssumdz-beta|\bBETA_[A-Z_]+|-platform-api-beta|-gateway-beta|alyssum-beta|--env\s+beta|beta-release|beta\.alyssumdz\.com|contact-alyssumbio"
def _on(y):
    on = y.get("on", y.get(True, {})) or {}
    if isinstance(on, str): on = {on: None}
    if isinstance(on, list): on = {k: None for k in on}
    return on
def deploy_violations(text, y, on):
    """W10: قيود الاستثناء الوحيد للنشر التلقائي (deploy-sabyor.yml)."""
    v = []
    if set(on) - {"push", "workflow_dispatch"}: v.append("W10: مشغّلات غير مسموحة: " + ",".join(sorted(set(on) - {"push", "workflow_dispatch"})))
    push = on.get("push")
    if not (isinstance(push, dict) and push.get("branches") == ["main"]): v.append("W10: push إلى main فقط")
    perms = [y.get("permissions")] + [j.get("permissions") for j in (y.get("jobs") or {}).values()]
    if any(isinstance(p, dict) and any(val != "read" for val in p.values()) for p in perms) or "write-all" in perms or y.get("permissions") != {"contents": "read"}: v.append("W10: contents:read فقط")
    bad = set(re.findall(r"secrets\.([A-Za-z0-9_]+)", text)) - {"CLOUDFLARE_API_TOKEN", "GITHUB_TOKEN"}
    if bad: v.append("W10: أسرار غير مسموحة: " + ",".join(sorted(bad)))
    if re.search(r"api\.cloudflare\.com|CF_API_TOKEN|CF_ZONE_ID|zones?/", text): v.append("W10: استدعاء Cloudflare مباشر غير مسموح")
    for m in re.finditer(r"wrangler[^\n]*", text):
        if not re.search(r"wrangler@[\d.]+\s+pages\s+deploy\s+\S+\s+--project-name\s+sabyor(\s|$)", m.group(0)) and "pages deploy" in m.group(0): v.append("W10: wrangler لمشروع sabyor فقط: " + m.group(0)[:80])
        if "pages deploy" not in m.group(0) and not m.group(0).lstrip().startswith("#"): v.append("W10: أمر wrangler غير مسموح: " + m.group(0)[:80])
    if re.search(r"alyssumdz|platform/(api|gateway|sabyor-router|tenancy)/tools/deploy", text): v.append("W10: لا يمسّ ALYSSUM ولا نشر المنصة")
    return v
def violations(name, text):
    """مخالفات W1/W3/W5/W9 لنص workflow (دالة نقية قابلة للاختبار السلبي)."""
    v = []; y = yaml.safe_load(text) or {}; on = _on(y)
    if name == "deploy-sabyor.yml": v += deploy_violations(text, y, on)
    elif re.search(DEPLOY_RX, text): v.append("W1: نشر/أسرار Cloudflare: " + ",".join(re.findall(DEPLOY_RX, text)[:3]))
    if re.search(BETA_RX, text): v.append("W9: أثر لـBeta: " + ",".join(re.findall(BETA_RX, text)[:3]))
    perms = [y.get("permissions")] + [j.get("permissions") for j in (y.get("jobs") or {}).values()]
    writes = any(isinstance(p, dict) and p.get("contents") == "write" for p in perms) or any(p == "write-all" for p in perms)
    if writes:
        push = on.get("push"); branches = (push or {}).get("branches") if isinstance(push, dict) else None
        if not (((push is None) or (isinstance(push, dict) and branches == ["main"])) and "pull_request" not in on): v.append("W3: contents:write مع مشغّل غير main")
    for m in re.finditer(r"git\s+push([^\n;&|)]*)", text):
        toks = [t for t in m.group(1).split() if not t.startswith("-")]
        if len(toks) >= 2 and not re.search(r"(^|:)main$|GITHUB_REF_NAME", toks[1]): v.append("W5: دفع إلى فرع غير main/فرع التشغيل: " + m.group(0).strip())
    return v
def ok(m, c, x=""):
    global ok_n, fail_n
    if c: ok_n += 1; print("✓", m)
    else: fail_n += 1; print("✗", m, x)
files = sorted(glob.glob(os.path.join(ROOT, ".github/workflows/*.y*ml")))
ok("[W0] تم العثور على workflows للفحص", len(files) >= 5, files)
ok("[W9] لا ملف workflow باسم beta-*", not [f for f in files if os.path.basename(f).startswith("beta-")], files)
for f in files:
    name = os.path.basename(f); text = open(f, encoding="utf-8").read(); vs = violations(name, text)
    ok(f"[W1/W3/W5/W9] {name}: لا نشر/أسرار Cloudflare، لا Beta، دفع وكتابة مقيّدان", not vs, vs)
TP = os.path.join(ROOT, ".github/workflows/tests.yml")
t = open(TP, encoding="utf-8").read() if os.path.exists(TP) else "on: push\njobs: {}\n"; ty = yaml.safe_load(t)
tperms = [ty.get("permissions")] + [j.get("permissions") for j in ty["jobs"].values()]
ok("[W4] tests.yml: بلا contents:write", not any(isinstance(p, dict) and p.get("contents") == "write" for p in tperms) and "write-all" not in tperms)
ok("[W4] tests.yml: لا يستعمل أي سرّ (secrets.*) — لا يستطيع نشراً ولا وصولاً لخدمات حيّة", "secrets." not in t.replace("secrets.GITHUB_TOKEN", ""), re.findall(r"secrets\.[A-Z_]+", t))

# ── اختبارات سلبية: السياسة تلتقط المخالفات فعلاً (عيّنات اصطناعية، لا تُكتب في المستودع) ──
GOOD = "on:\n  push:\n    branches: ['**']\npermissions:\n  contents: read\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: node x.js\n"
def bad(text, rx): vs = violations("x.yml", text); ok(f"[NEG] {rx[:40]} يُلتقط", any(re.search(rx, x) for x in vs), vs)
ok("[NEG] عيّنة سليمة تمرّ", violations("x.yml", GOOD) == [], violations("x.yml", GOOD))
bad(GOOD.replace("node x.js", "npx wrangler deploy"), r"W1")
bad(GOOD.replace("node x.js", "node platform/api/tools/deploy.mjs --env production worker"), r"W1")
bad(GOOD.replace("node x.js", "echo $CF_API_TOKEN"), r"W1")
bad(GOOD.replace("node x.js", "echo ${{ secrets.BETA_X }}"), r"W9")
bad(GOOD.replace("jobs:\n  a:\n", "jobs:\n  a:\n    environment: alyssumdz-beta\n"), r"W9")
bad(GOOD.replace("node x.js", "node platform/release/beta-release.mjs verify"), r"W9")
bad(GOOD.replace("contents: read", "contents: write"), r"W3")
bad(GOOD.replace("node x.js", "git push origin HEAD:release"), r"W5")
ok("[NEG] git push إلى main مسموح", violations("x.yml", GOOD.replace("node x.js", "git push origin HEAD:main")) == [])
DEP = open(os.path.join(ROOT, ".github/workflows/deploy-sabyor.yml"), encoding="utf-8").read()
ok("[W10] workflow النشر الفعلي يستوفي القيود", violations("deploy-sabyor.yml", DEP) == [], violations("deploy-sabyor.yml", DEP))
def badd(text, rx): vs = violations("deploy-sabyor.yml", text); ok(f"[NEG-W10] {rx[:40]} يُلتقط", any(re.search(rx, x) for x in vs), vs)
badd(DEP.replace("  workflow_dispatch:\n", "  workflow_dispatch:\n  pull_request:\n", 1), r"W10: مشغّلات")
badd(DEP.replace("branches: [main]", "branches: ['**']", 1), r"push إلى main فقط")
badd(DEP.replace("contents: read", "contents: write", 1), r"contents:read")
badd(DEP + "      - run: echo ${{ secrets.OTHER_TOKEN }}\n", r"أسرار غير مسموحة")
badd(DEP + "      - run: curl https://api.cloudflare.com/client/v4/zones\n", r"Cloudflare مباشر")
badd(DEP.replace("--project-name sabyor", "--project-name alyssumdz", 1), r"wrangler لمشروع sabyor فقط")
badd(DEP + "      - run: npx wrangler deploy\n", r"أمر wrangler غير مسموح")
ok("[NEG-W10] أي workflow آخر ما زال محظوراً عليه النشر", any("W1" in x for x in violations("other.yml", DEP)))
print(f"\nالنتيجة: {ok_n} ناجح، {fail_n} فاشل"); sys.exit(1 if fail_n else 0)
