-- Plans: start a hangout with a few connections and find a time.
--
-- The creator picks connections, a date window, a length and an answer
-- deadline. The app turns the window into candidate time slots. Each person
-- ticks the slots they can make. Voting and locking come in a later migration.
--
-- Privacy: only people in the plan (the creator and invitees) can see it.
-- Each person's answers are private; others see only how many can make each
-- slot. Only the creator sees who hasn't answered yet.

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------

-- Where a plan is in its life. New values can be added later with
-- "alter type public.plan_status add value".
create type public.plan_status as enum ('collecting', 'voting', 'locked', 'cancelled');

create table public.plans (
  id            uuid primary key default gen_random_uuid(),
  creator_id    uuid references public.profiles (id) on delete set null,
  title         text not null check (char_length(title) between 1 and 80),
  window_start  date not null,
  window_end    date not null,
  duration_min  int not null check (duration_min between 30 and 480),
  vibe          text check (char_length(vibe) <= 60),
  budget        smallint check (budget between 0 and 3),  -- 0 free, 1 $, 2 $$, 3 $$$; null: any
  deadline_at   timestamptz not null,
  status        public.plan_status not null default 'collecting',
  share_token   text not null unique default private.random_token(),
  created_at    timestamptz not null default now(),
  check (window_end >= window_start and window_end - window_start <= 28)
);

-- Everyone in the plan, the creator included.
create table public.plan_invitees (
  plan_id       uuid not null references public.plans (id) on delete cascade,
  profile_id    uuid not null references public.profiles (id) on delete cascade,
  responded_at  timestamptz,
  nudge_count   int not null default 0,
  primary key (plan_id, profile_id)
);
create index plan_invitees_profile_idx on public.plan_invitees (profile_id);

create table public.plan_slots (
  id         uuid primary key default gen_random_uuid(),
  plan_id    uuid not null references public.plans (id) on delete cascade,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  unique (plan_id, starts_at),
  check (ends_at > starts_at)
);

-- Can or can't, per slot. Deleted 7 days after the plan locks (a later job).
create table public.slot_answers (
  slot_id      uuid not null references public.plan_slots (id) on delete cascade,
  plan_id      uuid not null references public.plans (id) on delete cascade,
  profile_id   uuid not null references public.profiles (id) on delete cascade,
  can_make_it  boolean not null,
  source       text not null default 'manual' check (source in ('manual', 'calendar')),
  primary key (slot_id, profile_id)
);
create index slot_answers_plan_idx on public.slot_answers (plan_id);

-------------------------------------------------------------------------------
-- Helpers and row-level security
-------------------------------------------------------------------------------

create or replace function private.is_plan_member(p_plan_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.plan_invitees
    where plan_id = p_plan_id and profile_id = auth.uid()
  );
$$;

alter table public.plans          enable row level security;
alter table public.plan_invitees  enable row level security;
alter table public.plan_slots     enable row level security;
alter table public.slot_answers   enable row level security;

create policy "people in the plan see it" on public.plans
  for select to authenticated using (private.is_plan_member(id));

-- Your own row only. Who else is in the plan comes from plan_people(), which
-- leaves out who has answered unless you're the creator.
create policy "see your own invite" on public.plan_invitees
  for select to authenticated using (profile_id = auth.uid());

create policy "people in the plan see its times" on public.plan_slots
  for select to authenticated using (private.is_plan_member(plan_id));

create policy "see your own answers" on public.slot_answers
  for select to authenticated using (profile_id = auth.uid());

revoke all on public.plans, public.plan_invitees, public.plan_slots, public.slot_answers
from anon;
grant select on public.plans, public.plan_invitees, public.plan_slots, public.slot_answers
to authenticated;

-------------------------------------------------------------------------------
-- Actions
-------------------------------------------------------------------------------

-- Start a plan with 1 to 7 of your connections. p_slot_starts are the candidate
-- start times the app worked out from the window; each lasts p_duration_min.
create or replace function public.create_plan(
  p_title         text,
  p_invitee_ids   uuid[],
  p_window_start  date,
  p_window_end    date,
  p_duration_min  int,
  p_vibe          text,
  p_budget        smallint,
  p_deadline_at   timestamptz,
  p_slot_starts   timestamptz[]
)
returns public.plans
language plpgsql security definer
set search_path = ''
as $$
declare
  v_me    uuid := auth.uid();
  v_plan  public.plans;
  v_ids   uuid[];
begin
  if v_me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  select coalesce(array_agg(distinct i), '{}') into v_ids
  from unnest(p_invitee_ids) i where i <> v_me;
  if cardinality(v_ids) not between 1 and 7 then
    raise exception 'invitee_count' using errcode = 'P0001';
  end if;
  -- Only your connections, and nobody you've blocked or who blocked you.
  if exists (
    select 1 from unnest(v_ids) i
    where private.is_blocked_with(i)
       or not exists (
         select 1 from public.connections c
         where c.user_a = least(v_me, i) and c.user_b = greatest(v_me, i)
       )
  ) then
    raise exception 'not_a_connection' using errcode = '42501';
  end if;

  if p_deadline_at <= now() then
    raise exception 'deadline_passed' using errcode = 'P0001';
  end if;
  if cardinality(p_slot_starts) not between 1 and 60 then
    raise exception 'slot_count' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(p_slot_starts) s where s <= p_deadline_at) then
    raise exception 'slots_before_deadline' using errcode = 'P0001';
  end if;

  insert into public.plans (
    creator_id, title, window_start, window_end, duration_min, vibe, budget, deadline_at
  )
  values (
    v_me, p_title, p_window_start, p_window_end, p_duration_min,
    nullif(btrim(p_vibe), ''), p_budget, p_deadline_at
  )
  returning * into v_plan;

  insert into public.plan_invitees (plan_id, profile_id)
  select v_plan.id, x from unnest(array_append(v_ids, v_me)) x;

  insert into public.plan_slots (plan_id, starts_at, ends_at)
  select distinct v_plan.id, s, s + make_interval(mins => p_duration_min)
  from unnest(p_slot_starts) s;

  return v_plan;
end;
$$;

-- Save which slots you can make: every slot in the plan gets a yes or no.
create or replace function public.save_answers(p_plan_id uuid, p_can_slot_ids uuid[])
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_status public.plan_status;
begin
  if not private.is_plan_member(p_plan_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select status into v_status from public.plans where id = p_plan_id;
  if v_status <> 'collecting' then
    raise exception 'plan_closed' using errcode = 'P0001';
  end if;

  insert into public.slot_answers (slot_id, plan_id, profile_id, can_make_it)
  select s.id, p_plan_id, auth.uid(), s.id = any (coalesce(p_can_slot_ids, '{}'))
  from public.plan_slots s
  where s.plan_id = p_plan_id
  on conflict (slot_id, profile_id) do update set can_make_it = excluded.can_make_it;

  update public.plan_invitees set responded_at = now()
  where plan_id = p_plan_id and profile_id = auth.uid();
end;
$$;

-- Who's in the plan. Whether each person has answered is filled in only for
-- the creator; everyone else gets null there.
create or replace function public.plan_people(p_plan_id uuid)
returns table (profile_id uuid, first_name text, photo_path text, is_creator boolean, answered boolean)
language sql stable security definer
set search_path = ''
as $$
  select
    p.id,
    p.first_name,
    p.photo_path,
    p.id = pl.creator_id,
    case when pl.creator_id = auth.uid() then i.responded_at is not null end
  from public.plan_invitees i
  join public.plans pl on pl.id = i.plan_id
  join public.profiles p on p.id = i.profile_id
  where i.plan_id = p_plan_id
    and private.is_plan_member(p_plan_id)
    and (p.id = auth.uid() or not private.is_blocked_with(p.id))
  order by p.id = pl.creator_id desc, p.first_name;
$$;

-- How many people can make each slot, and how many have answered. Counts
-- only, never whose answers. Slot counts stay null until at least 2 people,
-- and half of everyone, have answered: before that, a count of 1 would give
-- away one person's picks.
create or replace function public.plan_slot_counts(p_plan_id uuid)
returns table (slot_id uuid, can_count int, answered_count int, invitee_count int)
language sql stable security definer
set search_path = ''
as $$
  with totals as (
    select
      count(*) filter (where responded_at is not null)::int as answered,
      count(*)::int as invited
    from public.plan_invitees
    where plan_id = p_plan_id
  )
  select
    s.id,
    case when t.answered >= greatest(2, ceil(t.invited / 2.0)) then
      (select count(*)::int from public.slot_answers a where a.slot_id = s.id and a.can_make_it)
    end,
    t.answered,
    t.invited
  from public.plan_slots s, totals t
  where s.plan_id = p_plan_id and private.is_plan_member(p_plan_id)
  order by s.starts_at;
$$;

-- For a link preview, signed in or not: only the creator's first name, and
-- only for a real share token. Never other names, times or places.
create or replace function public.plan_preview(p_share_token text)
returns table (creator_first_name text)
language sql stable security definer
set search_path = ''
as $$
  select p.first_name
  from public.plans pl
  join public.profiles p on p.id = pl.creator_id
  where pl.share_token = p_share_token;
$$;

revoke all on function public.create_plan(text, uuid[], date, date, int, text, smallint, timestamptz, timestamptz[]) from public, anon;
revoke all on function public.save_answers(uuid, uuid[]) from public, anon;
revoke all on function public.plan_people(uuid) from public, anon;
revoke all on function public.plan_slot_counts(uuid) from public, anon;
revoke all on function public.plan_preview(text) from public;
grant execute on function public.create_plan(text, uuid[], date, date, int, text, smallint, timestamptz, timestamptz[]) to authenticated;
grant execute on function public.save_answers(uuid, uuid[]) to authenticated;
grant execute on function public.plan_people(uuid) to authenticated;
grant execute on function public.plan_slot_counts(uuid) to authenticated;
grant execute on function public.plan_preview(text) to anon, authenticated;
