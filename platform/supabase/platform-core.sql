-- SABYOR Platform Core — حالة المحرّكات (إضافي بحت، لا يلمس أي جدول قائم).
-- يُطبَّق على مشروع Supabase الجديد (SABYOR) بقرار تشغيلي مستقل؛ لا يُطبَّق تلقائياً من أي مسار.
-- الأمان: RLS مفعّل، لا سياسات لـanon/authenticated، والمنح لـservice_role فقط (الخادم). التراجع: platform-core-rollback.sql
create schema if not exists platform_core;
create table if not exists platform_core.state (
  ns         text  not null check (char_length(ns) between 1 and 81 and ns ~ '^[a-z][a-z0-9_:.-]*$'),
  key        text  not null check (char_length(key) between 1 and 300 and key ~ '^[A-Za-z0-9_:.@/+=-]+$'),
  value      jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (ns, key)
);
create sequence if not exists platform_core.seq;
alter table platform_core.state enable row level security;
alter table platform_core.state force row level security;
revoke all on schema platform_core from public;
revoke all on all tables in schema platform_core from public;
revoke all on all sequences in schema platform_core from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'anon') then revoke all on schema platform_core from anon; revoke all on all tables in schema platform_core from anon; end if;
  if exists (select from pg_roles where rolname = 'authenticated') then revoke all on schema platform_core from authenticated; revoke all on all tables in schema platform_core from authenticated; end if;
  if exists (select from pg_roles where rolname = 'service_role') then
    grant usage on schema platform_core to service_role;
    grant select, insert, update, delete on platform_core.state to service_role;
    grant usage, select on sequence platform_core.seq to service_role;
    if not exists (select from pg_policies where schemaname='platform_core' and tablename='state' and policyname='service_all') then
      create policy service_all on platform_core.state for all to service_role using (true) with check (true);
    end if;
  end if;
end $$;
