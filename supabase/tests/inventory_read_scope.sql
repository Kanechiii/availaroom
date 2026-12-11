-- Disposable fixture: exact inventory visibility for every role/status and MFA.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email)
select ('71000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
       'inventory-scope-'||i||'@example.invalid'
from generate_series(1,7) i;
insert into public.memberships(user_id,role,status) values
 ('71000000-0000-4000-8000-000000000001','student','active'),
 ('71000000-0000-4000-8000-000000000002','instructor','active'),
 ('71000000-0000-4000-8000-000000000003','security','active'),
 ('71000000-0000-4000-8000-000000000004','admin','active'),
 ('71000000-0000-4000-8000-000000000006','admin','suspended'),
 ('71000000-0000-4000-8000-000000000007','admin','active');
-- Pending approval is absence of membership. Actor 7 is a removed member.
delete from public.memberships where user_id='71000000-0000-4000-8000-000000000007';
insert into public.buildings(id,campus_name,code,name,active) values
 ('72000000-0000-4000-8000-000000000001','Scope fixture','ACTIVE','Active building',true),
 ('72000000-0000-4000-8000-000000000002','Scope fixture','INACTIVE','Inactive building',false);
insert into public.rooms(id,building_id,code,name,floor,active) values
 ('73000000-0000-4000-8000-000000000001','72000000-0000-4000-8000-000000000001','A1','Active room',1,true),
 ('73000000-0000-4000-8000-000000000002','72000000-0000-4000-8000-000000000001','A2','Inactive room',1,false),
 ('73000000-0000-4000-8000-000000000003','72000000-0000-4000-8000-000000000002','B1','Active room in inactive building',1,true),
 ('73000000-0000-4000-8000-000000000004','72000000-0000-4000-8000-000000000002','B2','Inactive room in inactive building',1,false);
set local role authenticated;
do $$
declare
  actor integer; assurance integer; subject uuid; claims jsonb; b_ids uuid[]; r_ids uuid[];
  expected_b uuid[]; expected_r uuid[]; snap jsonb; sb uuid[]; sr uuid[];
begin
  for actor in 1..8 loop
    subject:=case when actor=8 then null else ('71000000-0000-4000-8000-'||lpad(actor::text,12,'0'))::uuid end;
    for assurance in 1..3 loop
      claims:=jsonb_build_object('sub',subject,'session_id',subject,'aal',case when assurance=1 then 'aal1' else 'aal2' end,
        'amr',case when assurance=3 then '[{"method":"totp"}]'::jsonb else '[{"method":"password"}]'::jsonb end,
        'user_metadata',jsonb_build_object('role','admin'));
      perform set_config('request.jwt.claims',claims::text,true);
      expected_b:=array[]::uuid[]; expected_r:=array[]::uuid[];
      if assurance=3 and actor<=4 then
        expected_b:=array['72000000-0000-4000-8000-000000000001']::uuid[];
        expected_r:=array['73000000-0000-4000-8000-000000000001']::uuid[];
        if actor=4 then
          expected_b:=expected_b||'72000000-0000-4000-8000-000000000002'::uuid;
          expected_r:=expected_r||array['73000000-0000-4000-8000-000000000002','73000000-0000-4000-8000-000000000003','73000000-0000-4000-8000-000000000004']::uuid[];
        end if;
      end if;
      select coalesce(array_agg(id order by id),array[]::uuid[]) into b_ids from public.buildings;
      select coalesce(array_agg(id order by id),array[]::uuid[]) into r_ids from public.rooms;
      if b_ids<>expected_b or r_ids<>expected_r then
        raise exception 'FAIL inventory RLS scope actor=% assurance=%',actor,assurance;
      end if;
      if assurance=3 and actor<=4 then
        snap:=public.operations_snapshot();
        select coalesce(array_agg((x->>'id')::uuid order by (x->>'id')::uuid),array[]::uuid[]) into sb from jsonb_array_elements(snap->'buildings') x;
        select coalesce(array_agg((x->>'id')::uuid order by (x->>'id')::uuid),array[]::uuid[]) into sr from jsonb_array_elements(snap->'rooms') x;
        if sb<>expected_b or sr<>expected_r then raise exception 'FAIL snapshot inventory scope actor=%',actor; end if;
      else
        begin
          perform public.operations_snapshot();
          raise exception 'FAIL unauthorized inventory snapshot actor=% assurance=%',actor,assurance;
        exception when insufficient_privilege then null;
        end;
      end if;
    end loop;
  end loop;
end $$;
reset role;
set local role anon;
do $$ begin
  begin perform count(*) from public.buildings; raise exception 'FAIL anonymous building read'; exception when insufficient_privilege then null; end;
  begin perform count(*) from public.rooms; raise exception 'FAIL anonymous room read'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
\echo 'PASS inventory visibility: 24 role/assurance combinations, exact row IDs, snapshot scope and anonymous denial'
