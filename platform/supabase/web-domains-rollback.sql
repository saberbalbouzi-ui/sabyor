-- تراجع web-domains.sql: يعيد tenancy_route إلى مطابقة domain وحده ويعيد صلاحية الدالتين القديمتين ويحذف الجسر والجدول.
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
  select * into s from public.saas_sites where lower(domain) = h and lifecycle_managed and status <> 'deleted';
  if s.id is not null then
    return jsonb_strip_nulls(jsonb_build_object('kind', 'site', 'state', public._tenancy_state(s), 'status', s.status, 'source', case when s.status = 'active' then s.source end));
  end if;
  return jsonb_build_object('kind', 'unknown');
end $function$;
grant execute on function public.portal_set_domain(uuid, text), public.portal_remove_domain(uuid) to authenticated;
drop function if exists public.web_domain_sync(text, text, text);
drop table if exists public.web_domains;
