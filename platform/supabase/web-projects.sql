-- SABYOR Web: مشاريع محرّر المواقع (حفظ ونشر بلا خادم). إضافي بالكامل؛ لا يمسّ أي جدول قائم.
-- الكتابة حصراً من دالة Edge «web» بمفتاح الخدمة (تتحقق وتنقّي)؛ لا سياسة تعطي authenticated أي وصول مباشر.
create table if not exists public.web_projects (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{2,62}$'),
  site_id uuid not null unique references public.saas_sites(id) on delete cascade,
  owner uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  rec jsonb,                                   -- سجل المحرّك الكامل (مستند+تاريخ+لقطات+نشرات)؛ null = مشروع بلا موقع بعد
  ver integer not null default 0,              -- تزامن متفائل عبر الأيزولات: كل حفظ يشترط ver المقروء
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists web_projects_owner_idx on public.web_projects(owner);
alter table public.web_projects enable row level security;
revoke all on public.web_projects from anon, authenticated;
grant select, insert, update, delete on public.web_projects to service_role;     -- لا منح تلقائي لجداول جديدة في هذا المشروع

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('web-media', 'web-media', false, 5242880, array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do nothing;
