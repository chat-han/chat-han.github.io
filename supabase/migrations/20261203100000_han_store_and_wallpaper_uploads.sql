create table if not exists public.han_desktop_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  background_key text not null default 'default',
  background_path text,
  startup_apps text[] not null default array['welcome']::text[],
  pinned_apps text[] not null default array['ai','write','code','research','files','settings','account','store','admin']::text[],
  desktop_positions jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.han_desktop_preferences enable row level security;
drop policy if exists "Users manage their Han desktop preferences" on public.han_desktop_preferences;
create policy "Users manage their Han desktop preferences" on public.han_desktop_preferences
for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
grant select,insert,update,delete on public.han_desktop_preferences to authenticated;


create table if not exists public.han_account_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_path text,
  updated_at timestamptz not null default now()
);
alter table public.han_account_profiles enable row level security;
drop policy if exists "Users manage their Han account profile" on public.han_account_profiles;
create policy "Users manage their Han account profile" on public.han_account_profiles
for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
grant select,insert,update,delete on public.han_account_profiles to authenticated;

create table if not exists public.han_store_apps (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 60),
  description text not null check (char_length(description) between 10 and 500),
  version text not null default '1.0.0' check (char_length(version) between 1 and 20),
  source_code text not null check (char_length(source_code) between 1 and 120000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  review_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists han_store_apps_status_created_idx on public.han_store_apps(status,created_at desc);
create index if not exists han_store_apps_owner_created_idx on public.han_store_apps(owner_id,created_at desc);
alter table public.han_store_apps enable row level security;
drop policy if exists "Anyone can view approved Han Store apps" on public.han_store_apps;
create policy "Anyone can view approved Han Store apps" on public.han_store_apps
for select to anon,authenticated using (
  status='approved'
  or owner_id=auth.uid()
  or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','co_owner','admin'))
);
drop policy if exists "Users submit their own Han Store apps" on public.han_store_apps;
create policy "Users submit their own Han Store apps" on public.han_store_apps
for insert to authenticated with check (owner_id=auth.uid() and status='pending');
drop policy if exists "Han admins review Store apps" on public.han_store_apps;
create policy "Han admins review Store apps" on public.han_store_apps
for update to authenticated using (
  exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','co_owner','admin'))
) with check (
  exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','co_owner','admin'))
);
drop policy if exists "Han admins remove Store apps" on public.han_store_apps;
create policy "Han admins remove Store apps" on public.han_store_apps
for delete to authenticated using (
  exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','co_owner','admin'))
);
grant select on public.han_store_apps to anon,authenticated;
grant insert,update,delete on public.han_store_apps to authenticated;

alter table public.han_desktop_preferences alter column pinned_apps set default array['ai','write','code','research','files','settings','account','store','admin']::text[];

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('han-user-assets','han-user-assets',true,15728640,array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public=true,file_size_limit=15728640,allowed_mime_types=array['image/png','image/jpeg','image/webp'];
drop policy if exists "Han user assets are publicly viewable" on storage.objects;
create policy "Han user assets are publicly viewable" on storage.objects
for select using (bucket_id='han-user-assets');
drop policy if exists "Users upload their own Han assets" on storage.objects;
create policy "Users upload their own Han assets" on storage.objects
for insert to authenticated with check (bucket_id='han-user-assets' and auth.uid()::text=(storage.foldername(name))[1]);
drop policy if exists "Users update their own Han assets" on storage.objects;
create policy "Users update their own Han assets" on storage.objects
for update to authenticated using (bucket_id='han-user-assets' and auth.uid()::text=(storage.foldername(name))[1]) with check (bucket_id='han-user-assets' and auth.uid()::text=(storage.foldername(name))[1]);
drop policy if exists "Users delete their own Han assets" on storage.objects;
create policy "Users delete their own Han assets" on storage.objects
for delete to authenticated using (bucket_id='han-user-assets' and auth.uid()::text=(storage.foldername(name))[1]);
