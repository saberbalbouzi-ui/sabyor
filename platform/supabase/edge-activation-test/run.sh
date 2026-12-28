#!/usr/bin/env bash
# يشغّل اختبار حزمة الحافة SQL على PostgreSQL محلي مؤقت (socket فقط، بلا اتصال بأي خدمة حيّة): bash platform/supabase/edge-activation-test/run.sh
# يبني القاعدة من ملفات المستودع الفعلية (مخطط المنصة + tenancy) ثم يطبّق edge-activation.sql مرتين (idempotent)، الفحص، الاختبارات، التزامن، التراجع الناعم والكامل.
set -u
R=$(cd "$(dirname "$0")/../../.." && pwd); H="$R/platform/supabase/edge-activation-test"; S="$R/platform/supabase"
D=${EDGE_PG_DIR:-/tmp/edge-pg}; PORT=${EDGE_PG_PORT:-55731}; rc=0
SKIP_MEDIA=1 bash "$S/media-engine-test/up.sh" "$D" "$PORT" 2>&1 | grep -iE "error" && { echo "فشل بناء القاعدة"; exit 2; }
. "$D/env"; P="$PGBIN/psql -h $D -p $PORT -X -q -U postgres -d t -At -v ON_ERROR_STOP=1"
RUS=""; [ "$(id -u)" = 0 ] && RUS="runuser -u postgres --"      # up.sh يشغّل الخادم بمستخدم postgres عند التشغيل كـroot؛ pg_ctl يرفض root
[ -n "${EDGE_KEEP:-}" ] || trap '$RUS $PGBIN/pg_ctl -D "$D/data" stop -m fast >/dev/null 2>&1' EXIT
$P -f "$S/tenancy-route.sql" >/dev/null || { echo "tenancy-route FAIL"; exit 2; }
$P -f "$H/setup.sql" >/dev/null || { echo "setup FAIL"; exit 2; }
fp() { $P -c "select md5(coalesce(string_agg(to_jsonb(s)::text, '|' order by id), '')) from public.saas_sites s"; }
fpn() { $P -c "select md5(coalesce(string_agg((to_jsonb(s) - 'updated_at')::text, '|' order by id), '')) from public.saas_sites s"; }   # بلا updated_at (التراجع يحدّثه عمداً)
FP0=$(fp)
echo "== تطبيق edge-activation.sql (أول مرة) ثم idempotent"
$P -f "$S/edge-activation.sql" >/dev/null 2>"$D/apply1.err" || { echo "APPLY1 FAIL"; cat "$D/apply1.err"; exit 2; }
$P -f "$S/edge-activation.sql" >/dev/null 2>"$D/apply2.err" || { echo "APPLY2 FAIL"; cat "$D/apply2.err"; exit 2; }
echo "RESULT|apply|idempotent|PASS"
[ "$(fp)" = "$FP0" ] && echo "RESULT|apply|التطبيق لا يغيّر أي صف في saas_sites|PASS" || { echo "RESULT|apply|التطبيق لا يغيّر أي صف في saas_sites|FAIL"; rc=1; }
$P -f "$S/edge-activation-check.sql" 2>&1 | grep -q "EDGE CHECK OK" && echo "RESULT|check|فحص بعدي (بعد التطبيق)|PASS" || { echo "RESULT|check|فحص بعدي (بعد التطبيق)|FAIL"; $P -f "$S/edge-activation-check.sql" 2>&1 | tail -3; rc=1; }
echo "== الاختبارات"
$P -f "$H/tests.sql" > "$D/tests.out" 2>&1 || { echo "TESTS ERROR"; tail -8 "$D/tests.out"; rc=1; }
$P -F'|' -c "select 'RESULT', grp, name, case when pass then 'PASS' else 'FAIL' end from tt.results order by id"
$P -c "select count(*) from tt.results where not pass" | grep -qx 0 || rc=1
$P -f "$S/edge-activation-check.sql" 2>&1 | grep -q "EDGE CHECK OK" && echo "RESULT|check|فحص بعدي (بعد الاختبارات)|PASS" || { echo "RESULT|check|فحص بعدي (بعد الاختبارات)|FAIL"; rc=1; }
FPB=$(fpn)
echo "== تزامن: set متزامن (إحداهما تحتجز القفل ثانيتين)"
$P -c "select public.core_edge_bind('proj-cc','e0000000-0000-4000-8000-0000000000e1')" >/dev/null
$P -c "select tt.pub('proj-cc','vccc01-00000001',1,10), tt.pub('proj-cc','vccc02-00000002',1,10), tt.pub('proj-cc','vccc03-00000003',1,10)" >/dev/null
$P -c "select public.core_set_live('proj-cc','vccc01-00000001','')" >/dev/null
( $P -c "begin; select public.core_set_live('proj-cc','vccc02-00000002','vccc01-00000001'); select pg_sleep(2); commit;" > "$D/c1.out" 2>&1 ) & sleep 0.6
( $P -c "select public.core_set_live('proj-cc','vccc03-00000003','vccc01-00000001')" > "$D/c2.out" 2>&1 ) & wait
grep -q "vccc02" "$D/c1.out" && grep -q "pointer_conflict" "$D/c2.out" && [ "$($P -c "select (public.core_get_live('proj-cc')->>'version')")" = "vccc02-00000002" ] && [ "$($P -c "select source from public.saas_sites where sub='edge-d'")" = "core:proj-cc:vccc02-00000002" ] \
  && echo "RESULT|concurrency|set متزامن بالشرط نفسه: واحدة تنجح والثانية pointer_conflict والمؤشر وsource متّسقان|PASS" || { echo "RESULT|concurrency|set متزامن بالشرط نفسه|FAIL"; cat "$D/c1.out" "$D/c2.out"; rc=1; }
( $P -c "select public.core_set_live('proj-cc','vccc03-00000003')" > "$D/c3.out" 2>&1 ) & ( $P -c "select public.core_rollback_live('proj-cc','vccc01-00000001')" > "$D/c4.out" 2>&1 ) & wait
V=$($P -c "select public.core_get_live('proj-cc')->>'version'"); SRC=$($P -c "select source from public.saas_sites where sub='edge-d'")
[ "$SRC" = "core:proj-cc:$V" ] && echo "RESULT|concurrency|set وrollback متزامنان بلا شرط: النتيجة متّسقة (المؤشر=source=$V)|PASS" || { echo "RESULT|concurrency|set وrollback متزامنان|FAIL ($V/$SRC)"; rc=1; }
$P -c "select public.core_edge_bind('proj-q1','e0000000-0000-4000-8000-0000000000f1'), public.core_edge_bind('proj-q2','e0000000-0000-4000-8000-0000000000f2')" >/dev/null
echo "== تزامن: حصة التخزين (حجزان معاً لا يتجاوزان الحصة)"
$P -c "update platform_core.edge_config set quota_bytes = 1000, quota_reserve = 0" >/dev/null; $P -c "select public.core_edge_purge('proj-cc','vccc03-00000003')" >/dev/null 2>&1; $P -c "alter table platform_core.edge_versions disable trigger edge_versions_guard; update platform_core.edge_versions set status = 'purged' where status <> 'purged'; alter table platform_core.edge_versions enable trigger edge_versions_guard" >/dev/null
( $P -c "select public.core_edge_register('proj-q1','vqq001-00000001',1,600,600,repeat('a',64))" > "$D/q1.out" 2>&1 ) & ( $P -c "select public.core_edge_register('proj-q2','vqq002-00000002',1,600,600,repeat('b',64))" > "$D/q2.out" 2>&1 ) & wait
OK=$(grep -l "staging" "$D/q1.out" "$D/q2.out" | wc -l); EX=$(grep -l "quota_exceeded" "$D/q1.out" "$D/q2.out" | wc -l)
[ "$OK" = 1 ] && [ "$EX" = 1 ] && echo "RESULT|concurrency|حجزان متزامنان 600+600 على حصة 1000: واحد ينجح والآخر quota_exceeded|PASS" || { echo "RESULT|concurrency|حصة متزامنة|FAIL (ok=$OK ex=$EX)"; cat "$D/q1.out" "$D/q2.out"; rc=1; }
$P -c "update platform_core.edge_config set quota_bytes = 1073741824, quota_reserve = 0.25" >/dev/null
echo "== أقفال: كل دالة تنتظر قفلها (جلسة أخرى تحمل القفل 2.5ث؛ بلا قفل لا يُنتظَر شيء)"
lockheld() { ( $P -c "begin; select pg_advisory_xact_lock(hashtextextended('$1',0)); select pg_sleep(2.5); commit;" >/dev/null 2>&1 ) & sleep 0.6; local a b; a=$(date +%s%N); $P -c "$2" >"$D/lk.out" 2>&1; b=$(date +%s%N); wait; echo $(( (b - a) / 1000000 )); }
BASE=$( a=$(date +%s%N); $P -c "select public.core_edge_register('proj-cc','vlk000-00000000',1,10,10,repeat('d',64))" >/dev/null 2>&1; b=$(date +%s%N); echo $(( (b - a) / 1000000 )) )
[ "$BASE" -lt 900 ] && echo "RESULT|locks|خط الأساس بلا قفل: الدالة سريعة (${BASE}ms)|PASS" || { echo "RESULT|locks|خط الأساس بطيء (${BASE}ms) فالفحوص التالية غير موثوقة|FAIL"; rc=1; }
chk() { local ms; ms=$(lockheld "$2" "$3"); [ "$ms" -ge 1200 ] && echo "RESULT|locks|$1 تنتظر $2 (${ms}ms)|PASS" || { echo "RESULT|locks|$1 لا تنتظر $2 (${ms}ms)|FAIL"; rc=1; }; }
chk "core_edge_register" edge_quota "select public.core_edge_register('proj-q1','vlk001-00000001',1,10,10,repeat('e',64))"
$P -c "select public.core_edge_register('proj-cc','vlk002-00000002',1,10,10,repeat('f',64))" >/dev/null 2>&1   # تسجيل يُستعمل في فحصَي complete/purge أدناه (register نفسها لا تأخذ قفل المشروع بل قفل الحصة)
chk "core_set_live" "edge_live:proj-cc" "select public.core_set_live('proj-cc','vccc01-00000001')"
chk "core_rollback_live" "edge_live:proj-cc" "select public.core_rollback_live('proj-cc','vccc02-00000002')"
chk "core_edge_complete" "edge_live:proj-cc" "select public.core_edge_complete('proj-cc','vlk002-00000002')"
chk "core_edge_purge" "edge_live:proj-cc" "select public.core_edge_purge('proj-cc','vlk002-00000002')"
chk "core_edge_bind" "edge_live:proj-cc" "select public.core_edge_bind('proj-cc','e0000000-0000-4000-8000-0000000000e1'::uuid)"
chk "core_edge_unbind" "edge_live:proj-nobound" "select public.core_edge_unbind('proj-nobound')"
$P -c "select public.core_set_live('proj-cc','vccc02-00000002')" >/dev/null 2>&1
echo "== تراجع ناعم (يعيد source ويحذف الدوال ويبقي الجداول)"
$P -c "select public.core_set_live('proj-cc','vccc02-00000002')" >/dev/null 2>&1
$P -f "$S/edge-activation-rollback.sql" > "$D/rb.out" 2>&1 || { echo "ROLLBACK FAIL"; cat "$D/rb.out"; rc=1; }
[ "$(fpn)" = "$FPB" ] && echo "RESULT|rollback|بعد التراجع الناعم كل صفوف saas_sites مطابقة لحالتها قبل ربط/تفعيل التزامن (بصمة كاملة عدا updated_at)|PASS" || { echo "RESULT|rollback|بصمة saas_sites بعد التراجع|FAIL"; rc=1; }
[ "$($P -c "select count(*) from pg_proc where proname like 'core\_%live' or proname like 'core\_edge\_%'")" = 0 ] && echo "RESULT|rollback|الدوال محذوفة|PASS" || { echo "RESULT|rollback|الدوال محذوفة|FAIL"; rc=1; }
[ "$($P -c "select count(*) from platform_core.edge_log")" -gt 0 ] && echo "RESULT|rollback|السجل محفوظ بعد التراجع الناعم|PASS" || { echo "RESULT|rollback|السجل محفوظ|FAIL"; rc=1; }
echo "== إعادة تطبيق بعد التراجع ثم تراجع كامل"
$P -f "$S/edge-activation.sql" >/dev/null 2>&1 && echo "RESULT|rollback|إعادة التطبيق بعد التراجع الناعم تنجح|PASS" || { echo "RESULT|rollback|إعادة التطبيق|FAIL"; rc=1; }
$P -f "$S/edge-activation-rollback-hard.sql" >/dev/null 2>"$D/hard.err" || { echo "HARD FAIL"; cat "$D/hard.err"; rc=1; }
[ "$($P -c "select count(*) from pg_tables where schemaname='platform_core' and tablename like 'edge\_%'")" = 0 ] && [ "$(fpn)" = "$FPB" ] && echo "RESULT|rollback|التراجع الكامل: لا جداول حافة وsaas_sites مطابق (بصمة)|PASS" || { echo "RESULT|rollback|التراجع الكامل|FAIL"; rc=1; }
echo "RC=$rc"; exit $rc
