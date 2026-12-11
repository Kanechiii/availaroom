-- Disposable DB only. No real building coordinates or accounts.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email) values
 ('11111111-1111-1111-1111-111111111111','student@example.invalid'),
 ('22222222-2222-2222-2222-222222222222','instructor@example.invalid'),
 ('33333333-3333-3333-3333-333333333333','security@example.invalid'),
 ('44444444-4444-4444-4444-444444444444','admin@example.invalid'),
 ('55555555-5555-5555-5555-555555555555','suspended@example.invalid');
insert into public.memberships(user_id,role,status) values
 ('11111111-1111-1111-1111-111111111111','student','active'),
 ('22222222-2222-2222-2222-222222222222','instructor','active'),
 ('33333333-3333-3333-3333-333333333333','security','active'),
 ('44444444-4444-4444-4444-444444444444','admin','active'),
 ('55555555-5555-5555-5555-555555555555','admin','suspended');
insert into public.buildings(id,campus_name,code,name) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','San Bartolome Campus','TEST','Fictional building'),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','Other campus','OTHER','Other fictional building');
do $$ begin
  if has_column_privilege('authenticated','public.buildings','map_x','INSERT')
     or has_column_privilege('authenticated','public.buildings','map_x','UPDATE')
     or has_function_privilege('anon','public.set_building_map_position(uuid,integer,double precision,double precision,boolean)','EXECUTE')
     or has_function_privilege('anon','private.set_building_map_position(uuid,integer,double precision,double precision,boolean)','EXECUTE') then
    raise exception 'FAIL: direct map writes or anonymous RPC';
  end if;
end $$;
set local role authenticated;
do $$
declare claims jsonb;
begin
  foreach claims in array array[
    '{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb,
    '{"sub":"22222222-2222-2222-2222-222222222222","session_id":"22222222-2222-2222-2222-222222222222","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb,
    '{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb,
    '{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal1","amr":[{"method":"password"}]}'::jsonb,
    '{"sub":"55555555-5555-5555-5555-555555555555","session_id":"55555555-5555-5555-5555-555555555555","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb
  ] loop
    perform set_config('request.jwt.claims',claims::text,true);
    begin perform public.set_building_map_position('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',0,20,30,true); raise exception 'FAIL: unauthorized pin update'; exception when insufficient_privilege then null; end;
  end loop;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare b uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; old_rev bigint:=(public.operations_snapshot()->>'revision')::bigint;
begin
  if exists(select 1 from public.buildings where map_x is not null or map_verified_at is not null) then raise exception 'FAIL: invented pins'; end if;
  begin perform public.set_building_map_position(b,0,20,30,false); raise exception 'FAIL: unverified pin'; exception when check_violation then if sqlerrm<>'INVALID_MAP_POSITION' then raise; end if; end;
  begin perform public.set_building_map_position(b,0,null,30,true); raise exception 'FAIL: partial pin'; exception when check_violation then null; end;
  begin perform public.set_building_map_position(b,0,101,30,true); raise exception 'FAIL: invalid coordinates'; exception when check_violation then null; end;
  begin perform public.set_building_map_position(b,0,'NaN'::double precision,30,true); raise exception 'FAIL: NaN coordinates'; exception when check_violation then null; end;
  begin perform public.set_building_map_position('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',0,20,30,true); raise exception 'FAIL: wrong campus'; exception when check_violation then if sqlerrm<>'MAP_CAMPUS_MISMATCH' then raise; end if; end;
  if public.set_building_map_position(b,0,0,100,true)<>1 then raise exception 'FAIL: versioned pin'; end if;
  begin perform public.set_building_map_position(b,0,20,30,true); raise exception 'FAIL: stale pin'; exception when sqlstate 'PT409' then null; end;
  if not exists(select 1 from public.buildings where id=b and map_x=0 and map_y=100 and map_reference='qcu-san-bartolome-aerial-v1' and map_verified_at is not null) then raise exception 'FAIL: pin missing'; end if;
  if (public.operations_snapshot()->>'revision')::bigint<=old_rev then raise exception 'FAIL: revision unchanged'; end if;
end $$;
do $$
declare claims jsonb; snap jsonb;
begin
  foreach claims in array array[
    '{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb,
    '{"sub":"22222222-2222-2222-2222-222222222222","session_id":"22222222-2222-2222-2222-222222222222","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb,
    '{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb
  ] loop
    perform set_config('request.jwt.claims',claims::text,true);
    snap:=public.operations_snapshot();
    if not exists(select 1 from jsonb_array_elements(snap->'buildings') b where b->>'id'='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and (b->>'map_x')::numeric=0 and (b->>'map_y')::numeric=100 and b->>'map_reference'='qcu-san-bartolome-aerial-v1')
      or jsonb_array_length(snap->'inventory_history')<>0 then raise exception 'FAIL: role map scope'; end if;
  end loop;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare b uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; h jsonb;
begin
  if public.set_building_map_position(b,1,null,null,false)<>2 then raise exception 'FAIL: clear pin version'; end if;
  if public.set_building_map_position(b,2,null,null,false)<>2 then raise exception 'FAIL: no-op clear'; end if;
  if public.set_building_map_position(b,2,30,40,true)<>3 then raise exception 'FAIL: re-pin'; end if;
  if public.edit_building_inventory(b,3,'Other campus','TEST','Fictional building')<>4 then raise exception 'FAIL: building edit'; end if;
  if exists(select 1 from public.buildings where id=b and (map_x is not null or map_y is not null or map_reference is not null or map_verified_at is not null)) then raise exception 'FAIL: incompatible pin retained'; end if;
  h:=public.operations_snapshot()->'inventory_history';
  if jsonb_array_length(h)<>4 or not exists(select 1 from jsonb_array_elements(h) e where e->>'action'='building_map_clear')
    or exists(select 1 from jsonb_array_elements(h) e where e ? 'actor_id' or e ? 'before_data') then raise exception 'FAIL: map audit scope'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from private.inventory_events where action in ('building_map_pin','building_map_clear') and actor_id='44444444-4444-4444-4444-444444444444')<>3 then raise exception 'FAIL: attributed map history'; end if;
end $$;
rollback;
\echo 'PASS: verified map pins, scope, version checks, invalid coordinates, campus binding, revision and audit'
