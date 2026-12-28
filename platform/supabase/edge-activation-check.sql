-- فحص بعدي للقراءة فقط (لا يغيّر شيئاً): يفشل (RAISE) إن خالف الوضع ما صُمّم. يُشغَّل بعد التطبيق وبعد أي تفعيل.
do $$
declare n int; bad text; tot int; vis int;
begin
  -- الحاوية خاصة بحد 50MB
  if not exists (select 1 from storage.buckets where id = 'sites' and not public and file_size_limit = 52428800) then raise exception 'CHECK FAIL: حاوية sites يجب أن تكون خاصة (public=false) بحد 52428800'; end if;
  -- سياسة القراءة الوحيدة لـanon: SELECT مرتبطة بدالة السجل
  select count(*) into n from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'edge_sites_anon_read' and cmd = 'SELECT' and roles = array['anon']::name[] and qual like '%edge_object_readable%' and qual like '%sites%';
  if n <> 1 then raise exception 'CHECK FAIL: سياسة edge_sites_anon_read مفقودة أو بشكل غير متوقع'; end if;
  -- لا سياسة أخرى لـanon/authenticated/public تخص sites أو بلا تقييد bucket_id (قد تكشف أو تكتب في الحاوية)
  select string_agg(policyname, ', ') into bad from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname <> 'edge_sites_anon_read' and roles && array['anon', 'authenticated', 'public']::name[]
     and ((coalesce(qual, '') || ' ' || coalesce(with_check, '')) like '%sites%' or (coalesce(qual, '') || ' ' || coalesce(with_check, '')) !~ 'bucket_id');
  if bad is not null then raise exception 'CHECK FAIL: سياسات storage.objects قد تمسّ sites أو بلا تقييد حاوية: %', bad; end if;
  -- حراس الكتابة/السجل مركّبون ومفعّلون
  select count(*) into n from pg_trigger t where t.tgrelid = 'storage.objects'::regclass and t.tgname = 'edge_object_guard' and t.tgenabled = 'O' and not t.tgisinternal;
  if n <> 1 then raise exception 'CHECK FAIL: مشغّل edge_object_guard على storage.objects غير مركّب/غير مفعّل'; end if;
  select count(*) into n from pg_trigger t where t.tgrelid = 'platform_core.edge_versions'::regclass and t.tgname = 'edge_versions_guard' and t.tgenabled = 'O' and not t.tgisinternal;
  if n <> 1 then raise exception 'CHECK FAIL: مشغّل edge_versions_guard غير مركّب/غير مفعّل'; end if;
  -- صلاحيات الدوال: لا شيء لـanon/authenticated/PUBLIC عدا edge_object_readable لـanon فقط
  select string_agg(distinct grantee || ':' || routine_name, ', ') into bad from information_schema.routine_privileges
   where routine_schema = 'public' and routine_name like any (array['core\_get\_live', 'core\_set\_live', 'core\_rollback\_live', 'core\_edge\_%']) and grantee in ('anon', 'authenticated', 'PUBLIC');
  if bad is not null then raise exception 'CHECK FAIL: دوال الحافة ممنوحة لغير service_role: %', bad; end if;
  select string_agg(distinct grantee || ':' || routine_name, ', ') into bad from information_schema.routine_privileges
   where routine_schema = 'platform_core' and grantee in ('anon', 'authenticated', 'PUBLIC') and not (grantee = 'anon' and routine_name = 'edge_object_readable');
  if bad is not null then raise exception 'CHECK FAIL: دوال platform_core ممنوحة لغير المقصود: %', bad; end if;
  select string_agg(c.relname, ', ') into bad from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'platform_core' and c.relname like 'edge\_%' and c.relkind = 'r' and not c.relrowsecurity;
  if bad is not null then raise exception 'CHECK FAIL: جداول بلا RLS: %', bad; end if;
  select count(*) into n from information_schema.table_privileges where table_schema = 'platform_core' and table_name like 'edge\_%' and grantee in ('anon', 'authenticated', 'PUBLIC');
  if n > 0 then raise exception 'CHECK FAIL: صلاحيات جداول الحافة لغير المالك (%)', n; end if;
  -- اتساق السجل والمؤشر
  select count(*) into n from public.saas_sites s where s.source like 'core:%' and not exists (select 1 from platform_core.edge_live l join platform_core.edge_bind b on b.project = l.project where b.site_id = s.id and s.source = 'core:' || l.project || ':' || l.version);
  if n > 0 then raise exception 'CHECK FAIL: مواقع بمصدر core: لا يطابق المؤشر (%)', n; end if;
  select count(*) into n from public.saas_sites s where s.source like 'core:%' and not s.lifecycle_managed;
  if n > 0 then raise exception 'CHECK FAIL: موقع غير مُدار (أليسوم) بمصدر core:'; end if;
  select count(*) into n from platform_core.edge_live l join platform_core.edge_versions v on v.project = l.project and (v.version = l.version or v.version = l.prev_version) where v.status <> 'published';
  if n > 0 then raise exception 'CHECK FAIL: إصدار مفعّل أو سابق ليس published (%)', n; end if;
  select count(*) into n from platform_core.edge_versions v where v.status = 'published' and not exists (select 1 from platform_core.edge_bind b where b.project = v.project);
  if n > 0 then raise exception 'CHECK FAIL: إصدارات published لمشروع غير مربوط (%)', n; end if;
  -- فحص فعلي بدور anon: يرى بالضبط كائنات الإصدارات المنشورة لمشاريع مربوطة، لا staging ولا staged ولا purged ولا غير مسجَّل
  select count(*) into tot from storage.objects o where o.bucket_id = 'sites' and platform_core.edge_object_readable(o.name);
  execute 'set local role anon';
  select count(*) into vis from storage.objects where bucket_id = 'sites';
  execute 'reset role';
  if vis <> tot then raise exception 'CHECK FAIL: anon يرى % كائناً من حاوية sites بينما المنشور المربوط %', vis, tot; end if;
  raise notice 'EDGE CHECK OK';
end $$;
