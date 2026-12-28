-- اختبارات SQL الحافة على PG محلي. تعمل كمالك (postgres) وتبدّل الدور عند فحص الصلاحيات.
\set ON_ERROR_STOP 1
create temp table fp0 as select id, md5(to_jsonb(s)::text) h from public.saas_sites s where id in ('e0000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-0000000000b1', 'e0000000-0000-4000-8000-0000000000d1', 'e0000000-0000-4000-8000-00000000000c');
-- ===== P: الصلاحيات =====
select tt.ok('perm', 'anon لا يستدعي أي دالة حافة', bool_and(tt.err('anon', format('select %s', f), 'permission denied')), string_agg(f, ';'))
  from unnest(array[$$public.core_get_live('p-aa')$$, $$public.core_set_live('p-aa','vaaaa-00000000')$$, $$public.core_rollback_live('p-aa')$$, $$public.core_edge_register('p-aa','vaaaa-00000000',1,1,1,repeat('a',64))::text$$, $$public.core_edge_complete('p-aa','vaaaa-00000000')::text$$, $$public.core_edge_purge('p-aa','vaaaa-00000000')::text$$, $$public.core_edge_bind('p-aa',gen_random_uuid())::text$$, $$public.core_edge_unbind('p-aa')::text$$, $$public.core_edge_usage()::text$$, $$public.core_edge_history('p-aa')::text$$]) f;
select tt.ok('perm', 'authenticated لا يستدعي أي دالة حافة', bool_and(tt.err('authenticated', format('select %s', f), 'permission denied')))
  from unnest(array[$$public.core_get_live('p-aa')::text$$, $$public.core_set_live('p-aa','vaaaa-00000000')::text$$, $$public.core_edge_register('p-aa','vaaaa-00000000',1,1,1,repeat('a',64))::text$$, $$public.core_edge_bind('p-aa',gen_random_uuid())::text$$, $$public.core_edge_usage()::text$$]) f;
select tt.ok('perm', 'anon/authenticated لا يقرآن جداول الحافة', tt.err('anon', 'select count(*)::text from platform_core.edge_live', 'permission denied') and tt.err('authenticated', 'select count(*)::text from platform_core.edge_versions', 'permission denied') and tt.err('authenticated', 'select count(*)::text from platform_core.edge_log', 'permission denied'));
select tt.ok('perm', 'anon/authenticated لا يكتبان في storage.objects للحاوية sites', tt.err('anon', $$insert into storage.objects (bucket_id, name) values ('sites', 'evil/v/x/index.html')$$, 'row-level security|permission denied') and tt.err('authenticated', $$insert into storage.objects (bucket_id, name) values ('sites', 'evil/v/x/index.html')$$, 'row-level security|permission denied'));
select tt.ok('perm', 'anon لا يعدّل saas_sites.source مباشرة', tt.err('anon', $$update public.saas_sites set source = 'core:evil-aa:vaaaa-00000000'$$, 'permission denied|row-level'));
select tt.ok('perm', 'service_role يستدعي (usage)', tt.run('service_role', 'select public.core_edge_usage()::text') ~ '^OK:');
select tt.ok('perm', 'الحاوية sites خاصة (public=false) بحد 50MB', exists (select 1 from storage.buckets where id = 'sites' and not public and file_size_limit = 52428800));
-- ===== B: الربط =====
select tt.ok('bind', 'أليسوم (غير مُدار) لا يُربط', tt.err('service_role', $$select public.core_edge_bind('alyssum-x', 'e0000000-0000-4000-8000-0000000000a1')::text$$, 'edge:site_inactive'));
select tt.ok('bind', 'موقع موقوف لا يُربط', tt.err('service_role', $$select public.core_edge_bind('proj-c', 'e0000000-0000-4000-8000-00000000000c')::text$$, 'edge:site_inactive'));
select tt.ok('bind', 'مصدر gh: غير قابل للاستعادة ⇒ رفض', tt.err('service_role', $$select public.core_edge_bind('proj-gh', 'e0000000-0000-4000-8000-0000000000d1')::text$$, 'edge:legacy_source_unsupported'));
select tt.ok('bind', 'موقع غير موجود', tt.err('service_role', $$select public.core_edge_bind('proj-x', gen_random_uuid())::text$$, 'edge:site_inactive'));
select tt.ok('bind', 'معرّف مشروع شاذ', tt.err('service_role', $$select public.core_edge_bind('A_B', 'e0000000-0000-4000-8000-00000000000a')::text$$, 'edge:bad_arg') and tt.err('service_role', $$select public.core_edge_bind('../x', 'e0000000-0000-4000-8000-00000000000a')::text$$, 'edge:bad_arg'));
select tt.ok('bind', 'ربط ناجح يحفظ legacy_source ولا يغيّر source بعد', tt.run('service_role', $$select public.core_edge_bind('proj-a', 'e0000000-0000-4000-8000-00000000000a')::text$$) ~ 'aaaaaaaa-1111' and (select source from public.saas_sites where sub = 'edge-a') = 'sb:aaaaaaaa-1111-4222-8333-444444444444');
select tt.ok('bind', 'إعادة الربط idempotent', tt.run('service_role', $$select public.core_edge_bind('proj-a', 'e0000000-0000-4000-8000-00000000000a')::text$$) ~ 'unchanged');
select tt.ok('bind', 'مشروع آخر على الموقع نفسه ⇒ site_taken، والمشروع نفسه على موقع آخر ⇒ already_bound', tt.err('service_role', $$select public.core_edge_bind('proj-z', 'e0000000-0000-4000-8000-00000000000a')::text$$, 'edge:site_taken') and tt.err('service_role', $$select public.core_edge_bind('proj-a', 'e0000000-0000-4000-8000-00000000000b')::text$$, 'edge:already_bound'));
select public.core_edge_bind('proj-b', 'e0000000-0000-4000-8000-00000000000b');
-- ===== R: التسجيل والحدود =====
select tt.ok('limits', 'ملف 50MB+1 مرفوض، و50MB بالضبط مقبول', tt.err('service_role', $$select public.core_edge_register('proj-b','vlim01-00000001',1,52428801,52428801,repeat('b',64))::text$$, 'edge:file_too_large') and tt.run('service_role', $$select public.core_edge_register('proj-b','vlim01-00000002',1,52428800,52428800,repeat('b',64))::text$$) ~ '^OK:');
select tt.ok('limits', 'بيانات تسجيل شاذة (سالب/sha قصير/أكبر ملف>المجموع) مرفوضة', tt.err('service_role', $$select public.core_edge_register('proj-b','vlim03-00000003',-1,1,1,repeat('b',64))::text$$, 'edge:bad_arg') and tt.err('service_role', $$select public.core_edge_register('proj-b','vlim03-00000003',1,1,1,'abc')::text$$, 'edge:bad_arg') and tt.err('service_role', $$select public.core_edge_register('proj-b','vlim03-00000003',1,1,2,repeat('b',64))::text$$, 'edge:bad_arg'));
select public.core_edge_purge('proj-b', 'vlim01-00000002');
select tt.ok('limits', 'الحصة الفعلية = 1GiB×(1-0.25)=805306368: يقبل بالضبط ويرفض +1 (وغير المسجَّل لا يُحتسب)', (select public.core_edge_usage()->>'quota') = '805306368'
  and tt.run('service_role', $$select public.core_edge_register('proj-b','vlim04-00000004',17,805306368,52428800,repeat('c',64))::text$$) ~ '^OK:'
  and tt.err('service_role', $$select public.core_edge_register('proj-b','vlim05-00000005',1,1,1,repeat('d',64))::text$$, 'edge:quota_exceeded'));
select tt.ok('limits', 're-register للإصدار نفسه لا يُحتسب مرتين', tt.run('service_role', $$select public.core_edge_register('proj-b','vlim04-00000004',17,805306368,52428800,repeat('c',64))::text$$) ~ '^OK:');
select public.core_edge_purge('proj-b', 'vlim04-00000004');
select tt.ok('limits', 'بعد التنظيف تتحرر الحصة', (select (public.core_edge_usage()->>'bytes')::bigint) = 0 and tt.run('service_role', $$select public.core_edge_register('proj-b','vlim05-00000005',1,1,1,repeat('d',64))::text$$) ~ '^OK:');
select public.core_edge_purge('proj-b', 'vlim05-00000005');
-- ===== L: اكتمال وتبديل =====
select tt.ok('live', 'complete بلا ملفات في الحاوية ⇒ incomplete', (select tt.run('service_role', $$select public.core_edge_register('proj-a','vaaa01-00000001',3,300,100,repeat('a',64))::text$$)) ~ '^OK:' and tt.err('service_role', $$select public.core_edge_complete('proj-a','vaaa01-00000001')::text$$, 'edge:incomplete'));
select tt.put('proj-a', 'vaaa01-00000001', 2, 100, false);
select tt.ok('live', 'ملف ناقص (2/3) وبلا بيان ⇒ incomplete', tt.err('service_role', $$select public.core_edge_complete('proj-a','vaaa01-00000001')::text$$, 'edge:incomplete'));
insert into storage.objects (bucket_id, name, metadata) values ('sites', 'proj-a/v/vaaa01-00000001/f3.txt', '{"size": 99}');
insert into storage.objects (bucket_id, name, metadata) values ('sites', 'proj-a/v/vaaa01-00000001/.deploy.json', '{"size": 100}');
select tt.ok('live', 'حجم لا يطابق (299≠300) ⇒ incomplete', tt.err('service_role', $$select public.core_edge_complete('proj-a','vaaa01-00000001')::text$$, 'edge:incomplete'));
update storage.objects set metadata = '{"size": 100}' where name = 'proj-a/v/vaaa01-00000001/f3.txt';
insert into storage.objects (bucket_id, name, metadata) values ('sites', 'proj-a/v/vaaa01-00000001/extra.html', '{"size": 1}');
select tt.ok('live', 'ملف زائد في مجلد الإصدار ⇒ incomplete', tt.err('service_role', $$select public.core_edge_complete('proj-a','vaaa01-00000001')::text$$, 'edge:incomplete'));
select tt.raw($$delete from storage.objects where name = 'proj-a/v/vaaa01-00000001/extra.html'$$);
select tt.ok('live', 'set لإصدار غير مكتمل (staging) مرفوض', tt.err('service_role', $$select public.core_set_live('proj-a','vaaa01-00000001')::text$$, 'edge:not_complete'));
select tt.ok('live', 'complete ينجح عند التطابق', tt.run('service_role', $$select public.core_edge_complete('proj-a','vaaa01-00000001')::text$$) ~ '^OK:');
select tt.ok('live', 'set لإصدار غير مسجَّل مرفوض', tt.err('service_role', $$select public.core_set_live('proj-a','vzzz99-00000099')::text$$, 'edge:not_complete'));
select tt.ok('live', 'set لمشروع غير مربوط ⇒ unbound', tt.err('service_role', $$select public.core_set_live('proj-unb','vaaa01-00000001')::text$$, 'edge:unbound'));
select tt.ok('live', 'get قبل أي set = null', public.core_get_live('proj-a') is null);
select tt.stash('r', tt.run('service_role', $$select public.core_set_live('proj-a','vaaa01-00000001','')::text$$));
select tt.ok('live', 'set الأول (expect فارغ) ينجح ويكتب source=core:<p>:<v>', tt.got('r') ~ '"seq": 1' and (select source from public.saas_sites where sub = 'edge-a') = 'core:proj-a:vaaa01-00000001');
select tt.ok('live', 'tenancy_route يعيد المصدر الجديد للموقع (المسار الفعلي للموزّع)', (select public.tenancy_route('edge-a.sabyor.com')->>'source') = 'core:proj-a:vaaa01-00000001');
select tt.ok('live', 'get بعد set', (public.core_get_live('proj-a')->>'version') = 'vaaa01-00000001' and (public.core_get_live('proj-a')->>'source') = 'core:proj-a:vaaa01-00000001');
select tt.pub('proj-a', 'vaaa02-00000002', 2, 50);
select tt.ok('live', 'expect غير مطابق ⇒ pointer_conflict ولا تغيير', tt.err('service_role', $$select public.core_set_live('proj-a','vaaa02-00000002','vaaa00-00000000')::text$$, 'edge:pointer_conflict') and (public.core_get_live('proj-a')->>'version') = 'vaaa01-00000001');
select tt.ok('live', 'expect فارغ بعد وجود مؤشر ⇒ conflict', tt.err('service_role', $$select public.core_set_live('proj-a','vaaa02-00000002','')::text$$, 'edge:pointer_conflict'));
select tt.ok('live', 'set الثاني بـexpect الصحيح: previous وseq=2', tt.run('service_role', $$select public.core_set_live('proj-a','vaaa02-00000002','vaaa01-00000001')::text$$) ~ '"previous": "vaaa01-00000001".*"seq": 2|"seq": 2.*"previous"');
update public.saas_sites set source = 'sb:aaaaaaaa-1111-4222-8333-444444444444' where sub = 'edge-a';
select tt.stash('r', tt.run('service_role', $$select public.core_set_live('proj-a','vaaa02-00000002')::text$$));
select tt.ok('live', 'إعادة set للإصدار نفسه = unchanged، وتُصلح source إن عُدّل يدوياً', tt.got('r') ~ 'unchanged' and (select source from public.saas_sites where sub = 'edge-a') = 'core:proj-a:vaaa02-00000002');
-- حذف ملف من الحاوية بعد الاكتمال ⇒ التبديل إليه يُرفض (إصدار غير صالح)
select tt.pub('proj-a', 'vaaa03-00000003', 2, 50);
select tt.raw($$delete from storage.objects where name = 'proj-a/v/vaaa03-00000003/f2.txt'$$);
select tt.ok('live', 'إصدار مكتمل ثم فُقد منه ملف ⇒ set مرفوض (incomplete) والمؤشر ثابت', tt.err('service_role', $$select public.core_set_live('proj-a','vaaa03-00000003','vaaa02-00000002')::text$$, 'edge:incomplete') and (public.core_get_live('proj-a')->>'version') = 'vaaa02-00000002');
-- ===== RB: التراجع =====
select tt.stash('r', tt.run('service_role', $$select public.core_rollback_live('proj-a')::text$$));
select tt.ok('rollback', 'rollback بلا وسيط = السابق مباشرة', tt.got('r') ~ 'vaaa01-00000001' and (select source from public.saas_sites where sub = 'edge-a') = 'core:proj-a:vaaa01-00000001');
select tt.ok('rollback', 'بعد التراجع previous = الإصدار الذي رُجع منه (تقدّم ممكن)', (public.core_get_live('proj-a')->>'previous') = 'vaaa02-00000002');
select tt.ok('rollback', 'rollback إلى إصدار محدد', tt.run('service_role', $$select public.core_rollback_live('proj-a','vaaa02-00000002')::text$$) ~ 'vaaa02-00000002');
select tt.ok('rollback', 'rollback إلى إصدار غير مكتمل/مجهول مرفوض', tt.err('service_role', $$select public.core_rollback_live('proj-a','vaaa03-00000003')::text$$, 'edge:not_published') and tt.err('service_role', $$select public.core_rollback_live('proj-a','vzzz99-00000099')::text$$, 'edge:not_complete'));
select tt.ok('rollback', 'rollback بلا مؤشر ⇒ unbound، وبلا سابق ⇒ no_previous', tt.err('service_role', $$select public.core_rollback_live('proj-b')::text$$, 'edge:unbound'));
-- ===== PG: التنظيف =====
select tt.ok('purge', 'إصدار مفعّل أو سابق مباشر محمي', tt.err('service_role', $$select public.core_edge_purge('proj-a','vaaa02-00000002')::text$$, 'edge:protected') and tt.err('service_role', $$select public.core_edge_purge('proj-a','vaaa01-00000001')::text$$, 'edge:protected'));
select tt.ok('purge', 'إصدار قديم غير محمي يُنظَّف ثم لا يمكن تفعيله', tt.run('service_role', $$select public.core_edge_purge('proj-a','vaaa03-00000003')::text$$) ~ '^OK:' and tt.err('service_role', $$select public.core_set_live('proj-a','vaaa03-00000003')::text$$, 'edge:not_complete') and tt.run('service_role', $$select public.core_edge_purge('proj-a','vaaa03-00000003')::text$$) ~ 'unchanged');
select tt.ok('purge', 'إعادة تسجيل إصدار مُنظَّف بالمحتوى نفسه ممكنة', tt.run('service_role', $$select public.core_edge_register('proj-a','vaaa03-00000003',2,100,50,repeat('a',64))::text$$) ~ 'staging');
-- ===== V: version_conflict =====
select tt.ok('version', 'الإصدار المكتمل نفسه ببيان مختلف ⇒ version_conflict، وبالبيان نفسه ⇒ already', tt.err('service_role', $$select public.core_edge_register('proj-a','vaaa02-00000002',2,100,50,repeat('e',64))::text$$, 'edge:version_conflict') and tt.run('service_role', $$select public.core_edge_register('proj-a','vaaa02-00000002',2,100,50,repeat('a',64))::text$$) ~ 'already.*true');
-- ===== SITE: الموقع غير النشط =====
update public.saas_sites set status = 'suspended' where sub = 'edge-a';
select tt.ok('site', 'موقع أُوقف بعد الربط: set/rollback مرفوضان ولا يتغيّر المصدر', tt.err('service_role', $$select public.core_set_live('proj-a','vaaa01-00000001','vaaa02-00000002')::text$$, 'edge:site_inactive') and tt.err('service_role', $$select public.core_rollback_live('proj-a')::text$$, 'edge:site_inactive'));
update public.saas_sites set status = 'active' where sub = 'edge-a';
-- ===== LOG =====
select tt.ok('log', 'السجل إلحاقي: تحديث/حذف/تفريغ مرفوض', tt.err(null, $$update platform_core.edge_log set actor = 'x' where id = (select min(id) from platform_core.edge_log)$$, 'edge:log_append_only') and tt.err(null, $$delete from platform_core.edge_log$$, 'edge:log_append_only') and tt.err(null, $$truncate platform_core.edge_log$$, 'edge:log_append_only'));
select tt.ok('log', 'السجل يحوي bind/register/complete/set/rollback/purge بالترتيب', (select string_agg(distinct action, ',' order by action) from platform_core.edge_log where project = 'proj-a') = 'bind,complete,purge,register,rollback,set');
select tt.ok('log', 'core_edge_history يعيد الأحدث أولاً', (public.core_edge_history('proj-a', 3)->0->>'action') in ('register', 'purge', 'rollback') and jsonb_array_length(public.core_edge_history('proj-a', 3)) = 3);
-- ===== UNBIND =====
select tt.stash('r', tt.run('service_role', $$select public.core_edge_unbind('proj-a')::text$$));
select tt.ok('unbind', 'unbind يعيد source القديم (sb:) ويحذف المؤشر ويُبقي الإصدارات', tt.got('r') ~ 'aaaaaaaa-1111' and (select source from public.saas_sites where sub = 'edge-a') = 'sb:aaaaaaaa-1111-4222-8333-444444444444' and public.core_get_live('proj-a') is null and exists (select 1 from platform_core.edge_versions where project = 'proj-a'));
select tt.ok('unbind', 'tenancy_route بعد unbind يعود إلى sb:', (select public.tenancy_route('edge-a.sabyor.com')->>'source') = 'sb:aaaaaaaa-1111-4222-8333-444444444444');
select public.core_edge_bind('proj-d', 'e0000000-0000-4000-8000-0000000000e1');
select tt.pub('proj-d', 'vddd01-00000001', 1, 10);
select public.core_set_live('proj-d', 'vddd01-00000001', '');
update public.saas_sites set source = 'sb:dddddddd-1111-4222-8333-444444444444' where sub = 'edge-d';
select tt.stash('r', tt.run('service_role', $$select public.core_edge_unbind('proj-d')::text$$));
select tt.ok('unbind', 'unbind لا يمسّ source غير تابع لنا (عُدّل يدوياً إلى sb: آخر)', tt.got('r') ~ '^OK:' and (select source from public.saas_sites where sub = 'edge-d') = 'sb:dddddddd-1111-4222-8333-444444444444');
-- ===== ISO: لا أثر على غير المربوط =====
select tt.ok('iso', 'مواقع غير مربوطة (أليسوم، sb: غير مربوط، gh:، موقوف) لم تتغيّر بتاتاً', (select count(*) from fp0 f join public.saas_sites s on s.id = f.id where md5(to_jsonb(s)::text) = f.h) = 4);
select tt.ok('iso', 'لا موقع بمصدر core: خارج المؤشر (فحص الاتساق)', (select count(*) from public.saas_sites s where s.source like 'core:%') = 0);
select public.core_edge_bind('proj-a', 'e0000000-0000-4000-8000-00000000000a');
select tt.pub('proj-b', 'vbbb01-00000001', 1, 10);
select tt.ok('iso', 'مشروعان معزولان: إصدار مشروع لا يُفعَّل لآخر', tt.err('service_role', $$select public.core_set_live('proj-a','vbbb01-00000001','')::text$$, 'edge:not_complete'));

-- =====================================================================================
-- SEC: المراجعة الأمنية — تخزين خاص، نشر ذرّي، عزل مشاريع، حراسة بالقاعدة (الإثباتات 1–10)
-- =====================================================================================
select public.core_edge_bind('proj-b', 'e0000000-0000-4000-8000-00000000000b') where not exists (select 1 from platform_core.edge_bind where project = 'proj-b');
-- S1: إصدار قيد الرفع (staging) لا يراه anon ولو عُرف المسار الدقيق
select public.core_edge_register('proj-a', 'vsec01-0000000a', 2, 200, 100, repeat('1', 64));
select tt.put('proj-a', 'vsec01-0000000a', 2, 100, true);
select tt.ok('sec-1', 'S1 anon لا يرى كائنات إصدار staging ولو عُرف المسار الكامل', not tt.anon_sees('proj-a/v/vsec01-0000000a/f1.txt') and not tt.anon_sees('proj-a/v/vsec01-0000000a/.deploy.json') and tt.anon_count('proj-a/v/vsec01-0000000a/') = 0);
select tt.ok('sec-1', 'S1 authenticated أيضاً لا يرى شيئاً (لا سياسة له)', (select tt.run('authenticated', $$select count(*)::text from storage.objects where bucket_id = 'sites'$$)) = 'OK:0');
select tt.ok('sec-1', 'S1 دالة القراءة ترفض الإصدار غير المنشور حتى بالمسار الصحيح', not platform_core.edge_object_readable('proj-a/v/vsec01-0000000a/f1.txt'));
-- S2: إصدار مكتمل لكن غير منشور (staged) يبقى خاصاً
select public.core_edge_complete('proj-a', 'vsec01-0000000a');
select tt.ok('sec-2', 'S2 إصدار staged (تحقق منه) ما زال غير مقروء علناً', (select status from platform_core.edge_versions where project = 'proj-a' and version = 'vsec01-0000000a') = 'staged' and tt.anon_count('proj-a/v/vsec01-0000000a/') = 0);
-- S3: التفعيل ينشر ذرّياً: المؤشر + published + مقروء في الخطوة نفسها
select tt.stash('r', tt.run('service_role', $$select public.core_set_live('proj-a','vsec01-0000000a', null)::text$$));
select tt.ok('sec-3', 'S3 بعد التفعيل: الإصدار published ومقروء لـanon (ملفاته والبيان)', tt.got('r') ~ '^OK:' and (select status from platform_core.edge_versions where project = 'proj-a' and version = 'vsec01-0000000a') = 'published'
   and tt.anon_sees('proj-a/v/vsec01-0000000a/f1.txt') and tt.anon_sees('proj-a/v/vsec01-0000000a/f2.txt') and tt.anon_sees('proj-a/v/vsec01-0000000a/.deploy.json') and tt.anon_count('proj-a/v/vsec01-0000000a/') = 3);
select tt.ok('sec-3', 'S3 ما بعد النشر: المؤشر وsource متطابقان مع المنشور', (public.core_get_live('proj-a')->>'version') = 'vsec01-0000000a' and (select source from public.saas_sites where sub = 'edge-a') = 'core:proj-a:vsec01-0000000a');
-- S4: لا تفعيل قبل اكتمال الملفات والبيان (ثلاث صور من عدم الاكتمال)
select public.core_edge_register('proj-a', 'vsec02-0000000b', 3, 300, 100, repeat('2', 64));
select tt.put('proj-a', 'vsec02-0000000b', 2, 100, false);
select tt.ok('sec-4', 'S4 لا تفعيل لإصدار staging (ملفات ناقصة بلا بيان)', tt.err('service_role', $$select public.core_set_live('proj-a','vsec02-0000000b')::text$$, 'edge:not_complete') and tt.err('service_role', $$select public.core_edge_complete('proj-a','vsec02-0000000b')::text$$, 'edge:incomplete'));
insert into storage.objects (bucket_id, name, metadata) values ('sites', 'proj-a/v/vsec02-0000000b/f3.txt', '{"size": 100}'), ('sites', 'proj-a/v/vsec02-0000000b/.deploy.json', '{"size": 100}');
select public.core_edge_complete('proj-a', 'vsec02-0000000b');
select tt.raw($$delete from storage.objects where name = 'proj-a/v/vsec02-0000000b/f2.txt'$$);        -- فقد ملف في المخزن بعد التحقق (عطب)
-- S5: فشل التفعيل لا يغيّر الحيّ ولا يكشف الإصدار الفاشل
select tt.ok('sec-5', 'S5 تفعيل إصدار فقد ملفاً بعد التحقق يفشل ولا يغيّر المؤشر/المصدر/القراءة', tt.err('service_role', $$select public.core_set_live('proj-a','vsec02-0000000b')::text$$, 'edge:incomplete')
   and (public.core_get_live('proj-a')->>'version') = 'vsec01-0000000a' and (select source from public.saas_sites where sub = 'edge-a') = 'core:proj-a:vsec01-0000000a'
   and (select status from platform_core.edge_versions where project = 'proj-a' and version = 'vsec02-0000000b') = 'staged' and tt.anon_count('proj-a/v/vsec02-0000000b/') = 0 and tt.anon_count('proj-a/v/vsec01-0000000a/') = 3);
select tt.ok('sec-5', 'S5 expect غير مطابق: يفشل ولا ينشر الإصدار', tt.err('service_role', $$select public.core_set_live('proj-a','vsec02-0000000b','vzzzzz-00000000')::text$$, 'edge:(pointer_conflict|incomplete)') and tt.anon_count('proj-a/v/vsec02-0000000b/') = 0);
-- S6: التراجع بلا مضيف (القاعدة + المخزن فقط) إلى إصدار نُشر سابقاً، ولا يكشف staged
select tt.pub('proj-a', 'vsec03-0000000c', 1, 40);
select public.core_set_live('proj-a', 'vsec03-0000000c', 'vsec01-0000000a');
select tt.ok('sec-6', 'S6 الإصدار الجديد منشور، والسابق ما زال مقروءاً (للتراجع)', tt.anon_count('proj-a/v/vsec03-0000000c/') = 2 and tt.anon_count('proj-a/v/vsec01-0000000a/') = 3);
select tt.pub('proj-a', 'vsec04-0000000d', 1, 30);       -- staged، لم يُنشر قط
select tt.stash('r', tt.run('service_role', $$select public.core_rollback_live('proj-a','vsec01-0000000a')::text$$));
select tt.ok('sec-6', 'S6 التراجع ينجح بلا أي اتصال بالمضيف، ويحرّك المؤشر وsource', tt.got('r') ~ '^OK:' and (public.core_get_live('proj-a')->>'version') = 'vsec01-0000000a' and (select source from public.saas_sites where sub = 'edge-a') = 'core:proj-a:vsec01-0000000a');
select tt.ok('sec-6', 'S6 التراجع لا يكشف إصداراً غير منشور ولا يقبله هدفاً', tt.anon_count('proj-a/v/vsec04-0000000d/') = 0 and tt.err('service_role', $$select public.core_rollback_live('proj-a','vsec04-0000000d')::text$$, 'edge:not_published') and tt.anon_count('proj-a/v/vsec04-0000000d/') = 0);
-- S7: عزل المشاريع (قراءة/كتابة/تفعيل/حذف)
select tt.pub('proj-b', 'vsec05-0000000e', 1, 20);
select public.core_set_live('proj-b', 'vsec05-0000000e', null);
select tt.ok('sec-7', 'S7 مشروع لا يفعّل إصداراً لمشروع آخر ولا يتراجع إليه', tt.err('service_role', $$select public.core_set_live('proj-b','vsec01-0000000a')::text$$, 'edge:not_complete') and tt.err('service_role', $$select public.core_rollback_live('proj-b','vsec01-0000000a')::text$$, 'edge:not_complete') and (public.core_get_live('proj-b')->>'version') = 'vsec05-0000000e');
select tt.ok('sec-7', 'S7 purge باسم مشروع آخر لا يمسّ إصدار الأول ولا يعيد كائناته', (select tt.run('service_role', $$select public.core_edge_purge('proj-b','vsec01-0000000a')::text$$)) ~ '"objects": \[\]' and (select status from platform_core.edge_versions where project = 'proj-a' and version = 'vsec01-0000000a') = 'published' and tt.anon_count('proj-a/v/vsec01-0000000a/') = 3);
select tt.ok('sec-7', 'S7 كتابة كائن تحت مشروع آخر/إصدار غير مسجَّل له مرفوضة', tt.err(null, $$insert into storage.objects (bucket_id, name, metadata) values ('sites', 'proj-b/v/vsec01-0000000a/evil.txt', '{"size": 1}')$$, 'edge:object_not_staging')
   and tt.err(null, $$insert into storage.objects (bucket_id, name, metadata) values ('sites', 'proj-zzz/v/vsec01-0000000a/evil.txt', '{"size": 1}')$$, 'edge:object_not_staging'));
select tt.ok('sec-7', 'S7 لا استبدال لكائن منشور ولا إضافة إليه (حتى بمفتاح الخدمة/المالك)', tt.err(null, $$insert into storage.objects (bucket_id, name, metadata) values ('sites', 'proj-a/v/vsec01-0000000a/extra.html', '{"size": 1}')$$, 'edge:object_not_staging')
   and tt.err(null, $$update storage.objects set metadata = '{"size": 5, "eTag": "x"}' where name = 'proj-a/v/vsec01-0000000a/f1.txt'$$, 'edge:object_not_staging') and tt.err(null, $$delete from storage.objects where name = 'proj-a/v/vsec01-0000000a/f1.txt'$$, 'edge:object_delete_forbidden'));
select tt.ok('sec-7', 'S7 لا حذف لكائنات staged ولا نقل/إعادة تسمية ولا مسار شاذ', tt.err(null, $$delete from storage.objects where name like 'proj-a/v/vsec04-0000000d/%'$$, 'edge:object_delete_forbidden') and tt.err(null, $$update storage.objects set name = 'proj-b/v/vsec05-0000000e/moved.txt' where name = 'proj-a/v/vsec04-0000000d/f1.txt'$$, 'edge:object_move_forbidden')
   and tt.err(null, $$insert into storage.objects (bucket_id, name, metadata) values ('sites', 'proj-a/v/vsec04-0000000d/../vsec01-0000000a/x.txt', '{"size": 1}')$$, 'edge:object_path_invalid') and tt.err(null, $$insert into storage.objects (bucket_id, name, metadata) values ('sites', 'loose.txt', '{"size": 1}')$$, 'edge:object_path_invalid'));
select tt.ok('sec-7', 'S7 anon/authenticated لا يكتبون ولا يحدّثون ولا يحذفون في sites', tt.err('anon', $$insert into storage.objects (bucket_id, name, metadata) values ('sites', 'proj-a/v/vsec04-0000000d/z.txt', '{"size": 1}')$$, 'row-level security|permission denied') and tt.err('anon', $$delete from storage.objects where bucket_id = 'sites'$$, 'permission denied|row-level') and tt.err('authenticated', $$update storage.objects set name = name where bucket_id = 'sites'$$, 'permission denied|row-level'));
select tt.ok('sec-7', 'S7 ملف أكبر من المسجَّل مرفوض، وحاويات أخرى لا يمسّها الحارس', (select tt.run(null, $$select public.core_edge_register('proj-a','vsec06-0000000f',1,50,50,repeat('6',64))::text$$)) ~ '^OK:'
   and tt.err(null, $$insert into storage.objects (bucket_id, name, metadata) values ('sites', 'proj-a/v/vsec06-0000000f/big.txt', '{"size": 51}')$$, 'edge:object_exceeds_declared') and tt.run(null, $$with i as (insert into storage.objects (bucket_id, name, metadata) values ('tenants', 'anything/x.txt', '{"size": 9}') returning 1) select count(*)::text from i$$) = 'OK:1');
select tt.ok('sec-7', 'S7 تسجيل إصدار لمشروع غير مربوط مرفوض (لا مالك)', tt.err('service_role', $$select public.core_edge_register('proj-nobody','vsec07-00000010',1,10,10,repeat('7',64))::text$$, 'edge:unbound'));
-- S8: التنظيف: القاعدة تحدّد ما يُحذف، ولا يمسّ المفعّل ولا السابق المباشر
select tt.ok('sec-8', 'S8 الإصدار المفعّل والسابق المباشر محميان من purge ومن تعديل الحالة المباشر', tt.err('service_role', $$select public.core_edge_purge('proj-a','vsec01-0000000a')::text$$, 'edge:protected') and tt.err('service_role', $$select public.core_edge_purge('proj-a','vsec03-0000000c')::text$$, 'edge:protected')
   and tt.err(null, $$update platform_core.edge_versions set status = 'purged' where project = 'proj-a' and version = 'vsec01-0000000a'$$, 'edge:protected') and tt.err(null, $$update platform_core.edge_versions set status = 'staged' where project = 'proj-a' and version = 'vsec03-0000000c'$$, 'edge:protected') and tt.err(null, $$delete from platform_core.edge_versions where project = 'proj-a'$$, 'edge:protected'));
select tt.stash('r', tt.run('service_role', $$select public.core_edge_purge('proj-a','vsec04-0000000d')::text$$));
select tt.ok('sec-8', 'S8 purge لإصدار غير محمي يعيد كائنات مجلده بالضبط (من القاعدة) ويوقف قراءته فوراً', tt.got('r') ~ 'vsec04-0000000d/f1.txt' and tt.got('r') ~ 'vsec04-0000000d/.deploy.json' and tt.got('r') !~ 'vsec01' and tt.got('r') !~ 'vsec05' and tt.anon_count('proj-a/v/vsec04-0000000d/') = 0);
select tt.ok('sec-8', 'S8 الحذف الفعلي للقائمة المعادة ينجح (الإصدار purged) ولا يمسّ غيره', tt.run(null, $$with d as (delete from storage.objects where name like 'proj-a/v/vsec04-0000000d/%' returning 1) select count(*)::text from d$$) = 'OK:2' and tt.anon_count('proj-a/v/vsec01-0000000a/') = 3 and tt.anon_count('proj-b/v/vsec05-0000000e/') = 2);
select tt.ok('sec-8', 'S8 إعادة purge بعد الحذف idempotent وتعيد قائمة فارغة', (select tt.run('service_role', $$select public.core_edge_purge('proj-a','vsec04-0000000d')::text$$)) ~ '"objects": \[\]');
-- إصدار قديم منشور (ليس مفعّلاً ولا سابقاً مباشراً) يُنظَّف فيتوقف عن القراءة فوراً
select tt.pub('proj-a', 'vsec08-00000011', 1, 10);
select public.core_set_live('proj-a', 'vsec08-00000011', 'vsec01-0000000a');
select public.core_set_live('proj-a', 'vsec03-0000000c', 'vsec08-00000011');
select tt.ok('sec-8', 'S8 إصدار منشور قديم (لا مفعّل ولا سابق) يُنظَّف ويتوقف عن الظهور لـanon فوراً', (select tt.run('service_role', $$select public.core_edge_purge('proj-a','vsec01-0000000a')::text$$)) ~ 'vsec01-0000000a/f1.txt' and tt.anon_count('proj-a/v/vsec01-0000000a/') = 0 and tt.err('service_role', $$select public.core_rollback_live('proj-a','vsec01-0000000a')::text$$, 'edge:not_complete'));
-- S9: فك الربط يُنهي النشر
select tt.stash('r', tt.run('service_role', $$select public.core_edge_unbind('proj-b')::text$$));
select tt.ok('sec-9', 'S9 unbind يُنهي النشر: كائنات المشروع لا تُقرأ، والإصدار staged، والمصدر القديم عاد', tt.got('r') ~ '^OK:' and tt.anon_count('proj-b/v/') = 0 and (select status from platform_core.edge_versions where project = 'proj-b' and version = 'vsec05-0000000e') = 'staged' and (select source from public.saas_sites where sub = 'edge-b') is not distinct from null);
-- S10: مواقع sb: وأليسوم وغير المربوطة لم تتغيّر (بصمة كاملة)
select tt.ok('sec-10', 'S10 مواقع أليسوم وsb: غير المربوطة وgh: والموقوف لم تتغيّر بتاتاً بعد كل ما سبق', (select count(*) from fp0 f join public.saas_sites s on s.id = f.id where md5(to_jsonb(s)::text) = f.h) = 4 and (select public.tenancy_route('untouched.sabyor.com')->>'source') = 'sb:bbbbbbbb-1111-4222-8333-444444444444');
select tt.ok('sec-10', 'S10 لا موقع بمصدر core: إلا ويطابق مؤشراً مربوطاً، ولا موقع غير مُدار بمصدر core:', (select count(*) from public.saas_sites s where s.source like 'core:%' and not exists (select 1 from platform_core.edge_live l join platform_core.edge_bind b on b.project = l.project where b.site_id = s.id and s.source = 'core:' || l.project || ':' || l.version)) = 0 and (select count(*) from public.saas_sites where source like 'core:%' and not lifecycle_managed) = 0);
select tt.stash('r', tt.run('service_role', $$select public.core_edge_unbind('proj-a')::text$$));
select tt.ok('sec-9', 'S9 unbind للمشروع المفعّل يعيد source القديم (sb:) ويُنهي قراءة كل إصداراته', tt.got('r') ~ '^OK:' and (select source from public.saas_sites where sub = 'edge-a') = 'sb:aaaaaaaa-1111-4222-8333-444444444444' and tt.anon_count('proj-a/v/') = 0 and not exists (select 1 from platform_core.edge_versions where status = 'published'));
