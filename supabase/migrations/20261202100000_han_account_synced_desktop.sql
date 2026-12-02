create table if not exists public.han_desktop_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  background_key text not null default 'default',
  background_path text,
  startup_apps text[] not null default array['welcome']::text[],
  pinned_apps text[] not null default array['ai','write','code','research','files','settings','account']::text[],
  desktop_positions jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.han_desktop_preferences enable row level security;
drop policy if exists "Users manage their Han desktop preferences" on public.han_desktop_preferences;
create policy "Users manage their Han desktop preferences" on public.han_desktop_preferences
for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.han_desktop_preferences to authenticated;

create table if not exists public.han_account_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_path text,
  updated_at timestamptz not null default now()
);
alter table public.han_account_profiles enable row level security;
drop policy if exists "Users manage their Han account profile" on public.han_account_profiles;
create policy "Users manage their Han account profile" on public.han_account_profiles
for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.han_account_profiles to authenticated;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('han-user-assets','han-user-assets',true,10485760,array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public=true,file_size_limit=10485760,allowed_mime_types=array['image/png','image/jpeg','image/webp'];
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
