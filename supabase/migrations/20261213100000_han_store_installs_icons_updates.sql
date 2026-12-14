alter table public.han_store_apps add column if not exists icon_path text;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('han-store-icons','han-store-icons',false,1048576,array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public=false,file_size_limit=1048576,allowed_mime_types=array['image/png','image/jpeg','image/webp'];

create table if not exists public.han_installed_apps (
  user_id uuid not null references auth.users(id) on delete cascade,
  app_id uuid not null references public.han_store_apps(id) on delete cascade,
  installed_at timestamptz not null default now(),
  primary key(user_id,app_id)
);
alter table public.han_installed_apps enable row level security;
revoke all on public.han_installed_apps from public,anon,authenticated;
grant select,insert,delete on public.han_installed_apps to authenticated;
drop policy if exists "Users manage their installed Han apps" on public.han_installed_apps;
create policy "Users manage their installed Han apps" on public.han_installed_apps
for all to authenticated using (user_id=auth.uid()) with check (
  user_id=auth.uid() and exists(select 1 from public.han_store_apps a where a.id=app_id and a.status='approved')
);

create table if not exists public.han_store_updates (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.han_store_apps(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check(char_length(title) between 2 and 60),
  description text not null check(char_length(description) between 10 and 500),
  version text not null check(char_length(version) between 1 and 20),
  source_code text not null check(char_length(source_code) between 1 and 120000),
  icon_path text,
  update_notes text not null check(char_length(update_notes) between 3 and 1000),
  status text not null default 'pending' check(status in ('pending','approved','rejected')),
  review_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists han_store_updates_status_created_idx on public.han_store_updates(status,created_at desc);
create index if not exists han_store_updates_owner_created_idx on public.han_store_updates(owner_id,created_at desc);
create unique index if not exists han_store_updates_one_pending_per_app_idx on public.han_store_updates(app_id) where status='pending';
alter table public.han_store_updates enable row level security;
revoke all on public.han_store_updates from public,anon,authenticated;
grant select,insert,update on public.han_store_updates to authenticated;
drop policy if exists "Owners and admins read Han Store updates" on public.han_store_updates;
create policy "Owners and admins read Han Store updates" on public.han_store_updates for select to authenticated using (
 owner_id=auth.uid() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','co_owner','admin'))
);
drop policy if exists "Owners submit updates for their approved apps" on public.han_store_updates;
create policy "Owners submit updates for their approved apps" on public.han_store_updates for insert to authenticated with check (
 owner_id=auth.uid() and status='pending' and exists(select 1 from public.han_store_apps a where a.id=app_id and a.owner_id=auth.uid() and a.status='approved')
);
drop policy if exists "Admins review Han Store updates" on public.han_store_updates;
create policy "Admins review Han Store updates" on public.han_store_updates for update to authenticated using (
 exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','co_owner','admin'))
) with check (
 exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','co_owner','admin'))
);

create or replace function public.han_store_can_view_icon(p_path text) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from public.han_store_apps a where a.icon_path=p_path and (a.status='approved' or a.owner_id=auth.uid() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','co_owner','admin'))))
   or exists(select 1 from public.han_store_updates u where u.icon_path=p_path and (u.owner_id=auth.uid() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','co_owner','admin'))))
$$;
revoke all on function public.han_store_can_view_icon(text) from public;
grant execute on function public.han_store_can_view_icon(text) to anon,authenticated;
drop policy if exists "View approved Han Store icons" on storage.objects;
create policy "View approved Han Store icons" on storage.objects for select to anon,authenticated using (
 bucket_id='han-store-icons' and public.han_store_can_view_icon(name)
);
drop policy if exists "Users upload Han Store icons to their folder" on storage.objects;
create policy "Users upload Han Store icons to their folder" on storage.objects for insert to authenticated with check (
 bucket_id='han-store-icons' and auth.uid()::text=(storage.foldername(name))[1]
);
drop policy if exists "Users remove their Han Store icons" on storage.objects;
create policy "Users remove their Han Store icons" on storage.objects for delete to authenticated using (
 bucket_id='han-store-icons' and auth.uid()::text=(storage.foldername(name))[1]
);

create or replace function public.han_store_review_update(p_update_id uuid,p_approved boolean,p_review_note text default null)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare u public.han_store_updates%rowtype;
begin
 if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','co_owner','admin')) then raise exception 'Admin access required.'; end if;
 select * into u from public.han_store_updates where id=p_update_id and status='pending' for update;
 if not found then raise exception 'Pending update not found.'; end if;
 update public.han_store_updates set status=case when p_approved then 'approved' else 'rejected' end,
   reviewed_by=auth.uid(),reviewed_at=now(),review_note=left(coalesce(trim(p_review_note),''),500) where id=u.id;
 if p_approved then
   update public.han_store_apps set title=u.title,description=u.description,version=u.version,source_code=u.source_code,
     icon_path=coalesce(u.icon_path,icon_path),review_note=left(coalesce(trim(p_review_note),''),500),reviewed_by=auth.uid(),reviewed_at=now()
   where id=u.app_id and owner_id=u.owner_id and status='approved';
   if not found then raise exception 'The app is no longer available for updates.'; end if;
 end if;
end $$;
revoke all on function public.han_store_review_update(uuid,boolean,text) from public,anon;
grant execute on function public.han_store_review_update(uuid,boolean,text) to authenticated;

