create table if not exists public.han_link_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username = lower(username) and username ~ '^[a-z0-9_]{3,20}$'),
  created_at timestamptz not null default now()
);
create table if not exists public.han_link_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','ignored')),
  created_at timestamptz not null default now(),
  unique(sender_id,recipient_id), check(sender_id <> recipient_id)
);
create table if not exists public.han_link_friends (
  user_low uuid not null references auth.users(id) on delete cascade,
  user_high uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(user_low,user_high), check(user_low < user_high)
);
create table if not exists public.han_link_conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('dm','space')),
  name text,
  invite_code text unique,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check ((kind='dm' and name is null and invite_code is null) or (kind='space' and name is not null and invite_code is not null))
);
create table if not exists public.han_link_members (
  conversation_id uuid not null references public.han_link_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key(conversation_id,user_id)
);
create table if not exists public.han_link_messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.han_link_conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists han_link_messages_conversation_created on public.han_link_messages(conversation_id,created_at desc);
create table if not exists public.han_link_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), primary key(blocker_id,blocked_id), check(blocker_id <> blocked_id)
);
create table if not exists public.han_link_reports (
  id bigint generated always as identity primary key,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reported_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check(length(trim(reason)) between 3 and 500),
  status text not null default 'open' check(status in ('open','reviewed')),
  created_at timestamptz not null default now()
);
alter table public.han_link_reports add column if not exists status text not null default 'open' check(status in ('open','reviewed'));

alter table public.han_link_profiles enable row level security;
alter table public.han_link_requests enable row level security;
alter table public.han_link_friends enable row level security;
alter table public.han_link_conversations enable row level security;
alter table public.han_link_members enable row level security;
alter table public.han_link_messages enable row level security;
alter table public.han_link_blocks enable row level security;
alter table public.han_link_reports enable row level security;
-- No direct table access: all discovery and messaging passes through narrow RPCs.
revoke all on public.han_link_profiles,public.han_link_requests,public.han_link_friends,public.han_link_conversations,public.han_link_members,public.han_link_messages,public.han_link_blocks,public.han_link_reports from anon,authenticated;
grant usage,select on sequence public.han_link_messages_id_seq,public.han_link_reports_id_seq to authenticated;

create or replace function public.han_link_my_profile() returns setof public.han_link_profiles
language sql security definer set search_path=public,pg_temp as $$ select * from public.han_link_profiles where user_id=auth.uid() $$;
create or replace function public.han_link_set_username(p_username text) returns setof public.han_link_profiles
language plpgsql security definer set search_path=public,pg_temp as $$ declare v text:=lower(trim(p_username)); begin
 if auth.uid() is null then raise exception 'Sign in first.'; end if;
 if v !~ '^[a-z0-9_]{3,20}$' then raise exception 'Use 3–20 letters, numbers, or underscores.'; end if;
 insert into public.han_link_profiles(user_id,username) values(auth.uid(),v)
 on conflict(user_id) do update set username=excluded.username;
 return query select * from public.han_link_profiles where user_id=auth.uid();
end $$;
create or replace function public.han_link_search_users(p_query text) returns table(user_id uuid,username text)
language sql security definer set search_path=public,pg_temp as $$
 select p.user_id,p.username from public.han_link_profiles p where p.username=lower(trim(p_query)) and p.user_id<>auth.uid()
 and not exists(select 1 from public.han_link_blocks b where (b.blocker_id=auth.uid() and b.blocked_id=p.user_id) or (b.blocker_id=p.user_id and b.blocked_id=auth.uid())) limit 10
$$;
create or replace function public.han_link_send_request(p_username text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$ declare target uuid; begin
 select user_id into target from public.han_link_profiles where username=lower(trim(p_username));
 if target is null or target=auth.uid() then raise exception 'User not found.'; end if;
 if exists(select 1 from public.han_link_blocks where (blocker_id=auth.uid() and blocked_id=target) or (blocker_id=target and blocked_id=auth.uid())) then raise exception 'This request cannot be sent.'; end if;
 insert into public.han_link_requests(sender_id,recipient_id) values(auth.uid(),target) on conflict(sender_id,recipient_id) do update set status='pending',created_at=now();
end $$;
create or replace function public.han_link_list_requests() returns table(request_id uuid,username text)
language sql security definer set search_path=public,pg_temp as $$ select r.id,p.username from public.han_link_requests r join public.han_link_profiles p on p.user_id=r.sender_id where r.recipient_id=auth.uid() and r.status='pending' order by r.created_at desc $$;
create or replace function public.han_link_respond_request(p_request_id uuid,p_accept boolean) returns void
language plpgsql security definer set search_path=public,pg_temp as $$ declare sender uuid; begin
 update public.han_link_requests set status=case when p_accept then 'accepted' else 'ignored' end where id=p_request_id and recipient_id=auth.uid() and status='pending' returning sender_id into sender;
 if sender is null then raise exception 'Request not found.'; end if;
 if p_accept then insert into public.han_link_friends(user_low,user_high) values(least(auth.uid(),sender),greatest(auth.uid(),sender)) on conflict do nothing; end if;
end $$;
create or replace function public.han_link_list_friends() returns table(user_id uuid,username text)
language sql security definer set search_path=public,pg_temp as $$ select p.user_id,p.username from public.han_link_friends f join public.han_link_profiles p on p.user_id=case when f.user_low=auth.uid() then f.user_high else f.user_low end where auth.uid() in(f.user_low,f.user_high) and not exists(select 1 from public.han_link_blocks b where (b.blocker_id=auth.uid() and b.blocked_id=p.user_id) or (b.blocker_id=p.user_id and b.blocked_id=auth.uid())) order by p.username $$;
create or replace function public.han_link_open_dm(p_user_id uuid) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$ declare cid uuid; begin
 if p_user_id=auth.uid() or not exists(select 1 from public.han_link_friends where user_low=least(auth.uid(),p_user_id) and user_high=greatest(auth.uid(),p_user_id)) then raise exception 'Add this person as a friend first.'; end if;
 if exists(select 1 from public.han_link_blocks where (blocker_id=auth.uid() and blocked_id=p_user_id) or (blocker_id=p_user_id and blocked_id=auth.uid())) then raise exception 'This conversation is unavailable.'; end if;
 select c.id into cid from public.han_link_conversations c join public.han_link_members a on a.conversation_id=c.id and a.user_id=auth.uid() join public.han_link_members b on b.conversation_id=c.id and b.user_id=p_user_id where c.kind='dm' limit 1;
 if cid is null then insert into public.han_link_conversations(kind,created_by) values('dm',auth.uid()) returning id into cid; insert into public.han_link_members values(cid,auth.uid(),now()),(cid,p_user_id,now()); end if; return cid;
end $$;
create or replace function public.han_link_create_space(p_name text) returns table(conversation_id uuid,invite_code text)
language plpgsql security definer set search_path=public,pg_temp as $$ declare cid uuid; code text; begin
 if length(trim(p_name)) not between 2 and 48 then raise exception 'Space name must be 2–48 characters.'; end if;
 code:=substring(upper(replace(gen_random_uuid()::text,'-','')) from 1 for 12); insert into public.han_link_conversations(kind,name,invite_code,created_by) values('space',trim(p_name),code,auth.uid()) returning id into cid;
 insert into public.han_link_members(conversation_id,user_id) values(cid,auth.uid()); return query select cid,code;
end $$;
create or replace function public.han_link_join_space(p_invite_code text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$ declare cid uuid; begin
 select id into cid from public.han_link_conversations where kind='space' and invite_code=upper(trim(p_invite_code)); if cid is null then raise exception 'Invite code not found.'; end if;
 insert into public.han_link_members(conversation_id,user_id) values(cid,auth.uid()) on conflict do nothing;
end $$;
create or replace function public.han_link_list_spaces() returns table(conversation_id uuid,name text)
language sql security definer set search_path=public,pg_temp as $$ select c.id,c.name from public.han_link_conversations c join public.han_link_members m on m.conversation_id=c.id where c.kind='space' and m.user_id=auth.uid() order by c.created_at desc $$;
create or replace function public.han_link_get_dm_messages(p_conversation_id uuid) returns table(sender_id uuid,username text,body text,created_at timestamptz)
language sql security definer set search_path=public,pg_temp as $$ select m.sender_id,p.username,m.body,m.created_at from public.han_link_messages m join public.han_link_conversations c on c.id=m.conversation_id and c.kind='dm' join public.han_link_members mine on mine.conversation_id=c.id and mine.user_id=auth.uid() join public.han_link_profiles p on p.user_id=m.sender_id where m.conversation_id=p_conversation_id and not exists(select 1 from public.han_link_blocks b where (b.blocker_id=auth.uid() and b.blocked_id<>auth.uid() and b.blocked_id<>m.sender_id) or (b.blocker_id=m.sender_id and b.blocked_id=auth.uid())) order by m.created_at asc limit 300 $$;
create or replace function public.han_link_send_dm(p_conversation_id uuid,p_body text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$ begin
 if not exists(select 1 from public.han_link_conversations c join public.han_link_members a on a.conversation_id=c.id and a.user_id=auth.uid() join public.han_link_members b on b.conversation_id=c.id and b.user_id<>auth.uid() join public.han_link_friends f on f.user_low=least(a.user_id,b.user_id) and f.user_high=greatest(a.user_id,b.user_id) where c.id=p_conversation_id and c.kind='dm') then raise exception 'Friend-only conversation unavailable.'; end if;
 if length(trim(p_body)) not between 1 and 2000 then raise exception 'Message must be 1–2000 characters.'; end if;
 if exists(select 1 from public.han_link_messages where sender_id=auth.uid() and created_at>now()-interval '2 seconds') then raise exception 'Wait a moment before sending another message.'; end if;
 insert into public.han_link_messages(conversation_id,sender_id,body) values(p_conversation_id,auth.uid(),trim(p_body));
end $$;
create or replace function public.han_link_get_space_messages(p_conversation_id uuid) returns table(sender_id uuid,username text,body text,created_at timestamptz)
language sql security definer set search_path=public,pg_temp as $$ select m.sender_id,p.username,m.body,m.created_at from public.han_link_messages m join public.han_link_conversations c on c.id=m.conversation_id and c.kind='space' join public.han_link_members mine on mine.conversation_id=c.id and mine.user_id=auth.uid() join public.han_link_profiles p on p.user_id=m.sender_id where m.conversation_id=p_conversation_id order by m.created_at asc limit 300 $$;
create or replace function public.han_link_send_space_message(p_conversation_id uuid,p_body text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$ begin
 if not exists(select 1 from public.han_link_members m join public.han_link_conversations c on c.id=m.conversation_id and c.kind='space' where m.conversation_id=p_conversation_id and m.user_id=auth.uid()) then raise exception 'You are not a member of this space.'; end if;
 if length(trim(p_body)) not between 1 and 2000 then raise exception 'Message must be 1–2000 characters.'; end if;
 if exists(select 1 from public.han_link_messages where sender_id=auth.uid() and created_at>now()-interval '2 seconds') then raise exception 'Wait a moment before sending another message.'; end if;
 insert into public.han_link_messages(conversation_id,sender_id,body) values(p_conversation_id,auth.uid(),trim(p_body));
end $$;
create or replace function public.han_link_block_user(p_conversation_id uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$ declare target uuid; begin
 select m.user_id into target from public.han_link_members m join public.han_link_conversations c on c.id=m.conversation_id and c.kind='dm' where m.conversation_id=p_conversation_id and m.user_id<>auth.uid(); if target is null then raise exception 'User not found.'; end if;
 insert into public.han_link_blocks(blocker_id,blocked_id) values(auth.uid(),target) on conflict do nothing;
end $$;
create or replace function public.han_link_report_user(p_conversation_id uuid,p_reason text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$ declare target uuid; begin
 select m.user_id into target from public.han_link_members m join public.han_link_conversations c on c.id=m.conversation_id and c.kind='dm' where m.conversation_id=p_conversation_id and m.user_id<>auth.uid();
 if target is null then raise exception 'User not found.'; end if;
 if length(trim(p_reason)) not between 3 and 500 then raise exception 'Please enter a short report reason (3–500 characters).'; end if;
 insert into public.han_link_reports(reporter_id,reported_id,reason) values(auth.uid(),target,trim(p_reason));
end $$;
create or replace function public.han_link_is_admin() returns boolean
language sql stable security definer set search_path=public,pg_temp as $$ select exists(select 1 from public.profiles where id=auth.uid() and role in ('owner','co_owner','admin')) $$;
create or replace function public.han_link_admin_reports() returns table(report_id bigint,reporter_username text,reported_username text,reason text,created_at timestamptz,status text)
language plpgsql security definer set search_path=public,pg_temp as $$ begin
 if not public.han_link_is_admin() then raise exception 'Not authorized.'; end if;
 return query select r.id,reporter.username,reported.username,r.reason,r.created_at,r.status from public.han_link_reports r join public.han_link_profiles reporter on reporter.user_id=r.reporter_id join public.han_link_profiles reported on reported.user_id=r.reported_id order by (r.status='open') desc,r.created_at desc limit 200;
end $$;
create or replace function public.han_link_review_report(p_report_id bigint) returns void
language plpgsql security definer set search_path=public,pg_temp as $$ begin
 if not public.han_link_is_admin() then raise exception 'Not authorized.'; end if;
 update public.han_link_reports set status='reviewed' where id=p_report_id;
end $$;

revoke all on function public.han_link_my_profile(),public.han_link_set_username(text),public.han_link_search_users(text),public.han_link_send_request(text),public.han_link_list_requests(),public.han_link_respond_request(uuid,boolean),public.han_link_list_friends(),public.han_link_open_dm(uuid),public.han_link_create_space(text),public.han_link_join_space(text),public.han_link_list_spaces(),public.han_link_get_dm_messages(uuid),public.han_link_send_dm(uuid,text),public.han_link_get_space_messages(uuid),public.han_link_send_space_message(uuid,text),public.han_link_block_user(uuid),public.han_link_report_user(uuid,text),public.han_link_is_admin(),public.han_link_admin_reports(),public.han_link_review_report(bigint) from public,anon;
grant execute on function public.han_link_my_profile(),public.han_link_set_username(text),public.han_link_search_users(text),public.han_link_send_request(text),public.han_link_list_requests(),public.han_link_respond_request(uuid,boolean),public.han_link_list_friends(),public.han_link_open_dm(uuid),public.han_link_create_space(text),public.han_link_join_space(text),public.han_link_list_spaces(),public.han_link_get_dm_messages(uuid),public.han_link_send_dm(uuid,text),public.han_link_get_space_messages(uuid),public.han_link_send_space_message(uuid,text),public.han_link_block_user(uuid),public.han_link_report_user(uuid,text),public.han_link_is_admin(),public.han_link_admin_reports(),public.han_link_review_report(bigint) to authenticated;

