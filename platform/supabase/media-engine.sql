-- SABYOR Media Engine v1 — سجلّ الأصول (Asset Manifest) وعزل المستأجرين، بالبنية القائمة (saas_customers / saas_sites).
-- إضافي بالكامل (IF NOT EXISTS) ولا يمسّ أي جدول أو دالة أو سياسة قائمة. التراجع: media-engine-rollback.sql.
-- المستأجر = saas_customers.id ؛ الموقع = saas_sites.id ؛ كل الكتابة عبر الدالة الطرفية media-engine (service_role) فقط.
-- لا يُطبَّق على قاعدة حيّة قبل إذن صريح مستقل (الاختبار على قاعدة محلية: platform/supabase/media-engine-test/run.sh).

create table if not exists public.media_assets (
  id uuid primary key,
  tenant_id uuid not null references public.saas_customers (id) on delete cascade,
  site_id uuid references public.saas_sites (id) on delete set null,
  kind text not null check (kind in ('image', 'file')),
  source text not null check (source in ('upload', 'ai', 'import')),
  provider text check (provider is null or provider ~ '^[a-z0-9_.-]{1,40}$'),
  original_name text not null check (char_length(original_name) between 1 and 200),
  stored_name text not null check (stored_name ~ '^[a-z0-9][a-z0-9._-]{0,120}$'),
  mime text not null check (mime in ('image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf')),
  ext text not null check (ext in ('png', 'jpg', 'webp', 'gif', 'pdf')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 20971520),
  width integer check (width is null or width between 1 and 20000),
  height integer check (height is null or height between 1 and 20000),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  storage_path text not null unique,
  status text not null default 'pending' check (status in ('pending', 'stored', 'processing', 'ready', 'failed')),
  error text check (error is null or char_length(error) <= 300),
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 4096),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- المسار ثابت ومشتق من المعرّفات فقط (لا نصّ من المستخدم فيه أبداً)
  constraint media_assets_path_fixed check (storage_path = tenant_id::text || '/' || id::text || '/original.' || ext),
  constraint media_assets_image_dims check (kind <> 'image' or (width is not null and height is not null))
);
-- عدم تكرار نفس الملف لنفس المستأجر/الموقع (إعادة الرفع بعد فشل متقطّع آمنة ومتكافئة)
create unique index if not exists media_assets_dedupe on public.media_assets (tenant_id, (coalesce(site_id, '00000000-0000-0000-0000-000000000000'::uuid)), sha256) where status <> 'failed';
create index if not exists media_assets_tenant_created on public.media_assets (tenant_id, created_at desc, id);
create index if not exists media_assets_site on public.media_assets (tenant_id, site_id) where site_id is not null;

create table if not exists public.media_variants (
  asset_id uuid not null references public.media_assets (id) on delete cascade,
  name text not null check (name ~ '^(full|thumb|w[0-9]{2,4})$'),
  mime text not null check (mime = 'image/webp'),
  ext text not null default 'webp' check (ext = 'webp'),
  width integer not null check (width between 1 and 20000),
  height integer not null check (height between 1 and 20000),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 20971520),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  storage_path text not null unique,
  created_at timestamptz not null default now(),
  primary key (asset_id, name)
);

create table if not exists public.media_links (
  id bigserial primary key,
  asset_id uuid not null references public.media_assets (id) on delete cascade,
  tenant_id uuid not null references public.saas_customers (id) on delete cascade,
  site_id uuid not null references public.saas_sites (id) on delete cascade,
  page text not null default '' check (char_length(page) <= 160),
  element text not null default '' check (char_length(element) <= 160),
  role text not null default '' check (char_length(role) <= 60),
  created_at timestamptz not null default now(),
  unique (asset_id, site_id, page, element)
);
create index if not exists media_links_site on public.media_links (tenant_id, site_id);

-- سجل العمليات المهمة: إلحاق فقط، بلا أسرار (تُحجَب أي تفاصيل تبدو أسراراً)
create table if not exists public.media_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  tenant_id uuid not null,
  actor text not null check (char_length(actor) <= 80),
  action text not null check (action ~ '^[a-z_.]{1,40}$'),
  asset_id uuid,
  detail jsonb not null default '{}'::jsonb
);
create index if not exists media_log_tenant on public.media_log (tenant_id, id desc);
create or replace function public._media_log_immutable() returns trigger language plpgsql set search_path = public, pg_temp as $$ begin raise exception 'media_log_immutable'; end $$;
drop trigger if exists media_log_no_update on public.media_log;
create trigger media_log_no_update before update or delete on public.media_log for each row execute function public._media_log_immutable();

-- ── RLS: القراءة لصاحب الحساب (ولمدير المنصة)؛ لا سياسة كتابة (service_role يتجاوز RLS من الدالة الطرفية فقط) ──
alter table public.media_assets enable row level security;
alter table public.media_variants enable row level security;
alter table public.media_links enable row level security;
alter table public.media_log enable row level security;
revoke all on public.media_assets, public.media_variants, public.media_links, public.media_log from anon, authenticated;
revoke all on sequence public.media_links_id_seq, public.media_log_id_seq from anon, authenticated;
grant select on public.media_assets, public.media_variants, public.media_links to authenticated;

create or replace function public._media_my_tenants() returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select c.id from public.saas_customers c where c.owner_uid = auth.uid()
$$;
revoke all on function public._media_my_tenants() from public, anon;
grant execute on function public._media_my_tenants() to authenticated, service_role;

drop policy if exists "media owner read" on public.media_assets;
create policy "media owner read" on public.media_assets for select to authenticated
  using (tenant_id in (select public._media_my_tenants()));
drop policy if exists "media owner read" on public.media_variants;
create policy "media owner read" on public.media_variants for select to authenticated
  using (asset_id in (select a.id from public.media_assets a where a.tenant_id in (select public._media_my_tenants())));
drop policy if exists "media owner read" on public.media_links;
create policy "media owner read" on public.media_links for select to authenticated
  using (tenant_id in (select public._media_my_tenants()));
do $$ begin
  if to_regprocedure('public.is_saas_admin()') is not null then
    execute 'drop policy if exists "media saas admin read" on public.media_assets';
    execute 'create policy "media saas admin read" on public.media_assets for select to authenticated using (public.is_saas_admin())';
  end if;
end $$;

-- ── دوال الخدمة (SECURITY DEFINER، تُنفَّذ بـservice_role فقط). كل دالة تقيّد بالمستأجر المُمرَّر (يحدّده الخادم من الهوية لا من العميل) ──
create or replace function public._media_asset_json(a public.media_assets) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object('id', a.id, 'tenant_id', a.tenant_id, 'site_id', a.site_id, 'kind', a.kind, 'source', a.source, 'provider', a.provider,
    'original_name', a.original_name, 'stored_name', a.stored_name, 'mime', a.mime, 'ext', a.ext, 'size_bytes', a.size_bytes, 'width', a.width, 'height', a.height,
    'sha256', a.sha256, 'storage_path', a.storage_path, 'status', a.status, 'error', a.error, 'meta', a.meta, 'created_at', a.created_at, 'updated_at', a.updated_at,
    'variants', coalesce((select jsonb_agg(jsonb_build_object('name', v.name, 'mime', v.mime, 'ext', v.ext, 'width', v.width, 'height', v.height, 'size_bytes', v.size_bytes,
      'sha256', v.sha256, 'storage_path', v.storage_path) order by v.width desc, v.name) from public.media_variants v where v.asset_id = a.id), '[]'::jsonb),
    'links', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'site_id', l.site_id, 'page', l.page, 'element', l.element, 'role', l.role) order by l.id)
      from public.media_links l where l.asset_id = a.id), '[]'::jsonb))
$$;

create or replace function public.media_principal(p_user uuid) returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select c.id from public.saas_customers c where c.owner_uid = p_user and c.status in ('lead', 'active') order by c.created_at limit 1
$$;
create or replace function public.media_site_customer(p_site uuid) returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select s.customer_id from public.saas_sites s where s.id = p_site and s.status not in ('deleting', 'deleted')
$$;
create or replace function public.media_site_owned(p_tenant uuid, p_site uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.saas_sites s where s.id = p_site and s.customer_id = p_tenant and s.status not in ('deleting', 'deleted'))
$$;

create or replace function public.media_asset_create(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t uuid := (p ->> 'tenant_id')::uuid; s uuid := nullif(p ->> 'site_id', '')::uuid; a public.media_assets; ex public.media_assets;
begin
  if not exists (select 1 from public.saas_customers c where c.id = t and c.status in ('lead', 'active')) then return jsonb_build_object('ok', false, 'error', 'tenant_inactive'); end if;
  if s is not null and not public.media_site_owned(t, s) then return jsonb_build_object('ok', false, 'error', 'site_forbidden'); end if;
  insert into public.media_assets (id, tenant_id, site_id, kind, source, provider, original_name, stored_name, mime, ext, size_bytes, width, height, sha256, storage_path, status, meta)
  values ((p ->> 'id')::uuid, t, s, p ->> 'kind', p ->> 'source', nullif(p ->> 'provider', ''), p ->> 'original_name', p ->> 'stored_name', p ->> 'mime', p ->> 'ext',
    (p ->> 'size_bytes')::bigint, nullif(p ->> 'width', '')::int, nullif(p ->> 'height', '')::int, p ->> 'sha256', p ->> 'storage_path', 'pending', coalesce(p -> 'meta', '{}'::jsonb))
  on conflict (tenant_id, (coalesce(site_id, '00000000-0000-0000-0000-000000000000'::uuid)), sha256) where status <> 'failed' do nothing
  returning * into a;
  if a.id is not null then return jsonb_build_object('ok', true, 'created', true, 'asset', public._media_asset_json(a)); end if;
  select * into ex from public.media_assets where tenant_id = t and coalesce(site_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(s, '00000000-0000-0000-0000-000000000000'::uuid)
    and sha256 = p ->> 'sha256' and status <> 'failed';
  return jsonb_build_object('ok', true, 'created', false, 'asset', public._media_asset_json(ex));
end $$;

create or replace function public.media_asset_get(p_tenant uuid, p_id uuid) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select public._media_asset_json(a) from public.media_assets a where a.tenant_id = p_tenant and a.id = p_id
$$;

create or replace function public.media_asset_list(p_tenant uuid, p_site uuid default null, p_source text default null, p_status text default null, p_after uuid default null, p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare lim int := greatest(1, least(coalesce(p_limit, 50), 100)); cur timestamptz; rows jsonb; n int;
begin
  if p_after is not null then select created_at into cur from public.media_assets where id = p_after and tenant_id = p_tenant; end if;
  select coalesce(jsonb_agg(public._media_asset_json(x) order by x.created_at desc, x.id desc), '[]'::jsonb), count(*) into rows, n from (
    select * from public.media_assets a where a.tenant_id = p_tenant and (p_site is null or a.site_id = p_site) and (p_source is null or a.source = p_source) and ((p_status is null and a.status not in ('failed', 'pending')) or a.status = p_status)
      and (cur is null or (a.created_at, a.id) < (cur, p_after)) order by a.created_at desc, a.id desc limit lim + 1) x;
  return jsonb_build_object('items', case when n > lim then rows - lim else rows end, 'next', case when n > lim then (rows -> (lim - 1) ->> 'id') else null end);
end $$;

create or replace function public.media_asset_mark(p_tenant uuid, p_id uuid, p_status text, p_error text default null, p_meta jsonb default null) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.media_assets;
begin
  select * into a from public.media_assets where tenant_id = p_tenant and id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not ((a.status = 'pending' and p_status in ('stored', 'failed')) or (a.status = 'stored' and p_status in ('processing', 'ready', 'failed')) or (a.status = 'processing' and p_status in ('ready', 'failed', 'stored'))
       or (a.status = 'ready' and p_status in ('processing')) or (a.status = p_status)) then return jsonb_build_object('ok', false, 'error', 'bad_transition', 'from', a.status, 'to', p_status); end if;
  update public.media_assets set status = p_status, error = left(p_error, 300), meta = case when p_meta is null then meta else meta || p_meta end, updated_at = now() where id = a.id returning * into a;
  return jsonb_build_object('ok', true, 'asset', public._media_asset_json(a));
end $$;

create or replace function public.media_variant_put(p_tenant uuid, p_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.media_assets;
begin
  select * into a from public.media_assets where tenant_id = p_tenant and id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if a.kind <> 'image' or a.status not in ('stored', 'processing', 'ready') then return jsonb_build_object('ok', false, 'error', 'not_processable', 'status', a.status); end if;
  insert into public.media_variants (asset_id, name, mime, ext, width, height, size_bytes, sha256, storage_path)
  values (a.id, p ->> 'name', 'image/webp', 'webp', (p ->> 'width')::int, (p ->> 'height')::int, (p ->> 'size_bytes')::bigint, p ->> 'sha256', a.tenant_id::text || '/' || a.id::text || '/' || (p ->> 'name') || '.webp')
  on conflict (asset_id, name) do update set width = excluded.width, height = excluded.height, size_bytes = excluded.size_bytes, sha256 = excluded.sha256, created_at = now();
  if p ->> 'name' = 'full' and a.status in ('stored', 'processing') then update public.media_assets set status = 'ready', error = null, updated_at = now() where id = a.id; end if;
  return jsonb_build_object('ok', true, 'asset', public.media_asset_get(p_tenant, p_id));
end $$;

create or replace function public.media_link_add(p_tenant uuid, p_id uuid, p_site uuid, p_page text default '', p_element text default '', p_role text default '') returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.media_links;
begin
  if not exists (select 1 from public.media_assets a where a.tenant_id = p_tenant and a.id = p_id) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not public.media_site_owned(p_tenant, p_site) then return jsonb_build_object('ok', false, 'error', 'site_forbidden'); end if;
  insert into public.media_links (asset_id, tenant_id, site_id, page, element, role) values (p_id, p_tenant, p_site, left(coalesce(p_page, ''), 160), left(coalesce(p_element, ''), 160), left(coalesce(p_role, ''), 60))
  on conflict (asset_id, site_id, page, element) do update set role = excluded.role returning * into l;
  return jsonb_build_object('ok', true, 'link', jsonb_build_object('id', l.id, 'site_id', l.site_id, 'page', l.page, 'element', l.element, 'role', l.role));
end $$;

create or replace function public.media_link_remove(p_tenant uuid, p_id uuid, p_link bigint) returns boolean language sql security definer set search_path = public, pg_temp as $$
  with d as (delete from public.media_links where id = p_link and asset_id = p_id and tenant_id = p_tenant returning 1) select exists (select 1 from d)
$$;

create or replace function public.media_asset_delete(p_tenant uuid, p_id uuid, p_force boolean default false) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.media_assets; n int; paths text[];
begin
  select * into a from public.media_assets where tenant_id = p_tenant and id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select count(*) into n from public.media_links where asset_id = a.id;
  if n > 0 and not coalesce(p_force, false) then return jsonb_build_object('ok', false, 'error', 'in_use', 'links', n); end if;
  paths := array[a.storage_path] || coalesce((select array_agg(v.storage_path) from public.media_variants v where v.asset_id = a.id), '{}');
  delete from public.media_assets where id = a.id;
  return jsonb_build_object('ok', true, 'paths', to_jsonb(paths));
end $$;

create or replace function public.media_manifest(p_tenant uuid, p_site uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.media_site_owned(p_tenant, p_site) then return jsonb_build_object('ok', false, 'error', 'site_forbidden'); end if;
  return jsonb_build_object('ok', true, 'tenant_id', p_tenant, 'site_id', p_site, 'generated_at', now(), 'assets', coalesce((
    select jsonb_agg(public._media_asset_json(a) order by a.created_at, a.id) from public.media_assets a where a.tenant_id = p_tenant and a.status in ('stored', 'processing', 'ready')
      and (a.site_id = p_site or exists (select 1 from public.media_links l where l.asset_id = a.id and l.site_id = p_site))), '[]'::jsonb));
end $$;

create or replace function public.media_log_add(p_tenant uuid, p_actor text, p_action text, p_asset uuid default null, p_detail jsonb default '{}'::jsonb) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.media_log (tenant_id, actor, action, asset_id, detail)
  values (p_tenant, left(p_actor, 80), p_action, p_asset, case when coalesce(p_detail, '{}'::jsonb)::text ~* '(authorization|bearer |api[_-]?key|secret|password|token)' then '{"redacted":true}'::jsonb else coalesce(p_detail, '{}'::jsonb) end);
end $$;

create or replace function public.media_pending(p_limit int default 25) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('tenant_id', a.tenant_id, 'id', a.id, 'mime', a.mime, 'size_bytes', a.size_bytes) order by a.created_at), '[]'::jsonb)
  from (select * from public.media_assets x where x.kind = 'image' and x.status = 'stored' and x.mime <> 'image/gif' and not (x.meta ? 'process_error')
          and not exists (select 1 from public.media_variants v where v.asset_id = x.id) order by x.created_at limit greatest(1, least(coalesce(p_limit, 25), 100))) a
$$;

do $$ declare f text; begin
  foreach f in array array['media_principal(uuid)', 'media_site_customer(uuid)', 'media_site_owned(uuid,uuid)', 'media_asset_create(jsonb)', 'media_asset_get(uuid,uuid)',
    'media_asset_list(uuid,uuid,text,text,uuid,int)', 'media_asset_mark(uuid,uuid,text,text,jsonb)', 'media_variant_put(uuid,uuid,jsonb)', 'media_link_add(uuid,uuid,uuid,text,text,text)',
    'media_link_remove(uuid,uuid,bigint)', 'media_asset_delete(uuid,uuid,boolean)', 'media_manifest(uuid,uuid)', 'media_log_add(uuid,text,text,uuid,jsonb)', 'media_pending(int)', '_media_asset_json(public.media_assets)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ── الحاوية الخاصة (لا وصول عام): كتابة service_role فقط؛ قراءة صاحب الحساب لمسار مستأجره فقط ──
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('sabyor-media', 'sabyor-media', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf']) on conflict (id) do nothing;
  end if;
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists media_owner_read on storage.objects';
    execute $p$create policy media_owner_read on storage.objects for select to authenticated using (bucket_id = 'sabyor-media' and (storage.foldername(name))[1] in (select t::text from public._media_my_tenants() t))$p$;
  end if;
end $$;
