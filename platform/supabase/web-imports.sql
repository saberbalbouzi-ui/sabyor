-- SABYOR Web — استيراد WordPress على دالة Edge «web»: سجلات الاستيراد + حاوية الحزم المولَّدة. لا يمسّ جداول المنصة القائمة.
create table if not exists public.web_wp_imports (
  id text primary key,                         -- «projectId:wpXXXXXXXXXXXX»
  project text not null references public.web_projects(id) on delete cascade,
  owner uuid not null references auth.users(id) on delete cascade,
  rec jsonb not null,
  created_at timestamptz not null default now());
create index if not exists web_wp_imports_project_idx on public.web_wp_imports(project, created_at desc);
alter table public.web_wp_imports enable row level security;                     -- بلا سياسات: مفتاح الخدمة فقط
revoke all on public.web_wp_imports from anon, authenticated;
grant select, insert, update, delete on public.web_wp_imports to service_role;
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
 values ('web-imports','web-imports',false,26214400,array['application/zip','application/json']) on conflict (id) do nothing;
