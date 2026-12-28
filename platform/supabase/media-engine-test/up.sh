#!/usr/bin/env bash
# يبني قاعدة Postgres محلية مؤقتة (لا اتصال بأي قاعدة حيّة) من ملفات المستودع الفعلية ثم يطبّق media-engine.sql. الاستعمال: up.sh [DIR] [PORT]
set -u
R=$(cd "$(dirname "$0")/../../.." && pwd); PGBIN=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1); D=${1:-/tmp/media-pg}; PORT=${2:-55711}
rm -rf "$D"; mkdir -p "$D"
RU=""; if [ "$(id -u)" = 0 ]; then chown postgres:postgres "$D"; RU="runuser -u postgres --"; fi; chmod 700 "$D"
$RU $PGBIN/initdb -D "$D/data" -A trust -U postgres -E UTF8 --locale=C.UTF-8 >/dev/null || exit 2
$RU $PGBIN/pg_ctl -D "$D/data" -o "-p $PORT -k $D -c listen_addresses='' -c fsync=off" -l "$D/log" -w start >/dev/null || exit 2
P="$PGBIN/psql -h $D -p $PORT -X -q -U postgres -At -v ON_ERROR_STOP=0"
$P -c "create database t" -d postgres; P="$P -d t"
$P <<'SQL'
create role anon nologin; create role authenticated nologin; create role authenticator login noinherit; create role service_role nologin bypassrls;
grant anon, authenticated, service_role to authenticator;
create schema auth; create schema storage;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz, banned_until timestamptz, raw_user_meta_data jsonb default '{}', encrypted_password text);
create function auth.uid() returns uuid language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim', true), ''), nullif(current_setting('request.jwt.claims', true), ''))::jsonb $$;
create function auth.role() returns text language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')::text $$;
grant usage on schema public, auth, storage to anon, authenticated, service_role;
grant select on storage.objects, storage.buckets to authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
SQL
FILES="platform/sql/schema.sql platform/supabase/portal.sql platform/supabase/portal-core.sql platform/supabase/tenancy-core.sql platform/supabase/admin-console.sql"; [ "${SKIP_MEDIA:-}" = 1 ] || FILES="$FILES platform/supabase/media-engine.sql platform/supabase/media-engine-v2.sql"
for f in $FILES; do
  echo "== $f"; $P -f "$R/$f" 2>&1 | grep -iE "error|fatal" | head -6
done
echo "D=$D PORT=$PORT PGBIN=$PGBIN" > "$D/env"
