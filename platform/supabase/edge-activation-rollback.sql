-- تراجع edge-activation.sql (ناعم): يعيد source القديم لكل موقع مربوط ثم يحذف الدوال. الجداول والسجل والحاوية تبقى (لا فقدان بيانات).
-- الاستعمال العادي عند التراجع عن التفعيل. للحذف الكامل: edge-activation-rollback-hard.sql (بعد أخذ نسخة من edge_log).
-- لا يحذف حاوية sites (يمنعه Supabase بـSQL): تُفرَّغ وتُحذف من لوحة Storage أو واجهة API بقرار المالك بعد التأكد أن لا مقبض يشير إليها.
do $$ begin
  if to_regclass('platform_core.edge_bind') is not null then
    update public.saas_sites s set source = b.legacy_source, updated_at = now() from platform_core.edge_bind b where s.id = b.site_id and s.source like 'core:' || b.project || ':%';
    insert into platform_core.edge_log (project, action, actor, detail) select project, 'unbind', 'rollback-sql', jsonb_build_object('restored_source', legacy_source, 'site', site_id) from platform_core.edge_bind;
    delete from platform_core.edge_live;
    delete from platform_core.edge_bind;
  end if;
end $$;
drop function if exists public.core_edge_bind(text, uuid, text), public.core_edge_unbind(text, text), public.core_edge_register(text, text, int, bigint, bigint, text),
  public.core_edge_complete(text, text), public.core_get_live(text), public.core_set_live(text, text, text, text), public.core_rollback_live(text, text, text),
  public.core_edge_purge(text, text, text), public.core_edge_usage(), public.core_edge_history(text, int);
drop function if exists platform_core._edge_apply(text, text, text, text, text), platform_core._edge_verify(text, text, int, bigint), platform_core._edge_src(text, text),
  platform_core._edge_eff_quota(), platform_core._edge_args(text, text), platform_core._edge_fail(text, text);
