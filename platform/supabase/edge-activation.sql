-- SABYOR Edge Activation — حاوية sites + سجل إصدارات + مؤشر ذرّي (core_get_live / core_set_live) + تراجع + سجل تغييرات.
-- ⚠ مُعدّ للمراجعة فقط: لا يُطبَّق على أي مشروع Supabase قبل قرار المالك المستقل (بوابة EG3 في EDGE-ACTIVATION-GATE.md).
-- يُطبَّق على مشروع SABYOR الجديد فقط (يحتاج public.saas_sites وtenancy-core.sql). idempotent. إضافي بحت: لا يعدّل أي جدول أو صف قائم،
-- ولا يغيّر source أي موقع حتى استدعاء core_set_live لمقبض رُبط صراحةً بـ core_edge_bind. أليسوم (lifecycle_managed=false) لا يمكن ربطه.
-- البادئة الرسمية الوحيدة المكتوبة في saas_sites.source:  core:<project>:<version>.   التراجع: edge-activation-rollback.sql (يعيد source القديم).
-- كل الدوال SECURITY DEFINER ولا تُنفَّذ إلا بمفتاح service_role (يحمله مضيف البناء فقط). أخطاؤها: RAISE 'edge:<name>: …' (P0001) لتحويلها في JS.

create schema if not exists platform_core;
revoke all on schema platform_core from public;

-- 0) الإعداد (صف واحد). الحصة 1GB للمشروع كله وتتشاركها وسائط وملفات أخرى ⇒ نحجز 25% افتراضياً. لا قيمة هنا سرّية.
create table if not exists platform_core.edge_config (
  id boolean primary key default true check (id),
  bucket text not null default 'sites' check (bucket ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  max_file_bytes bigint not null default 52428800 check (max_file_bytes between 1 and 52428800),   -- حد الخطة المجانية: 50MB للملف
  quota_bytes bigint not null default 1073741824 check (quota_bytes > 0),                          -- 1GB
  quota_reserve numeric not null default 0.25 check (quota_reserve >= 0 and quota_reserve < 1),
  updated_at timestamptz not null default now()
);
insert into platform_core.edge_config (id) values (true) on conflict do nothing;

-- 1) ربط مشروع Core بموقع منصة واحد (يحفظ source القديم لاستعادته).
create table if not exists platform_core.edge_bind (
  project text primary key check (project ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  site_id uuid not null unique references public.saas_sites (id),
  legacy_source text check (legacy_source is null or legacy_source ~ '^sb:[0-9a-f-]{36}$'),
  bound_at timestamptz not null default now()
);
-- 2) سجل الإصدارات: لا يُوجَّه مؤشر إلى إصدار ليس status='complete' (ويُعاد التحقق من المخزن نفسه عند كل تبديل).
create table if not exists platform_core.edge_versions (
  project text not null check (project ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  version text not null check (version ~ '^v[0-9a-z]{4,12}-[0-9a-f]{8}$'),
  status text not null default 'publishing' check (status in ('publishing', 'complete', 'purged')),
  files int not null check (files >= 0), bytes bigint not null check (bytes >= 0), max_file bigint not null check (max_file >= 0),
  manifest_sha text not null check (manifest_sha ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(), completed_at timestamptz, purged_at timestamptz,
  primary key (project, version)
);
-- 3) المؤشر: من يخدم الآن + السابق مباشرة. المفاتيح الأجنبية تمنع حذف/تنظيف إصدار مفعّل أو سابق.
create table if not exists platform_core.edge_live (
  project text primary key references platform_core.edge_bind (project),
  version text not null, prev_version text, seq bigint not null default 1, updated_at timestamptz not null default now(),
  foreign key (project, version) references platform_core.edge_versions (project, version),
  foreign key (project, prev_version) references platform_core.edge_versions (project, version)
);
-- 4) سجل التغييرات: إلحاقي فقط (تحديث/حذف/تفريغ ممنوع بمشغّل). العمليات الفاشلة تتراجع معاملتها فلا تُسجَّل هنا (سجلّها عند المضيف).
create table if not exists platform_core.edge_log (
  id bigserial primary key, at timestamptz not null default now(), project text not null,
  action text not null check (action in ('bind', 'unbind', 'register', 'complete', 'set', 'rollback', 'purge')),
  from_version text, to_version text, actor text not null default 'host', detail jsonb not null default '{}'::jsonb
);
create or replace function platform_core._edge_log_guard() returns trigger language plpgsql as $$
begin raise exception 'edge:log_append_only: سجل الحافة إلحاقي فقط' using errcode = 'P0001'; end $$;
drop trigger if exists edge_log_no_change on platform_core.edge_log;
create trigger edge_log_no_change before update or delete on platform_core.edge_log for each row execute function platform_core._edge_log_guard();
drop trigger if exists edge_log_no_truncate on platform_core.edge_log;
create trigger edge_log_no_truncate before truncate on platform_core.edge_log for each statement execute function platform_core._edge_log_guard();

alter table platform_core.edge_config enable row level security;
alter table platform_core.edge_bind enable row level security;
alter table platform_core.edge_versions enable row level security;
alter table platform_core.edge_live enable row level security;
alter table platform_core.edge_log enable row level security;
revoke all on all tables in schema platform_core from public;
revoke all on all sequences in schema platform_core from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'anon') then revoke all on schema platform_core from anon; revoke all on all tables in schema platform_core from anon; revoke all on all sequences in schema platform_core from anon; end if;
  if exists (select from pg_roles where rolname = 'authenticated') then revoke all on schema platform_core from authenticated; revoke all on all tables in schema platform_core from authenticated; revoke all on all sequences in schema platform_core from authenticated; end if;
end $$;

-- 5) حاوية sites: علنية للقراءة عبر /object/public فقط، حد الملف 50MB. لا سياسات على storage.objects لـanon/authenticated ⇒ لا رفع/حذف/سرد منهما.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sites', 'sites', true, 52428800, null)
on conflict (id) do update set public = true, file_size_limit = 52428800;

-- 6) مساعدات داخلية (لا تُمنح لأحد)
create or replace function platform_core._edge_fail(p_name text, p_msg text) returns void language plpgsql as $$
begin raise exception 'edge:%: %', p_name, p_msg using errcode = 'P0001'; end $$;
create or replace function platform_core._edge_args(p_project text, p_version text default null) returns void language plpgsql immutable as $$
begin
  if p_project is null or p_project !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then perform platform_core._edge_fail('bad_arg', 'معرّف مشروع غير صالح'); end if;
  if p_version is not null and p_version !~ '^v[0-9a-z]{4,12}-[0-9a-f]{8}$' then perform platform_core._edge_fail('bad_arg', 'معرّف إصدار غير صالح'); end if;
end $$;
create or replace function platform_core._edge_eff_quota() returns bigint language sql stable as $$
  select floor(quota_bytes * (1 - quota_reserve))::bigint from platform_core.edge_config $$;
-- يتحقق من المخزن نفسه: بيان واحد + عدد الملفات + مجموع الأحجام مطابقة للمسجَّل، ولا ملف زائد في مجلد الإصدار.
create or replace function platform_core._edge_verify(p_project text, p_version text, p_files int, p_bytes bigint) returns void
language plpgsql stable security definer set search_path = platform_core, public, pg_temp as $$
declare c platform_core.edge_config; pref text := p_project || '/v/' || p_version || '/'; n int; sz bigint; m int;
begin
  select * into c from platform_core.edge_config;
  select count(*) filter (where name <> pref || '.deploy.json'), coalesce(sum((metadata ->> 'size')::bigint) filter (where name <> pref || '.deploy.json'), 0), count(*) filter (where name = pref || '.deploy.json')
    into n, sz, m from storage.objects where bucket_id = c.bucket and starts_with(name, pref);
  if m <> 1 or n <> p_files or sz <> p_bytes then
    perform platform_core._edge_fail('incomplete', format('ملفات الإصدار في الحاوية لا تطابق المسجَّل (بيان=%s ملفات=%s/%s بايت=%s/%s)', m, n, p_files, sz, p_bytes));
  end if;
end $$;
create or replace function platform_core._edge_src(p_project text, p_version text) returns text language sql immutable as $$ select 'core:' || p_project || ':' || p_version $$;

-- التطبيق الذرّي الوحيد لتحريك المؤشر (يستدعيه set وrollback): قفل لكل مشروع، تحقق، تحديث edge_live وsaas_sites.source بمعاملة واحدة.
create or replace function platform_core._edge_apply(p_project text, p_version text, p_expect text, p_actor text, p_action text) returns jsonb
language plpgsql security definer set search_path = platform_core, public, pg_temp as $$
declare b platform_core.edge_bind; s public.saas_sites; v platform_core.edge_versions; cur platform_core.edge_live; src text := platform_core._edge_src(p_project, p_version); nseq bigint;
begin
  perform platform_core._edge_args(p_project, p_version);
  perform pg_advisory_xact_lock(hashtextextended('edge_live:' || p_project, 0));
  select * into b from platform_core.edge_bind where project = p_project;
  if not found then perform platform_core._edge_fail('unbound', 'المشروع غير مربوط بموقع'); end if;
  select * into s from public.saas_sites where id = b.site_id for update;
  if s.id is null or not s.lifecycle_managed or s.status <> 'active' then perform platform_core._edge_fail('site_inactive', 'الموقع غير نشط أو غير مُدار'); end if;
  select * into v from platform_core.edge_versions where project = p_project and version = p_version;
  if v.version is null or v.status <> 'complete' then perform platform_core._edge_fail('not_complete', 'الإصدار غير مكتمل أو غير مسجَّل أو مُنظَّف'); end if;
  perform platform_core._edge_verify(p_project, p_version, v.files, v.bytes);
  select * into cur from platform_core.edge_live where project = p_project for update;
  if p_expect is not null and coalesce(cur.version, '') <> p_expect then perform platform_core._edge_fail('pointer_conflict', 'المؤشر تغيّر منذ قراءته'); end if;
  if cur.project is not null and cur.version = p_version then                                    -- إعادة تأكيد: يُصلح source إن عُدّل يدوياً
    update public.saas_sites set source = src, updated_at = now() where id = b.site_id and source is distinct from src;
    return jsonb_build_object('ok', true, 'version', p_version, 'previous', cur.prev_version, 'seq', cur.seq, 'unchanged', true);
  end if;
  if cur.project is null then
    insert into platform_core.edge_live (project, version, prev_version, seq) values (p_project, p_version, null, 1) returning edge_live.seq into nseq;
  else
    update platform_core.edge_live set prev_version = cur.version, version = p_version, seq = cur.seq + 1, updated_at = now() where project = p_project returning edge_live.seq into nseq;
  end if;
  update public.saas_sites set source = src, updated_at = now() where id = b.site_id;
  insert into platform_core.edge_log (project, action, from_version, to_version, actor, detail) values (p_project, p_action, cur.version, p_version, coalesce(p_actor, 'host'), jsonb_build_object('seq', nseq, 'site', b.site_id));
  return jsonb_build_object('ok', true, 'version', p_version, 'previous', cur.version, 'seq', nseq);
end $$;

-- 7) الدوال العامة (RPC) — service_role فقط
create or replace function public.core_edge_bind(p_project text, p_site uuid, p_actor text default 'host') returns jsonb
language plpgsql security definer set search_path = platform_core, public, pg_temp as $$
declare s public.saas_sites; b platform_core.edge_bind;
begin
  perform platform_core._edge_args(p_project);
  perform pg_advisory_xact_lock(hashtextextended('edge_live:' || p_project, 0));
  select * into b from platform_core.edge_bind where project = p_project;
  if found then
    if b.site_id = p_site then return jsonb_build_object('ok', true, 'unchanged', true); end if;
    perform platform_core._edge_fail('already_bound', 'المشروع مربوط بموقع آخر');
  end if;
  select * into s from public.saas_sites where id = p_site for update;
  if s.id is null or s.status <> 'active' or not s.lifecycle_managed then perform platform_core._edge_fail('site_inactive', 'الموقع غير موجود أو غير نشط أو غير مُدار (أليسوم لا يُربط)'); end if;
  if exists (select 1 from platform_core.edge_bind where site_id = p_site) then perform platform_core._edge_fail('site_taken', 'الموقع مربوط بمشروع آخر'); end if;
  if s.source is not null and s.source !~ '^sb:[0-9a-f-]{36}$' then perform platform_core._edge_fail('legacy_source_unsupported', 'مصدر الموقع الحالي غير قابل للاستعادة'); end if;
  insert into platform_core.edge_bind (project, site_id, legacy_source) values (p_project, p_site, s.source);
  insert into platform_core.edge_log (project, action, actor, detail) values (p_project, 'bind', coalesce(p_actor, 'host'), jsonb_build_object('site', p_site, 'legacy_source', s.source));
  return jsonb_build_object('ok', true, 'legacy_source', s.source);
end $$;

create or replace function public.core_edge_unbind(p_project text, p_actor text default 'host') returns jsonb
language plpgsql security definer set search_path = platform_core, public, pg_temp as $$
declare b platform_core.edge_bind; cur platform_core.edge_live;
begin
  perform platform_core._edge_args(p_project);
  perform pg_advisory_xact_lock(hashtextextended('edge_live:' || p_project, 0));
  select * into b from platform_core.edge_bind where project = p_project;
  if not found then perform platform_core._edge_fail('unbound', 'المشروع غير مربوط'); end if;
  select * into cur from platform_core.edge_live where project = p_project;
  update public.saas_sites set source = b.legacy_source, updated_at = now() where id = b.site_id and source like 'core:' || p_project || ':%';   -- لا نمسّ source غير تابع لنا
  delete from platform_core.edge_live where project = p_project;
  delete from platform_core.edge_bind where project = p_project;
  insert into platform_core.edge_log (project, action, from_version, actor, detail) values (p_project, 'unbind', cur.version, coalesce(p_actor, 'host'), jsonb_build_object('restored_source', b.legacy_source, 'site', b.site_id));
  return jsonb_build_object('ok', true, 'restored_source', b.legacy_source);
end $$;

create or replace function public.core_edge_register(p_project text, p_version text, p_files int, p_bytes bigint, p_max_file bigint, p_manifest_sha text) returns jsonb
language plpgsql security definer set search_path = platform_core, public, pg_temp as $$
declare c platform_core.edge_config; v platform_core.edge_versions; used bigint; eff bigint;
begin
  perform platform_core._edge_args(p_project, p_version);
  if p_files is null or p_files < 0 or p_bytes is null or p_bytes < 0 or p_max_file is null or p_max_file < 0 or p_max_file > p_bytes or p_manifest_sha is null or p_manifest_sha !~ '^[0-9a-f]{64}$' then
    perform platform_core._edge_fail('bad_arg', 'بيانات تسجيل الإصدار غير صالحة');
  end if;
  select * into c from platform_core.edge_config;
  if p_max_file > c.max_file_bytes then perform platform_core._edge_fail('file_too_large', format('ملف يتجاوز الحد %s بايت', c.max_file_bytes)); end if;
  perform pg_advisory_xact_lock(hashtextextended('edge_quota', 0));                                -- تسلسل فحص الحصة عالمياً
  select * into v from platform_core.edge_versions where project = p_project and version = p_version for update;
  if v.version is not null and v.status = 'complete' then
    if v.manifest_sha <> p_manifest_sha then perform platform_core._edge_fail('version_conflict', 'الإصدار موجود بمحتوى مختلف'); end if;
    return jsonb_build_object('status', 'complete', 'already', true);
  end if;
  select coalesce(sum(bytes), 0) into used from platform_core.edge_versions where status <> 'purged' and not (project = p_project and version = p_version);
  eff := platform_core._edge_eff_quota();
  if used + p_bytes > eff then perform platform_core._edge_fail('quota_exceeded', format('الحصة لا تكفي: مستعمل %s + مطلوب %s > المتاح %s', used, p_bytes, eff)); end if;
  insert into platform_core.edge_versions (project, version, status, files, bytes, max_file, manifest_sha) values (p_project, p_version, 'publishing', p_files, p_bytes, p_max_file, p_manifest_sha)
  on conflict (project, version) do update set status = 'publishing', files = excluded.files, bytes = excluded.bytes, max_file = excluded.max_file, manifest_sha = excluded.manifest_sha, purged_at = null, completed_at = null;
  insert into platform_core.edge_log (project, action, to_version, detail) values (p_project, 'register', p_version, jsonb_build_object('files', p_files, 'bytes', p_bytes));
  return jsonb_build_object('status', 'publishing', 'already', false);
end $$;

create or replace function public.core_edge_complete(p_project text, p_version text) returns jsonb
language plpgsql security definer set search_path = platform_core, public, pg_temp as $$
declare v platform_core.edge_versions;
begin
  perform platform_core._edge_args(p_project, p_version);
  perform pg_advisory_xact_lock(hashtextextended('edge_live:' || p_project, 0));
  select * into v from platform_core.edge_versions where project = p_project and version = p_version for update;
  if v.version is null or v.status = 'purged' then perform platform_core._edge_fail('not_complete', 'إصدار غير مسجَّل أو مُنظَّف'); end if;
  perform platform_core._edge_verify(p_project, p_version, v.files, v.bytes);
  if v.status <> 'complete' then
    update platform_core.edge_versions set status = 'complete', completed_at = now() where project = p_project and version = p_version;
    insert into platform_core.edge_log (project, action, to_version) values (p_project, 'complete', p_version);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.core_get_live(p_project text) returns jsonb
language plpgsql stable security definer set search_path = platform_core, public, pg_temp as $$
declare l platform_core.edge_live;
begin
  perform platform_core._edge_args(p_project);
  select * into l from platform_core.edge_live where project = p_project;
  if not found then return null; end if;
  return jsonb_build_object('version', l.version, 'previous', l.prev_version, 'seq', l.seq, 'source', platform_core._edge_src(p_project, l.version));
end $$;

create or replace function public.core_set_live(p_project text, p_version text, p_expect text default null, p_actor text default 'host') returns jsonb
language sql security definer set search_path = platform_core, public, pg_temp as $$ select platform_core._edge_apply(p_project, p_version, p_expect, p_actor, 'set') $$;

create or replace function public.core_rollback_live(p_project text, p_to text default null, p_actor text default 'host') returns jsonb
language plpgsql security definer set search_path = platform_core, public, pg_temp as $$
declare cur platform_core.edge_live; target text;
begin
  perform platform_core._edge_args(p_project, p_to);
  perform pg_advisory_xact_lock(hashtextextended('edge_live:' || p_project, 0));
  select * into cur from platform_core.edge_live where project = p_project;
  if not found then perform platform_core._edge_fail('unbound', 'لا إصدار مفعّل لهذا المشروع'); end if;
  target := coalesce(p_to, cur.prev_version);
  if target is null then perform platform_core._edge_fail('no_previous', 'لا إصدار سابق للتراجع إليه'); end if;
  return platform_core._edge_apply(p_project, target, null, p_actor, 'rollback');
end $$;

create or replace function public.core_edge_purge(p_project text, p_version text, p_actor text default 'host') returns jsonb
language plpgsql security definer set search_path = platform_core, public, pg_temp as $$
declare cur platform_core.edge_live; v platform_core.edge_versions;
begin
  perform platform_core._edge_args(p_project, p_version);
  perform pg_advisory_xact_lock(hashtextextended('edge_live:' || p_project, 0));
  select * into v from platform_core.edge_versions where project = p_project and version = p_version for update;
  if v.version is null or v.status = 'purged' then return jsonb_build_object('ok', true, 'unchanged', true); end if;
  select * into cur from platform_core.edge_live where project = p_project;
  if cur.project is not null and (cur.version = p_version or cur.prev_version = p_version) then perform platform_core._edge_fail('protected', 'إصدار مفعّل أو سابق مباشر لا يُنظَّف'); end if;
  update platform_core.edge_versions set status = 'purged', purged_at = now() where project = p_project and version = p_version;
  insert into platform_core.edge_log (project, action, to_version, actor) values (p_project, 'purge', p_version, coalesce(p_actor, 'host'));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.core_edge_usage() returns jsonb
language sql stable security definer set search_path = platform_core, public, pg_temp as $$
  select jsonb_build_object('bytes', coalesce(sum(bytes), 0), 'versions', count(*), 'quota', platform_core._edge_eff_quota()) from platform_core.edge_versions where status <> 'purged' $$;

create or replace function public.core_edge_history(p_project text, p_limit int default 50) returns jsonb
language sql stable security definer set search_path = platform_core, public, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc), '[]'::jsonb) from (select id, at, action, from_version, to_version, actor, detail from platform_core.edge_log where project = p_project order by id desc limit least(greatest(coalesce(p_limit, 50), 1), 500)) x $$;

-- 8) الصلاحيات: لا أحد غير service_role. (إعدادات Supabase الافتراضية تمنح EXECUTE لـanon/authenticated على دوال public فنسحبها صراحةً.)
revoke all on function platform_core._edge_fail(text, text), platform_core._edge_args(text, text), platform_core._edge_eff_quota(), platform_core._edge_verify(text, text, int, bigint),
  platform_core._edge_src(text, text), platform_core._edge_apply(text, text, text, text, text), platform_core._edge_log_guard() from public;
revoke all on function public.core_edge_bind(text, uuid, text), public.core_edge_unbind(text, text), public.core_edge_register(text, text, int, bigint, bigint, text),
  public.core_edge_complete(text, text), public.core_get_live(text), public.core_set_live(text, text, text, text), public.core_rollback_live(text, text, text),
  public.core_edge_purge(text, text, text), public.core_edge_usage(), public.core_edge_history(text, int) from public, anon, authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    grant execute on function public.core_edge_bind(text, uuid, text), public.core_edge_unbind(text, text), public.core_edge_register(text, text, int, bigint, bigint, text),
      public.core_edge_complete(text, text), public.core_get_live(text), public.core_set_live(text, text, text, text), public.core_rollback_live(text, text, text),
      public.core_edge_purge(text, text, text), public.core_edge_usage(), public.core_edge_history(text, int) to service_role;
  end if;
end $$;
