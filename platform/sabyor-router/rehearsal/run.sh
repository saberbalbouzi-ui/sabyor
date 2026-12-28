#!/usr/bin/env bash
# تمرين G7 المحلي (لا شبكة حيّة إلا npm لتثبيت wrangler إن لزم، ولا أي مشروع Supabase/Cloudflare): bash platform/sabyor-router/rehearsal/run.sh
set -euo pipefail
cd "$(dirname "$0")"; D=$PWD
[ -x "${WRANGLER_DIR:-$D/node_modules}/.bin/wrangler" ] || { npm i --no-save --no-audit --no-fund --prefix "$D" wrangler@4.177.0 >/dev/null 2>&1; }
WR="${WRANGLER_DIR:-$D/node_modules}/.bin/wrangler"
rm -rf tenants; mkdir -p tenants; : > requests.log
A=aaaaaaaa-1111-4222-8333-444444444444; B=bbbbbbbb-1111-4222-8333-444444444444; T=77777777-1111-4222-8333-444444444444
mkdir -p tenants/$A/assets tenants/$B; printf '<h1>EXISTING-A-HOME</h1>' > tenants/$A/index.html; printf 'a{}' > tenants/$A/assets/a.css
printf '<h1>EXISTING-B-HOME</h1>' > tenants/$B/index.html; printf 'SECRET-B-ONLY' > tenants/$B/secret.html
node make-site.mjs "$D/../../core" "$D/tenants" "$T"
cp routes.base.json routes.json
node fake-supabase.mjs 8791 > fake.out 2>&1 & P1=$!
WRANGLER_SEND_METRICS=false CI=1 "$WR" dev --local --port 8787 --ip 127.0.0.1 > wrangler.out 2>&1 & P2=$!
trap 'kill $P1 $P2 2>/dev/null || true' EXIT
for i in $(seq 1 60); do grep -q "Ready on" wrangler.out 2>/dev/null && break; sleep 1; done
node run.mjs
