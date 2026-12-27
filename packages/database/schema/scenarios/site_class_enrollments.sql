-- Canonical 0215 on the synthetic core fixture: who reads an organization's class
-- enrollments, in what order and for which site, and who does not. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'site class enrollment acceptance requires a disposable test database';
  END IF;
END $guard$;

-- Organization 1 runs operation 4 at site 3. Site e1 is another of its sites,
-- also used by operation 4; site e2 is not. Program e3 is offered at site 3,
-- e4 at site e1 only and e5 at no site.
CREATE FUNCTION pg_temp.k(n text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('21500000-0000-4000-8000-' || lpad(n, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.f(n text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-4000-8000-' || lpad(n, 12, '0'))::uuid $$;
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
 (pg_temp.k('e1'),'Second site','physical','UTC','active',pg_temp.f('1')),
 (pg_temp.k('e2'),'Unused site','physical','UTC','active',pg_temp.f('1'));
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
 (gen_random_uuid(),pg_temp.f('4'),pg_temp.k('e1'),now()-interval '1 day');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
 (pg_temp.k('d2'),pg_temp.f('2'),'Elsewhere','other','active');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state)
SELECT v.id,pg_temp.f('4'),d.offering_version_id,v.name,'active'
FROM deployments d, (VALUES (pg_temp.k('e3'),'Here'),(pg_temp.k('e4'),'There'),(pg_temp.k('e5'),'Online')) v(id,name)
WHERE d.id=pg_temp.f('9');
INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES
 (gen_random_uuid(),pg_temp.k('e3'),pg_temp.f('3')), (gen_random_uuid(),pg_temp.k('e4'),pg_temp.k('e1'));
INSERT INTO classes(id,deployment_id,title,state,delivery_mode) VALUES
 (pg_temp.k('c3'),pg_temp.k('e3'),'Clay','active','onsite'),
 (pg_temp.k('c4'),pg_temp.k('e4'),'Dance','active','onsite'),
 (pg_temp.k('c5'),pg_temp.k('e5'),'Essays','active','self_paced');
INSERT INTO entity_refs(id,organization_id,kind)
SELECT gen_random_uuid(),o.id,'organization' FROM organizations o
WHERE o.id IN (pg_temp.f('1'),pg_temp.f('2'))
  AND NOT EXISTS (SELECT 1 FROM entity_refs r WHERE r.kind='organization' AND r.organization_id=o.id);
INSERT INTO entity_refs(id,operation_id,kind)
SELECT gen_random_uuid(),o.id,'operation' FROM operations o
WHERE o.id IN (pg_temp.f('4'),pg_temp.k('d2'))
  AND NOT EXISTS (SELECT 1 FROM entity_refs r WHERE r.kind='operation' AND r.operation_id=o.id);
INSERT INTO entity_refs(id,site_id,kind)
SELECT gen_random_uuid(),s.id,'site' FROM sites s
WHERE s.id IN (pg_temp.f('3'),pg_temp.k('e2'))
  AND NOT EXISTS (SELECT 1 FROM entity_refs r WHERE r.kind='site' AND r.site_id=s.id);

-- Staff: 1 registrar, 2 administrator, 3 leader of site 3, 4 leader of the
-- unused site, 5 teacher, 6 registrar elsewhere. Learners 11 to 13.
INSERT INTO persons(id,given_name,family_name,preferred_name,status) VALUES
 (pg_temp.k('1'),'S','One',NULL,'active'),(pg_temp.k('2'),'S','Two',NULL,'active'),
 (pg_temp.k('3'),'S','Three',NULL,'active'),(pg_temp.k('4'),'S','Four',NULL,'active'),
 (pg_temp.k('5'),'S','Five',NULL,'active'),(pg_temp.k('6'),'S','Six',NULL,'active'),
 (pg_temp.k('11'),'Zoe','Adams',NULL,'active'),(pg_temp.k('12'),'Benjamin','Brown','Ben','active'),
 (pg_temp.k('13'),'Ada','Cole',NULL,'active');
SELECT becomuna_auth.ensure_role('teacher','Teacher');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT gen_random_uuid(),pg_temp.k(v.n),becomuna_auth.staff_role(v.role,v.kind),e.id,now()-interval '1 hour'
FROM (VALUES
  ('1','registrar','organization',pg_temp.f('1')), ('2','organization_administrator','organization',pg_temp.f('1')),
  ('3','site_leader','site',pg_temp.f('3')), ('4','site_leader','site',pg_temp.k('e2')),
  ('5','teacher','operation',pg_temp.f('4')), ('6','registrar','organization',pg_temp.f('2'))
) AS v(n,role,kind,target)
JOIN entity_refs e ON e.kind=v.kind AND coalesce(e.organization_id,e.operation_id,e.site_id)=v.target;
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES
 (pg_temp.k('21'),pg_temp.k('11'),pg_temp.k('e3'),'active',now()-interval '9 days'),
 (pg_temp.k('22'),pg_temp.k('12'),pg_temp.k('e4'),'active',now()-interval '9 days'),
 (pg_temp.k('23'),pg_temp.k('13'),pg_temp.k('e5'),'active',now()-interval '9 days');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,ends_at,deployment_id,operation_id) VALUES
 (pg_temp.k('31'),pg_temp.k('c3'),pg_temp.k('21'),pg_temp.k('11'),'withdrawn','noncredit',now()-interval '9 days',now()-interval '1 day',pg_temp.k('e3'),pg_temp.f('4')),
 (pg_temp.k('32'),pg_temp.k('c4'),pg_temp.k('22'),pg_temp.k('12'),'active','noncredit',now()-interval '9 days',NULL,pg_temp.k('e4'),pg_temp.f('4')),
 (pg_temp.k('33'),pg_temp.k('c5'),pg_temp.k('23'),pg_temp.k('13'),'active','noncredit',now()-interval '9 days',NULL,pg_temp.k('e5'),pg_temp.f('4'));

-- What person n reads of this scenario's learners, or "refused".
CREATE FUNCTION pg_temp.reads(n text, org text, operation uuid DEFAULT NULL, site uuid DEFAULT NULL, pages integer DEFAULT 101)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE found text := ''; after uuid; r record; got integer;
BEGIN
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(n)::text,true);
  LOOP
    got := 0;
    FOR r IN SELECT * FROM becomuna_auth.staff_class_enrollments(pg_temp.f(org),operation,site,pages,after) LOOP
      got := got+1; after := r.class_enrollment_id;
      IF r.deployment_name IN ('Here','There','Online') THEN
        found := found||r.learner_name||'/'||r.class_title||'/'||r.state||' ';
      END IF;
    END LOOP;
    EXIT WHEN got < pages;
  END LOOP;
  RETURN trim(found);
EXCEPTION WHEN insufficient_privilege THEN RETURN 'refused';
END $$;
DO $temp$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO becomuna_app',(SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END $temp$;
GRANT EXECUTE ON FUNCTION pg_temp.reads(text,text,uuid,uuid,integer), pg_temp.k(text), pg_temp.f(text) TO becomuna_app;
SET LOCAL ROLE becomuna_app;

DO $who$
DECLARE n text; got text; every text := 'Ben Brown/Dance/active Ada Cole/Essays/active Zoe Adams/Clay/withdrawn';
BEGIN
  -- Current enrollments first, then by family name; paging loses nothing.
  FOREACH n IN ARRAY ARRAY['1','2','3'] LOOP
    got := pg_temp.reads(n,'1',pg_temp.f('4'));
    IF got <> every THEN RAISE EXCEPTION 'person % read "%"',n,got; END IF;
    IF pg_temp.reads(n,'1') <> every THEN RAISE EXCEPTION 'no chosen operation differs for %',n; END IF;
    IF pg_temp.reads(n,'1',pg_temp.f('4'),NULL,1) <> every THEN RAISE EXCEPTION 'paging differs for %',n; END IF;
  END LOOP;
  -- A site leaves out programs offered only elsewhere, not those without a site.
  got := pg_temp.reads('3','1',pg_temp.f('4'),pg_temp.f('3'));
  IF got <> 'Ada Cole/Essays/active Zoe Adams/Clay/withdrawn' THEN RAISE EXCEPTION 'site 3 read "%"',got; END IF;
  got := pg_temp.reads('1','1',pg_temp.f('4'),pg_temp.k('e1'));
  IF got <> 'Ben Brown/Dance/active Ada Cole/Essays/active' THEN RAISE EXCEPTION 'second site read "%"',got; END IF;
  -- A site the operation does not use, another site's leader, a teacher, staff
  -- elsewhere and a learner are refused.
  IF pg_temp.reads('1','1',pg_temp.f('4'),pg_temp.k('e2')) <> 'refused' THEN RAISE EXCEPTION 'unused site was read'; END IF;
  FOREACH n IN ARRAY ARRAY['4','5','6','11'] LOOP
    got := pg_temp.reads(n,'1',pg_temp.f('4'));
    IF got <> 'refused' THEN RAISE EXCEPTION 'person % read "%"',n,got; END IF;
  END LOOP;
  FOREACH n IN ARRAY ARRAY['4','5','6','11'] LOOP
    IF pg_temp.reads(n,'1') <> 'refused' THEN RAISE EXCEPTION 'person % read the organization',n; END IF;
  END LOOP;
  IF pg_temp.reads('1','2') <> 'refused' OR pg_temp.reads('1','1',pg_temp.k('d2')) <> 'refused' THEN RAISE EXCEPTION 'another organization was read'; END IF;
END $who$;
ROLLBACK;
