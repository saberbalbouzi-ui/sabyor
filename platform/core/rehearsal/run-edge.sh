#!/usr/bin/env bash
# تمرين الحافة (خيار B) على workerd — محلي بالكامل ولا يشغّل المضيف أثناء الخدمة: bash platform/core/rehearsal/run-edge.sh
set -euo pipefail
cd "$(dirname "$0")"; H=$PWD; D=$H/../../sabyor-router/rehearsal
[ -x "${WRANGLER_DIR:-$D/node_modules}/.bin/wrangler" ] || { npm i --no-save --no-audit --no-fund --prefix "$D" wrangler@4.177.0 >/dev/null 2>&1; }
WR="${WRANGLER_DIR:-$D/node_modules}/.bin/wrangler"
cd "$D"; rm -rf tenants sites sites.off; mkdir -p tenants; : > requests.log; echo '{}' > faults.json
A=aaaaaaaa-1111-4222-8333-444444444444; B=bbbbbbbb-1111-4222-8333-444444444444; T=77777777-1111-4222-8333-444444444444
mkdir -p tenants/$A/assets tenants/$B; printf '<h1>EXISTING-A-HOME</h1>' > tenants/$A/index.html; printf 'a{}' > tenants/$A/assets/a.css; printf '<h1>EXISTING-B-HOME</h1>' > tenants/$B/index.html
node make-site.mjs "$H/.." "$D/tenants" "$T"
cp routes.base.json routes.json
node fake-supabase.mjs 8791 > fake.out 2>&1 & P1=$!
WRANGLER_SEND_METRICS=false CI=1 "$WR" dev -c "$H/wrangler.edge.toml" --local --port 8787 --ip 127.0.0.1 > wrangler.out 2>&1 & P2=$!
cleanup() { kill $P1 $P2 2>/dev/null || true; for port in 8787 8791; do for p in $(ss -ltnp 2>/dev/null | grep ":$port " | grep -oE "pid=[0-9]+" | cut -d= -f2 | sort -u); do kill $p 2>/dev/null || true; done; done; }
trap cleanup EXIT
for i in $(seq 1 60); do grep -q "Ready on" wrangler.out 2>/dev/null && break; sleep 1; done
node "$H/run-edge.mjs"
