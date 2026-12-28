-- SABYOR Media Engine v2 — إضافة فوق v1 (يتطلب media-engine.sql). إضافي بالكامل ولا يمسّ جدولاً أو دالة خارج media_*.
-- يضيف: (1) مطالبة موثوقة للعامل الخلفي بإيجار ومحاولات وتأخير (2) حدّ معدّل لكل مستأجر (3) استعلام استهلاك (4) مرشّحو التنظيف + تطبيقه الحذِر
-- (5) إحصاءات مراقبة. لا يُطبَّق على قاعدة حيّة قبل إذن صريح مستقل. التراجع: media-engine-v2-rollback.sql.

alter table public.media_assets
  add column if not exists attempts int not null default 0 check (attempts >= 0),
  add column if not exists next_attempt_at timestamptz,
  add column if not exists lease_until timestamptz,
  add column if not exists locked_by text check (locked_by is null or char_length(locked_by) <= 60);
create index if not exists media_assets_claim on public.media_assets (created_at) where status in ('stored', 'processing') and kind = 'image';

-- عدّاد نافذة ثابتة لكل (مستأجر، سلة). صفوف تنتهي بعد يوم وتُنظَّف تلقائياً مع أول طلب في نافذة جديدة.
create table if not exists public.media_rate (
  tenant_id uuid not null,
  bucket text not null check (bucket ~ '^[a-z_]{1,24}$'),
  window_start timestamptz not null,
  n int not null default 0,
  primary key (tenant_id, bucket, window_start)
);
alter table public.media_rate enable row level security;
revoke all on public.media_rate from anon, authenticated;

create or replace function public.media_rate_hit(p_tenant uuid, p_bucket text, p_limit int, p_window int) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare w timestamptz; c int; win int := greatest(1, least(coalesce(p_window, 60), 86400));
begin
  if not exists (select 1 from public.saas_customers x where x.id = p_tenant) then return jsonb_build_object('allowed', true, 'n', 0, 'limit', p_limit, 'retry_after', 0); end if;
  w := to_timestamp(floor(extract(epoch from now()) / win) * win);
  insert into public.media_rate (tenant_id, bucket, window_start, n) values (p_tenant, p_bucket, w, 1)
  on conflict (tenant_id, bucket, window_start) do update set n = public.media_rate.n + 1 returning n into c;
  if c = 1 then delete from public.media_rate where window_start < now() - interval '1 day'; end if;
  return jsonb_build_object('allowed', c <= p_limit, 'n', c, 'limit', p_limit, 'retry_after', case when c <= p_limit then 0 else ceil(extract(epoch from (w + make_interval(secs => win) - now())))::int end);
end $$;

create or replace function public.media_usage(p_tenant uuid) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('assets', (select count(*) from public.media_assets a where a.tenant_id = p_tenant and a.status <> 'failed'),
    'bytes', coalesce((select sum(a.size_bytes) from public.media_assets a where a.tenant_id = p_tenant and a.status <> 'failed'), 0)
           + coalesce((select sum(v.size_bytes) from public.media_variants v join public.media_assets a on a.id = v.asset_id where a.tenant_id = p_tenant), 0))
$$;

-- مطالبة العامل: يُحجز الأصل بإيجار؛ إن مات العامل ينتهي الإيجار فيُعاد حجزه. محاولات محدودة وتأخير تصاعدي عند الفشل. الأصل الأصلي لا يُلمس أبداً.
create or replace function public.media_claim(p_limit int, p_worker text, p_lease int default 300, p_max_attempts int default 5) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare out jsonb;
begin
  with c as (
    select a.id from public.media_assets a
    where a.kind = 'image' and a.mime <> 'image/gif' and a.attempts < greatest(1, p_max_attempts)
      and ((a.status = 'stored' and (a.next_attempt_at is null or a.next_attempt_at <= now()) and not exists (select 1 from public.media_variants v where v.asset_id = a.id))
        or (a.status = 'processing' and a.lease_until is not null and a.lease_until < now()))
    order by a.created_at limit greatest(1, least(coalesce(p_limit, 10), 50)) for update skip locked),
  u as (
    update public.media_assets a set status = 'processing', attempts = a.attempts + 1, lease_until = now() + make_interval(secs => greatest(30, least(coalesce(p_lease, 300), 3600))),
      locked_by = left(p_worker, 60), updated_at = now() from c where a.id = c.id returning a.*)
  select coalesce(jsonb_agg(jsonb_build_object('tenant_id', u.tenant_id, 'id', u.id, 'mime', u.mime, 'size_bytes', u.size_bytes, 'attempt', u.attempts) order by u.created_at), '[]'::jsonb) into out from u;
  return out;
end $$;

create or replace function public.media_claim_done(p_tenant uuid, p_id uuid, p_worker text, p_ok boolean, p_error text default null) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.media_assets;
begin
  select * into a from public.media_assets where tenant_id = p_tenant and id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  -- «ready» مقبول لنفس العامل: رفع النسخة full يرفع الحالة إلى ready في media_variant_put قبل أن يُنهي العامل
  if a.status not in ('processing', 'ready') or a.locked_by is distinct from left(p_worker, 60) then return jsonb_build_object('ok', false, 'error', 'not_owner', 'status', a.status); end if;
  if p_ok or exists (select 1 from public.media_variants v where v.asset_id = a.id and v.name = 'full') then
    if not exists (select 1 from public.media_variants v where v.asset_id = a.id and v.name = 'full') then return jsonb_build_object('ok', false, 'error', 'no_variants'); end if;
    -- فشل جزئي بعد وجود full: الأصل صالح (ready) ونسجّل التحذير بدل إعادة معالجة لا نهاية لها
    update public.media_assets set status = 'ready', error = null, lease_until = null, locked_by = null, next_attempt_at = null,
      meta = case when p_ok then meta else meta || jsonb_build_object('process_partial', left(coalesce(p_error, 'process_failed'), 60)) end, updated_at = now() where id = a.id returning * into a;
  else
    update public.media_assets set status = 'stored', error = left(coalesce(p_error, 'process_failed'), 300), lease_until = null, locked_by = null,
      next_attempt_at = now() + make_interval(secs => least(3600, 30 * power(2, greatest(0, attempts - 1))::int)),
      meta = meta || jsonb_build_object('process_error', left(coalesce(p_error, 'process_failed'), 60)), updated_at = now() where id = a.id returning * into a;
  end if;
  return jsonb_build_object('ok', true, 'asset', public._media_asset_json(a));
end $$;

-- مرشّحو التنظيف (قراءة فقط): (أ) failed/pending أقدم من p_failed_days (ب) أصل بلا ربط وبلا موقع أقدم من p_unlinked_days (ج) أصل موقعه محذوف.
-- لا يُرشَّح أبداً أصل له ربط بصفحة أو ينتمي لموقع قائم.
create or replace function public._media_cleanup_pred(a public.media_assets, p_unlinked_days int, p_failed_days int) returns text language sql stable set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from public.media_links l where l.asset_id = a.id) then null
    when a.status in ('failed', 'pending') and a.updated_at < now() - make_interval(days => greatest(1, p_failed_days)) then 'failed_or_pending_expired'
    when a.site_id is null and a.created_at < now() - make_interval(days => greatest(7, p_unlinked_days)) then 'unlinked_expired'
    when a.site_id is not null and exists (select 1 from public.saas_sites s where s.id = a.site_id and s.status in ('deleting', 'deleted')) then 'site_deleted'
    else null end
$$;
create or replace function public.media_cleanup_candidates(p_unlinked_days int default 30, p_failed_days int default 2, p_limit int default 100) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('tenant_id', x.tenant_id, 'id', x.id, 'reason', x.reason, 'size_bytes', x.size_bytes, 'status', x.status, 'age_days', x.age) order by x.created_at), '[]'::jsonb)
  from (select a.*, public._media_cleanup_pred(a, p_unlinked_days, p_failed_days) as reason, floor(extract(epoch from now() - a.created_at) / 86400)::int as age from public.media_assets a) x
  where x.reason is not null limit greatest(1, least(coalesce(p_limit, 100), 100))
$$;
-- التطبيق يعيد فحص كل معرّف (قد تغيّرت حالته منذ العرض). حد أقصى 100 لكل نداء. لا يعمل إلا بـ p_confirm = 'delete'.
create or replace function public.media_cleanup_apply(p_ids uuid[], p_unlinked_days int, p_failed_days int, p_confirm text) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.media_assets; r text; paths jsonb := '[]'::jsonb; n int := 0; skipped int := 0; i uuid;
begin
  if p_confirm is distinct from 'delete' then return jsonb_build_object('ok', false, 'error', 'confirm_required'); end if;
  if coalesce(array_length(p_ids, 1), 0) > 100 then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
  foreach i in array coalesce(p_ids, '{}') loop
    select * into a from public.media_assets where id = i for update;
    if not found then skipped := skipped + 1; continue; end if;
    r := public._media_cleanup_pred(a, p_unlinked_days, p_failed_days);
    if r is null then skipped := skipped + 1; continue; end if;
    paths := paths || to_jsonb(array[a.storage_path] || coalesce((select array_agg(v.storage_path) from public.media_variants v where v.asset_id = a.id), '{}'));
    delete from public.media_assets where id = a.id; n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'deleted', n, 'skipped', skipped, 'paths', paths);
end $$;

create or replace function public.media_stats() returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'by_status', coalesce((select jsonb_object_agg(s, c) from (select status s, count(*) c from public.media_assets group by status) q), '{}'::jsonb),
    'stuck_processing', (select count(*) from public.media_assets where status = 'processing' and lease_until < now()),
    'waiting_for_processing', (select count(*) from public.media_assets a where a.status = 'stored' and a.kind = 'image' and a.mime <> 'image/gif' and a.attempts < 5 and not exists (select 1 from public.media_variants v where v.asset_id = a.id)),
    'exhausted_attempts', (select count(*) from public.media_assets a where a.status = 'stored' and a.kind = 'image' and a.attempts >= 5 and not exists (select 1 from public.media_variants v where v.asset_id = a.id)),
    'oldest_waiting_seconds', (select coalesce(floor(extract(epoch from now() - min(a.created_at)))::int, 0) from public.media_assets a where a.status = 'stored' and a.kind = 'image' and a.mime <> 'image/gif' and not exists (select 1 from public.media_variants v where v.asset_id = a.id)),
    'bytes', coalesce((select sum(size_bytes) from public.media_assets), 0),
    'log_errors_last_hour', (select count(*) from public.media_log where at > now() - interval '1 hour' and action like '%failed%'))
$$;

do $$ declare f text; begin
  foreach f in array array['media_rate_hit(uuid,text,int,int)', 'media_usage(uuid)', 'media_claim(int,text,int,int)', 'media_claim_done(uuid,uuid,text,boolean,text)',
    '_media_cleanup_pred(public.media_assets,int,int)', 'media_cleanup_candidates(int,int,int)', 'media_cleanup_apply(uuid[],int,int,text)', 'media_stats()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
