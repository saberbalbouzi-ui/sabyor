-- بيانات اختبار الحافة (محلية فقط). storage.objects في up.sh مبسّط: نضيف metadata كما في Supabase الحقيقي.
alter table storage.objects add column if not exists metadata jsonb;
grant select on storage.objects to anon;          -- كما في Supabase الحقيقي (التقييد بالسياسات فقط)
create schema if not exists tt;
create table tt.results (id serial primary key, grp text not null, name text not null, pass boolean not null, info text);
create or replace function tt.ok(p_grp text, p_name text, p_cond boolean, p_info text default null) returns void language sql as $$
  insert into tt.results (grp, name, pass, info) values (p_grp, p_name, coalesce(p_cond, false), left(p_info, 300)) $$;
-- ينفّذ جملة بدور معيّن ويعيد رسالة الخطأ (أو 'OK:<قيمة>')
create or replace function tt.run(p_role text, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  if p_role is not null then execute format('set local role %I', p_role); end if;
  begin execute p_sql into r; r := 'OK:' || coalesce(r, ''); exception when others then r := 'ERR:' || sqlerrm; end;
  if p_role is not null then execute 'reset role'; end if;
  return r;
end $$;
create or replace function tt.err(p_role text, p_sql text, p_pat text) returns boolean language sql as $$ select tt.run(p_role, p_sql) ~ ('^ERR:.*' || p_pat) $$;
-- يحاكي رفع ملفات إصدار إلى الحاوية
create or replace function tt.put(p_project text, p_version text, p_n int, p_each bigint, p_manifest boolean default true) returns void language plpgsql as $$
declare i int;
begin
  for i in 1..p_n loop insert into storage.objects (bucket_id, name, metadata) values ('sites', p_project || '/v/' || p_version || '/f' || i || '.txt', jsonb_build_object('size', p_each)); end loop;
  if p_manifest then insert into storage.objects (bucket_id, name, metadata) values ('sites', p_project || '/v/' || p_version || '/.deploy.json', jsonb_build_object('size', 100)); end if;
end $$;
create or replace function tt.pub(p_project text, p_version text, p_n int, p_each bigint) returns void language plpgsql as $$   -- تسجيل + رفع + اكتمال
begin
  perform public.core_edge_register(p_project, p_version, p_n, p_n * p_each, p_each, repeat('a', 64));
  perform tt.put(p_project, p_version, p_n, p_each);
  perform public.core_edge_complete(p_project, p_version);
end $$;
-- مواقع الاختبار
insert into public.saas_sites (id, name, sub, status, lifecycle_managed, source) values
 ('e0000000-0000-4000-8000-00000000000a', 'A managed sb', 'edge-a', 'active', true, 'sb:aaaaaaaa-1111-4222-8333-444444444444'),
 ('e0000000-0000-4000-8000-00000000000b', 'B managed none', 'edge-b', 'active', true, null),
 ('e0000000-0000-4000-8000-00000000000c', 'C suspended', 'edge-c', 'suspended', true, null),
 ('e0000000-0000-4000-8000-0000000000a1', 'Alyssum-like unmanaged', 'alyssum-x', 'active', false, 'gh:owner/repo'),
 ('e0000000-0000-4000-8000-0000000000b1', 'Untouched managed', 'untouched', 'active', true, 'sb:bbbbbbbb-1111-4222-8333-444444444444'),
 ('e0000000-0000-4000-8000-0000000000d1', 'GH source managed', 'ghsrc', 'active', true, 'gh:owner/other'),
 ('e0000000-0000-4000-8000-0000000000e1', 'D managed', 'edge-d', 'active', true, 'sb:cccccccc-1111-4222-8333-444444444444'),
 ('e0000000-0000-4000-8000-0000000000f1', 'Q1 managed', 'edge-q1', 'active', true, 'sb:dddddddd-2222-4222-8333-444444444444'),
 ('e0000000-0000-4000-8000-0000000000f2', 'Q2 managed', 'edge-q2', 'active', true, 'sb:eeeeeeee-2222-4222-8333-444444444444');

create table tt.stash (k text primary key, v text);
create or replace function tt.stash(p_k text, p_v text) returns void language sql as $$ insert into tt.stash values (p_k, p_v) on conflict (k) do update set v = excluded.v $$;
create or replace function tt.got(p_k text) returns text language sql stable as $$ select v from tt.stash where k = p_k $$;

-- يمرّر جملة خارج حارس الكائنات (محاكاة عطب/فقد في المخزن نفسه لا يمرّ بواجهتنا) ثم يعيد تفعيله
create or replace function tt.raw(p_sql text) returns void language plpgsql as $$
begin
  alter table storage.objects disable trigger edge_object_guard; execute p_sql; alter table storage.objects enable trigger edge_object_guard;
exception when others then alter table storage.objects enable trigger edge_object_guard; raise;
end $$;
-- ما يراه anon من حاوية sites (أسماء مرتبة) / هل يرى اسماً محدداً
create or replace function tt.anon_sees(p_name text) returns boolean language plpgsql as $$
declare r boolean;
begin set local role anon; select exists (select 1 from storage.objects where bucket_id = 'sites' and name = p_name) into r; reset role; return r; end $$;
create or replace function tt.anon_count(p_prefix text) returns int language plpgsql as $$
declare r int;
begin set local role anon; select count(*) into r from storage.objects where bucket_id = 'sites' and starts_with(name, p_prefix); reset role; return r; end $$;
