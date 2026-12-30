-- SABYOR Web — النطاقات المخصصة (المرحلة B). لا Cloudflare هنا: هذا الملف يضيف سجل المطالبات + يُغلق ثغرتين قائمتين ولا يفعّل خدمة أي نطاق.
-- 1) web_domains: سجل المطالبات؛ حالتها من آلة حالات Core (pending_dns/verified/ssl_pending/active/failed).
create table if not exists public.web_domains (
  key text primary key check (char_length(key) <= 260),              -- «host» للمالك المُثبت، و«host@project» لمطالبة معلّقة (تتعايش المطالبات؛ يفوز من يُثبت TXT)
  host text not null check (host = lower(host) and char_length(host) <= 120),
  project text not null references public.web_projects(id) on delete cascade,
  owner uuid not null references auth.users(id) on delete cascade,
  rec jsonb not null,
  updated_at timestamptz not null default now());
-- ترقية الشكل الأول (مفتاحه host) إن وُجد؛ آمنة للتكرار
alter table public.web_domains add column if not exists key text;
update public.web_domains set key = host where key is null;
do $$ begin
  if exists (select 1 from pg_constraint where conrelid = 'public.web_domains'::regclass and contype = 'p' and pg_get_constraintdef(oid) = 'PRIMARY KEY (host)') then
    alter table public.web_domains drop constraint web_domains_pkey; alter table public.web_domains alter column key set not null; alter table public.web_domains add primary key (key);
  end if;
end $$;
create index if not exists web_domains_host_idx on public.web_domains(host);
alter table public.web_domains enable row level security;                      -- بلا سياسات: مفتاح الخدمة فقط
revoke all on public.web_domains from anon, authenticated;
grant select, insert, update, delete on public.web_domains to service_role;

-- 2) ‹أ› الموزّع لا يخدم نطاقاً مخصصاً إلا إذا اتصل فعلاً (domain_status = 'connected')؛ قبلها كان يطابق domain وحده.
create or replace function public.tenancy_route(p_host text)
 returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare
  h text := lower(btrim(coalesce(p_host, '')));
  pd text := lower(public._tenancy_cfg() ->> 'platform_domain');
  lbl text; s public.saas_sites; c public.saas_customers; l public.saas_site_labels;
begin
  if char_length(h) not between 3 and 253 or h !~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$' then return jsonb_build_object('kind', 'unknown'); end if;
  if h like '%.' || pd then
    lbl := left(h, char_length(h) - char_length(pd) - 1);
    if lbl = '' or position('.' in lbl) > 0 then return jsonb_build_object('kind', 'unknown'); end if;
    select * into s from public.saas_sites where lower(sub) = lbl and lifecycle_managed and status <> 'deleted';
    if s.id is not null then
      return jsonb_strip_nulls(jsonb_build_object('kind', 'site', 'state', public._tenancy_state(s), 'status', s.status, 'source', case when s.status = 'active' then s.source end));
    end if;
    select * into c from public.saas_customers where lower(handle) = lbl and tenant_managed;
    if c.id is not null then
      select * into s from public.saas_sites where customer_id = c.id and lifecycle_managed and sub is null and status <> 'deleted';
      return jsonb_strip_nulls(jsonb_build_object('kind', 'account', 'state', case when s.id is null then 'no_site' else public._tenancy_state(s) end,
                                                  'status', s.status, 'source', case when s.status = 'active' then s.source end));
    end if;
    select * into l from public.saas_site_labels where label = lbl and expires_at > now();
    if l.label is not null then
      select * into s from public.saas_sites where id = l.site_id;
      if l.reason = 'renamed' and s.id is not null and s.status <> 'deleted' and s.sub is not null then
        return jsonb_build_object('kind', 'redirect', 'to', s.sub);
      end if;
      return jsonb_build_object('kind', 'gone');
    end if;
    return jsonb_build_object('kind', 'unknown');
  end if;
  select * into s from public.saas_sites where lower(domain) = h and lifecycle_managed and status <> 'deleted' and domain_status = 'connected';
  if s.id is not null then
    return jsonb_strip_nulls(jsonb_build_object('kind', 'site', 'state', public._tenancy_state(s), 'status', s.status, 'source', case when s.status = 'active' then s.source end));
  end if;
  return jsonb_build_object('kind', 'unknown');
end $function$;

-- 3) ‹ب› الحجز بلا إثبات: الدالتان القديمتان تكتبان domain دون تحقق ملكية (وفهرس فريد على domain) ⇒ يحجز أي مستخدم نطاق غيره. لا أحد في الواجهة ينادي بهما؛
--    المسار الجديد (دالة web) لا يكتب saas_sites.domain إلا بعد إثبات الملكية عبر web_domain_sync أدناه.
revoke execute on function public.portal_set_domain(uuid, text), public.portal_remove_domain(uuid) from authenticated;

-- 4) web_domain_sync: الجسر الوحيد من web_domains إلى saas_sites (service_role فقط). الحالات: verified/ssl_pending→dns_ready، active→connected، failed→rejected، removed→none.
create or replace function public.web_domain_sync(p_project text, p_host text, p_state text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pd text := lower(public._tenancy_cfg() ->> 'platform_domain'); h text := lower(btrim(coalesce(p_host, ''))); sid uuid; st text; cur text;
begin
  if h = '' or char_length(h) > 120 or h !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$' or h = pd or h like '%.' || pd then return jsonb_build_object('ok', false, 'error', 'bad_domain'); end if;
  select site_id into sid from public.web_projects where id = p_project;
  if sid is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if p_state = 'removed' then
    update public.saas_sites set domain = null, domain_mode = 'platform', domain_status = 'none', cf_hostname_id = null, cf_status = null, ssl_status = null, cf_checked_at = null
     where id = sid and lower(domain) = h;
    return jsonb_build_object('ok', true, 'status', 'none');
  end if;
  st := case p_state when 'verified' then 'dns_ready' when 'ssl_pending' then 'dns_ready' when 'active' then 'connected' when 'failed' then 'rejected' else null end;
  if st is null then return jsonb_build_object('ok', false, 'error', 'bad_state'); end if;
  select lower(domain) into cur from public.saas_sites where id = sid;
  if cur is not null and cur <> h then return jsonb_build_object('ok', false, 'error', 'site_has_other_domain'); end if;   -- نطاق مخصص واحد لكل موقع في هذه المرحلة
  begin
    update public.saas_sites set domain = h, domain_mode = 'own', domain_status = st where id = sid;
  exception when unique_violation then return jsonb_build_object('ok', false, 'error', 'domain_taken'); end;
  return jsonb_build_object('ok', true, 'status', st);
end $$;
revoke all on function public.web_domain_sync(text, text, text) from public, anon, authenticated;
grant execute on function public.web_domain_sync(text, text, text) to service_role;
