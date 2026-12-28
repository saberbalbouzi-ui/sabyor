-- فحص بعدي للقراءة فقط (لا يغيّر شيئاً): يفشل (RAISE) إن خالف الوضع ما صُمّم. يُشغَّل بعد التطبيق وبعد أي تفعيل.
do $$
declare n int; bad text;
begin
  if not exists (select 1 from storage.buckets where id = 'sites' and public and file_size_limit = 52428800) then raise exception 'CHECK FAIL: حاوية sites يجب أن تكون علنية بحد 52428800'; end if;
  select count(*) into n from pg_policies where schemaname = 'storage' and tablename = 'objects' and (coalesce(qual, '') like '%sites%' or coalesce(with_check, '') like '%sites%') and roles && array['anon', 'authenticated', 'public']::name[];
  if n > 0 then raise exception 'CHECK FAIL: توجد سياسة على storage.objects تخص sites لـanon/authenticated (%)', n; end if;
  select string_agg(distinct grantee || ':' || routine_name, ', ') into bad from information_schema.routine_privileges
   where routine_schema = 'public' and routine_name like any (array['core\_get\_live', 'core\_set\_live', 'core\_rollback\_live', 'core\_edge\_%']) and grantee in ('anon', 'authenticated', 'PUBLIC');
  if bad is not null then raise exception 'CHECK FAIL: دوال الحافة ممنوحة لغير service_role: %', bad; end if;
  select string_agg(c.relname, ', ') into bad from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'platform_core' and c.relname like 'edge\_%' and c.relkind = 'r' and not c.relrowsecurity;
  if bad is not null then raise exception 'CHECK FAIL: جداول بلا RLS: %', bad; end if;
  select count(*) into n from information_schema.table_privileges where table_schema = 'platform_core' and table_name like 'edge\_%' and grantee in ('anon', 'authenticated', 'PUBLIC');
  if n > 0 then raise exception 'CHECK FAIL: صلاحيات جداول الحافة لغير المالك (%)', n; end if;
  select count(*) into n from public.saas_sites s where s.source like 'core:%' and not exists (select 1 from platform_core.edge_live l join platform_core.edge_bind b on b.project = l.project where b.site_id = s.id and s.source = 'core:' || l.project || ':' || l.version);
  if n > 0 then raise exception 'CHECK FAIL: مواقع بمصدر core: لا يطابق المؤشر (%)', n; end if;
  select count(*) into n from public.saas_sites s where s.source like 'core:%' and not s.lifecycle_managed;
  if n > 0 then raise exception 'CHECK FAIL: موقع غير مُدار (أليسوم) بمصدر core:'; end if;
  raise notice 'EDGE CHECK OK';
end $$;
