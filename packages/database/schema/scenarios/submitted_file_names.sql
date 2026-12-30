-- 0277 after file_platform.sql, which leaves a learner's submitted file and a
-- published assignment with a teacher's file. A learner opens their own
-- submitted file after the due date and nobody else's. Assigned staff read an
-- assignment's files, and a colleague's file stays on a draft. A website's
-- question form keeps one identity as it is updated. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
$$ SELECT ('27700000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
CREATE FUNCTION pg_temp.f(s text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
$$ SELECT ('00000000-0000-4000-8000-'||lpad(s,12,'0'))::uuid $$;
CREATE FUNCTION pg_temp.refuses(p_sql text,p_state text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text;
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN observed:=SQLSTATE; END;
  IF observed IS DISTINCT FROM p_state THEN
    RAISE EXCEPTION '% expected % observed %',p_label,p_state,coalesce(observed,'success');
  END IF;
END $$;

-- 1 another learner, 2 a second teacher of the class, 3 a site manager.
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n),'Person '||n,'Files','active' FROM generate_series(1,3) n;
INSERT INTO accounts(id,status) SELECT pg_temp.k(10+n),'active' FROM generate_series(1,3) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
SELECT pg_temp.k(20+n),pg_temp.k(10+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(1,3) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
SELECT pg_temp.k(30+n),pg_temp.k(10+n),'submitted-files-scenario-digest-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(20+n),now(),now(),'password' FROM generate_series(1,3) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,grant_kind,mode,valid_from)
SELECT gen_random_uuid(),id,account_id,actor_person_id,self_grant_id,'self','self',now() FROM auth_sessions WHERE token_digest LIKE 'submitted-files-scenario-digest-%';
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from)
VALUES (pg_temp.k(40),pg_temp.f('10'),pg_temp.k(2),'teacher',now()-interval '1 day');
SELECT becomuna_auth.ensure_role('teacher','Teacher');
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='teacher'),'read_learner');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT pg_temp.k(41),pg_temp.k(2),r.id,e.id,now()-interval '1 day'
FROM roles r, entity_refs e WHERE r.code='teacher' AND e.operation_id=pg_temp.f('4') AND e.kind='operation' LIMIT 1;

-- The due date of the submitted work has passed.
SET LOCAL session_replication_role=replica;
UPDATE assignment_revisions SET due_at=now()-interval '1 day'
WHERE id=(SELECT assignment_revision_id FROM assignment_recipients WHERE id=pg_temp.f('1102'));
UPDATE work_reopenings SET submit_by=now()-interval '1 hour' WHERE recipient_id=pg_temp.f('1102');
SET LOCAL session_replication_role=origin;
SELECT set_config('scenario.assignment',(SELECT r.assignment_id::text FROM assignment_recipients ar
  JOIN assignment_revisions r ON r.id=ar.assignment_revision_id WHERE ar.id=pg_temp.f('1102')),true);

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id',pg_temp.f('b')::text,true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.my_submitted_files(current_setting('scenario.assignment')::uuid)
      WHERE asset_id=pg_temp.f('f001') AND content_type='application/pdf' AND byte_size=32)<>1 THEN
    RAISE EXCEPTION 'a learner does not see the file they handed in';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.read_own_submitted_file(pg_temp.f('1702'),'synthetic-command-0',pg_temp.f('4'),pg_temp.f('f001')))<>1 THEN
    RAISE EXCEPTION 'a learner cannot open their submitted file after the due date';
  END IF;
  PERFORM pg_temp.refuses($q$SELECT becomuna_auth.read_file_upload(pg_temp.f('1702'),'synthetic-command-0',pg_temp.f('4'),pg_temp.f('f001'))$q$,'42501','upload rule after the due date');
END $$;
SELECT set_config('becomuna.actor_person_id',pg_temp.k(1)::text,true);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM becomuna_auth.my_submitted_files(current_setting('scenario.assignment')::uuid))
    OR EXISTS (SELECT 1 FROM becomuna_auth.read_own_submitted_file(pg_temp.k(31),'submitted-files-scenario-digest-1',pg_temp.f('4'),pg_temp.f('f001')))
    OR EXISTS (SELECT 1 FROM becomuna_auth.staff_assignment_files(pg_temp.f('10'),ARRAY[pg_temp.f('f004')])) THEN
    RAISE EXCEPTION 'another learner reached a file';
  END IF;
END $$;

-- A colleague's draft with a file: the second teacher sees it, keeps it and
-- cannot add a file that is not theirs.
RESET ROLE;
INSERT INTO assignments(id,class_id,title,state) VALUES (pg_temp.k(50),pg_temp.f('10'),'Shared draft','draft');
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions) VALUES (pg_temp.k(51),pg_temp.k(50),1,'Read both.');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id',pg_temp.f('c')::text,true);
DO $$
BEGIN
  PERFORM becomuna_auth.begin_file_upload(pg_temp.f('1900'),'synthetic-grading',pg_temp.f('4'),pg_temp.k(54),'application/pdf',32,repeat('d',64),NULL,pg_temp.k(51));
  PERFORM becomuna_auth.verify_file_upload(pg_temp.f('1900'),'synthetic-grading',pg_temp.f('4'),pg_temp.k(54));
  PERFORM becomuna_auth.activate_file_upload(pg_temp.f('1900'),'synthetic-grading',pg_temp.f('4'),pg_temp.k(54),'fixture','fixture-clearance',repeat('d',64));
  PERFORM becomuna_auth.set_assignment_files(pg_temp.f('1900'),'synthetic-grading',pg_temp.f('10'),pg_temp.k(50),pg_temp.k(51),ARRAY[]::uuid[],ARRAY[pg_temp.k(54)]);
END $$;
SELECT set_config('becomuna.actor_person_id',pg_temp.k(2)::text,true);
DO $$
DECLARE p text := $q$SELECT becomuna_auth.set_assignment_files(pg_temp.k(32),'submitted-files-scenario-digest-2',pg_temp.f('10'),pg_temp.k(50),pg_temp.k(51),$q$;
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.staff_assignment_files(pg_temp.f('10'),ARRAY[pg_temp.k(50),pg_temp.f('f004')]) WHERE NOT own AND byte_size=32)<>2 THEN
    RAISE EXCEPTION 'assigned staff do not see the assignment files';
  END IF;
  PERFORM becomuna_auth.begin_file_upload(pg_temp.k(32),'submitted-files-scenario-digest-2',pg_temp.f('4'),pg_temp.k(53),'application/pdf',48,repeat('c',64),NULL,pg_temp.k(51));
  PERFORM becomuna_auth.verify_file_upload(pg_temp.k(32),'submitted-files-scenario-digest-2',pg_temp.f('4'),pg_temp.k(53));
  PERFORM becomuna_auth.activate_file_upload(pg_temp.k(32),'submitted-files-scenario-digest-2',pg_temp.f('4'),pg_temp.k(53),'fixture','fixture-clearance',repeat('c',64));
  EXECUTE p||$q$ARRAY[pg_temp.k(54)],ARRAY[pg_temp.k(54),pg_temp.k(53)])$q$;
  IF (SELECT array_agg(asset_id) FROM becomuna_auth.staff_assignment_files(pg_temp.f('10'),ARRAY[pg_temp.k(50)]))
    IS DISTINCT FROM ARRAY[pg_temp.k(54),pg_temp.k(53)] THEN
    RAISE EXCEPTION 'a colleague''s file did not stay on the draft';
  END IF;
  EXECUTE p||$q$ARRAY[pg_temp.k(54),pg_temp.k(53)],ARRAY[pg_temp.k(53)])$q$;
  PERFORM pg_temp.refuses(p||$q$ARRAY[pg_temp.k(53)],ARRAY[pg_temp.k(53),pg_temp.k(54)])$q$,'42501','adding a colleague''s file');
END $$;

-- A registrar uploads a document and adds a version; another person of the
-- operation with the same authority is told nothing about it.
RESET ROLE;
SELECT becomuna_auth.ensure_role('document_keeper','Document keeper');
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='document_keeper'),'write_catalog');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT pg_temp.k(41+n),pg_temp.k(n),r.id,e.id,now()-interval '1 day'
FROM generate_series(2,3) n, roles r, entity_refs e
WHERE r.code='document_keeper' AND e.operation_id=pg_temp.f('4') AND e.kind='operation';
SET LOCAL ROLE becomuna_app;
DO $$
DECLARE item record; n integer;
BEGIN
  FOR n IN 1..2 LOOP
    PERFORM becomuna_auth.begin_file_upload(pg_temp.k(32),'submitted-files-scenario-digest-2',pg_temp.f('4'),pg_temp.k(54+n),'application/pdf',16,repeat('e',64));
    PERFORM becomuna_auth.verify_file_upload(pg_temp.k(32),'submitted-files-scenario-digest-2',pg_temp.f('4'),pg_temp.k(54+n));
    PERFORM becomuna_auth.activate_file_upload(pg_temp.k(32),'submitted-files-scenario-digest-2',pg_temp.f('4'),pg_temp.k(54+n),'fixture','fixture-clearance',repeat('e',64));
    PERFORM becomuna_auth.create_uploaded_document_version(pg_temp.k(32),'submitted-files-scenario-digest-2',pg_temp.f('4'),pg_temp.k(54+n),pg_temp.k(57),pg_temp.k(57+n),'Duty letter',n-1);
  END LOOP;
  SELECT * INTO STRICT item FROM becomuna_auth.read_own_uploaded_document(pg_temp.k(32),'submitted-files-scenario-digest-2',pg_temp.f('4'),pg_temp.k(58));
  IF item.document_id<>pg_temp.k(57) OR item.title<>'Duty letter' OR item.revision<>2 THEN
    RAISE EXCEPTION 'the uploader did not read their document: %',item;
  END IF;
END $$;
SELECT set_config('becomuna.actor_person_id',pg_temp.k(3)::text,true);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM becomuna_auth.read_own_uploaded_document(pg_temp.k(33),'submitted-files-scenario-digest-3',pg_temp.f('4'),pg_temp.k(58))) THEN
    RAISE EXCEPTION 'a colleague read a document they cannot add to';
  END IF;
END $$;
SELECT set_config('becomuna.actor_person_id',pg_temp.k(1)::text,true);
SELECT pg_temp.refuses($q$SELECT * FROM becomuna_auth.read_own_uploaded_document(pg_temp.k(31),'submitted-files-scenario-digest-1',pg_temp.f('4'),pg_temp.k(58))$q$,'42501','a learner reading a document');

RESET ROLE;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(60),'Question school','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES (pg_temp.k(61),pg_temp.k(60),'Question site','physical','UTC','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(62),pg_temp.k(60),'Question operation','school','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES (gen_random_uuid(),pg_temp.k(62),pg_temp.k(61),now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,kind) VALUES (pg_temp.k(63),pg_temp.k(60),'organization');
INSERT INTO entity_refs(id,site_id,kind) VALUES (pg_temp.k(64),pg_temp.k(61),'site');
SELECT becomuna_auth.ensure_role('question_manager','Manager');
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='question_manager'),'manage_organization');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT pg_temp.k(65),pg_temp.k(3),id,pg_temp.k(63),now()-interval '1 day' FROM roles WHERE code='question_manager';
INSERT INTO websites(id,owner_id,name,status) VALUES (pg_temp.k(66),pg_temp.k(60),'Question website','active');
INSERT INTO website_bindings(id,website_id,entity_id) VALUES (pg_temp.k(67),pg_temp.k(66),pg_temp.k(64));

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id',pg_temp.k(3)::text,true);
CREATE FUNCTION pg_temp.publish(n integer,p_text text) RETURNS TABLE(id uuid,version_id uuid,revision integer,state text)
LANGUAGE sql AS $$ SELECT * FROM becomuna_auth.ws06_publish_website_form(pg_temp.k(33),'submitted-files-scenario-digest-3',
  pg_temp.k(60),pg_temp.k(62),pg_temp.k(61),pg_temp.k(66),pg_temp.k(70+n),pg_temp.k(80+n),'inquiry','{}',p_text) $$;
DO $$
DECLARE item record;
BEGIN
  IF EXISTS (SELECT 1 FROM becomuna_auth.ws06_website_forms(pg_temp.k(60),pg_temp.k(62),pg_temp.k(61),pg_temp.k(66))) THEN
    RAISE EXCEPTION 'a website without a form reports one';
  END IF;
  PERFORM pg_temp.publish(1,'We reply by email.');
  SELECT * INTO item FROM pg_temp.publish(2,'We reply within two days.');
  IF item.id<>pg_temp.k(71) OR item.revision<>2 THEN RAISE EXCEPTION 'an update made a second form: %',item; END IF;
  -- A late repeat of the first request changes nothing.
  SELECT * INTO item FROM pg_temp.publish(1,'We reply by email.');
  IF item.id<>pg_temp.k(71) OR item.revision<>1 THEN RAISE EXCEPTION 'a repeat was not answered as before: %',item; END IF;
  SELECT * INTO STRICT item FROM becomuna_auth.ws06_website_forms(pg_temp.k(60),pg_temp.k(62),pg_temp.k(61),pg_temp.k(66));
  IF item.id<>pg_temp.k(71) OR item.consent_text<>'We reply within two days.' THEN
    RAISE EXCEPTION 'the published form is not the latest: %',item;
  END IF;
  PERFORM pg_temp.refuses($q$SELECT * FROM pg_temp.publish(2,'Other words')$q$,'23505','changed repeat');
END $$;
SELECT set_config('becomuna.actor_person_id',pg_temp.k(1)::text,true);
SELECT pg_temp.refuses($q$SELECT * FROM becomuna_auth.ws06_website_forms(pg_temp.k(60),pg_temp.k(62),pg_temp.k(61),pg_temp.k(66))$q$,'42501','another person reading the forms');
ROLLBACK;
SELECT 'submitted file, assignment file and website form scenarios passed' AS evidence;
