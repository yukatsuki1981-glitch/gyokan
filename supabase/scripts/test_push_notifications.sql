-- Checks for migration 20261202_push_notifications.sql: the tables
-- push_subscriptions / notification_settings / notification_log and the
-- functions notification_due(timestamptz) / notification_mark_sent(uuid, text, date).
-- Run AFTER the migration.
--
-- Accounts: temporary accounts only (gyokan-pn-test-…@example.invalid), made
-- INSIDE each block; the ROLLBACK at the end of the block removes them again,
-- with everything they did. No real account is used or changed.
-- The events used are in March 2031, so real events don't get mixed in
-- (and notification_due's results are filtered to the temporary accounts).
--
-- Run each block separately (select it, then Run). Each block shows one
-- result table. All rows must show ok = true.
--   Block S and Block 0 only read.
--   Blocks 1–4 end with ROLLBACK: nothing they do is kept.


-- ═════════════════════════════════════════════════════════════════════════════
-- Block S — structure (read-only)
-- ═════════════════════════════════════════════════════════════════════════════
with t(name, oid) as (
  select 'push', to_regclass('public.push_subscriptions')::oid
  union all select 'settings', to_regclass('public.notification_settings')::oid
  union all select 'log', to_regclass('public.notification_log')::oid
),
f(name, oid) as (
  select 'due', 'public.notification_due(timestamptz)'::regprocedure::oid
  union all select 'mark', 'public.notification_mark_sent(uuid, text, date)'::regprocedure::oid
),
cols(tname, list) as (
  select c.table_name, string_agg(c.column_name || ':' || c.data_type || ':' || c.is_nullable, ',' order by c.ordinal_position)
    from information_schema.columns c
   where c.table_schema = 'public'
     and c.table_name in ('push_subscriptions', 'notification_settings', 'notification_log')
   group by c.table_name
),
r(no, check_name, expected, actual) as (
  select 1, 'the 3 tables exist', '3', (select count(oid) from t)::text
  union all select 2, 'push_subscriptions: columns',
    'id:uuid:NO,user_id:uuid:NO,endpoint:text:NO,p256dh:text:NO,auth:text:NO,user_agent:text:YES,'
    || 'created_at:timestamp with time zone:NO,last_seen_at:timestamp with time zone:NO',
    (select list from cols where tname = 'push_subscriptions')
  union all select 3, 'notification_settings: columns',
    'user_id:uuid:NO,morning_enabled:boolean:NO,morning_time:time without time zone:NO,'
    || 'evening_enabled:boolean:NO,evening_time:time without time zone:NO,include_titles:boolean:NO,'
    || 'timezone:text:NO,updated_at:timestamp with time zone:NO',
    (select list from cols where tname = 'notification_settings')
  union all select 4, 'notification_log: columns',
    'id:uuid:NO,user_id:uuid:NO,kind:text:NO,target_date:date:NO,sent_at:timestamp with time zone:NO',
    (select list from cols where tname = 'notification_log')
  union all select 5, 'RLS is on (push / settings / log)', 'true / true / true',
    (select string_agg(c.relrowsecurity::text, ' / ' order by array_position(array['push', 'settings', 'log'], t.name))
       from t join pg_class c on c.oid = t.oid)
  union all select 6, 'number of policies (push / settings / log)', '4 / 3 / 0',
    (select string_agg((select count(*) from pg_policy p where p.polrelid = t.oid)::text, ' / '
                       order by array_position(array['push', 'settings', 'log'], t.name)) from t)
  union all select 7, 'unique: endpoint / (user_id, kind, target_date)', 'true / true',
    exists (select 1 from pg_constraint where conrelid = 'public.push_subscriptions'::regclass
             and contype = 'u' and pg_get_constraintdef(oid) = 'UNIQUE (endpoint)')::text || ' / ' ||
    exists (select 1 from pg_constraint where conrelid = 'public.notification_log'::regclass
             and contype = 'u' and pg_get_constraintdef(oid) = 'UNIQUE (user_id, kind, target_date)')::text
  union all select 8, 'notification_log.kind allows only morning / evening', 'true',
    exists (select 1 from pg_constraint where conrelid = 'public.notification_log'::regclass
             and contype = 'c' and pg_get_constraintdef(oid) like '%morning%evening%')::text
  union all select 9, 'user_id references auth.users on delete cascade (push / settings / log)', '1 / 1 / 1',
    (select string_agg((select count(*) from pg_constraint k
                         where k.conrelid = t.oid and k.contype = 'f'
                           and k.confrelid = 'auth.users'::regclass and k.confdeltype = 'c')::text, ' / '
                       order by array_position(array['push', 'settings', 'log'], t.name)) from t)
  union all select 10, 'anon: any access to the tables (push / settings / log)', 'false / false / false',
    (select string_agg(has_table_privilege('anon', t.oid, 'SELECT, INSERT, UPDATE, DELETE')::text, ' / '
                       order by array_position(array['push', 'settings', 'log'], t.name)) from t)
  union all select 11, 'authenticated on push_subscriptions: select / insert / update / delete',
    'true / true / true / true',
    has_table_privilege('authenticated', 'public.push_subscriptions', 'SELECT')::text || ' / ' ||
    has_table_privilege('authenticated', 'public.push_subscriptions', 'INSERT')::text || ' / ' ||
    has_table_privilege('authenticated', 'public.push_subscriptions', 'UPDATE')::text || ' / ' ||
    has_table_privilege('authenticated', 'public.push_subscriptions', 'DELETE')::text
  union all select 12, 'authenticated on notification_settings: select / insert / update / delete',
    'true / true / true / false',
    has_table_privilege('authenticated', 'public.notification_settings', 'SELECT')::text || ' / ' ||
    has_table_privilege('authenticated', 'public.notification_settings', 'INSERT')::text || ' / ' ||
    has_table_privilege('authenticated', 'public.notification_settings', 'UPDATE')::text || ' / ' ||
    has_table_privilege('authenticated', 'public.notification_settings', 'DELETE')::text
  union all select 13, 'authenticated: any access to notification_log', 'false',
    has_table_privilege('authenticated', 'public.notification_log', 'SELECT, INSERT, UPDATE, DELETE')::text
  union all select 14, 'notification_due: arguments -> result',
    'p_now timestamp with time zone -> TABLE(user_id uuid, kind text, target_date date, total_count integer, items jsonb)',
    (select pg_get_function_identity_arguments(oid) || ' -> ' || pg_get_function_result(oid) from f where name = 'due')
  union all select 15, 'notification_mark_sent: arguments -> result',
    'p_user_id uuid, p_kind text, p_target_date date -> void',
    (select pg_get_function_identity_arguments(oid) || ' -> ' || pg_get_function_result(oid) from f where name = 'mark')
  union all select 16, 'due / mark_sent: security definer, search_path = public',
    'true search_path=public / true search_path=public',
    (select string_agg(p.prosecdef::text || ' ' || array_to_string(p.proconfig, ','), ' / ' order by f.name)
       from f join pg_proc p on p.oid = f.oid)
  union all select 17, 'due: execute by anon / authenticated / everyone (public) / service_role',
    'false / false / false / true',
    (select has_function_privilege('anon', oid, 'execute')::text || ' / ' ||
            has_function_privilege('authenticated', oid, 'execute')::text || ' / ' ||
            exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                     where p.oid = f.oid and a.grantee = 0 and a.privilege_type = 'EXECUTE')::text || ' / ' ||
            has_function_privilege('service_role', oid, 'execute')::text
       from f where name = 'due')
  union all select 18, 'mark_sent: execute by anon / authenticated / everyone (public) / service_role',
    'false / false / false / true',
    (select has_function_privilege('anon', oid, 'execute')::text || ' / ' ||
            has_function_privilege('authenticated', oid, 'execute')::text || ' / ' ||
            exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                     where p.oid = f.oid and a.grantee = 0 and a.privilege_type = 'EXECUTE')::text || ' / ' ||
            has_function_privilege('service_role', oid, 'execute')::text
       from f where name = 'mark')
)
select no, check_name, expected, actual, expected = actual as ok from r order by no;


-- ═════════════════════════════════════════════════════════════════════════════
-- Block 0 — prerequisites (read-only)
-- ═════════════════════════════════════════════════════════════════════════════
with r(no, check_name, expected, actual) as (
  select 1, 'delete_my_account() exists', '1',
    (select count(*) from pg_proc where proname = 'delete_my_account' and pronamespace = 'public'::regnamespace)::text
  union all select 2, 'remove_household_member(uuid) exists', '1',
    (select count(*) from pg_proc where oid = to_regprocedure('public.remove_household_member(uuid)'))::text
  union all select 3, 'leave_household is v2 (20261123_household_leave_v2.sql)', 'true',
    (select pg_get_functiondef('public.leave_household()'::regprocedure) like '%A copy of each of my shared events%')::text
  union all select 4, 'events has scope / visibility / household_id', '3',
    (select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'events'
        and column_name in ('scope', 'visibility', 'household_id'))::text
  union all select 5, 'set_updated_at() exists', '1',
    (select count(*) from pg_proc where proname = 'set_updated_at' and pronamespace = 'public'::regnamespace)::text
  union all select 6, 'the member limit is 4 (block 3 uses up to 3 members at a time)', '4',
    public.household_member_limit_for(null)::text
  union all select 7, 'no account already uses the temporary test e-mails', '0',
    (select count(*) from auth.users where email like 'gyokan-pn-test-%@example.invalid')::text
  union all select 8, 'triggers on auth.users (must be 0 before blocks 1–4)', '0',
    (select count(*) from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal)::text
)
select no, check_name, expected, actual, expected = actual as ok from r order by no;


-- ═════════════════════════════════════════════════════════════════════════════
-- Block 1 — RLS: each person reads and writes only their own rows;
--   notification_log can not be used from the app
-- ═════════════════════════════════════════════════════════════════════════════
begin;
create temp table pn_result (no int, check_name text, expected text, actual text) on commit drop;
grant all on pn_result to authenticated, anon;
select set_config('tp.a', '00000000-0000-4000-8000-0000000f1001', true),
       set_config('tp.b', '00000000-0000-4000-8000-0000000f1002', true);
insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', current_setting('tp.' || k)::uuid, 'authenticated', 'authenticated',
       'gyokan-pn-test-1' || k || '@example.invalid', now(), now()
  from unnest(array['a', 'b']) as k;
create function pg_temp.act_as(p_user text, p_role text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', p_role)::text, true);
$$;
-- 'ok', or the error code (42501 = not allowed, including an RLS refusal)
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;
set local role authenticated;

-- ── push_subscriptions ──
select pg_temp.act_as(current_setting('tp.a'));
insert into pn_result
select 1, 'A adds an own subscription', 'ok',
  pg_temp.err(format('insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
                      values (%L, %L, %L, %L, %L)', current_setting('tp.a'),
                     'https://example.invalid/pn-test-1a', 'k', 's', 'test A'));
insert into pn_result
select 2, 'A adds a subscription for B', '42501',
  pg_temp.err(format('insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
                      values (%L, %L, %L, %L)', current_setting('tp.b'),
                     'https://example.invalid/pn-test-1x', 'k', 's'));
select pg_temp.act_as(current_setting('tp.b'));
insert into pn_result
select 3, 'B adds an own subscription', 'ok',
  pg_temp.err(format('insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
                      values (%L, %L, %L, %L, %L)', current_setting('tp.b'),
                     'https://example.invalid/pn-test-1b', 'k', 's', 'test B'));
select pg_temp.act_as(current_setting('tp.a'));
insert into pn_result
select 4, 'A sees: all rows / own rows', '1 / 1',
  (select count(*) from public.push_subscriptions)::text || ' / ' ||
  (select count(*) from public.push_subscriptions where user_id = current_setting('tp.a')::uuid)::text;
with u as (
  update public.push_subscriptions set user_agent = 'changed by A'
   where user_id = current_setting('tp.b')::uuid returning 1
)
insert into pn_result select 5, 'A changes B''s subscription (rows changed)', '0', count(*)::text from u;
insert into pn_result
select 6, 'A moves an own subscription to B', '42501',
  pg_temp.err(format('update public.push_subscriptions set user_id = %L where user_id = %L',
                     current_setting('tp.b'), current_setting('tp.a')));
with d as (
  delete from public.push_subscriptions where user_id = current_setting('tp.b')::uuid returning 1
)
insert into pn_result select 7, 'A deletes B''s subscription (rows deleted)', '0', count(*)::text from d;
with u as (
  update public.push_subscriptions set last_seen_at = now()
   where user_id = current_setting('tp.a')::uuid returning 1
)
insert into pn_result select 8, 'A updates an own subscription (rows changed)', '1', count(*)::text from u;

-- ── notification_settings ──
insert into pn_result
select 9, 'A adds own settings', 'ok',
  pg_temp.err(format('insert into public.notification_settings (user_id) values (%L)', current_setting('tp.a')));
insert into pn_result
select 10, 'the defaults (morning / time / evening / time / titles / timezone)',
  'true / 08:00:00 / false / 20:00:00 / true / Asia/Tokyo',
  (select morning_enabled::text || ' / ' || morning_time::text || ' / ' || evening_enabled::text || ' / ' ||
          evening_time::text || ' / ' || include_titles::text || ' / ' || timezone
     from public.notification_settings where user_id = current_setting('tp.a')::uuid);
insert into pn_result
select 11, 'A adds settings for B', '42501',
  pg_temp.err(format('insert into public.notification_settings (user_id) values (%L)', current_setting('tp.b')));
select pg_temp.act_as(current_setting('tp.b'));
insert into pn_result
select 12, 'B adds own settings', 'ok',
  pg_temp.err(format('insert into public.notification_settings (user_id) values (%L)', current_setting('tp.b')));
select pg_temp.act_as(current_setting('tp.a'));
insert into pn_result
select 13, 'A sees settings rows (only own)', '1', (select count(*) from public.notification_settings)::text;
with u as (
  update public.notification_settings set morning_time = '06:00'
   where user_id = current_setting('tp.b')::uuid returning 1
)
insert into pn_result select 14, 'A changes B''s settings (rows changed)', '0', count(*)::text from u;
with u as (
  update public.notification_settings set morning_time = '07:15'
   where user_id = current_setting('tp.a')::uuid returning 1
)
insert into pn_result select 15, 'A changes own settings (rows changed)', '1', count(*)::text from u;
insert into pn_result
select 16, 'A deletes own settings (not allowed: no delete)', '42501',
  pg_temp.err(format('delete from public.notification_settings where user_id = %L', current_setting('tp.a')));

-- ── notification_log (server only) ──
insert into pn_result
select 17, 'A reads notification_log', '42501', pg_temp.err('select count(*) from public.notification_log');
insert into pn_result
select 18, 'A adds to notification_log', '42501',
  pg_temp.err(format('insert into public.notification_log (user_id, kind, target_date) values (%L, %L, %L)',
                     current_setting('tp.a'), 'morning', '2031-03-10'));

-- ── anon ──
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
insert into pn_result
select 19, 'anon reads push / settings / log', '42501 / 42501 / 42501',
  pg_temp.err('select count(*) from public.push_subscriptions') || ' / ' ||
  pg_temp.err('select count(*) from public.notification_settings') || ' / ' ||
  pg_temp.err('select count(*) from public.notification_log');
reset role;

-- ── what is really stored ──
insert into pn_result
select 20, 'B''s rows are as B left them (subscriptions / agent / morning time)', '1 / test B / 08:00:00',
  (select count(*) from public.push_subscriptions where user_id = current_setting('tp.b')::uuid)::text || ' / ' ||
  (select user_agent from public.push_subscriptions where user_id = current_setting('tp.b')::uuid) || ' / ' ||
  (select morning_time::text from public.notification_settings where user_id = current_setting('tp.b')::uuid);
insert into pn_result
select 21, 'A''s rows (subscriptions / morning time) / notification_log rows', '1 / 07:15:00 / 0',
  (select count(*) from public.push_subscriptions where user_id = current_setting('tp.a')::uuid)::text || ' / ' ||
  (select morning_time::text from public.notification_settings where user_id = current_setting('tp.a')::uuid) || ' / ' ||
  (select count(*) from public.notification_log where user_id in (current_setting('tp.a')::uuid,
                                                                   current_setting('tp.b')::uuid))::text;

select no, check_name, expected, actual, expected = actual as ok from pn_result order by no;
rollback;


-- ═════════════════════════════════════════════════════════════════════════════
-- Block 2 — delete_my_account() removes the person's rows in all 3 tables;
--   another person's rows stay
-- ═════════════════════════════════════════════════════════════════════════════
begin;
create temp table pn_result (no int, check_name text, expected text, actual text) on commit drop;
grant all on pn_result to authenticated, anon;
select set_config('tp.a', '00000000-0000-4000-8000-0000000f2001', true),
       set_config('tp.b', '00000000-0000-4000-8000-0000000f2002', true);
insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', current_setting('tp.' || k)::uuid, 'authenticated', 'authenticated',
       'gyokan-pn-test-2' || k || '@example.invalid', now(), now()
  from unnest(array['a', 'b']) as k;
create function pg_temp.act_as(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.rows_of(p_user uuid) returns text language sql as $$
  select (select count(*) from public.push_subscriptions where user_id = p_user)::text || ' / ' ||
         (select count(*) from public.notification_settings where user_id = p_user)::text || ' / ' ||
         (select count(*) from public.notification_log where user_id = p_user)::text;
$$;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
select current_setting('tp.' || k)::uuid, 'https://example.invalid/pn-test-2' || k, 'k', 's'
  from unnest(array['a', 'b']) as k;
insert into public.notification_settings (user_id)
select current_setting('tp.' || k)::uuid from unnest(array['a', 'b']) as k;
select public.notification_mark_sent(current_setting('tp.' || k)::uuid, 'morning', '2031-03-10')
  from unnest(array['a', 'b']) as k;
insert into pn_result
select 1, 'before: A''s rows (subscriptions / settings / log)', '1 / 1 / 1', pg_temp.rows_of(current_setting('tp.a')::uuid);

set local role authenticated;
select pg_temp.act_as(current_setting('tp.a'));
do $$ begin
  perform public.delete_my_account();
  insert into pn_result values (2, 'A deletes the account', 'deleted', 'deleted');
exception when others then
  insert into pn_result values (2, 'A deletes the account', 'deleted', sqlerrm);
end $$;
reset role;

insert into pn_result
select 3, 'after: A''s rows (subscriptions / settings / log)', '0 / 0 / 0', pg_temp.rows_of(current_setting('tp.a')::uuid)
union all select 4, 'after: B''s rows stay (subscriptions / settings / log)', '1 / 1 / 1',
  pg_temp.rows_of(current_setting('tp.b')::uuid)
union all select 5, 'A''s account is gone / B''s stays', '0 / 1',
  (select count(*) from auth.users where id = current_setting('tp.a')::uuid)::text || ' / ' ||
  (select count(*) from auth.users where id = current_setting('tp.b')::uuid)::text;

select no, check_name, expected, actual, expected = actual as ok from pn_result order by no;
rollback;


-- ═════════════════════════════════════════════════════════════════════════════
-- Block 3 — notification_due: who gets which summary, and what it holds
--   (the day used: 2031-03-10. Times are Japan time (+09) unless noted.)
-- ═════════════════════════════════════════════════════════════════════════════
begin;
create temp table pn_result (no int, check_name text, expected text, actual text) on commit drop;
grant all on pn_result to authenticated, anon;
-- a: no settings row (defaults)   b: morning off       c: no subscription
-- d: no event that day            e: already sent      f: evening on, morning off
-- g: group creator  k: member     l: joins, then leaves m: joins, then removed
-- t: America/New_York             z: unknown timezone  p: many events
-- r: an event from the night before   q: no titles     y: morning at 23:50
select set_config('tp.' || k, '00000000-0000-4000-8000-0000000f30' || lpad(i::text, 2, '0'), true)
  from unnest(array['a', 'b', 'c', 'd', 'e', 'f', 'g', 'k', 'l', 'm', 't', 'z', 'p', 'r', 'q', 'y'])
       with ordinality as x(k, i);
insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', current_setting('tp.' || k)::uuid, 'authenticated', 'authenticated',
       'gyokan-pn-test-3' || k || '@example.invalid', now(), now()
  from unnest(array['a', 'b', 'c', 'd', 'e', 'f', 'g', 'k', 'l', 'm', 't', 'z', 'p', 'r', 'q', 'y']) as k;
create function pg_temp.act_as(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
-- An event made by p_user, through the app's own rules (RLS and triggers).
create function pg_temp.ev(p_user text, p_title text, p_start timestamptz, p_end timestamptz default null,
                           p_scope text default 'private', p_vis text default 'shared')
returns void language sql as $$
  select pg_temp.act_as(p_user);
  insert into public.events (user_id, title, start_time, end_time, scope, visibility)
  values (p_user::uuid, p_title, p_start, p_end, p_scope, p_vis);
$$;
-- "kind target_date total_count" of the person's rows, or '-' when none.
create function pg_temp.due(p_user text, p_now timestamptz) returns text language sql as $$
  select coalesce(string_agg(d.kind || ' ' || d.target_date || ' ' || d.total_count, ', ' order by d.kind), '-')
    from public.notification_due(p_now) d where d.user_id = p_user::uuid;
$$;
create function pg_temp.titles(p_user text, p_now timestamptz) returns text language sql as $$
  select coalesce(string_agg(x.i ->> 'title', ',' order by x.o), '-')
    from public.notification_due(p_now) d, jsonb_array_elements(d.items) with ordinality as x(i, o)
   where d.user_id = p_user::uuid;
$$;
-- "time/all_day/continued" of each item ('-' for no time)
create function pg_temp.times(p_user text, p_now timestamptz) returns text language sql as $$
  select coalesce(string_agg(coalesce(x.i ->> 'time', '-') || '/' || (x.i ->> 'all_day') || '/' || (x.i ->> 'continued'),
                             ',' order by x.o), '-')
    from public.notification_due(p_now) d, jsonb_array_elements(d.items) with ordinality as x(i, o)
   where d.user_id = p_user::uuid;
$$;
select set_config('tp.now', '2031-03-10 08:10:00+09', true);

-- Subscriptions: everyone but c.
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
select current_setting('tp.' || k)::uuid, 'https://example.invalid/pn-test-3' || k, 'k', 's'
  from unnest(array['a', 'b', 'd', 'e', 'f', 'g', 'k', 'l', 'm', 't', 'z', 'p', 'r', 'q', 'y']) as k;
-- Settings (a has none).
insert into public.notification_settings (user_id, morning_enabled, morning_time, evening_enabled, include_titles, timezone)
values (current_setting('tp.b')::uuid, false, '08:00', false, true, 'Asia/Tokyo'),
       (current_setting('tp.c')::uuid, true, '08:00', false, true, 'Asia/Tokyo'),
       (current_setting('tp.f')::uuid, false, '08:00', true, true, 'Asia/Tokyo'),
       (current_setting('tp.t')::uuid, true, '08:00', false, true, 'America/New_York'),
       (current_setting('tp.z')::uuid, true, '08:00', false, true, 'Not/A_Zone'),
       (current_setting('tp.q')::uuid, true, '08:00', false, false, 'Asia/Tokyo'),
       (current_setting('tp.y')::uuid, true, '23:50', false, true, 'Asia/Tokyo');
-- e: today's morning summary is already sent.
insert into public.notification_log (user_id, kind, target_date) values (current_setting('tp.e')::uuid, 'morning', '2031-03-10');
-- The group: g creates it, k joins.
select public.ensure_household_for(current_setting('tp.g')::uuid);

set local role authenticated;
select pg_temp.act_as(current_setting('tp.g'));
select set_config('tp.tok1', public.create_household_invite(), true);
select pg_temp.act_as(current_setting('tp.k'));
select public.accept_household_invite(current_setting('tp.tok1'), false);

-- Events.
select pg_temp.ev(current_setting('tp.a'), 'A今日', '2031-03-10 10:00+09');
select pg_temp.ev(current_setting('tp.a'), 'A仕事', '2031-03-10 11:00+09', null, 'work');
select pg_temp.ev(current_setting('tp.a'), 'A明日', '2031-03-11 10:00+09');
select pg_temp.ev(current_setting('tp.b'), 'B今日', '2031-03-10 10:00+09');
select pg_temp.ev(current_setting('tp.c'), 'C今日', '2031-03-10 10:00+09');
select pg_temp.ev(current_setting('tp.d'), 'D明後日', '2031-03-12 10:00+09');
select pg_temp.ev(current_setting('tp.e'), 'E今日', '2031-03-10 10:00+09');
select pg_temp.ev(current_setting('tp.f'), 'F今日', '2031-03-10 10:00+09');
select pg_temp.ev(current_setting('tp.f'), 'F明日1', '2031-03-11 09:00+09');
select pg_temp.ev(current_setting('tp.f'), 'F明日2', '2031-03-11 19:00+09');
select pg_temp.ev(current_setting('tp.g'), 'G共有', '2031-03-10 10:00+09', null, 'private', 'shared');
select pg_temp.ev(current_setting('tp.g'), 'G自分だけ', '2031-03-10 11:00+09', null, 'private', 'only_me');
select pg_temp.ev(current_setting('tp.t'), 'T夜', '2031-03-11 03:30+00');  -- New York: 03-10 23:30
select pg_temp.ev(current_setting('tp.z'), 'Z今日', '2031-03-10 10:00+09');
select pg_temp.ev(current_setting('tp.p'), 'P終日', '2031-03-10 00:00+09');
select pg_temp.ev(current_setting('tp.p'), 'P連休', '2031-03-09 00:00+09', '2031-03-11 00:00+09');
select pg_temp.ev(current_setting('tp.p'), 'P9時', '2031-03-10 09:00+09', '2031-03-10 10:00+09');
select pg_temp.ev(current_setting('tp.p'), 'P7時', '2031-03-10 07:00+09');
select pg_temp.ev(current_setting('tp.p'), 'P13時', '2031-03-10 13:00+09');
select pg_temp.ev(current_setting('tp.p'), 'P明日', '2031-03-11 09:00+09');
select pg_temp.ev(current_setting('tp.p'), 'P昨日', '2031-03-09 10:00+09');
select pg_temp.ev(current_setting('tp.r'), 'R夜ふかし', '2031-03-09 22:00+09', '2031-03-10 02:00+09');
select pg_temp.ev(current_setting('tp.q'), 'Q今日', '2031-03-10 10:00+09');
select pg_temp.ev(current_setting('tp.y'), 'Y今日', '2031-03-10 10:00+09');

-- l joins (third), is counted while a member, then leaves.
select pg_temp.act_as(current_setting('tp.g'));
select set_config('tp.tok2', public.create_household_invite(), true);
select pg_temp.act_as(current_setting('tp.l'));
select public.accept_household_invite(current_setting('tp.tok2'), false);
reset role;
insert into pn_result
select 15, 'l while a member: g''s shared event', 'morning 2031-03-10 1', pg_temp.due(current_setting('tp.l'), current_setting('tp.now')::timestamptz);
set local role authenticated;
select pg_temp.act_as(current_setting('tp.l'));
select public.leave_household();
-- m joins, is counted while a member, then g removes m.
select pg_temp.act_as(current_setting('tp.g'));
select set_config('tp.tok3', public.create_household_invite(), true);
select pg_temp.act_as(current_setting('tp.m'));
select public.accept_household_invite(current_setting('tp.tok3'), false);
reset role;
insert into pn_result
select 17, 'm while a member: g''s shared event', 'morning 2031-03-10 1', pg_temp.due(current_setting('tp.m'), current_setting('tp.now')::timestamptz);
set local role authenticated;
select pg_temp.act_as(current_setting('tp.g'));
select public.remove_household_member(current_setting('tp.m')::uuid);
reset role;

-- ── checks (as the server would call it) ──
insert into pn_result
select 1, 'a (set 08:00) at 07:59: not yet', '-', pg_temp.due(current_setting('tp.a'), '2031-03-10 07:59+09')
union all select 2, 'a at 08:00', 'morning 2031-03-10 1', pg_temp.due(current_setting('tp.a'), '2031-03-10 08:00+09')
union all select 3, 'a at 08:30 (30 minutes after)', 'morning 2031-03-10 1', pg_temp.due(current_setting('tp.a'), '2031-03-10 08:30+09')
union all select 4, 'a at 08:31: too late', '-', pg_temp.due(current_setting('tp.a'), '2031-03-10 08:31+09')
union all select 5, 'a: own event counted, task-mode (work) event and other days not', 'A今日',
  pg_temp.titles(current_setting('tp.a'), current_setting('tp.now')::timestamptz)
union all select 6, 'a (no settings row): evening is off by default, at 20:10 / settings rows', '- / 0',
  pg_temp.due(current_setting('tp.a'), '2031-03-10 20:10+09') || ' / ' ||
  (select count(*) from public.notification_settings where user_id = current_setting('tp.a')::uuid)::text
union all select 7, 'b: morning off', '-', pg_temp.due(current_setting('tp.b'), current_setting('tp.now')::timestamptz)
union all select 8, 'c: no subscription', '-', pg_temp.due(current_setting('tp.c'), current_setting('tp.now')::timestamptz)
union all select 9, 'd: no event that day (only one 2 days later)', '-', pg_temp.due(current_setting('tp.d'), current_setting('tp.now')::timestamptz)
union all select 10, 'e: already sent', '-', pg_temp.due(current_setting('tp.e'), current_setting('tp.now')::timestamptz)
union all select 11, 'f: morning (off) at 08:10 | evening at 20:05 is for tomorrow', '- | evening 2031-03-11 2',
  pg_temp.due(current_setting('tp.f'), current_setting('tp.now')::timestamptz) || ' | ' ||
  pg_temp.due(current_setting('tp.f'), '2031-03-10 20:05+09')
union all select 12, 'f: the evening items are tomorrow''s events', 'F明日1,F明日2',
  pg_temp.titles(current_setting('tp.f'), '2031-03-10 20:05+09')
union all select 13, 'g (creator): own shared + own 自分だけ', 'morning 2031-03-10 2',
  pg_temp.due(current_setting('tp.g'), current_setting('tp.now')::timestamptz)
union all select 14, 'k (member): g''s shared event only, not g''s 自分だけ', 'morning 2031-03-10 1 | G共有',
  pg_temp.due(current_setting('tp.k'), current_setting('tp.now')::timestamptz) || ' | ' ||
  pg_temp.titles(current_setting('tp.k'), current_setting('tp.now')::timestamptz)
union all select 16, 'l after leaving: nothing of the group', '-', pg_temp.due(current_setting('tp.l'), current_setting('tp.now')::timestamptz)
union all select 18, 'm after being removed: nothing of the group', '-', pg_temp.due(current_setting('tp.m'), current_setting('tp.now')::timestamptz)
union all select 19, 't (New York) at 08:10 New York: the event at 23:30 New York | its time', 'morning 2031-03-10 1 | 23:30/false/false',
  pg_temp.due(current_setting('tp.t'), '2031-03-10 12:10+00') || ' | ' ||
  pg_temp.times(current_setting('tp.t'), '2031-03-10 12:10+00')
union all select 20, 't at 08:10 Japan time (19:10 New York): not yet', '-',
  pg_temp.due(current_setting('tp.t'), current_setting('tp.now')::timestamptz)
union all select 21, 'z (unknown timezone): treated as Asia/Tokyo', 'morning 2031-03-10 1',
  pg_temp.due(current_setting('tp.z'), current_setting('tp.now')::timestamptz)
union all select 22, 'p: total_count is all of the day''s events', 'morning 2031-03-10 5',
  pg_temp.due(current_setting('tp.p'), current_setting('tp.now')::timestamptz)
union all select 23, 'p: items are the first 3 (all-day first, then by start time)', 'P連休,P終日,P7時',
  pg_temp.titles(current_setting('tp.p'), current_setting('tp.now')::timestamptz)
union all select 24, 'p: items time / all_day / continued', '-/true/false,-/true/false,07:00/false/false',
  pg_temp.times(current_setting('tp.p'), current_setting('tp.now')::timestamptz)
union all select 25, 'p on 03-11: the multi-day all-day event on its last day + P明日', 'morning 2031-03-11 2 | P連休,P明日',
  pg_temp.due(current_setting('tp.p'), '2031-03-11 08:10+09') || ' | ' ||
  pg_temp.titles(current_setting('tp.p'), '2031-03-11 08:10+09')
union all select 26, 'r: an event from 22:00 the day before to 02:00 counts, with no time', 'morning 2031-03-10 1 | -/false/true',
  pg_temp.due(current_setting('tp.r'), current_setting('tp.now')::timestamptz) || ' | ' ||
  pg_temp.times(current_setting('tp.r'), current_setting('tp.now')::timestamptz)
union all select 27, 'q (no titles): count stays, the title is empty', 'morning 2031-03-10 1 | []',
  pg_temp.due(current_setting('tp.q'), current_setting('tp.now')::timestamptz) || ' | [' ||
  pg_temp.titles(current_setting('tp.q'), current_setting('tp.now')::timestamptz) || ']'
union all select 28, 'y (set 23:50) at 00:10 the next day: still sent, for 03-10', 'morning 2031-03-10 1',
  pg_temp.due(current_setting('tp.y'), '2031-03-11 00:10+09')
union all select 29, 'y at 00:21 the next day: too late', '-',
  pg_temp.due(current_setting('tp.y'), '2031-03-11 00:21+09');

select no, check_name, expected, actual, expected = actual as ok from pn_result order by no;
rollback;


-- ═════════════════════════════════════════════════════════════════════════════
-- Block 4 — notification_mark_sent, and who may call the two functions
-- ═════════════════════════════════════════════════════════════════════════════
begin;
create temp table pn_result (no int, check_name text, expected text, actual text) on commit drop;
grant all on pn_result to authenticated, anon, service_role;
select set_config('tp.a', '00000000-0000-4000-8000-0000000f4001', true);
insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', current_setting('tp.a')::uuid, 'authenticated', 'authenticated',
        'gyokan-pn-test-4a@example.invalid', now(), now());
create function pg_temp.act_as(p_user text, p_role text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', p_role)::text, true);
$$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;
create function pg_temp.due(p_user text, p_now timestamptz) returns text language sql as $$
  select coalesce(string_agg(d.kind || ' ' || d.target_date || ' ' || d.total_count, ', ' order by d.kind), '-')
    from public.notification_due(p_now) d where d.user_id = p_user::uuid;
$$;
create function pg_temp.log_rows() returns text language sql as $$
  select count(*)::text from public.notification_log where user_id = current_setting('tp.a')::uuid;
$$;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
values (current_setting('tp.a')::uuid, 'https://example.invalid/pn-test-4a', 'k', 's');
insert into public.notification_settings (user_id, evening_enabled) values (current_setting('tp.a')::uuid, true);
set local role authenticated;
select pg_temp.act_as(current_setting('tp.a'));
insert into public.events (user_id, title, start_time, scope, visibility) values
  (current_setting('tp.a')::uuid, 'A今日', '2031-03-10 10:00+09', 'private', 'shared'),
  (current_setting('tp.a')::uuid, 'A明日', '2031-03-11 10:00+09', 'private', 'shared');
reset role;

insert into pn_result
select 1, 'before: morning at 08:10 / evening at 20:05', 'morning 2031-03-10 1 / evening 2031-03-11 1',
  pg_temp.due(current_setting('tp.a'), '2031-03-10 08:10+09') || ' / ' ||
  pg_temp.due(current_setting('tp.a'), '2031-03-10 20:05+09');
insert into pn_result
select 2, 'mark_sent (morning, 03-10)', 'ok',
  pg_temp.err(format('select public.notification_mark_sent(%L, %L, %L)', current_setting('tp.a'), 'morning', '2031-03-10'));
insert into pn_result
select 3, 'mark_sent again (same): no error', 'ok',
  pg_temp.err(format('select public.notification_mark_sent(%L, %L, %L)', current_setting('tp.a'), 'morning', '2031-03-10'));
insert into pn_result
select 4, 'rows in notification_log', '1', pg_temp.log_rows();
insert into pn_result
select 5, 'after: morning is not due any more / evening still is', '- / evening 2031-03-11 1',
  pg_temp.due(current_setting('tp.a'), '2031-03-10 08:10+09') || ' / ' ||
  pg_temp.due(current_setting('tp.a'), '2031-03-10 20:05+09');
insert into pn_result
select 6, 'mark_sent with an unknown kind (check violation)', '23514',
  pg_temp.err(format('select public.notification_mark_sent(%L, %L, %L)', current_setting('tp.a'), 'noon', '2031-03-10'));

-- ── service_role (the server) can call both ──
set local role service_role;
insert into pn_result
select 7, 'service_role: due / mark_sent (evening, 03-11)', 'ok / ok',
  pg_temp.err('select count(*) from public.notification_due(''2031-03-10 20:05+09'')') || ' / ' ||
  pg_temp.err(format('select public.notification_mark_sent(%L, %L, %L)', current_setting('tp.a'), 'evening', '2031-03-11'));
reset role;

-- ── the app's roles can not ──
set local role authenticated;
select pg_temp.act_as(current_setting('tp.a'));
insert into pn_result
select 8, 'authenticated: due / mark_sent', '42501 / 42501',
  pg_temp.err('select count(*) from public.notification_due()') || ' / ' ||
  pg_temp.err(format('select public.notification_mark_sent(%L, %L, %L)', current_setting('tp.a'), 'morning', '2031-03-12'));
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
insert into pn_result
select 9, 'anon: due / mark_sent', '42501 / 42501',
  pg_temp.err('select count(*) from public.notification_due()') || ' / ' ||
  pg_temp.err(format('select public.notification_mark_sent(%L, %L, %L)', current_setting('tp.a'), 'morning', '2031-03-12'));
reset role;

insert into pn_result
select 10, 'after: evening is not due any more / log rows (morning + evening only)', '- / 2',
  pg_temp.due(current_setting('tp.a'), '2031-03-10 20:05+09') || ' / ' || pg_temp.log_rows();

select no, check_name, expected, actual, expected = actual as ok from pn_result order by no;
rollback;
