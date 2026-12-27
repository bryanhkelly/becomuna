-- Canonical 0209 on the synthetic core fixture: who may add a guardian for a
-- learner who is enrolled without a role, and that the record offers it to the
-- same people. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'guardian acceptance requires a disposable test database';
  END IF;
END $guard$;

-- Organization 1 runs operation 4 at site 3. Site d1 is another of its sites,
-- which operation 4 does not use. Organization 2 runs operation d2.
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
 ('20700000-0000-4000-8000-0000000000d1','Other site','physical','UTC','active','00000000-0000-4000-8000-000000000001');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
 ('20700000-0000-4000-8000-0000000000d2','00000000-0000-4000-8000-000000000002','Elsewhere','other','active');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state)
SELECT '20700000-0000-4000-8000-0000000000d3','20700000-0000-4000-8000-0000000000d2',offering_version_id,'Elsewhere program','active'
FROM deployments WHERE id='00000000-0000-4000-8000-000000000009';
INSERT INTO entity_refs(id,organization_id,kind)
SELECT gen_random_uuid(),o.id,'organization' FROM organizations o
WHERE o.id IN ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002')
  AND NOT EXISTS (SELECT 1 FROM entity_refs r WHERE r.kind='organization' AND r.organization_id=o.id);
INSERT INTO entity_refs(id,operation_id,kind)
SELECT gen_random_uuid(),o.id,'operation' FROM operations o
WHERE o.id IN ('00000000-0000-4000-8000-000000000004','20700000-0000-4000-8000-0000000000d2')
  AND NOT EXISTS (SELECT 1 FROM entity_refs r WHERE r.kind='operation' AND r.operation_id=o.id);
INSERT INTO entity_refs(id,site_id,kind)
SELECT gen_random_uuid(),s.id,'site' FROM sites s
WHERE s.id IN ('00000000-0000-4000-8000-000000000003','20700000-0000-4000-8000-0000000000d1')
  AND NOT EXISTS (SELECT 1 FROM entity_refs r WHERE r.kind='site' AND r.site_id=s.id);

-- Staff: 1 registrar, 2 administrator, 3 leader of the site, 4 leader of the
-- other site, 5 partner administrator, 6 teacher, 7 registrar elsewhere.
-- People: 11 enrolled, 12 former, 13 applicant, 14 returned after leaving,
-- 15 enrolled here in the past and elsewhere now, 16 enrolled with an end date
-- that has passed.
INSERT INTO persons(id,given_name,family_name,status)
SELECT ('20700000-0000-4000-8000-0000000000'||lpad(n::text,2,'0'))::uuid,'Person'||n,'Affiliation','active'
FROM unnest(ARRAY[1,2,3,4,5,6,7,11,12,13,14,15,16]) n;
INSERT INTO person_contacts(id,person_id,kind,value) VALUES
 (gen_random_uuid(),'20700000-0000-4000-8000-000000000011','email','guardian0207@example.invalid');
INSERT INTO accounts(id,status) VALUES ('20700000-0000-4000-8000-0000000000af','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES
 (gen_random_uuid(),'20700000-0000-4000-8000-0000000000af','20700000-0000-4000-8000-000000000011','self',now()-interval '1 hour');
SELECT becomuna_auth.ensure_role('teacher','Teacher');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT gen_random_uuid(),('20700000-0000-4000-8000-0000000000'||lpad(v.n::text,2,'0'))::uuid,
  becomuna_auth.staff_role(v.role,v.kind),e.id,now()-interval '1 hour'
FROM (VALUES
  (1,'registrar','organization','00000000-0000-4000-8000-000000000001'::uuid),
  (2,'organization_administrator','organization','00000000-0000-4000-8000-000000000001'),
  (3,'site_leader','site','00000000-0000-4000-8000-000000000003'),
  (4,'site_leader','site','20700000-0000-4000-8000-0000000000d1'),
  (5,'partner_administrator','organization','00000000-0000-4000-8000-000000000001'),
  (6,'teacher','operation','00000000-0000-4000-8000-000000000004'),
  (7,'registrar','organization','00000000-0000-4000-8000-000000000002')
) AS v(n,role,kind,target)
JOIN entity_refs e ON e.kind=v.kind AND coalesce(e.organization_id,e.operation_id,e.site_id)=v.target;
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at,ends_at)
SELECT gen_random_uuid(),('20700000-0000-4000-8000-0000000000'||v.n)::uuid,v.deployment::uuid,v.state,
  now()-interval '60 days',CASE WHEN v.ended THEN now()-interval '30 days' END
FROM (VALUES
  (11,'00000000-0000-4000-8000-000000000009','active',false),
  (12,'00000000-0000-4000-8000-000000000009','withdrawn',true),
  (14,'00000000-0000-4000-8000-000000000009','withdrawn',true),
  (14,'00000000-0000-4000-8000-000000000009','active',false),
  (15,'00000000-0000-4000-8000-000000000009','completed',true),
  (15,'20700000-0000-4000-8000-0000000000d3','active',false),
  (16,'00000000-0000-4000-8000-000000000009','active',true)
) AS v(n,deployment,state,ended);
INSERT INTO applications(id,deployment_id,person_id,state) VALUES
 (gen_random_uuid(),'00000000-0000-4000-8000-000000000009','20700000-0000-4000-8000-000000000013','submitted');

-- 20 is a guardian in operation 4, 21 a guardian elsewhere, 22 a learner who has
-- a role and no enrollment, 23 the guardian of learner 11 without any role, and
-- 24 a guardian invited for the whole organization.
INSERT INTO persons(id,given_name,family_name,status)
SELECT ('20700000-0000-4000-8000-0000000000'||n)::uuid,'Person'||n,'Affiliation','active' FROM generate_series(20,24) n;
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT gen_random_uuid(),('20700000-0000-4000-8000-0000000000'||v.n)::uuid,becomuna_auth.staff_role(v.role,v.kind),e.id,now()-interval '1 hour'
FROM (VALUES
  (20,'guardian','operation','00000000-0000-4000-8000-000000000004'::uuid),
  (21,'guardian','operation','20700000-0000-4000-8000-0000000000d2'),
  (22,'learner','site','00000000-0000-4000-8000-000000000003'),
  (24,'guardian','organization','00000000-0000-4000-8000-000000000001')
) v(n,role,kind,target)
JOIN entity_refs e ON e.kind=v.kind AND coalesce(e.organization_id,e.operation_id,e.site_id)=v.target;
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
 (gen_random_uuid(),'20700000-0000-4000-8000-000000000023','20700000-0000-4000-8000-000000000011','{"attendance":true}','20700000-0000-4000-8000-000000000002',now()-interval '1 hour');
INSERT INTO accounts(id,status)
SELECT ('20700000-0000-4000-8000-0000000001'||lpad(n::text,2,'0'))::uuid,'active' FROM generate_series(1,7) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
SELECT ('20700000-0000-4000-8000-0000000002'||lpad(n::text,2,'0'))::uuid,('20700000-0000-4000-8000-0000000001'||lpad(n::text,2,'0'))::uuid,
  ('20700000-0000-4000-8000-0000000000'||lpad(n::text,2,'0'))::uuid,'self',now()-interval '1 hour' FROM generate_series(1,7) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
SELECT ('20700000-0000-4000-8000-0000000003'||lpad(n::text,2,'0'))::uuid,('20700000-0000-4000-8000-0000000001'||lpad(n::text,2,'0'))::uuid,'guardian-'||n,
  now()+interval '1 hour',('20700000-0000-4000-8000-0000000000'||lpad(n::text,2,'0'))::uuid,('20700000-0000-4000-8000-0000000002'||lpad(n::text,2,'0'))::uuid,
  now()-interval '1 minute',now(),'password' FROM generate_series(1,7) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
SELECT gen_random_uuid(),id,account_id,actor_person_id,self_grant_id,'self','self',now()-interval '1 minute'
FROM auth_sessions WHERE token_digest LIKE 'guardian-%';

-- Whether person n may add this guardian, tried and undone. Where the record
-- opens, its offer must agree for a guardian the reader can see.
CREATE FUNCTION pg_temp.adds(n integer, org integer, learner integer, guardian integer DEFAULT 20) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  o uuid := ('00000000-0000-4000-8000-00000000000'||org)::uuid;
  l uuid := ('20700000-0000-4000-8000-0000000000'||learner)::uuid;
  offered boolean; added boolean;
BEGIN
  PERFORM set_config('becomuna.actor_person_id','20700000-0000-4000-8000-00000000000'||n,true);
  BEGIN
    PERFORM 1 FROM becomuna_auth.establish_guardian_authority(('20700000-0000-4000-8000-00000000030'||n)::uuid,'guardian-'||n,
      gen_random_uuid(),o,('20700000-0000-4000-8000-0000000000'||guardian)::uuid,l,'{"attendance":true}');
    RAISE EXCEPTION USING ERRCODE='ZZ001';
  EXCEPTION
    WHEN SQLSTATE 'ZZ001' THEN added := true;
    WHEN insufficient_privilege THEN added := false;
  END;
  BEGIN
    SELECT can_add_guardian INTO STRICT offered FROM becomuna_auth.organization_person_details(o,l);
    IF guardian = 20 AND offered IS DISTINCT FROM added THEN
      RAISE EXCEPTION 'record offers % but command allows % for person % and learner %',offered,added,n,learner;
    END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    IF added THEN RAISE EXCEPTION 'person % added a guardian to a record they cannot open',n; END IF;
  END;
  RETURN added;
END $$;
CREATE FUNCTION pg_temp.choices(n integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE names text;
BEGIN
  PERFORM set_config('becomuna.actor_person_id','20700000-0000-4000-8000-00000000000'||n,true);
  SELECT coalesce(string_agg(right(c.person_id::text,2),' ' ORDER BY c.person_id),'') INTO names
  FROM becomuna_auth.list_guardian_choices('00000000-0000-4000-8000-000000000001',100,NULL) c
  WHERE c.person_id BETWEEN '20700000-0000-4000-8000-000000000020' AND '20700000-0000-4000-8000-000000000029'
    AND c.person_id <> '20700000-0000-4000-8000-000000000022';
  RETURN names;
END $$;
DO $temp$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO becomuna_app',(SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END $temp$;
GRANT EXECUTE ON FUNCTION pg_temp.adds(integer,integer,integer,integer) , pg_temp.choices(integer) TO becomuna_app;
SET LOCAL ROLE becomuna_app;
DO $who$
DECLARE n integer; learner integer;
BEGIN
  -- An administrator and the leader of the learner's site: current learners,
  -- and learners with a role as before, but nobody who has left or only applied.
  FOREACH n IN ARRAY ARRAY[2,3] LOOP
    FOREACH learner IN ARRAY ARRAY[11,14,22] LOOP
      IF NOT pg_temp.adds(n,1,learner) THEN RAISE EXCEPTION 'person % could not add a guardian for %',n,learner; END IF;
    END LOOP;
    FOREACH learner IN ARRAY ARRAY[12,13,15,16] LOOP
      IF pg_temp.adds(n,1,learner) THEN RAISE EXCEPTION 'person % added a guardian for %',n,learner; END IF;
    END LOOP;
    -- A guardian of the operation or of one of its learners, not a stranger.
    IF NOT pg_temp.adds(n,1,14,23) THEN RAISE EXCEPTION 'person % could not name a known guardian',n; END IF;
    IF pg_temp.adds(n,1,11,21) THEN RAISE EXCEPTION 'person % named a stranger as guardian',n; END IF;
  END LOOP;
  -- Registrar, leader of another site, partner, teacher, another organization.
  FOREACH n IN ARRAY ARRAY[1,4,5,6,7] LOOP
    IF pg_temp.adds(n,1,11) THEN RAISE EXCEPTION 'person % added a guardian',n; END IF;
  END LOOP;
  -- The administrator sees every guardian here; the site's leader is not told
  -- of one invited for the whole organization; another site's leader sees none.
  IF pg_temp.choices(2) <> '20 23 24' OR pg_temp.choices(3) <> '20 23' OR pg_temp.choices(4) <> '' OR pg_temp.choices(1) <> '20 24'
    THEN RAISE EXCEPTION 'choices are "%", "%", "%", "%"',pg_temp.choices(2),pg_temp.choices(3),pg_temp.choices(4),pg_temp.choices(1); END IF;
  IF pg_temp.adds(3,1,11,24) THEN RAISE EXCEPTION 'site leader named an unseen guardian'; END IF;
  -- Leading here gives nothing through another organization.
  IF pg_temp.adds(3,2,15) OR pg_temp.adds(2,2,15) THEN RAISE EXCEPTION 'guardian crossed organizations'; END IF;
END $who$;
RESET ROLE;
DO $grants$ BEGIN
  IF has_function_privilege('becomuna_app','becomuna_auth.actor_adds_guardian(uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.actor_manages_role_of(uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.guardian_choices(uuid)','EXECUTE')
    OR has_function_privilege('public','becomuna_auth.list_guardian_choices(uuid,integer,uuid)','EXECUTE')
    OR has_function_privilege('public','becomuna_auth.organization_person_details(uuid,uuid)','EXECUTE')
    OR has_function_privilege('public','becomuna_auth.establish_guardian_authority(uuid,text,uuid,uuid,uuid,uuid,jsonb)','EXECUTE')
    THEN RAISE EXCEPTION 'execute privilege mismatch'; END IF;
END $grants$;
ROLLBACK;
