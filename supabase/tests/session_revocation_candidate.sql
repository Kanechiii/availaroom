-- DISPOSABLE AUTH INTEGRATION CANDIDATE ONLY.
-- This file is NOT a migration and must never be applied to a hosted database.
-- Run only from the guarded, isolated multi-account integration runner.
-- Confirm the Auth session/factor binding contract against real local Auth.
begin;
set local statement_timeout = '15s';
set local lock_timeout = '5s';

-- Read only the caller's own session and associated verified TOTP factor.
-- The private schema is not exposed by the application's Data API.
-- The narrowly scoped definer is needed because client roles must not receive
-- SELECT on auth.sessions or auth.mfa_factors. No auth row data is returned.
create function private.has_current_totp_binding()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select auth.uid()) is not null
    and exists (
      select 1
      from auth.sessions s
      join auth.mfa_factors f
        on f.id = s.factor_id and f.user_id = s.user_id
      where s.user_id = (select auth.uid())
        and s.id = case
          when (select auth.jwt()->>'session_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then (select auth.jwt()->>'session_id')::uuid
          else null::uuid
        end
        and s.aal::text = 'aal2'
        and (s.not_after is null or s.not_after > statement_timestamp())
        and f.factor_type::text = 'totp'
        and f.status::text = 'verified'
    ),
    false
  )
$$;
revoke all on function private.has_current_totp_binding() from public, anon, authenticated, service_role;
grant execute on function private.has_current_totp_binding() to authenticated;

-- Keep the existing JWT assurance/AMR checks and every existing membership,
-- ownership and role predicate. Reuse the established RLS/RPC gate.
create or replace function private.has_verified_totp_session()
returns boolean language sql stable security invoker set search_path = ''
as $$
  select coalesce(
    (select auth.uid()) is not null
    and (select auth.jwt()->>'aal') = 'aal2'
    and jsonb_typeof((select auth.jwt()->'amr')) = 'array'
    and ((select auth.jwt()->'amr') @> '[{"method":"totp"}]'::jsonb
      or (select auth.jwt()->'amr') @> '["totp"]'::jsonb)
    and (select private.has_current_totp_binding()),
    false
  )
$$;
revoke all on function private.has_verified_totp_session() from public, anon, authenticated, service_role;
grant execute on function private.has_verified_totp_session() to authenticated;
comment on function private.has_verified_totp_session() is
  'Disposable candidate: also require caller-owned live session and verified bound TOTP factor; not a hosted rollout.';

do $$ begin
  if has_function_privilege('anon','private.has_current_totp_binding()','EXECUTE')
     or has_function_privilege('service_role','private.has_current_totp_binding()','EXECUTE')
     or not has_function_privilege('authenticated','private.has_current_totp_binding()','EXECUTE') then
    raise exception 'Unexpected private session helper privileges';
  end if;
end $$;
commit;
