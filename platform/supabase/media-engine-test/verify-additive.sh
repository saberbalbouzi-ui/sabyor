#!/usr/bin/env bash
# يثبت أن media-engine.sql إضافي بحت: مخطط القاعدة قبل/بعد التطبيق لا يختلف إلا بأشياء media_*، وأن التراجع يعيد المخطط مطابقاً للأصل.
set -u
R=$(cd "$(dirname "$0")/../../.." && pwd); D=${1:-/tmp/media-pg2}; PORT=${2:-55712}
SKIP_MEDIA=1 bash "$R/platform/supabase/media-engine-test/up.sh" "$D" "$PORT" >/dev/null || exit 2
. "$D/env"; Q="$PGBIN/psql -h $D -p $PORT -X -q -U postgres -d t -v ON_ERROR_STOP=1"
dump() { $PGBIN/pg_dump -h "$D" -p "$PORT" -U postgres -d t -s --no-comments | grep -vE '^\\(un)?restrict '; }
# لقطة كتالوج: كل جدول/دالة/سياسة/مشغّل/فهرس مع صلاحياته (ACL) في public وstorage وauth
snap() { $PGBIN/psql -h "$D" -p "$PORT" -X -At -v ON_ERROR_STOP=1 -U postgres -d t -c "
  select 'rel '||n.nspname||'.'||c.relname||' '||c.relkind::text||' rls='||c.relrowsecurity||' acl='||coalesce(c.relacl::text,'') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','storage','auth') and c.relkind in ('r','v','S','i')
  union all select 'col '||n.nspname||'.'||c.relname||'.'||a.attname||' '||format_type(a.atttypid,a.atttypmod) from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','storage','auth') and c.relkind='r' and a.attnum>0 and not a.attisdropped
  union all select 'fn '||p.oid::regprocedure::text||' acl='||coalesce(p.proacl::text,'')||' def='||md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','storage','auth')
  union all select 'pol '||schemaname||'.'||tablename||' '||policyname||' '||md5(coalesce(qual,'')||coalesce(with_check,'')) from pg_policies
  union all select 'trg '||c.relname||' '||t.tgname from pg_trigger t join pg_class c on c.oid=t.tgrelid where not t.tgisinternal
  union all select 'con '||conrelid::regclass::text||' '||conname||' '||md5(pg_get_constraintdef(oid)) from pg_constraint where connamespace in ('public'::regnamespace)
  union all select 'bucket '||id from storage.buckets
  order by 1;" | sort; }
snap > "$D/snap-before" || { echo "فشل أخذ اللقطة"; exit 7; }; [ -s "$D/snap-before" ] || { echo "لقطة فارغة"; exit 7; }; dump > "$D/before.sql"
$Q -f "$R/platform/supabase/media-engine.sql" >/dev/null 2>"$D/e1" || { cat "$D/e1"; exit 3; }
$Q -f "$R/platform/supabase/media-engine-v2.sql" >/dev/null 2>"$D/e1v" || { cat "$D/e1v"; exit 3; }
$Q -f "$R/platform/supabase/media-engine.sql" >/dev/null 2>"$D/e1b" || { echo "ليس idempotent"; cat "$D/e1b"; exit 3; }
$Q -f "$R/platform/supabase/media-engine-v2.sql" >/dev/null 2>"$D/e1c" || { echo "v2 ليس idempotent"; cat "$D/e1c"; exit 3; }
snap > "$D/snap-after" || { echo "فشل أخذ اللقطة"; exit 7; }
REM=$(diff "$D/snap-before" "$D/snap-after" | grep -c '^<'); ADD_NON=$(diff "$D/snap-before" "$D/snap-after" | grep '^>' | grep -vci 'media'); ADD=$(diff "$D/snap-before" "$D/snap-after" | grep -c '^>')
echo "عناصر كتالوج موجودة تغيّرت أو حُذفت: $REM (يجب 0)"; echo "عناصر مُضافة: $ADD — منها غير متعلّقة بـmedia: $ADD_NON (يجب 0)"
[ "$REM" = 0 ] && [ "$ADD_NON" = 0 ] || { diff "$D/snap-before" "$D/snap-after" | grep -iv media | head -20; exit 6; }
$Q -f "$R/platform/supabase/media-engine-rollback.sql" >/dev/null 2>"$D/e2" || { cat "$D/e2"; exit 4; }
dump > "$D/rolled.sql"
if diff -q "$D/before.sql" "$D/rolled.sql" >/dev/null; then echo "التراجع: المخطط مطابق للأصل تماماً ✓"; else echo "التراجع: فروق!"; diff "$D/before.sql" "$D/rolled.sql" | head -20; exit 5; fi
$Q -f "$R/platform/supabase/media-engine-rollback.sql" >/dev/null 2>&1 && echo "التراجع قابل لإعادة التشغيل ✓"
$PGBIN/pg_ctl -D "$D/data" stop -m fast >/dev/null 2>&1; true
