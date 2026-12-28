#!/usr/bin/env bash
# يشغّل اختبار محرّك الوسائط كاملاً: قاعدة Postgres محلية مؤقتة + الاختبار + اختبار الإضافية/التراجع. لا اتصال بأي مشروع حيّ.
set -u
R=$(cd "$(dirname "$0")/../../.." && pwd); D=${MEDIA_PG_DIR:-/tmp/media-pg}; PORT=${MEDIA_PG_PORT:-55711}
bash "$R/platform/supabase/media-engine-test/up.sh" "$D" "$PORT" | grep -iE "error" && { echo "فشل تطبيق SQL"; exit 2; }
. "$D/env"
T="$R/platform/supabase/functions/media-engine/test"
rc=0
for t in test.mjs test-v2.mjs e2e.mjs; do node "$T/$t" "$D/env" || rc=$?; done
$PGBIN/pg_ctl -D "$D/data" stop -m fast >/dev/null 2>&1
[ $rc = 0 ] || exit $rc
bash "$R/platform/supabase/media-engine-test/verify-additive.sh" "${D}-add" "$((PORT+1))" || exit $?
