-- invite_household_has_multiple_members(p_token) — for the invite screen.
--
-- Tells the person invited ONLY whether the inviting household already has
-- two or more members (then joining shows them every event shared so far; with
-- one member, the inviter's events become 自分だけ — 20261124).
--   * true  — the invite is usable now and its household has 2 or more members
--   * false — the household has 1 member, or the invite is not usable
--             (unknown token, empty value, used, revoked, expired), or the
--             caller is not signed in. Never an error.
-- "Usable" is decided as check_household_invite decides it: not accepted, not
-- revoked, not expired, and its household exists. Nothing else is returned —
-- no names, no head count, no household id.
-- Who may call it: the same as check_household_invite (authenticated only).
--
-- A new function only: nothing existing is changed. Run the whole file at
-- once in the Supabase SQL Editor. It is idempotent.

begin;

create or replace function public.invite_household_has_multiple_members(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select (select count(*) from public.household_members m where m.household_id = i.household_id) >= 2
      from public.household_invites i
      join public.households h on h.id = i.household_id
     where auth.uid() is not null
       and i.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
       and i.accepted_at is null
       and i.revoked_at is null
       and i.expires_at > now()
  ), false)
$$;

revoke all on function public.invite_household_has_multiple_members(text) from public, anon;
grant execute on function public.invite_household_has_multiple_members(text) to authenticated;

commit;
