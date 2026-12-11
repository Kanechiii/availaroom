-- Only after restoring the disposable fixture into its separate database.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database()<>'availaroom_restore_test' then raise exception 'Wrong restore target'; end if;
  if has_function_privilege('anon','public.operations_snapshot()','EXECUTE')
     or has_table_privilege('authenticated','private.notifications','SELECT')
     or has_column_privilege('authenticated','public.room_work_queue','reservation_id','SELECT')
     or exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname in ('public','private') and c.relkind in ('r','p') and not c.relrowsecurity)
     or not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='operations_revision') then
    raise exception 'Restored grant, RLS or publication mismatch';
  end if;
  if not exists(select 1 from private.notification_receipts where user_id='11111111-1111-1111-1111-111111111111' and notification_id='50000000-0000-4000-8000-000000000001')
     or not exists(select 1 from private.room_relocations where id='40000000-0000-4000-8000-000000000008' and status='completed') then
    raise exception 'Restored receipt or relocation missing';
  end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal1","amr":[{"method":"password"}]}',true);
do $$ begin
  begin
    perform public.operations_snapshot();
    raise exception 'AAL1 admitted after restore';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ declare s jsonb:=public.operations_snapshot(); begin
  if jsonb_array_length(s->'reservations')=0 or jsonb_array_length(s->'tasks')<>0
     or exists(select 1 from public.reservations where requester_id<>auth.uid())
     or not exists(select 1 from jsonb_array_elements(s->'notifications') x where x->>'id'='50000000-0000-4000-8000-000000000001' and x->>'read_at' is not null) then
    raise exception 'Restored student scope or receipt mismatch';
  end if;
  begin
    update public.memberships set status='suspended' where user_id=auth.uid();
    raise exception 'Student membership write admitted';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ declare s jsonb:=public.operations_snapshot(); begin
  if jsonb_array_length(s->'reservations')<>0 or jsonb_array_length(s->'tasks')=0
     or exists(select 1 from jsonb_array_elements(s->'tasks') x where x ?| array['reservation_id','requester_id','course','purpose']) then
    raise exception 'Restored Security projection mismatch';
  end if;
  begin
    perform public.change_room_condition('aaaaaaaa-0000-0000-0000-000000000003','occupied',0);
    raise exception 'Stale observation accepted';
  exception when sqlstate 'PT409' then null;
  end;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ declare r public.reservations%rowtype; begin
  select * into strict r from public.reservations where id='10000000-0000-4000-8000-000000000002' and status='pending';
  begin
    perform public.set_reservation_status(r.id,'approved',r.updated_at);
    raise exception 'Restored overlap protection failed';
  exception when exclusion_violation then null;
  end;
end $$;
-- Exercise an actual new write after restoration and the generated audit ID.
reset role;
select set_config('restore.audit_before',(select coalesce(max(id),0)::text from private.reservation_events),true);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
select set_config('restore.new_request',public.submit_room_request(
  'aaaaaaaa-0000-0000-0000-000000000003','90000000-0000-4000-8000-000000000001',
  now()+interval '20 days',now()+interval '20 days 1 hour','Fixture course','Restore write rehearsal')::text,true);
reset role;
do $$ begin
  if not exists(select 1 from public.reservations where id=current_setting('restore.new_request')::uuid and status='pending')
    or not exists(select 1 from private.reservation_events where reservation_id=current_setting('restore.new_request')::uuid and id>current_setting('restore.audit_before')::bigint)
    or not exists(select 1 from public.room_work_queue where reservation_id=current_setting('restore.new_request')::uuid) then
    raise exception 'Restored sequence, trigger or write failed';
  end if;
end $$;
rollback;
