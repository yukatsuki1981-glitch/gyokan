-- Checks for invite_household_has_multiple_members(p_token)
-- (migration 20261201_invite_group_size.sql). Run AFTER the migration.
--
-- Accounts: temporary accounts only (gyokan-gs-test-…@example.invalid), made
-- INSIDE each block; the ROLLBACK at the end of the block removes them again,
-- with everything they did. No real account is used or changed.
--
-- Run each block separately (select it, then Run). Each block shows one
-- result table. All rows must show ok = true.
--   Block S and Block 0 only read.
--   Blocks 1–3 end with ROLLBACK: nothing they do is kept.


-- ═════════════════════════════════════════════════════════════════════════════
-- Block S — structure (read-only)
-- ═════════════════════════════════════════════════════════════════════════════
with f(name, fid) as (
  select 'new', 'public.invite_household_has_multiple_members(text)'::regprocedure::oid
  union all select 'check', 'public.check_household_invite(text)'::regprocedure::oid
),
-- "anon / authenticated / everyone (public)" execute rights of a function.
rights(name, txt) as (
  select f.name,
         has_function_privilege('anon', f.fid, 'execute')::text || ' / ' ||
         has_function_privilege('authenticated', f.fid, 'execute')::text || ' / ' ||
         exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                  where p.oid = f.fid and a.grantee = 0 and a.privilege_type = 'EXECUTE')::text
    from f
),
r(no, check_name, expected, actual) as (
  select 1, 'arguments -> result', 'p_token text -> boolean',
    (select pg_get_function_identity_arguments(fid) || ' -> ' || pg_get_function_result(fid) from f where name = 'new')
  union all select 2, 'security definer / search_path / stable', 'true / search_path=public / s',
    (select p.prosecdef::text || ' / ' || array_to_string(p.proconfig, ',') || ' / ' || p.provolatile::text
       from f join pg_proc p on p.oid = f.fid where f.name = 'new')
  union all select 3, 'execute (anon / authenticated / public): new function', 'false / true / false',
    (select txt from rights where name = 'new')
  union all select 4, 'execute: the same as check_household_invite', 'true',
    ((select txt from rights where name = 'new') = (select txt from rights where name = 'check'))::text
)
select no, check_name, expected, actual, expected = actual as ok from r order by no;


-- ═════════════════════════════════════════════════════════════════════════════
-- Block 0 — prerequisites (read-only)
-- ═════════════════════════════════════════════════════════════════════════════
with r(no, check_name, expected, actual) as (
  select 1, 'check_household_invite is the 20261123 v2 version', 'true',
    (select pg_get_functiondef('public.check_household_invite(text)'::regprocedure)
       like '%user_id is null and my_hid is not null%')::text
  union all select 2, 'accept_household_invite is the 20261124 version', 'true',
    (select pg_get_functiondef('public.accept_household_invite(text, boolean)'::regprocedure) like '%The inviter''s side%')::text
  union all select 3, 'the member limit is 4', '4', public.household_member_limit_for(null)::text
  union all select 4, 'household_invites has expires_at and revoked_at', '2',
    (select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'household_invites'
        and column_name in ('expires_at', 'revoked_at'))::text
  union all select 5, 'no account already uses the temporary test e-mails', '0',
    (select count(*) from auth.users where email like 'gyokan-gs-test-%@example.invalid')::text
  union all select 6, 'triggers on auth.users (must be 0 before blocks 1–3)', '0',
    (select count(*) from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal)::text
)
select no, check_name, expected, actual, expected = actual as ok from r order by no;


-- ═════════════════════════════════════════════════════════════════════════════
-- Block 1 — 1 member → false; 2, 3, 4 members → true
--   E (signed in, in no household) is the person invited and asks each time.
-- ═════════════════════════════════════════════════════════════════════════════
begin;
create temp table gs_result (no int, check_name text, expected text, actual text) on commit drop;
grant all on gs_result to authenticated, anon;
select set_config('tg.a', '00000000-0000-4000-8000-000000000f01', true),
       set_config('tg.b', '00000000-0000-4000-8000-000000000f02', true),
       set_config('tg.c', '00000000-0000-4000-8000-000000000f03', true),
       set_config('tg.d', '00000000-0000-4000-8000-000000000f04', true),
       set_config('tg.e', '00000000-0000-4000-8000-000000000f05', true);
insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', current_setting('tg.' || k)::uuid, 'authenticated', 'authenticated',
       'gyokan-gs-test-' || k || '@example.invalid', now(), now()
  from unnest(array['a', 'b', 'c', 'd', 'e']) as k;
select set_config('tg.h', public.ensure_household_for(current_setting('tg.a')::uuid)::text, true);
create function pg_temp.act_as(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
-- The answer for a token, asked by E.
create function pg_temp.ask(p_token text) returns text language plpgsql as $$
begin
  perform pg_temp.act_as(current_setting('tg.e'));
  return coalesce(public.invite_household_has_multiple_members(p_token)::text, 'null');
end;
$$;
-- Counted as the SQL Editor (security definer), whoever is acting: E can't
-- see the household's members.
create function pg_temp.members() returns text language sql security definer as $$
  select count(*)::text from public.household_members where household_id = current_setting('tg.h')::uuid;
$$;
set local role authenticated;

-- 1 member (A).
select pg_temp.act_as(current_setting('tg.a'));
select set_config('tg.tok1', public.create_household_invite(), true);
insert into gs_result select 1, '1 member: members / answer', '1 / false',
  pg_temp.members() || ' / ' || pg_temp.ask(current_setting('tg.tok1'));
select pg_temp.act_as(current_setting('tg.a'));
insert into gs_result select 2, '1 member: asked by A (a member) too', 'false',
  public.invite_household_has_multiple_members(current_setting('tg.tok1'))::text;
select pg_temp.act_as(current_setting('tg.b'));
select public.accept_household_invite(current_setting('tg.tok1'), false);

-- 2 members (A, B).
select pg_temp.act_as(current_setting('tg.a'));
select set_config('tg.tok2', public.create_household_invite(), true);
insert into gs_result select 3, '2 members: members / answer', '2 / true',
  pg_temp.members() || ' / ' || pg_temp.ask(current_setting('tg.tok2'));
select pg_temp.act_as(current_setting('tg.c'));
select public.accept_household_invite(current_setting('tg.tok2'), false);

-- 3 members (A, B, C). B also makes an invite, used for the 4-member check.
select pg_temp.act_as(current_setting('tg.a'));
select set_config('tg.tok3', public.create_household_invite(), true);
select pg_temp.act_as(current_setting('tg.b'));
select set_config('tg.tokB', public.create_household_invite(), true);
insert into gs_result select 4, '3 members: members / answer', '3 / true',
  pg_temp.members() || ' / ' || pg_temp.ask(current_setting('tg.tok3'));
select pg_temp.act_as(current_setting('tg.d'));
select public.accept_household_invite(current_setting('tg.tok3'), false);

-- 4 members (A, B, C, D): B's invite is still unused.
insert into gs_result select 5, '4 members: members / answer', '4 / true',
  pg_temp.members() || ' / ' || pg_temp.ask(current_setting('tg.tokB'));

reset role;
select no, check_name, expected, actual, expected = actual as ok from gs_result order by no;
rollback;


-- ═════════════════════════════════════════════════════════════════════════════
-- Block 2 — not usable → false (never an error)
--   The household has 2 members, so a wrong "usable" would show as true.
-- ═════════════════════════════════════════════════════════════════════════════
begin;
create temp table gs_result (no int, check_name text, expected text, actual text) on commit drop;
grant all on gs_result to authenticated, anon;
select set_config('tg.a', '00000000-0000-4000-8000-000000000f01', true),
       set_config('tg.b', '00000000-0000-4000-8000-000000000f02', true),
       set_config('tg.c', '00000000-0000-4000-8000-000000000f03', true),
       set_config('tg.e', '00000000-0000-4000-8000-000000000f05', true);
insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', current_setting('tg.' || k)::uuid, 'authenticated', 'authenticated',
       'gyokan-gs-test-' || k || '@example.invalid', now(), now()
  from unnest(array['a', 'b', 'c', 'e']) as k;
select set_config('tg.h', public.ensure_household_for(current_setting('tg.a')::uuid)::text, true);
create function pg_temp.act_as(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
-- The answer (or the error) for a token, asked by E.
create function pg_temp.ask(p_token text) returns text language plpgsql as $$
begin
  perform pg_temp.act_as(current_setting('tg.e'));
  return coalesce(public.invite_household_has_multiple_members(p_token)::text, 'null');
exception when others then
  return sqlerrm;
end;
$$;
create function pg_temp.hash(p_token text) returns text language sql as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;
set local role authenticated;

-- A and B share; then the invites.
select pg_temp.act_as(current_setting('tg.a'));
select set_config('tg.used', public.create_household_invite(), true);
select pg_temp.act_as(current_setting('tg.b'));
select public.accept_household_invite(current_setting('tg.used'), false);
select pg_temp.act_as(current_setting('tg.b'));
select set_config('tg.revoked', public.create_household_invite(), true);
select pg_temp.act_as(current_setting('tg.a'));
select set_config('tg.expired', public.create_household_invite(), true);
select pg_temp.act_as(current_setting('tg.c'));
select set_config('tg.c_own', public.create_household_invite(), true); -- C's own household (1 member)
select pg_temp.act_as(current_setting('tg.b'));
select set_config('tg.good', public.create_household_invite(), true);   -- also revokes B's 'revoked'
reset role;
update public.household_invites set expires_at = now() - interval '1 minute'
 where token_hash = pg_temp.hash(current_setting('tg.expired'));
set local role authenticated;

insert into gs_result
select 1, '(control) a usable invite of the 2-member household', 'true', pg_temp.ask(current_setting('tg.good'))
union all select 2, 'a value that is no invite', 'false', pg_temp.ask('no-such-token-0123456789')
union all select 3, 'an empty value', 'false', pg_temp.ask('')
union all select 4, 'null', 'false', pg_temp.ask(null)
union all select 5, 'a used invite', 'false', pg_temp.ask(current_setting('tg.used'))
union all select 6, 'a revoked invite', 'false', pg_temp.ask(current_setting('tg.revoked'))
union all select 7, 'an expired invite', 'false', pg_temp.ask(current_setting('tg.expired'))
union all select 8, '(control) a usable invite of a 1-member household', 'false', pg_temp.ask(current_setting('tg.c_own'));
-- Not signed in (a request without a user): false, not an error.
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
do $$ begin
  insert into gs_result values (9, 'not signed in, a usable invite', 'false',
    coalesce(public.invite_household_has_multiple_members(current_setting('tg.good'))::text, 'null'));
exception when others then
  insert into gs_result values (9, 'not signed in, a usable invite', 'false', sqlerrm);
end $$;

reset role;
insert into gs_result
select 10, 'the invites are as meant (used / revoked / expired / good usable)', 'used / revoked / expired / usable',
  (select case when accepted_at is not null then 'used' else 'not used' end
     from public.household_invites where token_hash = pg_temp.hash(current_setting('tg.used'))) || ' / ' ||
  (select case when revoked_at is not null then 'revoked' else 'not revoked' end
     from public.household_invites where token_hash = pg_temp.hash(current_setting('tg.revoked'))) || ' / ' ||
  (select case when expires_at <= now() then 'expired' else 'not expired' end
     from public.household_invites where token_hash = pg_temp.hash(current_setting('tg.expired'))) || ' / ' ||
  (select case when accepted_at is null and revoked_at is null and expires_at > now() then 'usable' else 'not usable' end
     from public.household_invites where token_hash = pg_temp.hash(current_setting('tg.good')));

select no, check_name, expected, actual, expected = actual as ok from gs_result order by no;
rollback;


-- ═════════════════════════════════════════════════════════════════════════════
-- Block 3 — only true / false comes back (no names, no head count)
-- ═════════════════════════════════════════════════════════════════════════════
begin;
create temp table gs_result (no int, check_name text, expected text, actual text) on commit drop;
grant all on gs_result to authenticated, anon;
select set_config('tg.a', '00000000-0000-4000-8000-000000000f01', true),
       set_config('tg.b', '00000000-0000-4000-8000-000000000f02', true),
       set_config('tg.e', '00000000-0000-4000-8000-000000000f05', true);
insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', current_setting('tg.' || k)::uuid, 'authenticated', 'authenticated',
       'gyokan-gs-test-' || k || '@example.invalid', now(), now()
  from unnest(array['a', 'b', 'e']) as k;
select set_config('tg.h', public.ensure_household_for(current_setting('tg.a')::uuid)::text, true);
insert into public.profiles (user_id, display_name) values
  (current_setting('tg.a')::uuid, 'tgs Aの名前'), (current_setting('tg.b')::uuid, 'tgs Bの名前')
  on conflict (user_id) do update set display_name = excluded.display_name;
create function pg_temp.act_as(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
set local role authenticated;
select pg_temp.act_as(current_setting('tg.a'));
select set_config('tg.tok1', public.create_household_invite(), true);
select pg_temp.act_as(current_setting('tg.b'));
select public.accept_household_invite(current_setting('tg.tok1'), false);
select pg_temp.act_as(current_setting('tg.a'));
select set_config('tg.tok2', public.create_household_invite(), true);

-- Asked by E, as the app would: the whole answer, as JSON
-- ({"<column>": <value>, …}).
select pg_temp.act_as(current_setting('tg.e'));
select set_config('tg.answer',
  (select row_to_json(t)::text
     from (select * from public.invite_household_has_multiple_members(current_setting('tg.tok2'))) t),
  true);
reset role;

insert into gs_result
select 1, 'the declared result is boolean, with no output columns', 'boolean / none',
  pg_get_function_result('public.invite_household_has_multiple_members(text)'::regprocedure) || ' / ' ||
  coalesce((select array_to_string(proargnames, ',') from pg_proc
             where oid = 'public.invite_household_has_multiple_members(text)'::regprocedure
               and proargmodes is not null), 'none')
union all select 2, 'the answer has one column, a boolean (true here)', '1 / boolean true',
  (select count(*) from jsonb_each(current_setting('tg.answer')::jsonb))::text || ' / ' ||
  coalesce((select string_agg(jsonb_typeof(v) || ' ' || v::text, ',')
              from jsonb_each(current_setting('tg.answer')::jsonb) as e(k, v)), '-')
union all select 3, 'no name, id, e-mail or head count in the answer', 'true',
  (current_setting('tg.answer') not like '%tgs %'
   and current_setting('tg.answer') not like '%' || current_setting('tg.a') || '%'
   and current_setting('tg.answer') not like '%' || current_setting('tg.h') || '%'
   and current_setting('tg.answer') not like '%@%'
   and current_setting('tg.answer') !~ '[0-9]')::text;

select no, check_name, expected, actual, expected = actual as ok from gs_result order by no;
rollback;
