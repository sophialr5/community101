-- Connect and chat.
--
-- Connect: on an event's attendee list, you tap "Connect" on someone. The tap
-- stays private. When they tap you too, you're connected and a direct chat
-- opens. You can only tap people you were checked in with.
--
-- Chat: threads, their members, and messages. Only members read or write a
-- thread, and a block silences it both ways. Plan chats will reuse these tables.

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------

create table public.connection_taps (
  from_id     uuid not null references public.profiles (id) on delete cascade,
  to_id       uuid not null references public.profiles (id) on delete cascade,
  event_id    uuid not null references public.events (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create index connection_taps_to_idx on public.connection_taps (to_id);

create table public.threads (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('direct', 'group', 'plan')),
  created_at  timestamptz not null default now()
);

create table public.thread_members (
  thread_id     uuid not null references public.threads (id) on delete cascade,
  profile_id    uuid not null references public.profiles (id) on delete cascade,
  last_read_at  timestamptz not null default now(),
  primary key (thread_id, profile_id)
);
create index thread_members_profile_idx on public.thread_members (profile_id);

-- One row per pair, stored with the smaller id first so a pair can't appear twice.
create table public.connections (
  user_a          uuid not null references public.profiles (id) on delete cascade,
  user_b          uuid not null references public.profiles (id) on delete cascade,
  first_event_id  uuid references public.events (id) on delete set null,
  thread_id       uuid not null references public.threads (id) on delete cascade,
  created_at      timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);
create index connections_user_b_idx on public.connections (user_b);

create table public.messages (
  id          bigint generated always as identity primary key,
  thread_id   uuid not null references public.threads (id) on delete cascade,
  sender_id   uuid references public.profiles (id) on delete set null,  -- null: deleted user
  body        text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at  timestamptz not null default now()
);
create index messages_thread_idx on public.messages (thread_id, id);

-------------------------------------------------------------------------------
-- Helpers
-------------------------------------------------------------------------------

create or replace function private.is_thread_member(p_thread_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.thread_members
    where thread_id = p_thread_id and profile_id = auth.uid()
  );
$$;

-- True if anyone else in the thread blocked you or was blocked by you.
create or replace function private.thread_has_block(p_thread_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.thread_members m
    where m.thread_id = p_thread_id
      and m.profile_id <> auth.uid()
      and private.is_blocked_with(m.profile_id)
  );
$$;

-- Profiles: connected people can always see each other (unless blocked),
-- even after the check-in that introduced them is deleted a year later.
create or replace function private.can_see_profile(p_profile_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select p_profile_id = auth.uid()
      or (
        not private.is_blocked_with(p_profile_id)
        and (
          exists (
            select 1
            from public.check_ins mine
            join public.check_ins theirs on theirs.event_id = mine.event_id
            where mine.profile_id = auth.uid() and theirs.profile_id = p_profile_id
          )
          or exists (
            select 1 from public.connections c
            where (c.user_a = auth.uid() and c.user_b = p_profile_id)
               or (c.user_b = auth.uid() and c.user_a = p_profile_id)
          )
        )
      );
$$;

-------------------------------------------------------------------------------
-- Row-level security
-------------------------------------------------------------------------------

alter table public.connection_taps enable row level security;
alter table public.connections     enable row level security;
alter table public.threads         enable row level security;
alter table public.thread_members  enable row level security;
alter table public.messages        enable row level security;

-- One-sided taps stay private: you see only your own. Taps are made through
-- public.connect(), never inserted directly.
create policy "see your own taps" on public.connection_taps
  for select to authenticated using (from_id = auth.uid());

create policy "see your connections" on public.connections
  for select to authenticated
  using (
    auth.uid() in (user_a, user_b)
    and not private.is_blocked_with(case when user_a = auth.uid() then user_b else user_a end)
  );

create policy "members see their threads" on public.threads
  for select to authenticated using (private.is_thread_member(id));

create policy "members see who is in their threads" on public.thread_members
  for select to authenticated using (private.is_thread_member(thread_id));
create policy "mark your own thread as read" on public.thread_members
  for update to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());

create policy "members read messages" on public.messages
  for select to authenticated
  using (private.is_thread_member(thread_id) and not private.thread_has_block(thread_id));
create policy "members send messages" on public.messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and private.is_thread_member(thread_id)
    and not private.thread_has_block(thread_id)
  );

revoke all on
  public.connection_taps, public.connections, public.threads,
  public.thread_members, public.messages
from anon;

grant select on public.connection_taps to authenticated;
grant select on public.connections to authenticated;
grant select on public.threads to authenticated;
grant select on public.thread_members to authenticated;
grant update (last_read_at) on public.thread_members to authenticated;
grant select, insert (thread_id, sender_id, body) on public.messages to authenticated;

-------------------------------------------------------------------------------
-- Actions
-------------------------------------------------------------------------------

-- Tap "Connect" on someone from an event you were both checked in to.
-- Returns the direct thread's id once it's mutual, or null while it's one-sided.
create or replace function public.connect(p_event_id uuid, p_to_id uuid)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_me      uuid := auth.uid();
  v_a       uuid := least(auth.uid(), p_to_id);
  v_b       uuid := greatest(auth.uid(), p_to_id);
  v_thread  uuid;
begin
  if v_me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_to_id = v_me
     or private.is_blocked_with(p_to_id)
     or not exists (select 1 from public.check_ins where event_id = p_event_id and profile_id = v_me)
     or not exists (select 1 from public.check_ins where event_id = p_event_id and profile_id = p_to_id)
  then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  -- One pair at a time, so two people tapping each other at the same moment
  -- still see each other's tap and open exactly one chat.
  perform pg_advisory_xact_lock(hashtextextended(v_a::text || v_b::text, 0));

  select thread_id into v_thread from public.connections where user_a = v_a and user_b = v_b;
  if v_thread is not null then
    return v_thread;
  end if;

  -- Rate limit from the architecture doc: 30 taps an hour.
  if (select count(*) from public.connection_taps
      where from_id = v_me and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too_many_taps' using errcode = 'P0001';
  end if;

  insert into public.connection_taps (from_id, to_id, event_id)
  values (v_me, p_to_id, p_event_id)
  on conflict do nothing;

  if not exists (select 1 from public.connection_taps where from_id = p_to_id and to_id = v_me) then
    return null;
  end if;

  -- Both tapped: connect and open a direct chat.
  insert into public.threads (kind) values ('direct') returning id into v_thread;
  insert into public.thread_members (thread_id, profile_id) values (v_thread, v_a), (v_thread, v_b);
  insert into public.connections (user_a, user_b, first_event_id, thread_id)
  values (v_a, v_b, p_event_id, v_thread);
  return v_thread;
end;
$$;

-- Your chats, newest activity first, with the other person, the last
-- message, and whether there's anything you haven't read.
create or replace function public.my_inbox()
returns table (
  thread_id        uuid,
  other_id         uuid,
  other_name       text,
  other_photo      text,
  last_body        text,
  last_at          timestamptz,
  unread           boolean
)
language sql stable security invoker
set search_path = ''
as $$
  select
    c.thread_id,
    p.id,
    p.first_name,
    p.photo_path,
    last.body,
    coalesce(last.created_at, c.created_at),
    coalesce(last.sender_id is distinct from auth.uid() and last.created_at > me.last_read_at, false)
  from public.connections c
  join public.profiles p
    on p.id = case when c.user_a = auth.uid() then c.user_b else c.user_a end
  join public.thread_members me
    on me.thread_id = c.thread_id and me.profile_id = auth.uid()
  left join lateral (
    select m.body, m.created_at, m.sender_id
    from public.messages m
    where m.thread_id = c.thread_id
    order by m.id desc
    limit 1
  ) last on true
  order by coalesce(last.created_at, c.created_at) desc;
$$;

revoke all on function public.connect(uuid, uuid) from public, anon;
revoke all on function public.my_inbox() from public, anon;
grant execute on function public.connect(uuid, uuid) to authenticated;
grant execute on function public.my_inbox() to authenticated;
