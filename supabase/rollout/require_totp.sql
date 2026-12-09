-- Staged rollout: apply only after real users successfully enroll TOTP.
-- Membership lookup remains available for onboarding. No new grants.
begin;

create function private.has_verified_totp_session()
returns boolean language sql stable security invoker set search_path = ''
as $$
  select coalesce(
    (select auth.uid()) is not null
    and (select auth.jwt()->>'aal') = 'aal2'
    and jsonb_typeof((select auth.jwt()->'amr')) = 'array'
    and ((select auth.jwt()->'amr') @> '[{"method":"totp"}]'::jsonb
      or (select auth.jwt()->'amr') @> '["totp"]'::jsonb),
    false
  )
$$;
revoke all on function private.has_verified_totp_session() from public, anon, authenticated, service_role;
grant execute on function private.has_verified_totp_session() to authenticated;

-- Restrictive policies AND with the existing ownership and role policies.
create policy buildings_require_totp on public.buildings
  as restrictive for all to authenticated
  using ((select private.has_verified_totp_session()))
  with check ((select private.has_verified_totp_session()));
create policy rooms_require_totp on public.rooms
  as restrictive for all to authenticated
  using ((select private.has_verified_totp_session()))
  with check ((select private.has_verified_totp_session()));
create policy reservations_require_totp on public.reservations
  as restrictive for all to authenticated
  using ((select private.has_verified_totp_session()))
  with check ((select private.has_verified_totp_session()));
create policy busy_slots_require_totp on public.room_busy_slots
  as restrictive for all to authenticated
  using ((select private.has_verified_totp_session()))
  with check ((select private.has_verified_totp_session()));

-- Consolidate permissive UPDATE policies without changing role/owner scope.
drop policy reservations_owner_cancel on public.reservations;
drop policy reservations_mfa_admin_review on public.reservations;
create policy reservations_authorized_update on public.reservations
  for update to authenticated
  using (
    ((select private.current_app_role()) in ('student','instructor')
      and requester_id=(select auth.uid()) and status in ('pending','approved')
      and starts_at > statement_timestamp())
    or ((select private.can_review_reservations()) and status in ('pending','approved'))
  )
  with check (
    ((select private.current_app_role()) in ('student','instructor')
      and requester_id=(select auth.uid()) and status='cancelled')
    or ((select private.can_review_reservations()) and status in ('approved','rejected','cancelled'))
  );
comment on function private.has_verified_totp_session() is
  'Requires trusted JWT subject, AAL2 and TOTP AMR; does not detect factor revocation before token refresh or expiry.';
commit;
