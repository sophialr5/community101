-- Run It Back: core tables for the first run club session.
--
-- Covers profiles, interests, groups, members, events, check-ins, blocks and
-- reports. Connections, chat and plans come in later migrations.
--
-- Privacy lives here, not in the app: every table has row-level security, and
-- anything that touches several tables at once (starting an event, checking in,
-- joining a group) is a database function that checks the rules itself.
--
-- Helper functions live in the "private" schema, which Supabase does not expose
-- through its API, so the browser can't call them directly.

create schema if not exists private;

-- A random, URL-safe token with 244 random bits (two v4 UUIDs, base64url).
create or replace function private.random_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select rtrim(
    translate(
      encode(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()), 'base64'),
      '+/', '-_'
    ),
    '='
  );
$$;

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------

-- One per person. There are deliberately no phone, address or location columns.
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  first_name  text not null check (char_length(first_name) between 1 and 50),
  photo_path  text,
  bio_line    text check (char_length(bio_line) <= 140),
  instagram   text check (instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  is_18_plus  boolean not null check (is_18_plus),  -- 18+ only at launch
  created_at  timestamptz not null default now()
);

-- Curated tags such as a pace or "climbing". Only admins add to this list.
create table public.interests (
  id     smallint generated always as identity primary key,
  label  text not null unique
);

create table public.profile_interests (
  profile_id   uuid not null references public.profiles (id) on delete cascade,
  interest_id  smallint not null references public.interests (id) on delete cascade,
  primary key (profile_id, interest_id)
);

-- A run club or other recurring activity. Reachable only by invite link or QR.
create table public.groups (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(name) between 1 and 80),
  activity_type  text not null default 'running',
  invite_slug    text not null unique default private.random_token(),
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now()
);

create table public.group_members (
  group_id    uuid not null references public.groups (id) on delete cascade,
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  role        text not null default 'member' check (role in ('member', 'organizer')),
  joined_at   timestamptz not null default now(),
  primary key (group_id, profile_id)
);
create index group_members_profile_idx on public.group_members (profile_id);

-- One per session. Unique on (group_id, starts_at), so starting the same event
-- twice returns the same QR code instead of making a duplicate.
create table public.events (
  id             uuid primary key default gen_random_uuid(),
  group_id       uuid not null references public.groups (id) on delete cascade,
  title          text not null check (char_length(title) between 1 and 120),
  starts_at      timestamptz not null,
  location_text  text check (char_length(location_text) <= 200),
  qr_token       text not null unique default private.random_token(),
  recurrence_id  uuid,
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (group_id, starts_at)
);

-- Who was at which event. Kept permanently: it is each person's event history.
create table public.check_ins (
  event_id       uuid not null references public.events (id) on delete cascade,
  profile_id     uuid not null references public.profiles (id) on delete cascade,
  checked_in_at  timestamptz not null default now(),
  primary key (event_id, profile_id)
);
create index check_ins_profile_idx on public.check_ins (profile_id);

-- A block hides both people from each other everywhere.
create table public.blocks (
  blocker_id  uuid not null references public.profiles (id) on delete cascade,
  blocked_id  uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked_idx on public.blocks (blocked_id);

create table public.reports (
  id           uuid primary key default gen_random_uuid(),
  reporter_id  uuid not null references public.profiles (id) on delete cascade,
  reported_id  uuid not null references public.profiles (id) on delete cascade,
  group_id     uuid references public.groups (id) on delete set null,
  reason       text not null check (char_length(reason) between 1 and 1000),
  created_at   timestamptz not null default now(),
  check (reporter_id <> reported_id)
);

-------------------------------------------------------------------------------
-- Helpers used by the policies. SECURITY DEFINER so they can look at rows the
-- caller can't see (for example, whether a block exists in either direction)
-- without the policies looping back on themselves.
-------------------------------------------------------------------------------

create or replace function private.is_group_member(p_group_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_members
    where group_id = p_group_id and profile_id = auth.uid()
  );
$$;

create or replace function private.is_checked_in(p_event_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.check_ins
    where event_id = p_event_id and profile_id = auth.uid()
  );
$$;

create or replace function private.is_blocked_with(p_other uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.blocks
    where (blocker_id = auth.uid() and blocked_id = p_other)
       or (blocker_id = p_other and blocked_id = auth.uid())
  );
$$;

-- You can see someone's profile if it's yours, or if you both checked in to the
-- same event and neither of you blocked the other. Connections extend this later.
create or replace function private.can_see_profile(p_profile_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select p_profile_id = auth.uid()
      or (
        not private.is_blocked_with(p_profile_id)
        and exists (
          select 1
          from public.check_ins mine
          join public.check_ins theirs on theirs.event_id = mine.event_id
          where mine.profile_id = auth.uid() and theirs.profile_id = p_profile_id
        )
      );
$$;

-------------------------------------------------------------------------------
-- Row-level security
-------------------------------------------------------------------------------

alter table public.profiles          enable row level security;
alter table public.interests         enable row level security;
alter table public.profile_interests enable row level security;
alter table public.groups            enable row level security;
alter table public.group_members     enable row level security;
alter table public.events            enable row level security;
alter table public.check_ins         enable row level security;
alter table public.blocks            enable row level security;
alter table public.reports           enable row level security;

-- profiles
create policy "see yourself and people from your events" on public.profiles
  for select to authenticated using (private.can_see_profile(id));
create policy "create your own profile" on public.profiles
  for insert to authenticated with check (id = auth.uid());
create policy "edit your own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "delete your own profile" on public.profiles
  for delete to authenticated using (id = auth.uid());

-- interests: the curated list is readable by anyone signed in
create policy "read the interest list" on public.interests
  for select to authenticated using (true);

-- profile_interests
create policy "see interests on profiles you can see" on public.profile_interests
  for select to authenticated using (private.can_see_profile(profile_id));
create policy "add your own interests" on public.profile_interests
  for insert to authenticated with check (profile_id = auth.uid());
create policy "remove your own interests" on public.profile_interests
  for delete to authenticated using (profile_id = auth.uid());

-- groups: members only. No public directory, so no other read path exists.
create policy "members see their groups" on public.groups
  for select to authenticated using (private.is_group_member(id));
create policy "anyone signed in can start a group" on public.groups
  for insert to authenticated with check (created_by = auth.uid());
create policy "organizers edit their group" on public.groups
  for update to authenticated
  using (exists (
    select 1 from public.group_members m
    where m.group_id = groups.id and m.profile_id = auth.uid() and m.role = 'organizer'
  ));

-- group_members: you see your own memberships only. Nobody gets the full member
-- list; attendees are seen per event through check_ins.
create policy "see your own memberships" on public.group_members
  for select to authenticated using (profile_id = auth.uid());
create policy "leave a group" on public.group_members
  for delete to authenticated using (profile_id = auth.uid());

-- events: members of the group. Created through start_event().
create policy "members see their group's events" on public.events
  for select to authenticated using (private.is_group_member(group_id));

-- check_ins: only people checked in to an event see who else is, minus blocks.
-- Created through check_in().
create policy "attendees see each other" on public.check_ins
  for select to authenticated
  using (
    profile_id = auth.uid()
    or (private.is_checked_in(event_id) and not private.is_blocked_with(profile_id))
  );

-- blocks: private to the person who blocked
create policy "see your own blocks" on public.blocks
  for select to authenticated using (blocker_id = auth.uid());
create policy "block someone" on public.blocks
  for insert to authenticated with check (blocker_id = auth.uid());
create policy "unblock someone" on public.blocks
  for delete to authenticated using (blocker_id = auth.uid());

-- reports: write-only for the reporter; organizers are emailed by a job
create policy "report someone" on public.reports
  for insert to authenticated with check (reporter_id = auth.uid());
create policy "see your own reports" on public.reports
  for select to authenticated using (reporter_id = auth.uid());

-- Signed-out visitors (the anon role) get nothing from these tables.
revoke all on
  public.profiles, public.interests, public.profile_interests, public.groups,
  public.group_members, public.events, public.check_ins, public.blocks, public.reports
from anon;

grant select, insert, update, delete on public.profiles to authenticated;
grant select on public.interests to authenticated;
grant select, insert, delete on public.profile_interests to authenticated;
grant select, insert, update on public.groups to authenticated;
grant select, delete on public.group_members to authenticated;
grant select on public.events to authenticated;
grant select on public.check_ins to authenticated;
grant select, insert, delete on public.blocks to authenticated;
grant select, insert on public.reports to authenticated;

-- Policies call the helpers above as the signed-in person, so that role needs
-- to reach the private schema. Supabase's API never exposes this schema.
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-------------------------------------------------------------------------------
-- Actions. Each is one round trip from the app, which keeps the QR scan fast.
-------------------------------------------------------------------------------

-- Whoever starts a group is its organizer.
create or replace function private.add_group_creator()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.created_by is not null then
    insert into public.group_members (group_id, profile_id, role)
    values (new.id, new.created_by, 'organizer')
    on conflict do nothing;
  end if;
  return new;
end;
$$;

create trigger groups_add_creator
  after insert on public.groups
  for each row execute function private.add_group_creator();

-- Join a group from its invite link. Returns the group id.
create or replace function public.join_group(p_invite_slug text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_group_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  select id into v_group_id from public.groups where invite_slug = p_invite_slug;
  if v_group_id is null then
    raise exception 'invalid_invite' using errcode = 'P0002';
  end if;

  insert into public.group_members (group_id, profile_id)
  values (v_group_id, auth.uid())
  on conflict do nothing;

  return v_group_id;
end;
$$;

-- Any member starts today's event. If the group already has an event at that
-- time, the existing one (and its QR code) comes back instead of a duplicate.
create or replace function public.start_event(
  p_group_id uuid,
  p_title text,
  p_starts_at timestamptz,
  p_location_text text default null
)
returns public.events
language plpgsql security definer
set search_path = ''
as $$
declare
  v_event public.events;
begin
  if not private.is_group_member(p_group_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  insert into public.events (group_id, title, starts_at, location_text, created_by)
  values (p_group_id, p_title, p_starts_at, p_location_text, auth.uid())
  on conflict (group_id, starts_at) do nothing
  returning * into v_event;

  if v_event.id is null then
    select * into v_event from public.events
    where group_id = p_group_id and starts_at = p_starts_at;
  end if;

  return v_event;
end;
$$;

-- Scan the QR code: check the time window, join the group, record the
-- check-in, and return today's attendees, all in one call.
-- The window is 30 minutes before the start to 3 hours after.
create or replace function public.check_in(p_qr_token text)
returns table (
  profile_id uuid,
  first_name text,
  photo_path text,
  bio_line text,
  checked_in_at timestamptz
)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_event public.events;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not exists (select 1 from public.profiles p where p.id = auth.uid()) then
    raise exception 'profile_required' using errcode = 'P0001';
  end if;

  select * into v_event from public.events e where e.qr_token = p_qr_token;
  if v_event.id is null then
    raise exception 'invalid_code' using errcode = 'P0002';
  end if;
  if now() < v_event.starts_at - interval '30 minutes'
     or now() > v_event.starts_at + interval '3 hours' then
    raise exception 'outside_window' using errcode = 'P0001';
  end if;

  insert into public.group_members (group_id, profile_id)
  values (v_event.group_id, auth.uid())
  on conflict do nothing;

  insert into public.check_ins (event_id, profile_id)
  values (v_event.id, auth.uid())
  on conflict do nothing;

  return query
    select p.id, p.first_name, p.photo_path, p.bio_line, c.checked_in_at
    from public.check_ins c
    join public.profiles p on p.id = c.profile_id
    where c.event_id = v_event.id
      and not private.is_blocked_with(p.id)
    order by c.checked_in_at;
end;
$$;

revoke all on function public.join_group(text) from public, anon;
revoke all on function public.start_event(uuid, text, timestamptz, text) from public, anon;
revoke all on function public.check_in(text) from public, anon;
grant execute on function public.join_group(text) to authenticated;
grant execute on function public.start_event(uuid, text, timestamptz, text) to authenticated;
grant execute on function public.check_in(text) to authenticated;
