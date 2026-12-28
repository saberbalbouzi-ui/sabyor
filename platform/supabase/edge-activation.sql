-- SABYOR Edge Activation v2 (مراجعة أمنية) — تخزين خاص + نشر ذرّي مرتبط بالسجل + حراسة بالقاعدة + مؤشر + تراجع + سجل.
-- ⚠ مُعدّ للمراجعة فقط: لا يُطبَّق على أي مشروع Supabase قبل قرار المالك المستقل (EG1 في EDGE-ACTIVATION-GATE.md).
-- يُطبَّق على مشروع SABYOR الجديد فقط (يحتاج public.saas_sites وtenancy-core.sql). idempotent. لا يعدّل أي جدول أو صف قائم،
-- ولا يغيّر source أي موقع حتى استدعاء core_set_live لمقبض رُبط صراحةً بـ core_edge_bind. أليسوم (lifecycle_managed=false) لا يمكن ربطه.
-- المعمارية المختارة: حاوية «sites» واحدة **خاصة** (public=false). الكتابة والحذف بمفتاح الخدمة فقط وتحرسهما قاعدة البيانات نفسها (مشغّل على storage.objects).
--   القراءة لـanon (الموزّع) عبر /object/authenticated بسياسة RLS تسمح فقط بكائنات إصدار حالته 'published' لمشروع مربوط.
--   دورة الحياة: staging (خاص، رفع) ← staged (خاص، تحقق) ← published (يُقرأ؛ يحدث في معاملة التفعيل نفسها مع تحريك المؤشر) ← purged.
--   لا نسخ ولا حاوية ثانية: النشر = تغيير حالة في السجل ضمن معاملة واحدة مع المؤشر ⇒ لا إصدار جزئي مرئياً ولا إصدار غير منشور مقروءاً ولو عُرف مساره.
-- البادئة الرسمية الوحيدة المكتوبة في saas_sites.source:  core:<project>:<version>.   التراجع: edge-activation-rollback.sql (يعيد source القديم).
-- كل الدوال SECURITY DEFINER ولا تُنفَّذ إلا بمفتاح service_role (يحمله مضيف البناء فقط)، عدا edge_object_readable لـanon (تُستعمل بالسياسة فقط).
-- أخطاؤها: RAISE 'edge:<name>: …' (P0001) لتحويلها في JS. الملف كله معاملة واحدة: أي فشل (مثلاً صلاحية مشغّل storage.objects) يتراجع بالكامل.

begin;

create schema if not exists platform_core;
revoke all on schema platform_core from public;

-- 0) الإعداد (صف واحد). الحصة 1GB للمشروع كله وتتشاركها وسائط وملفات أخرى ⇒ نحجز 25% افتراضياً. لا قيمة هنا سرّية.
create table if not exists platform_core.edge_config (
  id boolean primary key default true check (id),
  bucket text not null default 'sites' check (bucket = 'sites'),                                   -- ثابت: السياسة والمشغّل مرتبطان بالاسم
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
-- 2) سجل الإصدارات (مصدر الحقيقة لكل ما يُقرأ ويُكتب): staging (خاص، رفع) ← staged (خاص، تحقق من المخزن) ← published (مقروء؛ يحدث عند أول تفعيل) ← purged.
--    لا يُوجَّه مؤشر إلى إصدار غير staged/published، ويُعاد التحقق من المخزن نفسه عند كل تفعيل.
create table if not exists platform_core.edge_versions (
  project text not null check (project ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  version text not null check (version ~ '^v[0-9a-z]{4,12}-[0-9a-f]{8}$'),
  status text not null default 'staging' check (status in ('staging', 'staged', 'published', 'purged')),
  files int not null check (files >= 0), bytes bigint not null check (bytes >= 0), max_file bigint not null check (max_file >= 0),
  manifest_sha text not null check (manifest_sha ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(), completed_at timestamptz, published_at timestamptz, purged_at timestamptz,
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
  action text not null check (action in ('bind', 'unbind', 'register', 'complete', 'set', 'rollback', 'purge')),   -- 'set' = تفعيل + نشر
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

-- 5) حاوية sites: **خاصة** (لا /object/public أبداً)، حد الملف 50MB. القراءة لـanon بسياسة مرتبطة بالسجل (انظر 9)؛ الكتابة/الحذف بمفتاح الخدمة وتحرسهما قاعدة البيانات (انظر 10).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sites', 'sites', false, 52428800, null)
on conflict (id) do update set public = false, file_size_limit = 52428800;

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
declare c platform_core.edge_config; pref text := p_project || '/v/' || p_version || '/'; n int; sz bigint; m int; bad_n int;
begin
  select * into c from platform_core.edge_config;
  select count(*) filter (where name <> pref || '.deploy.json'), coalesce(sum((metadata ->> 'size')::bigint) filter (where name <> pref || '.deploy.json'), 0), count(*) filter (where name = pref || '.deploy.json')
    into n, sz, m from storage.objects where bucket_id = c.bucket and starts_with(name, pref);
  select count(*) into bad_n from storage.objects where bucket_id = c.bucket and starts_with(name, pref) and platform_core._edge_ref(name) is null;
  if bad_n > 0 then perform platform_core._edge_fail('incomplete', 'أسماء كائنات غير صالحة داخل مجلد الإصدار'); end if;
  if m <> 1 or n <> p_files or sz <> p_bytes then
    perform platform_core._edge_fail('incomplete', format('ملفات الإصدار في الحاوية لا تطابق المسجَّل (بيان=%s ملفات=%s/%s بايت=%s/%s)', m, n, p_files, sz, p_bytes));
  end if;
end $$;
create or replace function platform_core._edge_src(p_project text, p_version text) returns text language sql immutable as $$ select 'core:' || p_project || ':' || p_version $$;

-- يحلّل اسم كائن في حاوية sites إلى [project, version, path] أو null. الشكل الوحيد المقبول: <project>/v/<version>/<path> (مسار نظيف: بلا .. ولا // ولا \ ولا محارف تحكم).
create or replace function platform_core._edge_ref(p_name text) returns text[] language plpgsql immutable as $$
declare m text[];
begin
  if p_name is null or length(p_name) > 700 then return null; end if;
  m := regexp_match(p_name, '^([a-z0-9][a-z0-9-]{1,38}[a-z0-9])/v/(v[0-9a-z]{4,12}-[0-9a-f]{8})/(.+)$');
  if m is null then return null; end if;
  if m[3] ~ '(^|/)\.\.?(/|$)' or m[3] ~ '//' or m[3] ~ '/$' or m[3] ~ '[\\\x01-\x1f\x7f]' then return null; end if;
  return m;
end $$;

-- هل يُقرأ هذا الكائن علناً؟ فقط إن كان إصداره published لمشروع مربوط. تستعملها سياسة anon على storage.objects (9).
create or replace function platform_core.edge_object_readable(p_name text) returns boolean
language plpgsql stable security definer set search_path = platform_core, public, pg_temp as $$
declare r text[] := platform_core._edge_ref(p_name);
begin
  if r is null then return false; end if;
  return exists (select 1 from platform_core.edge_versions v join platform_core.edge_bind b on b.project = v.project
                  where v.project = r[1] and v.version = r[2] and v.status = 'published');
end $$;

-- حارس على edge_versions: إصدار مفعّل أو سابق مباشر لا يخرج من published بأي وسيلة (حتى UPDATE مباشر)، ولا ينزل إصدار من purged/staged إلى الأعلى بلا مسار.
create or replace function platform_core._edge_versions_guard() returns trigger language plpgsql set search_path = platform_core, public, pg_temp as $$
begin
  if tg_op = 'DELETE' then perform platform_core._edge_fail('protected', 'لا يُحذف صف إصدار (استعمل purge)'); end if;
  if old.status = 'published' and new.status <> 'published'
     and exists (select 1 from platform_core.edge_live l where l.project = old.project and (l.version = old.version or l.prev_version = old.version)) then
    perform platform_core._edge_fail('protected', 'إصدار مفعّل أو سابق مباشر لا يُلغى نشره ولا يُنظَّف');
  end if;
  if new.project is distinct from old.project or new.version is distinct from old.version then perform platform_core._edge_fail('protected', 'لا يُعاد تعريف مفتاح الإصدار'); end if;
  return new;
end $$;
drop trigger if exists edge_versions_guard on platform_core.edge_versions;
create trigger edge_versions_guard before update or delete on platform_core.edge_versions for each row execute function platform_core._edge_versions_guard();

-- التطبيق الذرّي الوحيد لتحريك المؤشر ونشر الإصدار (يستدعيه set وrollback): قفل لكل مشروع، تحقق من الهوية والإصدار والمخزن، ثم — بمعاملة واحدة —
-- (أ) status ← published إن لزم، (ب) تحديث edge_live، (ج) تحديث saas_sites.source. أي فشل يتراجع بالكامل فلا يظهر شيء ولا يتغيّر المؤشر.
-- set: يقبل staged أو published. rollback: يقبل published فقط (إصدار نُشر سابقاً)؛ لا يُكشف إصدار لم يُنشر من قبل.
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
  select * into v from platform_core.edge_versions where project = p_project and version = p_version for update;
  if v.version is null or v.status not in ('staged', 'published') then perform platform_core._edge_fail('not_complete', 'الإصدار غير مكتمل أو غير مسجَّل أو مُنظَّف'); end if;
  if p_action = 'rollback' and v.status <> 'published' then perform platform_core._edge_fail('not_published', 'التراجع لا يكون إلا إلى إصدار نُشر سابقاً'); end if;
  perform platform_core._edge_verify(p_project, p_version, v.files, v.bytes);
  select * into cur from platform_core.edge_live where project = p_project for update;
  if p_expect is not null and coalesce(cur.version, '') <> p_expect then perform platform_core._edge_fail('pointer_conflict', 'المؤشر تغيّر منذ قراءته'); end if;
  if cur.project is not null and cur.version = p_version then                                    -- إعادة تأكيد: يُصلح source إن عُدّل يدوياً
    update public.saas_sites set source = src, updated_at = now() where id = b.site_id and source is distinct from src;
    return jsonb_build_object('ok', true, 'version', p_version, 'previous', cur.prev_version, 'seq', cur.seq, 'unchanged', true);
  end if;
  update platform_core.edge_versions set status = 'published', published_at = coalesce(published_at, now()) where project = p_project and version = p_version and status <> 'published';
  if cur.project is null then
    insert into platform_core.edge_live (project, version, prev_version, seq) values (p_project, p_version, null, 1) returning edge_live.seq into nseq;
  else
    update platform_core.edge_live set prev_version = cur.version, version = p_version, seq = cur.seq + 1, updated_at = now() where project = p_project returning edge_live.seq into nseq;
  end if;
  update public.saas_sites set source = src, updated_at = now() where id = b.site_id;
  insert into platform_core.edge_log (project, action, from_version, to_version, actor, detail) values (p_project, p_action, cur.version, p_version, coalesce(p_actor, 'host'), jsonb_build_object('seq', nseq, 'site', b.site_id, 'was', v.status));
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
  update platform_core.edge_versions set status = 'staged' where project = p_project and status = 'published';     -- ينتهي النشر مع الربط: لا شيء يبقى مقروءاً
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
  if not exists (select 1 from platform_core.edge_bind where project = p_project) then perform platform_core._edge_fail('unbound', 'المشروع غير مربوط بموقع: لا تسجيل إصدارات لمشروع بلا مالك'); end if;
  perform pg_advisory_xact_lock(hashtextextended('edge_quota', 0));                                -- تسلسل فحص الحصة عالمياً
  select * into v from platform_core.edge_versions where project = p_project and version = p_version for update;
  if v.version is not null and v.status in ('staged', 'published') then
    if v.manifest_sha <> p_manifest_sha then perform platform_core._edge_fail('version_conflict', 'الإصدار موجود بمحتوى مختلف'); end if;
    return jsonb_build_object('status', v.status, 'already', true);
  end if;
  select coalesce(sum(bytes), 0) into used from platform_core.edge_versions where status <> 'purged' and not (project = p_project and version = p_version);
  eff := platform_core._edge_eff_quota();
  if used + p_bytes > eff then perform platform_core._edge_fail('quota_exceeded', format('الحصة لا تكفي: مستعمل %s + مطلوب %s > المتاح %s', used, p_bytes, eff)); end if;
  insert into platform_core.edge_versions (project, version, status, files, bytes, max_file, manifest_sha) values (p_project, p_version, 'staging', p_files, p_bytes, p_max_file, p_manifest_sha)
  on conflict (project, version) do update set status = 'staging', files = excluded.files, bytes = excluded.bytes, max_file = excluded.max_file, manifest_sha = excluded.manifest_sha, purged_at = null, completed_at = null, published_at = null;
  insert into platform_core.edge_log (project, action, to_version, detail) values (p_project, 'register', p_version, jsonb_build_object('files', p_files, 'bytes', p_bytes));
  return jsonb_build_object('status', 'staging', 'already', false);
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
  if v.status = 'staging' then      -- يبقى خاصاً: staged لا يُقرأ علناً ولا يُنشَر إلا بالتفعيل (core_set_live)
    update platform_core.edge_versions set status = 'staged', completed_at = now() where project = p_project and version = p_version;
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

-- التنظيف: القاعدة تقرّر ما يُحذف. تُعلّم الإصدار purged (فيتوقف عن القراءة فوراً)، وتعيد قائمة كائناته الفعلية في الحاوية (مجلد هذا الإصدار بالضبط)؛
-- المضيف يحذف تلك الأسماء فقط، والمشغّل (10) لا يسمح بحذف كائن إلا لإصدار purged. إعادة الاستدعاء تعيد ما تبقى (استئناف بعد فشل الحذف).
create or replace function public.core_edge_purge(p_project text, p_version text, p_actor text default 'host') returns jsonb
language plpgsql security definer set search_path = platform_core, public, pg_temp as $$
declare cur platform_core.edge_live; v platform_core.edge_versions; objs jsonb; pref text := p_project || '/v/' || p_version || '/';
begin
  perform platform_core._edge_args(p_project, p_version);
  perform pg_advisory_xact_lock(hashtextextended('edge_live:' || p_project, 0));
  select * into v from platform_core.edge_versions where project = p_project and version = p_version for update;
  if v.version is null then return jsonb_build_object('ok', true, 'unchanged', true, 'objects', '[]'::jsonb); end if;
  select * into cur from platform_core.edge_live where project = p_project;
  if cur.project is not null and (cur.version = p_version or cur.prev_version = p_version) then perform platform_core._edge_fail('protected', 'إصدار مفعّل أو سابق مباشر لا يُنظَّف'); end if;
  if v.status <> 'purged' then
    update platform_core.edge_versions set status = 'purged', purged_at = now() where project = p_project and version = p_version;
    insert into platform_core.edge_log (project, action, to_version, actor) values (p_project, 'purge', p_version, coalesce(p_actor, 'host'));
  end if;
  select coalesce(jsonb_agg(name order by name), '[]'::jsonb) into objs from storage.objects where bucket_id = 'sites' and starts_with(name, pref);
  return jsonb_build_object('ok', true, 'unchanged', v.status = 'purged', 'objects', objs);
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

-- 9) قراءة anon (الموزّع) من الحاوية الخاصة: سياسة RLS واحدة مرتبطة بالسجل. بدونها (أو لإصدار غير published) لا يُقرأ شيء حتى لو عُرف المسار الكامل.
--    الموزّع يقرأ عبر /storage/v1/object/authenticated/sites/<project>/v/<version>/<path> بمفتاح anon (لا مفتاح خدمة في الموزّع).
drop policy if exists edge_sites_anon_read on storage.objects;
create policy edge_sites_anon_read on storage.objects for select to anon using (bucket_id = 'sites' and platform_core.edge_object_readable(name));
grant usage on schema platform_core to anon;
grant execute on function platform_core.edge_object_readable(text) to anon;

-- 10) حارس الكتابة والحذف على storage.objects (يسري على service_role أيضاً لأن المشغّلات لا تتجاوزها RLS):
--     - الاسم الوحيد المقبول <project>/v/<version>/<path> نظيف؛ الإدخال/تعديل المحتوى فقط في إصدار مسجَّل حالته staging ⇒ الإصدارات staged/published/purged غير قابلة للكتابة ولا الاستبدال،
--       ولا كتابة لمشروع/إصدار غير مسجَّل، ولا تجاوز لأكبر ملف مسجَّل.
--     - لا نقل ولا إعادة تسمية. الحذف فقط لإصدار purged (أو غير مسجَّل أصلاً/اسم غير صالح = بقايا) ⇒ لا يمكن حذف كائنات إصدار منشور أو محمي بأي استدعاء.
create or replace function platform_core._edge_object_guard() returns trigger language plpgsql security definer set search_path = platform_core, public, pg_temp as $$
declare nm text; r text[]; v platform_core.edge_versions; osz bigint;
begin
  if tg_op = 'INSERT' then
    if new.bucket_id is distinct from 'sites' then return new; end if; nm := new.name;
  elsif tg_op = 'UPDATE' then
    if old.bucket_id is distinct from 'sites' and new.bucket_id is distinct from 'sites' then return new; end if;
    if old.bucket_id is distinct from new.bucket_id or old.name is distinct from new.name then perform platform_core._edge_fail('object_move_forbidden', 'لا نقل ولا إعادة تسمية لكائنات الحافة'); end if;
    nm := new.name;
  else
    if old.bucket_id is distinct from 'sites' then return old; end if; nm := old.name;
  end if;
  r := platform_core._edge_ref(nm);
  if tg_op = 'DELETE' then
    if r is null then return old; end if;                                                          -- بقايا باسم غير صالح: يجوز حذفها
    select * into v from platform_core.edge_versions where project = r[1] and version = r[2];
    if v.version is null or v.status = 'purged' then return old; end if;
    perform platform_core._edge_fail('object_delete_forbidden', format('لا يُحذف كائن إصدار غير مُنظَّف (%s/%s status=%s): استعمل core_edge_purge', r[1], r[2], v.status));
  end if;
  if r is null then perform platform_core._edge_fail('object_path_invalid', 'اسم كائن غير صالح لحاوية الحافة'); end if;
  select * into v from platform_core.edge_versions where project = r[1] and version = r[2];
  if tg_op = 'UPDATE' and (new.metadata ->> 'eTag') is not distinct from (old.metadata ->> 'eTag') and (new.metadata ->> 'size') is not distinct from (old.metadata ->> 'size') then
    return new;                                                                                    -- تحديثات وصفية لا تمسّ المحتوى (مثل آخر وصول)
  end if;
  if v.version is null or v.status <> 'staging' then
    perform platform_core._edge_fail('object_not_staging', format('الكتابة مسموحة فقط داخل إصدار مسجَّل في مرحلة staging (%s/%s: %s)', r[1], r[2], coalesce(v.status, 'غير مسجَّل')));
  end if;
  osz := nullif(new.metadata ->> 'size', '')::bigint;
  -- البيان خارج حساب الحجم المسجَّل (حدّه حدّ الحاوية 50MB)
  if r[3] <> '.deploy.json' and osz is not null and osz > v.max_file then perform platform_core._edge_fail('object_exceeds_declared', format('حجم الكائن %s يتجاوز أكبر ملف مسجَّل %s', osz, v.max_file)); end if;
  return new;
end $$;
drop trigger if exists edge_object_guard on storage.objects;
create trigger edge_object_guard before insert or update or delete on storage.objects for each row execute function platform_core._edge_object_guard();

revoke all on function platform_core._edge_ref(text), platform_core._edge_versions_guard(), platform_core._edge_object_guard() from public;
revoke all on function platform_core.edge_object_readable(text) from public;
grant execute on function platform_core.edge_object_readable(text) to anon;

commit;
