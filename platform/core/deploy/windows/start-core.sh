#!/usr/bin/env bash
# SABYOR Platform Core على Windows عبر Git Bash (تجربة داخلية). لا يرسل أي سر لأي جهة؛ المفتاح يبقى في ملف على حاسوبك.
# التشغيل من Git Bash:  bash start-core.sh        (إيقاف Core: bash start-core.sh stop)
set -euo pipefail
ROOT="/c/sabyor-core"; NODE_VER="22.12.0"; REF="platform-core"; API_HOST="core.sabyor.com"; PORT=8787
mkdir -p "$ROOT"; cd "$ROOT"
WIN() { cygpath -m "$1"; }   # C:/... (يصلح لـnode.exe دون تحويل تلقائي مفاجئ)

stop_core() { if [ -f core.pid ]; then taskkill //F //PID "$(cat core.pid)" >/dev/null 2>&1 || true; rm -f core.pid; fi; return 0; }
if [ "${1:-}" = "stop" ]; then stop_core; echo "أُوقف Core"; exit 0; fi

# 1) Node محمول مع تحقق SHA256
if [ ! -x "$ROOT/node/node.exe" ]; then
  ZIP="node-v$NODE_VER-win-x64.zip"; BASE="https://nodejs.org/dist/v$NODE_VER"
  echo ">> تنزيل Node $NODE_VER"; curl -fSL --progress-bar -O "$BASE/$ZIP"; curl -fsSLO "$BASE/SHASUMS256.txt"
  grep " $ZIP\$" SHASUMS256.txt | sha256sum -c - >/dev/null || { echo "SHA256 غير مطابق لملف Node"; exit 1; }
  rm -rf node "node-v$NODE_VER-win-x64"
  powershell -NoProfile -Command "Expand-Archive -Force '$(WIN "$ROOT/$ZIP")' '$(WIN "$ROOT")'"
  mv "node-v$NODE_VER-win-x64" node; rm -f "$ZIP" SHASUMS256.txt
fi
NODE="$ROOT/node/node.exe"; "$NODE" -v

# 2) الشيفرة: نسخة جزئية (platform/core + platform/tenancy فقط ≈3MB) بدل أرشيف المستودع كله (≈100MB)
echo ">> تنزيل الشيفرة ($REF) — ثوانٍ قليلة"
stop_core
rm -rf app
git clone -q --depth 1 --filter=blob:none --sparse --branch "$REF" https://github.com/saberbalbouzi-ui/sabyor.git app
git -C app sparse-checkout set platform/core platform/tenancy
[ -f app/platform/core/bin/serve.mjs ] || { echo "الشيفرة غير مكتملة"; exit 1; }
echo ">> الشيفرة جاهزة"

# 3) ملف الإعداد (يُنشأ مرة واحدة؛ المفتاح بإدخال مخفي)
if [ ! -f core.env ]; then
  echo ">> الصق مفتاح الخدمة (secret) لمشروع SABYOR: Supabase ← المشروع qsbhblhzhjbyufnzqhqo ← Settings ← API Keys ← secret"
  read -rsp "EDGE_KEY: " KEY; echo
  [ "${#KEY}" -ge 20 ] || { echo "مفتاح غير صالح"; exit 1; }
  umask 077
  cat > core.env <<EOF
SUPABASE_URL=https://qsbhblhzhjbyufnzqhqo.supabase.co
EDGE_URL=https://qsbhblhzhjbyufnzqhqo.supabase.co
EDGE_CONFIRM=qsbhblhzhjbyufnzqhqo
EDGE_KEY=$KEY
CORE_API_HOSTS=$API_HOST
CORE_CORS_ORIGINS=https://sabyor.com
CORE_PLATFORM_DOMAIN=sabyor.com
CORE_DEFAULT_PLAN=pro
AI_PROVIDER=local
EOF
  unset KEY
fi
set -a; . ./core.env; set +a
export CORE_DATA_DIR="$(WIN "$ROOT/data")" HOST=127.0.0.1 PORT="$PORT"

# 4) تشغيل Core في الخلفية + فحص ذاتي
nohup "$NODE" "$(WIN "$ROOT/app/platform/core/bin/serve.mjs")" >core.log 2>core.err.log &
echo $! > core.pid; sleep 6
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $API_HOST" "http://127.0.0.1:$PORT/v1/projects" || true)
if [ "$CODE" != "401" ]; then echo "فشل الفحص الذاتي (HTTP $CODE). السجل:"; tail -n 25 core.err.log; tail -n 10 core.log; stop_core; exit 1; fi
echo ">> Core يعمل محلياً (الفحص الذاتي 401 كما هو متوقع بلا رمز)"

# 5) cloudflared + النفق (يفتح المتصفح مرة لتسجيل الدخول واختيار نطاق sabyor.com)
CF="$ROOT/cloudflared.exe"
[ -f "$CF" ] || curl -fSL --progress-bar -o "$CF" "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
[ -f "$USERPROFILE/.cloudflared/cert.pem" ] || "$CF" tunnel login
"$CF" tunnel list 2>/dev/null | grep -q sabyor-core || "$CF" tunnel create sabyor-core
"$CF" tunnel route dns -f sabyor-core "$API_HOST"
echo ">> النفق يعمل. اترك هذه النافذة مفتوحة. العنوان: https://$API_HOST  (أخبر Claude: النفق جاهز)"
trap 'stop_core' EXIT
"$CF" tunnel run --url "http://127.0.0.1:$PORT" sabyor-core
