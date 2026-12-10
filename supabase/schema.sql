-- Been There: database and photo storage for syncing between devices.
-- Run this once in your Supabase project: Dashboard → SQL Editor → New query → paste → Run.

-- Every place, trail and state visit is one row. The entry itself is stored as JSON
-- so the app can add fields later without a database change.
create table if not exists public.visits (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id         text        not null,
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- Row Level Security: each signed-in person can only see and change their own rows.
alter table public.visits enable row level security;

drop policy if exists "Read own visits" on public.visits;
create policy "Read own visits" on public.visits
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "Add own visits" on public.visits;
create policy "Add own visits" on public.visits
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "Change own visits" on public.visits;
create policy "Change own visits" on public.visits
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Delete own visits" on public.visits;
create policy "Delete own visits" on public.visits
  for delete to authenticated using (auth.uid() = user_id);

-- Photos live in a private bucket, in a folder named after the user's id.
insert into storage.buckets (id, name, public)
values ('photos', 'photos', false)
on conflict (id) do nothing;

drop policy if exists "Read own photos" on storage.objects;
create policy "Read own photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Upload own photos" on storage.objects;
create policy "Upload own photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Delete own photos" on storage.objects;
create policy "Delete own photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
