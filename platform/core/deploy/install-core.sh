#!/usr/bin/env bash
# تثبيت Platform Core على VPS (Ubuntu 22.04/24.04، x86_64 أو arm64) كخدمة systemd بمستخدم غير مميّز. متكرّر الأمان (idempotent).
# لا أسرار هنا: المفاتيح تُوضع يدوياً في /etc/sabyor-core/core.env (0600) بعد التثبيت.
# الاستعمال (كجذر):  CORE_REPO_URL=https://github.com/<owner>/sabyor.git CORE_REF=platform-core  bash install-core.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "شغّله كجذر"; exit 1; }
REPO="${CORE_REPO_URL:?CORE_REPO_URL مطلوب}"; REF="${CORE_REF:-platform-core}"; NODE_VER="${NODE_VERSION:-22.12.0}"
APP=/opt/sabyor-core; DATA=/var/lib/sabyor-core; ETC=/etc/sabyor-core
case "$(uname -m)" in x86_64) ARCH=x64;; aarch64|arm64) ARCH=arm64;; *) echo "معمارية غير مدعومة"; exit 1;; esac
apt-get update -y >/dev/null && apt-get install -y --no-install-recommends curl ca-certificates git xz-utils openssl ufw >/dev/null
# Node (tarball رسمي مع تحقق SHA256)
if ! [ -x /opt/node/bin/node ] || ! /opt/node/bin/node -v | grep -q "^v${NODE_VER%%.*}\."; then
  T=$(mktemp -d); cd "$T"; B="https://nodejs.org/dist/v${NODE_VER}"; F="node-v${NODE_VER}-linux-${ARCH}.tar.xz"
  curl -fsSLO "$B/$F"; curl -fsSLO "$B/SHASUMS256.txt"; grep " $F\$" SHASUMS256.txt | sha256sum -c -
  rm -rf /opt/node && mkdir -p /opt/node && tar -xJf "$F" -C /opt/node --strip-components=1; cd /; rm -rf "$T"
fi
id sabyor >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin sabyor
mkdir -p "$APP" "$DATA" "$ETC"; chown sabyor:sabyor "$DATA"; chmod 700 "$DATA"; chmod 750 "$ETC"; chgrp sabyor "$ETC"
# الشيفرة
if [ -d "$APP/.git" ]; then git -C "$APP" fetch --depth 1 origin "$REF" && git -C "$APP" checkout -f FETCH_HEAD; else git clone --depth 1 --branch "$REF" "$REPO" "$APP"; fi
[ -f "$ETC/core.env" ] || { cp "$APP/platform/core/deploy/core.env.example" "$ETC/core.env"; chmod 640 "$ETC/core.env"; chgrp sabyor "$ETC/core.env"; echo ">> عدّل $ETC/core.env (المفاتيح) ثم: systemctl restart sabyor-core"; }
cp "$APP/platform/core/deploy/sabyor-core.service" /etc/systemd/system/sabyor-core.service
systemctl daemon-reload; systemctl enable sabyor-core >/dev/null
# جدار ناري: SSH فقط من الخارج؛ Core يستمع على 127.0.0.1 ويُكشَف عبر النفق وحده
ufw allow OpenSSH >/dev/null; ufw --force enable >/dev/null
echo "تم. التالي: ضع المفاتيح في $ETC/core.env ثم systemctl start sabyor-core && curl -s 127.0.0.1:8787/_metrics.json | head -c 200"
