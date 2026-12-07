-- Private Han Cloud documents with an enforced per-account storage cap, and a
-- one-time Drive-backup reward. The reward is granted only by the han-ai
-- service function after it verifies a Han-created Drive backup's metadata.

create table if not exists public.han_user_documents (
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id text not null check (char_length(document_id) between 1 and 160),
  document jsonb not null,
  bytes_used bigint not null default 0 check (bytes_used >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, document_id)
);

create index if not exists han_user_documents_owner_updated_idx
  on public.han_user_documents(user_id, updated_at desc);

create table if not exists public.han_user_document_quota (
  user_id uuid primary key references auth.users(id) on delete cascade,
  bytes_used bigint not null default 0 check (bytes_used between 0 and 52428800)
);
alter table public.han_user_document_quota enable row level security;
revoke all on public.han_user_document_quota from public, anon, authenticated;

create or replace function public.han_my_cloud_storage_usage()
returns bigint language sql security definer set search_path = public as $$
  select coalesce((select bytes_used from public.han_user_document_quota where user_id = auth.uid()), 0);
$$;
revoke all on function public.han_my_cloud_storage_usage() from public, anon;
grant execute on function public.han_my_cloud_storage_usage() to authenticated;

alter table public.han_user_documents enable row level security;
revoke all on public.han_user_documents from public, anon;
grant select, insert, update, delete on public.han_user_documents to authenticated;

drop policy if exists "Users read their Han Cloud documents" on public.han_user_documents;
create policy "Users read their Han Cloud documents" on public.han_user_documents
for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users add their Han Cloud documents" on public.han_user_documents;
create policy "Users add their Han Cloud documents" on public.han_user_documents
for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users update their Han Cloud documents" on public.han_user_documents;
create policy "Users update their Han Cloud documents" on public.han_user_documents
for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users delete their Han Cloud documents" on public.han_user_documents;
create policy "Users delete their Han Cloud documents" on public.han_user_documents
for delete to authenticated using (auth.uid() = user_id);

create or replace function public.han_enforce_cloud_document_quota()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  if auth.uid() is not null and auth.uid() <> new.user_id then
    raise exception using errcode = '42501', message = 'You can only save files to your own Han Cloud.';
  end if;

  new.bytes_used := octet_length(new.document::text);
  new.updated_at := now();
  if new.bytes_used > 10485760 then
    raise exception using errcode = 'P0001', message = 'HAN_CLOUD_FILE_LIMIT';
  end if;
  return new;
end $$;

drop trigger if exists han_user_documents_quota on public.han_user_documents;
create trigger han_user_documents_quota
before insert or update on public.han_user_documents
for each row execute function public.han_enforce_cloud_document_quota();

create or replace function public.han_adjust_cloud_document_quota()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  account_id uuid;
  size_delta bigint;
  resulting_bytes bigint;
begin
  if tg_op = 'DELETE' then
    update public.han_user_document_quota
      set bytes_used = greatest(0, bytes_used - old.bytes_used)
      where user_id = old.user_id;
    return old;
  elsif tg_op = 'UPDATE' then
    if old.user_id <> new.user_id then raise exception using errcode = '42501', message = 'Han Cloud documents cannot change owners.'; end if;
    account_id := new.user_id;
    size_delta := new.bytes_used - old.bytes_used;
  else
    account_id := new.user_id;
    size_delta := new.bytes_used;
  end if;

  insert into public.han_user_document_quota(user_id, bytes_used)
    values (account_id, size_delta)
    on conflict (user_id) do update
      set bytes_used = han_user_document_quota.bytes_used + excluded.bytes_used
      where han_user_document_quota.bytes_used + excluded.bytes_used between 0 and 52428800
    returning bytes_used into resulting_bytes;
  if not found then
    raise exception using errcode = 'P0001', message = 'HAN_CLOUD_ACCOUNT_LIMIT';
  end if;
  return new;
end $$;

drop trigger if exists han_user_documents_quota_usage on public.han_user_documents;
create trigger han_user_documents_quota_usage
after insert or update or delete on public.han_user_documents
for each row execute function public.han_adjust_cloud_document_quota();

revoke all on function public.han_enforce_cloud_document_quota(), public.han_adjust_cloud_document_quota() from public, anon, authenticated;

create table if not exists public.han_drive_backup_rewards (
  user_id uuid primary key references auth.users(id) on delete cascade,
  drive_file_id text not null unique,
  claimed_at timestamptz not null default now()
);
alter table public.han_drive_backup_rewards enable row level security;
revoke all on public.han_drive_backup_rewards from public, anon, authenticated;
grant select, insert, update, delete on public.han_drive_backup_rewards to service_role;

create or replace function public.han_claim_drive_backup_bonus(p_user_id uuid, p_drive_file_id text)
returns boolean language plpgsql security definer set search_path = public as $$
declare inserted_rows integer;
begin
  if p_user_id is null or p_drive_file_id is null or length(p_drive_file_id) < 5 or length(p_drive_file_id) > 256 then
    raise exception 'Invalid Drive backup reward claim';
  end if;
  insert into public.han_drive_backup_rewards(user_id, drive_file_id)
  values (p_user_id, p_drive_file_id)
  on conflict do nothing;
  get diagnostics inserted_rows = row_count;
  return inserted_rows = 1;
end $$;

revoke all on function public.han_claim_drive_backup_bonus(uuid, text) from public, anon, authenticated;
grant execute on function public.han_claim_drive_backup_bonus(uuid, text) to service_role;

