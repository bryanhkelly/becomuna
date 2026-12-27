-- Canonical 0206 on the synthetic core fixture: enrollment affiliates a
-- learner. Who finds them and opens their record, who does not, what happens
-- when enrollment ends, and what enrollment alone never opens. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'enrolled learner acceptance requires a disposable test database';
  END IF;
END $guard$;

-- Organization 1 runs operation 4 at site 3. Site d1 is another of its sites,
-- which operation 4 does not use. Organization 2 runs operation d2.
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
 ('20400000-0000-4000-8000-0000000000d1','Other site','physical','UTC','active','00000000-0000-4000-8000-000000000001');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
 ('20400000-0000-4000-8000-0000000000d2','00000000-0000-4000-8000-000000000002','Elsewhere','other','active');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state)
SELECT '20400000-0000-4000-8000-0000000000d3','20400000-0000-4000-8000-0000000000d2',offering_version_id,'Elsewhere program','active'
FROM deployments WHERE id='00000000-0000-4000-8000-000000000009';
INSERT INTO entity_refs(id,organization_id,kind)
SELECT gen_random_uuid(),o.id,'organization' FROM organizations o
WHERE o.id IN ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002')
  AND NOT EXISTS (SELECT 1 FROM entity_refs r WHERE r.kind='organization' AND r.organization_id=o.id);
INSERT INTO entity_refs(id,operation_id,kind)
SELECT gen_random_uuid(),o.id,'operation' FROM operations o
WHERE o.id IN ('00000000-0000-4000-8000-000000000004','20400000-0000-4000-8000-0000000000d2')
  AND NOT EXISTS (SELECT 1 FROM entity_refs r WHERE r.kind='operation' AND r.operation_id=o.id);
INSERT INTO entity_refs(id,site_id,kind)
SELECT gen_random_uuid(),s.id,'site' FROM sites s
WHERE s.id IN ('00000000-0000-4000-8000-000000000003','20400000-0000-4000-8000-0000000000d1')
  AND NOT EXISTS (SELECT 1 FROM entity_refs r WHERE r.kind='site' AND r.site_id=s.id);

-- Staff: 1 registrar, 2 administrator, 3 leader of the site, 4 leader of the
-- other site, 5 partner administrator, 6 teacher, 7 registrar elsewhere.
-- People: 11 enrolled, 12 former, 13 applicant, 14 returned after leaving,
-- 15 enrolled here in the past and elsewhere now, 16 enrolled with an end date
-- that has passed.
INSERT INTO persons(id,given_name,family_name,status)
SELECT ('20400000-0000-4000-8000-0000000000'||lpad(n::text,2,'0'))::uuid,'Person'||n,'Affiliation','active'
FROM unnest(ARRAY[1,2,3,4,5,6,7,11,12,13,14,15,16]) n;
INSERT INTO person_contacts(id,person_id,kind,value) VALUES
 (gen_random_uuid(),'20400000-0000-4000-8000-000000000011','email','enrolled@example.invalid');
INSERT INTO accounts(id,status) VALUES ('20400000-0000-4000-8000-0000000000a1','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES
 (gen_random_uuid(),'20400000-0000-4000-8000-0000000000a1','20400000-0000-4000-8000-000000000011','self',now()-interval '1 hour');
SELECT becomuna_auth.ensure_role('teacher','Teacher');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT gen_random_uuid(),('20400000-0000-4000-8000-0000000000'||lpad(v.n::text,2,'0'))::uuid,
  becomuna_auth.staff_role(v.role,v.kind),e.id,now()-interval '1 hour'
FROM (VALUES
  (1,'registrar','organization','00000000-0000-4000-8000-000000000001'::uuid),
  (2,'organization_administrator','organization','00000000-0000-4000-8000-000000000001'),
  (3,'site_leader','site','00000000-0000-4000-8000-000000000003'),
  (4,'site_leader','site','20400000-0000-4000-8000-0000000000d1'),
  (5,'partner_administrator','organization','00000000-0000-4000-8000-000000000001'),
  (6,'teacher','operation','00000000-0000-4000-8000-000000000004'),
  (7,'registrar','organization','00000000-0000-4000-8000-000000000002')
) AS v(n,role,kind,target)
JOIN entity_refs e ON e.kind=v.kind AND coalesce(e.organization_id,e.operation_id,e.site_id)=v.target;
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at,ends_at)
SELECT gen_random_uuid(),('20400000-0000-4000-8000-0000000000'||v.n)::uuid,v.deployment::uuid,v.state,
  now()-interval '60 days',CASE WHEN v.ended THEN now()-interval '30 days' END
FROM (VALUES
  (11,'00000000-0000-4000-8000-000000000009','active',false),
  (12,'00000000-0000-4000-8000-000000000009','withdrawn',true),
  (14,'00000000-0000-4000-8000-000000000009','withdrawn',true),
  (14,'00000000-0000-4000-8000-000000000009','active',false),
  (15,'00000000-0000-4000-8000-000000000009','completed',true),
  (15,'20400000-0000-4000-8000-0000000000d3','active',false),
  (16,'00000000-0000-4000-8000-000000000009','active',true)
) AS v(n,deployment,state,ended);
INSERT INTO applications(id,deployment_id,person_id,state) VALUES
 (gen_random_uuid(),'00000000-0000-4000-8000-000000000009','20400000-0000-4000-8000-000000000013','submitted');

-- The learners person n finds, as "11:enrolled 14:enrolled".
CREATE FUNCTION pg_temp.found(n integer, org integer, wanted text, role_code text DEFAULT NULL, site uuid DEFAULT NULL)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE listed text; viewed text;
BEGIN
  PERFORM set_config('becomuna.actor_person_id','20400000-0000-4000-8000-00000000000'||n,true);
  SELECT coalesce(string_agg(right(d.person_id::text,2)||':'||d.enrollment_state,' ' ORDER BY d.person_id),'') INTO listed
  FROM becomuna_auth.organization_person_directory(('00000000-0000-4000-8000-00000000000'||org)::uuid,100,NULL,role_code,'Affiliation',site,wanted) d
  WHERE d.enrollment_state IS NOT NULL;
  SELECT coalesce(string_agg(right(d.person_id::text,2)||':'||d.enrollment_state,' ' ORDER BY d.person_id),'') INTO viewed
  FROM becomuna_auth.organization_people_view(('00000000-0000-4000-8000-00000000000'||org)::uuid,100,NULL,role_code,'Affiliation',site,wanted) d
  WHERE d.enrollment_state IS NOT NULL;
  IF listed <> viewed THEN RAISE EXCEPTION 'directory "%" and view "%" differ for %',listed,viewed,n; END IF;
  RETURN listed;
END $$;
CREATE FUNCTION pg_temp.opens(n integer, org integer, learner integer) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE o uuid := ('00000000-0000-4000-8000-00000000000'||org)::uuid; p uuid := ('20400000-0000-4000-8000-0000000000'||learner)::uuid;
BEGIN
  PERFORM set_config('becomuna.actor_person_id','20400000-0000-4000-8000-00000000000'||n,true);
  PERFORM 1 FROM becomuna_auth.organization_person(o,p);
  PERFORM 1 FROM becomuna_auth.organization_person_details(o,p);
  PERFORM 1 FROM becomuna_auth.organization_person_schedule(o,p,now(),now()+interval '1 day');
  RETURN true;
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $$;
DO $temp$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO becomuna_app',(SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END $temp$;
GRANT EXECUTE ON FUNCTION pg_temp.found(integer,integer,text,text,uuid), pg_temp.opens(integer,integer,integer) TO becomuna_app;
SET LOCAL ROLE becomuna_app;

DO $who$
DECLARE n integer; learner integer; r record; got text;
BEGIN
  -- Registrar, administrator and the site's leader find current learners by
  -- default, and those who left only when asked.
  FOREACH n IN ARRAY ARRAY[1,2,3] LOOP
    got := pg_temp.found(n,1,NULL);
    IF got <> '11:enrolled 14:enrolled' THEN RAISE EXCEPTION 'person % found "%"',n,got; END IF;
    IF pg_temp.found(n,1,'active') <> got OR pg_temp.found(n,1,NULL,'learner') <> got
      THEN RAISE EXCEPTION 'filters differ for %',n; END IF;
    got := pg_temp.found(n,1,'former');
    IF got <> '12:former 15:former 16:former' THEN RAISE EXCEPTION 'person % found former "%"',n,got; END IF;
    IF pg_temp.found(n,1,'pending') <> '' OR pg_temp.found(n,1,NULL,'teacher') <> ''
      THEN RAISE EXCEPTION 'learner listed as invited or teacher for %',n; END IF;
    FOREACH learner IN ARRAY ARRAY[11,12,14,15,16] LOOP
      IF NOT pg_temp.opens(n,1,learner) THEN RAISE EXCEPTION 'person % could not open %',n,learner; END IF;
    END LOOP;
    -- Applying is not enrolling.
    IF pg_temp.opens(n,1,13) THEN RAISE EXCEPTION 'person % opened an applicant',n; END IF;
  END LOOP;
  IF pg_temp.found(1,1,NULL,NULL,'00000000-0000-4000-8000-000000000003') <> '11:enrolled 14:enrolled'
    OR pg_temp.found(1,1,NULL,NULL,'20400000-0000-4000-8000-0000000000d1') <> ''
    THEN RAISE EXCEPTION 'site filter is wrong'; END IF;

  -- A leader of another site and a partner find none, and cannot open one.
  FOREACH n IN ARRAY ARRAY[4,5] LOOP
    IF pg_temp.found(n,1,NULL) <> '' OR pg_temp.found(n,1,'former') <> '' OR pg_temp.opens(n,1,11)
      THEN RAISE EXCEPTION 'person % reached learners elsewhere',n; END IF;
  END LOOP;
  -- A teacher has no directory; another organization's registrar has only theirs.
  IF pg_temp.opens(6,1,11) OR pg_temp.opens(7,1,11) OR pg_temp.opens(7,2,11) OR NOT pg_temp.opens(7,2,15)
    THEN RAISE EXCEPTION 'record access crossed an organization or role'; END IF;
  IF pg_temp.found(7,2,NULL) <> '15:enrolled' THEN RAISE EXCEPTION 'organization 2 is wrong'; END IF;

  -- Each organization's record holds only its own enrollments.
  PERFORM set_config('becomuna.actor_person_id','20400000-0000-4000-8000-000000000003',true);
  SELECT * INTO STRICT r FROM becomuna_auth.organization_person('00000000-0000-4000-8000-000000000001','20400000-0000-4000-8000-000000000015');
  IF jsonb_array_length(r.program_enrollments) <> 1 OR r.program_enrollments->0->>'state' <> 'completed'
    THEN RAISE EXCEPTION 'record showed %',r.program_enrollments; END IF;

  -- Enrollment never opens the account or contact details, even to an
  -- administrator, and offers no offboarding.
  PERFORM set_config('becomuna.actor_person_id','20400000-0000-4000-8000-000000000002',true);
  SELECT * INTO STRICT r FROM becomuna_auth.organization_person('00000000-0000-4000-8000-000000000001','20400000-0000-4000-8000-000000000011');
  IF r.can_manage OR r.email IS NOT NULL OR r.account_id IS NOT NULL OR r.roles <> '[]'::jsonb
    THEN RAISE EXCEPTION 'enrollment opened account details'; END IF;
  SELECT * INTO STRICT r FROM becomuna_auth.organization_person_details('00000000-0000-4000-8000-000000000001','20400000-0000-4000-8000-000000000011');
  IF r.can_offboard OR r.can_record_qualifications THEN RAISE EXCEPTION 'enrollment offered management'; END IF;
  BEGIN
    PERFORM 1 FROM becomuna_auth.organization_account('00000000-0000-4000-8000-000000000001','20400000-0000-4000-8000-000000000011');
    RAISE EXCEPTION 'account was readable' USING ERRCODE='raise_exception';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $who$;

-- Counts match the lists.
DO $counts$
DECLARE c jsonb; former integer; everyone integer;
BEGIN
  PERFORM set_config('becomuna.actor_person_id','20400000-0000-4000-8000-000000000001',true);
  SELECT jsonb_object_agg(facet||':'||key,person_count) INTO c
  FROM becomuna_auth.organization_people_facets('00000000-0000-4000-8000-000000000001');
  SELECT count(*) INTO everyone FROM becomuna_auth.organization_person_directory('00000000-0000-4000-8000-000000000001',100,NULL);
  SELECT count(*) INTO former FROM becomuna_auth.organization_person_directory('00000000-0000-4000-8000-000000000001',100,NULL,NULL,NULL,NULL,'former');
  IF (c->>'all:all')::int <> everyone OR (c->>'state:former')::int <> former
    THEN RAISE EXCEPTION 'counts % do not match % and %',c,everyone,former; END IF;
END $counts$;
RESET ROLE;
DO $grants$ BEGIN
  IF has_function_privilege('becomuna_app','becomuna_auth.enrolled_learners(uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.actor_reads_learner(uuid,uuid)','EXECUTE')
    OR has_function_privilege('public','becomuna_auth.organization_people_view(uuid,integer,uuid,text,text,uuid,text,uuid,uuid,boolean)','EXECUTE')
    OR has_function_privilege('public','becomuna_auth.organization_person_directory(uuid,integer,uuid,text,text,uuid,text)','EXECUTE')
    THEN RAISE EXCEPTION 'execute privilege mismatch'; END IF;
END $grants$;
ROLLBACK;
