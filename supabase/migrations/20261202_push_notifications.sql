-- Web Push: a morning summary of today's events and an evening summary of
-- tomorrow's events. Only these two kinds (no task reminders, no
-- "N minutes before" notifications).
--
--   * push_subscriptions    — where to send (one row per browser / device).
--                             Each person reads and writes only their own rows.
--   * notification_settings — per person. No row = the defaults below
--                             (morning on at 08:00, evening off at 20:00).
--   * notification_log      — what was sent; prevents sending twice.
--                             Server only: the app can not read or write it.
--   * notification_due(p_now)            — who should get which summary now.
--   * notification_mark_sent(user, kind, date) — records a sent summary.
--     Both are for the server (service_role) only.
--
-- Only new tables and functions: no existing table or function is changed.
-- All three tables reference auth.users with on delete cascade, so
-- delete_my_account() (which deletes the auth.users row) removes them too.
-- Safe to run more than once.

-- ─── push_subscriptions ─────────────────────────────────────────────────────
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

revoke all on table public.push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on table public.push_subscriptions to authenticated;
grant all on table public.push_subscriptions to service_role;

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own" on public.push_subscriptions
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "push_subscriptions_update_own" on public.push_subscriptions;
create policy "push_subscriptions_update_own" on public.push_subscriptions
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own" on public.push_subscriptions
  for delete to authenticated using (user_id = auth.uid());

-- ─── notification_settings ──────────────────────────────────────────────────
create table if not exists public.notification_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  morning_enabled boolean not null default true,
  morning_time time not null default '08:00',
  evening_enabled boolean not null default false,
  evening_time time not null default '20:00',
  -- Show event titles in the notification text (false: only the count).
  include_titles boolean not null default true,
  -- IANA name. An unknown name is treated as 'Asia/Tokyo' by notification_due.
  timezone text not null default 'Asia/Tokyo',
  updated_at timestamptz not null default now()
);

alter table public.notification_settings enable row level security;

revoke all on table public.notification_settings from public, anon, authenticated;
grant select, insert, update on table public.notification_settings to authenticated;
grant all on table public.notification_settings to service_role;

drop policy if exists "notification_settings_select_own" on public.notification_settings;
create policy "notification_settings_select_own" on public.notification_settings
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "notification_settings_insert_own" on public.notification_settings;
create policy "notification_settings_insert_own" on public.notification_settings
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "notification_settings_update_own" on public.notification_settings;
create policy "notification_settings_update_own" on public.notification_settings
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop trigger if exists notification_settings_set_updated_at on public.notification_settings;
create trigger notification_settings_set_updated_at
  before update on public.notification_settings
  for each row execute function public.set_updated_at();

-- ─── notification_log ───────────────────────────────────────────────────────
create table if not exists public.notification_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  target_date date not null,
  sent_at timestamptz not null default now(),
  constraint notification_log_kind_check check (kind in ('morning', 'evening')),
  constraint notification_log_user_kind_date_key unique (user_id, kind, target_date)
);

-- RLS on with no policy: nobody but the server (service_role, which bypasses
-- RLS) can use it. The grants are removed as well.
alter table public.notification_log enable row level security;

revoke all on table public.notification_log from public, anon, authenticated;
grant all on table public.notification_log to service_role;

-- ─── notification_due ───────────────────────────────────────────────────────
-- One row per person and kind that should be sent now:
--   * only people with at least one push_subscriptions row;
--   * only enabled kinds (no settings row: morning on 08:00, evening off 20:00);
--   * the person's local time (their timezone) is from the set time up to 30
--     minutes after it (a scheduled run every 5–15 minutes may miss a few
--     times and still send). Before the set time: not yet;
--   * target_date: morning = the local date of the set time (today),
--     evening = the next day (tomorrow);
--   * not already in notification_log;
--   * at least one event the person can see covers target_date.
--
-- "Events the person can see" = the same rule as the events select policy
-- (events_select_household): my events, and the shared (visibility 'shared')
-- events of a household I am in now. A person who left or was removed is
-- not in household_members any more, so that household's events are not
-- counted. Only scope 'private' events count: the app shows events only in
-- private mode's calendar (components/private/PrivateModeSection.tsx).
--
-- Dates follow lib/gyokan/events.ts, in the person's timezone:
--   * an event covers the local dates from the date of start_time to the date
--     of end_time (no end_time, or an end before the start: one day), so a
--     multi-day event counts on each of its days;
--   * all-day = starts at local 00:00 with no end_time, or (multi-day) also
--     ends at local 00:00 of its last day.
--
-- items: the first 3 events, all-day first, then by start time —
--   {"time": "HH:MM" | null, "all_day": bool, "continued": bool, "title": text}
--   time is null for all-day events and for a timed event that started on
--   an earlier day (continued = true). title is '' when include_titles is false.
create or replace function public.notification_due(p_now timestamptz default now())
returns table (user_id uuid, kind text, target_date date, total_count integer, items jsonb)
language sql stable security definer set search_path = public as $$
  with subscribed as (
    select distinct ps.user_id as uid from public.push_subscriptions ps
  ),
  person as (
    select s.uid,
           coalesce(n.morning_enabled, true) as morning_enabled,
           coalesce(n.morning_time, time '08:00') as morning_time,
           coalesce(n.evening_enabled, false) as evening_enabled,
           coalesce(n.evening_time, time '20:00') as evening_time,
           coalesce(n.include_titles, true) as include_titles,
           coalesce(tz.name, 'Asia/Tokyo') as tz
      from subscribed s
      left join public.notification_settings n on n.user_id = s.uid
      left join pg_catalog.pg_timezone_names tz on tz.name = n.timezone
  ),
  candidate as (
    -- The set time on today's and yesterday's local date (yesterday's covers
    -- a set time just before midnight whose 30 minutes run past it).
    select p.uid, k.kind, p.include_titles, p.tz,
           (p_now at time zone p.tz) as local_now,
           d.local_date + k.at_time as scheduled_local,
           case when k.kind = 'morning' then d.local_date else d.local_date + 1 end as target
      from person p
      cross join lateral (values ('morning', p.morning_enabled, p.morning_time),
                                 ('evening', p.evening_enabled, p.evening_time)) as k(kind, enabled, at_time)
      cross join lateral (values ((p_now at time zone p.tz)::date),
                                 ((p_now at time zone p.tz)::date - 1)) as d(local_date)
     where k.enabled
  ),
  due as (
    select c.uid, c.kind, c.include_titles, c.tz, c.target,
           (c.target::timestamp at time zone c.tz) as day_start,
           ((c.target + 1)::timestamp at time zone c.tz) as next_day_start
      from candidate c
     where c.local_now >= c.scheduled_local
       and c.local_now <= c.scheduled_local + interval '30 minutes'
       and not exists (
         select 1 from public.notification_log l
          where l.user_id = c.uid and l.kind = c.kind and l.target_date = c.target
       )
  ),
  visible as (
    select d.uid, d.kind, d.target, d.include_titles,
           e.id, e.title, e.start_time, e.sort_order,
           e.start_time < d.day_start as continued,
           (e.start_time at time zone d.tz) as start_local,
           ((e.start_time at time zone d.tz)::time = time '00:00'
             and (e.end_time is null
                  or ((e.end_time at time zone d.tz)::time = time '00:00'
                      and (e.end_time at time zone d.tz)::date > (e.start_time at time zone d.tz)::date))) as all_day
      from due d
      join public.events e
        on coalesce(e.scope, 'private') = 'private'
       and (e.user_id = d.uid
            or (e.visibility = 'shared'
                and e.household_id is not null
                and exists (select 1 from public.household_members m
                             where m.household_id = e.household_id and m.user_id = d.uid)))
       -- covers target: starts before the next day and ends on or after its start
       and e.start_time < d.next_day_start
       and greatest(coalesce(e.end_time, e.start_time), e.start_time) >= d.day_start
  ),
  ranked as (
    select v.*,
           row_number() over w as rn,
           count(*) over (partition by v.uid, v.kind) as total
      from visible v
    window w as (partition by v.uid, v.kind order by v.all_day desc, v.start_time, v.sort_order, v.id)
  )
  select r.uid, r.kind, r.target, max(r.total)::integer,
         jsonb_agg(
           jsonb_build_object(
             'time', case when r.all_day or r.continued then null else to_char(r.start_local, 'HH24:MI') end,
             'all_day', r.all_day,
             'continued', r.continued and not r.all_day,
             'title', case when r.include_titles then r.title else '' end
           ) order by r.rn
         ) filter (where r.rn <= 3)
    from ranked r
   group by r.uid, r.kind, r.target
$$;

revoke all on function public.notification_due(timestamptz) from public, anon, authenticated;
grant execute on function public.notification_due(timestamptz) to service_role;

-- ─── notification_mark_sent ─────────────────────────────────────────────────
-- Records a sent summary. Already recorded: does nothing (no error).
create or replace function public.notification_mark_sent(p_user_id uuid, p_kind text, p_target_date date)
returns void language sql volatile security definer set search_path = public as $$
  insert into public.notification_log (user_id, kind, target_date)
  values (p_user_id, p_kind, p_target_date)
  on conflict (user_id, kind, target_date) do nothing;
$$;

revoke all on function public.notification_mark_sent(uuid, text, date) from public, anon, authenticated;
grant execute on function public.notification_mark_sent(uuid, text, date) to service_role;
