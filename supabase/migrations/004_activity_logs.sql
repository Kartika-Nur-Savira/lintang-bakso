create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  actor_email text,
  actor_role text,
  action text not null,
  entity_type text not null default 'account',
  description text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_logs_created_at
  on public.activity_logs (created_at desc);

alter table public.activity_logs enable row level security;

-- Sesuaikan policy ini jika di 003_rls_policies.sql kamu memakai helper role/owner khusus.
drop policy if exists "activity_logs_select_authenticated" on public.activity_logs;
create policy "activity_logs_select_authenticated"
  on public.activity_logs
  for select
  to authenticated
  using (true);
