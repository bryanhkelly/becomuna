-- A guardian says who may collect the child, a second person lifts a custody
-- hold, and a report nobody takes up is raised again. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f9000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Message school','active'), (pg_temp.k(2),'Other school','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  (pg_temp.k(3),'North hall','physical','UTC','active',pg_temp.k(1)), (pg_temp.k(7),'South hall','physical','UTC','active',pg_temp.k(1));
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Message operation','school','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  (gen_random_uuid(),pg_temp.k(4),pg_temp.k(3),now()-interval '1 day'), (gen_random_uuid(),pg_temp.k(4),pg_temp.k(7),now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,site_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,NULL,'organization'), (pg_temp.k(102),pg_temp.k(2),NULL,NULL,'organization'),
  (pg_temp.k(103),NULL,pg_temp.k(3),NULL,'site'), (pg_temp.k(107),NULL,pg_temp.k(7),NULL,'site'), (pg_temp.k(104),NULL,NULL,pg_temp.k(4),'operation');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n), name, 'Fixture', 'active' FROM (VALUES
  (10,'Admin'),(11,'Leader'),(12,'Teacher'),(13,'Facilitator'),(14,'Registrar'),(15,'SouthLeader'),(20,'AdultA'),(21,'AdultB'),(22,'Minor'),(23,'Unknown'),
  (24,'South'),(25,'MinorHelper'),(30,'Guardian'),(31,'Former'),(40,'Outsider')) v(n,name);
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date) SELECT gen_random_uuid(), pg_temp.k(n), pg_temp.k(4), name, born::date FROM (VALUES
  (20,'AdultA','1990-01-01'),(21,'AdultB','1991-01-01'),(22,'Minor','2015-01-01'),(23,'Unknown',NULL),(24,'South','1990-01-01'),(25,'MinorHelper','2012-01-01')) v(n,name,born);
INSERT INTO roles(id,code,name) SELECT gen_random_uuid(), code, code FROM unnest(ARRAY['organization_administrator','site_leader','registrar','teacher','room_facilitator']) code ON CONFLICT (code) DO NOTHING;
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='teacher'),'read_learner');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(), pg_temp.k(n), r.id, pg_temp.k(scope), now()-interval '1 day'
  FROM (VALUES (10,'organization_administrator',101),(11,'site_leader',103),(15,'site_leader',107),(12,'teacher',104),(13,'room_facilitator',103),(14,'registrar',104),
    (25,'room_facilitator',103),(40,'organization_administrator',102)) v(n,code,scope) JOIN roles r ON r.code=v.code;
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(50),pg_temp.k(1),'Message program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(51),pg_temp.k(50),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(52),pg_temp.k(50),'Message offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(53),pg_temp.k(52),pg_temp.k(51),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(54),pg_temp.k(4),pg_temp.k(53),'North','active'), (pg_temp.k(55),pg_temp.k(4),pg_temp.k(53),'South','active');
INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES (gen_random_uuid(),pg_temp.k(54),pg_temp.k(3)), (gen_random_uuid(),pg_temp.k(55),pg_temp.k(7));
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES (pg_temp.k(56),pg_temp.k(54),'North class','active','onsite',20), (pg_temp.k(57),pg_temp.k(55),'South class','active','onsite',20);
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES (gen_random_uuid(),pg_temp.k(56),pg_temp.k(12),'teacher',now()-interval '1 day');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) SELECT pg_temp.k(200+n), pg_temp.k(n), pg_temp.k(CASE n WHEN 24 THEN 55 ELSE 54 END), 'active', now()-interval '1 day' FROM generate_series(20,25) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
  SELECT pg_temp.k(300+n), pg_temp.k(CASE n WHEN 24 THEN 57 ELSE 56 END), pg_temp.k(200+n), pg_temp.k(n), 'active','noncredit',now()-interval '1 day', pg_temp.k(CASE n WHEN 24 THEN 55 ELSE 54 END), pg_temp.k(4) FROM generate_series(20,25) n;
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from,revoked_at) VALUES
  (pg_temp.k(60),pg_temp.k(30),pg_temp.k(22),'{"learning":true}',pg_temp.k(10),now()-interval '1 day',NULL),
  (pg_temp.k(61),pg_temp.k(31),pg_temp.k(22),'{"learning":true}',pg_temp.k(10),now()-interval '1 day',now()-interval '1 hour');
INSERT INTO spaces(id,site_id,name,kind,status) VALUES (pg_temp.k(70),pg_temp.k(3),'Room','classroom','active');
INSERT INTO calendars(id,operation_id,name,timezone) VALUES (pg_temp.k(71),pg_temp.k(4),'Fixture','UTC');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES (pg_temp.k(72),pg_temp.k(71),'Session','instruction',now()+interval '1 day',now()+interval '25 hours','scheduled');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES (pg_temp.k(73),pg_temp.k(56),'onsite',pg_temp.k(72),'scheduled');
INSERT INTO supervision_blocks(id,operation_id,event_id,space_id) VALUES (pg_temp.k(74),pg_temp.k(4),pg_temp.k(72),pg_temp.k(70));
INSERT INTO staff_assignments(id,operation_id,person_id,role,valid_from) VALUES (pg_temp.k(75),pg_temp.k(4),pg_temp.k(13),'facilitator',now()-interval '1 day');
INSERT INTO supervision_staff(id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at) VALUES (pg_temp.k(76),pg_temp.k(74),pg_temp.k(13),'primary',pg_temp.k(75),pg_temp.k(4),pg_temp.k(10),now());
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-safety-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));

CREATE FUNCTION pg_temp.act(n integer) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true) $$;
CREATE FUNCTION pg_temp.refused(p_sql text, p_state text, p_why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN RAISE EXCEPTION '%: expected %, got % %', p_why, p_state, SQLSTATE, SQLERRM; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'allowed: %', p_why;
END $$;
-- The team: administrator, registrar and teacher here hold write_safeguarding
-- over the organization or operation. The registrar is also Minor's guardian.
SELECT becomuna_auth.ensure_role_permission(r.id, p) FROM roles r, unnest(ARRAY['write_safeguarding','manage_organization']) p WHERE r.code='organization_administrator';
SELECT becomuna_auth.ensure_role_permission(r.id, 'write_safeguarding') FROM roles r WHERE r.code IN ('registrar','teacher');
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES (pg_temp.k(62),pg_temp.k(14),pg_temp.k(22),'{"learning":true}',pg_temp.k(10),now()-interval '1 day');
CREATE FUNCTION pg_temp.sess(n integer) RETURNS text LANGUAGE sql AS $$ SELECT format('pg_temp.k(%s),''fixture-safety-%s''', 600+n, n) $$;
-- Guardian (30) and AdultB (21) hold custody authority over Minor (22); Former
-- (31) no longer does; the registrar (14) is a guardian without custody.
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from,revoked_at) VALUES
  (pg_temp.k(63),pg_temp.k(21),pg_temp.k(22),'{"custody":true}',pg_temp.k(10),now()-interval '1 day',NULL),
  (pg_temp.k(64),pg_temp.k(30),pg_temp.k(22),'{"custody":true}',pg_temp.k(10),now()-interval '1 day',NULL),
  (pg_temp.k(65),pg_temp.k(31),pg_temp.k(22),'{"custody":true}',pg_temp.k(10),now()-interval '1 day',now()-interval '1 hour');
INSERT INTO operation_capabilities(id,operation_id,capability_id,capability_code,enabled)
  SELECT gen_random_uuid(),pg_temp.k(4),id,code,true FROM capabilities WHERE code='safeguarding_intake';
CREATE FUNCTION pg_temp.adds(p_from integer, p_id integer, p_self boolean, p_given text, p_family text, p_rel text, p_to timestamptz DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.authorize_pickup_collector(pg_temp.k(600+p_from),'fixture-safety-'||p_from,pg_temp.k(p_id),pg_temp.k(p_id+5000),pg_temp.k(22),p_self,p_given,p_family,p_rel,p_to);
END $$;
CREATE FUNCTION pg_temp.sees(p_from integer) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.my_pickup_collectors(pg_temp.k(600+p_from),'fixture-safety-'||p_from,pg_temp.k(22));
END $$;
CREATE FUNCTION pg_temp.stops(p_from integer, p_id integer) RETURNS timestamptz LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.revoke_pickup_collector(pg_temp.k(600+p_from),'fixture-safety-'||p_from,pg_temp.k(p_id));
END $$;
CREATE FUNCTION pg_temp.asks(p_from integer, p_hold integer, p_id integer, p_evidence text DEFAULT 'Court order seen, file 12') RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.request_custody_hold_release(pg_temp.k(600+p_from),'fixture-safety-'||p_from,pg_temp.k(4),pg_temp.k(p_hold),pg_temp.k(p_id),'court_order',p_evidence);
END $$;
CREATE FUNCTION pg_temp.decides(p_from integer, p_hold integer, p_id integer, p_yes boolean, p_note text DEFAULT 'I read the court order') RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.decide_custody_hold_release(pg_temp.k(600+p_from),'fixture-safety-'||p_from,pg_temp.k(4),pg_temp.k(p_hold),pg_temp.k(p_id),p_yes,p_note);
END $$;
CREATE FUNCTION pg_temp.holds(p_from integer) RETURNS integer LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN (SELECT count(*) FROM becomuna_auth.list_custody_holds(pg_temp.k(600+p_from),'fixture-safety-'||p_from,pg_temp.k(4),50,NULL));
END $$;
CREATE FUNCTION pg_temp.places(p_from integer, p_id integer, p_when timestamptz) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.record_custody_hold(pg_temp.k(600+p_from),'fixture-safety-'||p_from,pg_temp.k(p_id),pg_temp.k(4),pg_temp.k(22),'Court order pending',p_when,NULL);
END $$;
SET LOCAL ROLE becomuna_app;

-- 1. Child pickup.
SELECT pg_temp.adds(30,1000,true,NULL,NULL,NULL), pg_temp.adds(30,1000,true,NULL,NULL,NULL),
  pg_temp.adds(30,1001,false,' Rosa ','Lopez','Grandmother',now()+interval '7 days'), pg_temp.adds(30,1001,false,'Rosa','Lopez','Grandmother',now()+interval '7 days');
SELECT pg_temp.refused($q$SELECT pg_temp.adds(30,1001,false,'Rose','Lopez','Grandmother')$q$,'23505','a changed repeat');
SELECT pg_temp.refused($q$SELECT pg_temp.adds(30,1002,false,'rosa','LOPEZ','Aunt')$q$,'23505','the same adult twice');
SELECT pg_temp.refused($q$SELECT pg_temp.adds(30,1002,false,'Ana','','Aunt')$q$,'23514','no family name');
SELECT pg_temp.refused($q$SELECT pg_temp.adds(30,1002,false,'Ana','Diaz','Aunt',now()-interval '1 day')$q$,'23514','an end in the past');
SELECT pg_temp.refused(format($q$SELECT pg_temp.adds(%s,1002,false,'Ana','Diaz','Aunt')$q$,n),'42501','added by '||n) FROM unnest(ARRAY[31,14,22,10,12,40]) n;
SELECT pg_temp.refused(format('SELECT pg_temp.stops(%s,1001)',n),'42501','stopped by '||n) FROM unnest(ARRAY[21,31,14,22,10,40]) n;
SELECT pg_temp.refused(format('SELECT pg_temp.sees(%s)',n),'42501','seen by '||n) FROM unnest(ARRAY[31,22,10,12,40]) n;
DO $$
BEGIN
  IF (SELECT string_agg(i->>'givenName',',') FROM jsonb_array_elements(pg_temp.sees(30)->'items') i) <> 'Guardian,Rosa' THEN RAISE EXCEPTION 'the guardian misses a collector'; END IF;
  IF pg_temp.sees(21) <> '{"items":[],"onHold":false,"mayAuthorize":true}' THEN RAISE EXCEPTION 'one guardian sees another guardian''s people'; END IF;
  IF pg_temp.sees(14) <> '{"items":[],"onHold":false,"mayAuthorize":false}' THEN RAISE EXCEPTION 'a guardian without custody is told more'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM role_assignments WHERE person_id=pg_temp.k(6001)) OR EXISTS (SELECT 1 FROM account_person_grants WHERE person_id=pg_temp.k(6001)) THEN RAISE EXCEPTION 'a collector gained access'; END IF;
END $$;
-- A supervised room can now release Minor to either, and shows who they are.
INSERT INTO physical_presence(id,block_id,enrollment_id,person_id,recorded_by,arrived_at) VALUES (pg_temp.k(80),pg_temp.k(74),pg_temp.k(222),pg_temp.k(22),pg_temp.k(13),now()-interval '1 minute');
SET LOCAL ROLE becomuna_app;
CREATE FUNCTION pg_temp.collectors() RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(13);
  RETURN (SELECT coalesce(string_agg(c.given_name||':'||c.relationship,',' ORDER BY c.given_name),'') FROM becomuna_auth.instruction_presence_release_collectors(pg_temp.k(80)) c);
END $$;
DO $$
BEGIN
  IF pg_temp.collectors() <> 'Guardian:Guardian,Rosa:Grandmother' THEN RAISE EXCEPTION 'the room sees %', pg_temp.collectors(); END IF;
END $$;

-- 2. Custody holds.
SELECT pg_temp.places(12,1100,'2026-01-01'), pg_temp.places(12,1101,'2100-01-01');
SELECT pg_temp.refused($q$SELECT pg_temp.adds(30,1002,false,'Ana','Diaz','Aunt')$q$,'23514','added during a hold');
SELECT pg_temp.refused($q$SELECT pg_temp.asks(12,1100,1200,'Too short')$q$,'23514','no evidence');
SELECT pg_temp.refused(format('SELECT pg_temp.asks(%s,1100,1200)',n),'42501','asked by '||n) FROM unnest(ARRAY[14,30,11,20,40]) n;
SELECT pg_temp.refused(format('SELECT pg_temp.holds(%s)',n),'42501','listed by '||n) FROM unnest(ARRAY[30,11,20,40]) n;
SELECT pg_temp.asks(12,1100,1200), pg_temp.asks(12,1100,1200);
SELECT pg_temp.refused('SELECT pg_temp.asks(10,1100,1201)','23505','two open requests');
SELECT pg_temp.refused('SELECT pg_temp.asks(12,1100,1200,$q$Different evidence$q$)','23505','a changed request');
SELECT pg_temp.refused('SELECT pg_temp.decides(12,1100,1200,true)','42501','approving your own request');
SELECT pg_temp.refused(format('SELECT pg_temp.decides(%s,1100,1200,true)',n),'42501','approved by '||n) FROM unnest(ARRAY[14,30,11,40]) n;
SELECT pg_temp.refused('SELECT pg_temp.decides(10,1101,1200,true)','42501','a request for another hold');
DO $$
BEGIN
  IF NOT (pg_temp.sees(30)->>'onHold')::boolean OR pg_temp.collectors() <> '' THEN RAISE EXCEPTION 'the hold does not hold'; END IF;
  IF pg_temp.holds(10) <> 2 OR pg_temp.holds(12) <> 2 OR pg_temp.holds(14) <> 0 THEN RAISE EXCEPTION 'the wrong holds are listed'; END IF;
  -- Taken back, asked again, then approved by someone else.
  PERFORM pg_temp.decides(12,1100,1200,false,'I need to check this first');
  IF pg_temp.collectors() <> '' THEN RAISE EXCEPTION 'a request taken back lifted the hold'; END IF;
  PERFORM pg_temp.asks(12,1100,1202);
  IF pg_temp.decides(10,1100,1202,true) <> 'approved' OR pg_temp.decides(10,1100,1202,true) <> 'approved' THEN RAISE EXCEPTION 'not approved'; END IF;
  PERFORM pg_temp.refused('SELECT pg_temp.decides(10,1100,1202,false)','23505','deciding twice');
  IF (pg_temp.sees(30)->>'onHold')::boolean OR pg_temp.collectors() <> 'Guardian:Guardian,Rosa:Grandmother' THEN RAISE EXCEPTION 'the hold is still on'; END IF;
  IF pg_temp.places(12,1100,'2026-01-01') <> pg_temp.k(1100) THEN RAISE EXCEPTION 'repeating the hold failed'; END IF;
  PERFORM pg_temp.refused('SELECT pg_temp.asks(12,1100,1203)','23514','lifting it again');
  -- One that has not started.
  PERFORM pg_temp.asks(10,1101,1204);
  PERFORM pg_temp.decides(12,1101,1204,true);
  IF pg_temp.holds(12) <> 0 THEN RAISE EXCEPTION 'a scheduled hold: % listed', pg_temp.holds(12); END IF;
  -- Stopping a collector takes effect at once.
  IF pg_temp.stops(30,1001) <> pg_temp.stops(30,1001) THEN RAISE EXCEPTION 'stopped twice'; END IF;
  IF pg_temp.collectors() <> 'Guardian:Guardian' THEN RAISE EXCEPTION 'a stopped collector is offered'; END IF;
  -- Named again, the adult is the same person.
  PERFORM pg_temp.adds(30,1003,false,'Rosa','Lopez','Grandmother');
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT collector_id FROM pickup_authorizations WHERE id=pg_temp.k(1003)) <> pg_temp.k(6001) THEN RAISE EXCEPTION 'the same adult became two people'; END IF;
END $$;

-- 3. Overdue reports. Admin and Teacher read reports about Minor. The
-- registrar is a guardian of Minor; Outsider manages another organization.
SELECT becomuna_auth.ensure_role_permission(r.id,'manage_organization') FROM roles r WHERE r.code='site_leader';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(),pg_temp.k(n),r.id,pg_temp.k(101),now()-interval '1 day' FROM roles r, unnest(ARRAY[11,21]) n WHERE r.code='site_leader';
INSERT INTO safeguarding_reports(id,operation_id,reporter_id,mode,report,received_at) VALUES
  (pg_temp.k(1300),pg_temp.k(4),pg_temp.k(13),'identified',jsonb_build_object('subjectId',pg_temp.k(22)),now()-interval '50 minutes');
CREATE FUNCTION pg_temp.waits(p_age interval, p_report integer DEFAULT 1300) RETURNS integer LANGUAGE plpgsql AS $$
BEGIN
  UPDATE safeguarding_reports SET received_at=now()-p_age WHERE id=pg_temp.k(p_report);
  RETURN becomuna_auth.issue_safeguarding_overdue_notices(100);
END $$;
CREATE FUNCTION pg_temp.told(p_report integer DEFAULT 1300) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(p.given_name||':'||(n.payload->>'stage'),',' ORDER BY p.given_name),'') FROM notifications n JOIN persons p ON p.id=n.person_id
  WHERE n.payload->>'source'='safeguarding_report' AND n.payload ? 'stage' AND n.payload->>'reportId'=pg_temp.k(p_report)::text AND n.state='unread' $$;
DO $$
BEGIN
  IF pg_temp.waits('50 minutes') <> 0 THEN RAISE EXCEPTION 'raised too early'; END IF;
  IF pg_temp.waits('61 minutes') <> 2 OR pg_temp.waits('70 minutes') <> 0 OR pg_temp.told() <> 'Admin:overdue,Teacher:overdue' THEN RAISE EXCEPTION 'one hour: %', pg_temp.told(); END IF;
  IF pg_temp.waits('5 hours') <> 2 OR pg_temp.told() <> 'Admin:overdue,Teacher:overdue' THEN RAISE EXCEPTION 'four hours: %', pg_temp.told(); END IF;
  -- After a day the leader is told. AdultB leads too, but is Minor's guardian.
  IF pg_temp.waits('25 hours') <> 3 OR pg_temp.waits('26 hours') <> 0 OR pg_temp.told() <> 'Admin:overdue,Leader:unattended,Teacher:overdue' THEN RAISE EXCEPTION 'one day: %', pg_temp.told(); END IF;
  IF pg_temp.waits('49 hours') <> 3 OR pg_temp.told() <> 'Admin:overdue,Leader:unattended,Teacher:overdue' THEN RAISE EXCEPTION 'two days: %', pg_temp.told(); END IF;
  IF EXISTS (SELECT 1 FROM notifications n WHERE n.payload->>'source'='safeguarding_report' AND n.payload ? 'stage'
      AND (n.payload - ARRAY['source','stage','reportId','operationId'] <> '{}'::jsonb OR becomuna_auth.notification_class(n.kind,n.payload) <> 'emergency'
        OR becomuna_auth.notification_email_title(n.kind,n.payload) NOT IN ('Safety report still waiting','Safety report not taken up'))) THEN RAISE EXCEPTION 'a notice says the wrong thing'; END IF;
END $$;
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.refused('SELECT becomuna_auth.issue_safeguarding_overdue_notices(100)','42501','a signed-in person running the check');
DO $$
BEGIN
  PERFORM pg_temp.act(12);
  PERFORM becomuna_auth.triage_safeguarding_observation(pg_temp.k(612),'fixture-safety-12',pg_temp.k(4),pg_temp.k(1300),pg_temp.k(1301),pg_temp.k(1302),pg_temp.k(1303),'Taking it');
END $$;
RESET ROLE;
DO $$
BEGIN
  IF pg_temp.told() <> '' OR pg_temp.waits('80 hours') <> 0 THEN RAISE EXCEPTION 'still raised after it was taken up'; END IF;
END $$;
-- With nobody left on the team, whoever manages is told at the first hour.
UPDATE role_assignments SET revoked_at=now() WHERE role_id IN (SELECT rp.role_id FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE p.code='write_safeguarding');
INSERT INTO safeguarding_reports(id,operation_id,reporter_id,mode,report,received_at) VALUES
  (pg_temp.k(1310),pg_temp.k(4),pg_temp.k(13),'identified',jsonb_build_object('subjectId',pg_temp.k(22)),now());
DO $$
BEGIN
  IF pg_temp.waits('61 minutes',1310) <> 1 OR pg_temp.told(1310) <> 'Leader:unattended' THEN RAISE EXCEPTION 'nobody left: %', pg_temp.told(1310); END IF;
END $$;

-- 4. A learner's safety alert. AdultA (20) wrote it; it is raised sooner, by
-- its own name, and again when the learner is left waiting for an answer.
UPDATE safeguarding_reports SET case_id=pg_temp.k(1301) WHERE case_id IS NULL;
SELECT becomuna_auth.ensure_role_permission(r.id, 'write_safeguarding') FROM roles r WHERE r.code IN ('organization_administrator','teacher');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(),pg_temp.k(n),r.id,pg_temp.k(scope),now()-interval '1 day'
  FROM (VALUES (10,'organization_administrator',101),(12,'teacher',104)) v(n,code,scope) JOIN roles r ON r.code=v.code;
CREATE FUNCTION pg_temp.alerted(p_report integer) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(p.given_name||':'||coalesce(n.payload->>'stage','new'),',' ORDER BY p.given_name, coalesce(n.payload->>'stage','new')),'') FROM notifications n JOIN persons p ON p.id=n.person_id
  WHERE n.payload->>'source'='safety_alert' AND n.payload->>'reportId'=pg_temp.k(p_report)::text AND n.state='unread' $$;
SET CONSTRAINTS safety_alerts_report_id_fkey DEFERRED;
INSERT INTO safety_alerts(id,report_id,about_id) VALUES (pg_temp.k(1401),pg_temp.k(1400),NULL);
INSERT INTO safeguarding_reports(id,operation_id,reporter_id,mode,report,received_at) VALUES
  (pg_temp.k(1400),pg_temp.k(4),pg_temp.k(20),'identified',jsonb_build_object('subjectId',pg_temp.k(20)),now());
SELECT becomuna_auth.notify_safety_alert_team(pg_temp.k(1400));
DO $$
BEGIN
  IF pg_temp.waits('14 minutes',1400) <> 0 OR pg_temp.alerted(1400) <> 'Admin:new,Teacher:new' THEN RAISE EXCEPTION 'alert raised too early: %', pg_temp.alerted(1400); END IF;
  IF pg_temp.waits('16 minutes',1400) <> 2 OR pg_temp.waits('20 minutes',1400) <> 0 OR pg_temp.alerted(1400) <> 'Admin:new,Admin:overdue,Teacher:new,Teacher:overdue' THEN RAISE EXCEPTION 'alert fifteen minutes: %', pg_temp.alerted(1400); END IF;
  IF pg_temp.waits('2 hours',1400) <> 2 OR pg_temp.alerted(1400) LIKE '%unattended%' THEN RAISE EXCEPTION 'alert one hour: %', pg_temp.alerted(1400); END IF;
  IF pg_temp.waits('5 hours',1400) <> 4 OR pg_temp.alerted(1400) <> 'Admin:new,Admin:overdue,AdultB:unattended,Leader:unattended,Teacher:new,Teacher:overdue' THEN RAISE EXCEPTION 'alert four hours: %', pg_temp.alerted(1400); END IF;
  IF pg_temp.told(1400) <> '' THEN RAISE EXCEPTION 'an alert was called a report'; END IF;
END $$;
SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  PERFORM pg_temp.act(12);
  PERFORM becomuna_auth.triage_safeguarding_observation(pg_temp.k(612),'fixture-safety-12',pg_temp.k(4),pg_temp.k(1400),pg_temp.k(1402),pg_temp.k(1403),pg_temp.k(1404),'Taking it');
END $$;
RESET ROLE;
CREATE FUNCTION pg_temp.wrote(p_from integer, p_id integer, p_ago interval) RETURNS integer LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO safety_alert_messages(id,report_id,sender_id,body,sent_at) VALUES (pg_temp.k(p_id),pg_temp.k(1400),pg_temp.k(p_from),'Fixture',now()-p_ago);
  RETURN becomuna_auth.issue_safeguarding_overdue_notices(100);
END $$;
DO $$
BEGIN
  IF pg_temp.alerted(1400) <> '' OR pg_temp.waits('30 hours',1400) <> 0 THEN RAISE EXCEPTION 'taken up, still raised: %', pg_temp.alerted(1400); END IF;
  IF pg_temp.wrote(20,1410,'50 minutes') <> 0 THEN RAISE EXCEPTION 'an answer was due too early'; END IF;
  UPDATE safety_alert_messages SET sent_at=now()-interval '70 minutes' WHERE id=pg_temp.k(1410);
  IF becomuna_auth.issue_safeguarding_overdue_notices(100) <> 1 OR pg_temp.alerted(1400) <> 'Teacher:overdue' THEN RAISE EXCEPTION 'a waiting learner: %', pg_temp.alerted(1400); END IF;
  UPDATE safety_alert_messages SET sent_at=now()-interval '5 hours' WHERE id=pg_temp.k(1410);
  IF becomuna_auth.issue_safeguarding_overdue_notices(100) <> 4 OR pg_temp.alerted(1400) <> 'Admin:unattended,AdultB:unattended,Leader:unattended,Teacher:overdue' THEN RAISE EXCEPTION 'a learner left waiting: %', pg_temp.alerted(1400); END IF;
  IF pg_temp.wrote(12,1411,'2 hours') <> 0 OR pg_temp.alerted(1400) <> '' THEN RAISE EXCEPTION 'answered, still raised: %', pg_temp.alerted(1400); END IF;
  -- The teacher leaves; nobody can open the alert any more.
  UPDATE role_assignments SET revoked_at=now() WHERE person_id=pg_temp.k(12) AND revoked_at IS NULL;
  IF pg_temp.wrote(20,1412,'61 minutes') <> 3 OR pg_temp.alerted(1400) <> 'Admin:unattended,AdultB:unattended,Leader:unattended' THEN RAISE EXCEPTION 'nobody can open it: %', pg_temp.alerted(1400); END IF;
  UPDATE safeguarding_cases SET state='resolved' WHERE id=pg_temp.k(1402);
  UPDATE safety_alert_messages SET sent_at=now()-interval '30 hours' WHERE id=pg_temp.k(1412);
  UPDATE safety_alert_messages SET sent_at=now()-interval '31 hours' WHERE id=pg_temp.k(1411);
  IF becomuna_auth.issue_safeguarding_overdue_notices(100) <> 0 THEN RAISE EXCEPTION 'a resolved alert was raised'; END IF;
END $$;

-- 5. Health, support and custody hold notices. The registrar (14) reviews
-- health and support and is Minor's guardian; the facilitator (13) does not
-- know the family. Guardian (30) gains enrollment and health authority.
SELECT becomuna_auth.ensure_role_permission(r.id, p) FROM roles r, unnest(ARRAY['write_student_health','write_student_support']) p WHERE r.code IN ('registrar','room_facilitator');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(),pg_temp.k(13),id,pg_temp.k(104),now()-interval '1 day' FROM roles WHERE code='registrar';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(),pg_temp.k(12),id,pg_temp.k(104),now()-interval '1 day' FROM roles WHERE code='teacher';
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
  (pg_temp.k(66),pg_temp.k(30),pg_temp.k(22),'{"enrollment":true,"health":true}',pg_temp.k(10),now()-interval '1 day'),
  (pg_temp.k(67),pg_temp.k(30),pg_temp.k(20),'{"health":true}',pg_temp.k(10),now()-interval '1 day');
UPDATE safeguarding_cases SET state='closed' WHERE subject_id=pg_temp.k(22);
UPDATE safeguarding_reports SET case_id=pg_temp.k(1402) WHERE case_id IS NULL;
CREATE FUNCTION pg_temp.care(p_item integer) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(p.given_name||':'||(n.payload->>'event')||coalesce(':'||coalesce(n.payload->>'stage',n.payload->>'state'),''),',' ORDER BY p.given_name),'')
  FROM notifications n JOIN persons p ON p.id=n.person_id WHERE n.payload->>'itemId'=pg_temp.k(p_item)::text AND n.state='unread' $$;
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.refused('SELECT becomuna_auth.issue_care_overdue_notices(100)','42501','a signed-in person running the care check');
SELECT pg_temp.refused($q$SELECT becomuna_auth.tell_care_people('health.update.submitted',pg_temp.k(1),pg_temp.k(4),pg_temp.k(1),pg_temp.k(1),'new',true)$q$,'42501','a signed-in person sending a care notice');
DO $$
BEGIN
  PERFORM pg_temp.act(30);
  PERFORM becomuna_auth.submit_guardian_health_update(pg_temp.k(630),'fixture-safety-30',pg_temp.k(1500),pg_temp.k(4),pg_temp.k(22),'{"summary":"Carries an inhaler"}');
  PERFORM becomuna_auth.submit_guardian_health_update(pg_temp.k(630),'fixture-safety-30',pg_temp.k(1500),pg_temp.k(4),pg_temp.k(22),'{"summary":"Carries an inhaler"}');
END $$;
RESET ROLE;
CREATE FUNCTION pg_temp.lags(p_ago interval) RETURNS integer LANGUAGE plpgsql AS $$
BEGIN
  UPDATE guardian_health_updates SET created_at=now()-p_ago WHERE id=pg_temp.k(1500);
  RETURN becomuna_auth.issue_care_overdue_notices(100);
END $$;
DO $$
BEGIN
  -- Not the registrar, who is Minor's guardian too.
  IF pg_temp.care(1500) <> 'Facilitator:health.update.submitted' THEN RAISE EXCEPTION 'a new health update: %', pg_temp.care(1500); END IF;
  IF pg_temp.lags('23 hours') <> 0 OR pg_temp.lags('25 hours') <> 1 OR pg_temp.lags('26 hours') <> 0
    OR pg_temp.care(1500) <> 'Facilitator:health.update.submitted:overdue' THEN RAISE EXCEPTION 'one day: %', pg_temp.care(1500); END IF;
  IF pg_temp.lags('73 hours') <> 3 OR pg_temp.care(1500) <> 'Admin:health.update.submitted:unattended,Facilitator:health.update.submitted:overdue,Leader:health.update.submitted:unattended'
    THEN RAISE EXCEPTION 'three days: %', pg_temp.care(1500); END IF;
  IF pg_temp.lags('8 days') <> 3 OR pg_temp.lags('9 days') <> 0 THEN RAISE EXCEPTION 'a week'; END IF;
END $$;
SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  PERFORM pg_temp.act(13);
  PERFORM becomuna_auth.decide_guardian_health_update(pg_temp.k(613),'fixture-safety-13',pg_temp.k(1500),'returned','Which inhaler?');
  PERFORM becomuna_auth.record_health_visit(pg_temp.k(613),'fixture-safety-13',pg_temp.k(1510),pg_temp.k(4),pg_temp.k(22),now(),'{"observation":"Headache"}');
  PERFORM becomuna_auth.record_health_visit(pg_temp.k(613),'fixture-safety-13',pg_temp.k(1511),pg_temp.k(4),pg_temp.k(20),now(),'{"observation":"Headache"}');
END $$;
RESET ROLE;
DO $$
BEGIN
  IF pg_temp.care(1500) <> 'Guardian:health.update.reviewed:returned' OR pg_temp.lags('80 days') <> 0 THEN RAISE EXCEPTION 'the answer to the family: %', pg_temp.care(1500); END IF;
  -- One notice for a guardian with several authorities; none without health
  -- authority, and none about an adult.
  IF pg_temp.care(1510) <> 'Guardian:health.visit.recorded' THEN RAISE EXCEPTION 'a health visit: %', pg_temp.care(1510); END IF;
  IF pg_temp.care(1511) <> '' THEN RAISE EXCEPTION 'an adult''s health visit was told'; END IF;
END $$;
-- While a safeguarding concern is open the family is not prompted.
UPDATE safeguarding_cases SET state='investigating' WHERE subject_id=pg_temp.k(22);
SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  PERFORM pg_temp.act(13);
  PERFORM becomuna_auth.record_health_visit(pg_temp.k(613),'fixture-safety-13',pg_temp.k(1512),pg_temp.k(4),pg_temp.k(22),now(),'{"observation":"Bruise"}');
END $$;
RESET ROLE;
DO $$
BEGIN
  IF pg_temp.care(1512) <> '' THEN RAISE EXCEPTION 'told during a safeguarding concern'; END IF;
END $$;
-- A support referral, and its answer to the person who made it.
INSERT INTO support_referrals(id,person_id,operation_id,referred_by,state,reason) VALUES (pg_temp.k(1520),pg_temp.k(22),pg_temp.k(4),pg_temp.k(12),'open','Reading');
DO $$
BEGIN
  IF pg_temp.care(1520) <> 'Facilitator:support.referral.submitted' THEN RAISE EXCEPTION 'a new referral: %', pg_temp.care(1520); END IF;
  UPDATE support_referrals SET state='accepted', assigned_to=pg_temp.k(13) WHERE id=pg_temp.k(1520);
  IF pg_temp.care(1520) <> 'Teacher:support.referral.answered:accepted' THEN RAISE EXCEPTION 'a referral answered: %', pg_temp.care(1520); END IF;
END $$;
-- Lifting a custody hold: the others on the team hear of the request, and the
-- person who asked hears the answer.
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.places(10,1530,now()-interval '1 hour'), pg_temp.asks(12,1530,1531);
RESET ROLE;
DO $$
BEGIN
  IF pg_temp.care(1531) <> 'Admin:custody.release.requested,Facilitator:custody.release.requested' THEN RAISE EXCEPTION 'a lift requested: %', pg_temp.care(1531); END IF;
END $$;
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.decides(10,1530,1531,true);
RESET ROLE;
DO $$
BEGIN
  IF pg_temp.care(1531) <> 'Teacher:custody.release.decided:approved' THEN RAISE EXCEPTION 'a lift decided: %', pg_temp.care(1531); END IF;
  -- With nobody to review it, whoever manages is told at once.
  UPDATE role_assignments ra SET revoked_at=now() FROM roles r WHERE r.id=ra.role_id AND r.code IN ('registrar','room_facilitator') AND ra.revoked_at IS NULL;
  INSERT INTO guardian_health_updates(id,operation_id,learner_id,actor_id,details,state) VALUES (pg_temp.k(1540),pg_temp.k(4),pg_temp.k(22),pg_temp.k(30),'{"summary":"New"}','pending');
  IF pg_temp.care(1540) <> 'Admin:health.update.submitted:unattended,Leader:health.update.submitted:unattended' THEN RAISE EXCEPTION 'nobody reviews health: %', pg_temp.care(1540); END IF;
  -- Nothing personal, and every notice has a class, an email choice and a title.
  IF EXISTS (SELECT 1 FROM notifications n WHERE n.payload ? 'itemId' AND (n.payload - ARRAY['event','itemId','operationId','learnerId','stage','state','family'] <> '{}'::jsonb
      OR becomuna_auth.notification_class(n.kind,n.payload) IS NULL OR becomuna_auth.notification_email_purpose(n.kind,n.payload) IS NULL
      OR becomuna_auth.notification_email_title(n.kind,n.payload) IS NULL)) THEN RAISE EXCEPTION 'a care notice says the wrong thing'; END IF;
END $$;
ROLLBACK;
