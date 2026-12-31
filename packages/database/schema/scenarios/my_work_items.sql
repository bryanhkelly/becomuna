-- 0273 on the synthetic core fixture. The person who can act sees an item and
-- nobody else does: not another organization's staff, an ended class
-- assignment, a revoked role or an ended guardianship. An item goes when its
-- source is done, by the command or change that finishes it. Pages hold every
-- item once, in order, and the counts match them. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'work item acceptance requires a disposable test database';
  END IF;
END $guard$;

CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
$$ SELECT ('27400000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 adult learner, 2 teacher, 3 child, 4 guardian, 5 former guardian,
-- 6 registrar, 7 former teacher of the class, 8 registrar whose role was
-- revoked, 9 registrar of another organization, 10 leader and launch approver.
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n),'Person '||n,'Working','active' FROM generate_series(1,10) n;
INSERT INTO accounts(id,status) SELECT pg_temp.k(10+n),'active' FROM generate_series(1,10) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
SELECT pg_temp.k(20+n),pg_temp.k(10+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(1,10) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
SELECT pg_temp.k(30+n),pg_temp.k(10+n),'working-items-scenario-digest-value-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(20+n),now(),now(),'password' FROM generate_series(1,10) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,grant_kind,mode,valid_from)
SELECT gen_random_uuid(),id,account_id,actor_person_id,self_grant_id,'self','self',now() FROM auth_sessions WHERE token_digest LIKE 'working-items-scenario-digest-value-%';

-- Organizations, operations and a program of their own, so records other
-- scenarios leave behind are never counted here. 1 is the school, 2 another.
INSERT INTO organizations(id,name,legal_name,status) SELECT pg_temp.k(n),'Working school '||n,'Working school '||n,'active' FROM generate_series(1,2) n;
INSERT INTO operations(id,operator_id,name,kind,status) SELECT pg_temp.k(n),pg_temp.k(n),'Working operation '||n,'other','active' FROM generate_series(1,2) n;
INSERT INTO entity_refs(id,operation_id,kind) SELECT pg_temp.k(90+n),pg_temp.k(n),'operation' FROM generate_series(1,2) n;
INSERT INTO entity_refs(id,organization_id,kind) VALUES (pg_temp.k(95),pg_temp.k(1),'organization');
INSERT INTO deployments SELECT (jsonb_populate_record(d,jsonb_build_object('id',pg_temp.k(n),'operation_id',pg_temp.k(1),'name',CASE n WHEN 209 THEN 'Day program' ELSE 'Evening program' END))).*
FROM deployments d,unnest(ARRAY[209,210]) n WHERE d.id='00000000-0000-4000-8000-000000000009';
SELECT becomuna_auth.ensure_role('teacher','Teacher');
SELECT becomuna_auth.ensure_role('registrar','Registrar');
SELECT becomuna_auth.ensure_role('working_leader','Leader');
SELECT becomuna_auth.ensure_role_permission(r.id,p.code) FROM roles r
JOIN (VALUES ('teacher','read_learner'),('teacher','write_attendance'),('registrar','write_enrollment'),('registrar','write_attendance'),
  ('registrar','read_attendance'),('registrar','write_academic_record'),
  ('working_leader','manage_organization'),('working_leader','read_attendance'),('working_leader','approve_site_launch')) p(role,code) ON p.role=r.code;
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from,revoked_at)
SELECT pg_temp.k(40+v.n),pg_temp.k(v.n),r.id,e.id,now()-interval '1 day',CASE WHEN v.n=8 THEN now()-interval '1 minute' END
FROM (VALUES (2,'teacher',pg_temp.k(1)),(7,'teacher',pg_temp.k(1)),(6,'registrar',pg_temp.k(1)),
  (8,'registrar',pg_temp.k(1)),(9,'registrar',pg_temp.k(2)),(10,'working_leader',NULL)) v(n,role,operation)
JOIN roles r ON r.code=v.role JOIN entity_refs e ON (e.operation_id=v.operation OR (v.operation IS NULL AND e.organization_id=pg_temp.k(1)));
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from,valid_to) VALUES
 (pg_temp.k(48),pg_temp.k(4),pg_temp.k(3),'{"kind":"care","enrollment":true,"instruction":true}',pg_temp.k(6),now()-interval '1 day',NULL),
 (pg_temp.k(49),pg_temp.k(5),pg_temp.k(3),'{"kind":"care","enrollment":true,"instruction":true}',pg_temp.k(6),now()-interval '1 day',now()-interval '1 minute');

INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity,starts_at)
VALUES (pg_temp.k(50),pg_temp.k(209),'Working practice','active','online_live',10,now()-interval '60 days');
INSERT INTO entity_refs(id,class_id,kind) VALUES (pg_temp.k(51),pg_temp.k(50),'class');
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from,valid_to) VALUES
 (gen_random_uuid(),pg_temp.k(50),pg_temp.k(2),'teacher',now()-interval '1 day',NULL),
 (gen_random_uuid(),pg_temp.k(50),pg_temp.k(7),'teacher',now()-interval '1 day',now()-interval '1 minute');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at)
SELECT pg_temp.k(60+n),pg_temp.k(n),pg_temp.k(209),'active',now()-interval '60 days' FROM unnest(ARRAY[1,3]) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
SELECT pg_temp.k(70+n),pg_temp.k(50),pg_temp.k(60+n),pg_temp.k(n),'active',CASE n WHEN 1 THEN 'noncredit' ELSE 'credit' END,now()-interval '60 days',pg_temp.k(209),pg_temp.k(1)
FROM unnest(ARRAY[1,3]) n;

-- 1 due soon, 2 missed, 3 missed long ago and opened again, 4 handed in,
-- 5 excused, 6 missed long ago.
INSERT INTO assignments(id,class_id,title,state) SELECT pg_temp.k(100+n),pg_temp.k(50),'Assignment '||n,'published' FROM generate_series(1,6) n;
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,due_at,published_at)
SELECT pg_temp.k(110+n),pg_temp.k(100+n),1,'Write',now()+v.due*interval '1 day',now()-interval '50 days'
FROM (VALUES (1,3),(2,-3),(3,-30),(4,1),(5,-2),(6,-30)) v(n,due);
INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id)
SELECT pg_temp.k(120+n),pg_temp.k(110+n),pg_temp.k(71) FROM generate_series(1,6) n;
INSERT INTO work_reopenings(id,created_at,recipient_id,reopened_by,note,submit_by)
VALUES (pg_temp.k(130),now()-interval '1 hour',pg_temp.k(123),pg_temp.k(2),'Take another day.',now()+interval '1 day');
INSERT INTO submissions(id,recipient_id,attempt_no,state) VALUES (pg_temp.k(134),pg_temp.k(124),1,'submitted');
INSERT INTO submission_revisions(id,submission_id,revision,response,submitted_at) VALUES (pg_temp.k(144),pg_temp.k(134),1,'{"text":"Done"}',now()-interval '1 hour');
INSERT INTO gradebook_items(id,class_id,assignment_id,administration_key,title,category,max_points)
SELECT pg_temp.k(150+n),pg_temp.k(50),pg_temp.k(100+n),'none','Assignment '||n,'assignment',10 FROM unnest(ARRAY[4,5]) n;
INSERT INTO evaluations(id,item_id,administration_key,class_enrollment_id,class_id)
SELECT pg_temp.k(160+n),pg_temp.k(150+n),'none',pg_temp.k(71),pg_temp.k(50) FROM unnest(ARRAY[4,5]) n;
INSERT INTO evaluation_revisions(id,evaluation_id,class_enrollment_id,class_id,administration_key,revision,state,evaluator_id,recorded_at,disposition,released_at)
VALUES (pg_temp.k(175),pg_temp.k(165),pg_temp.k(71),pg_temp.k(50),'none',1,'finalized',pg_temp.k(2),now(),'excused',now());

-- An ended online session with two learners. Who leads it records both; the
-- grant for one of them adds nothing.
INSERT INTO calendars(id,operation_id,name,timezone) VALUES (pg_temp.k(180),pg_temp.k(1),'Working calendar','UTC');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
 (pg_temp.k(181),pg_temp.k(180),'Yesterday''s session','instruction',now()-interval '27 hours',now()-interval '26 hours','scheduled'),
 (pg_temp.k(182),pg_temp.k(180),'Museum visit','field_trip',now()+interval '5 days',now()+interval '126 hours','scheduled');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state,actual_start)
VALUES (pg_temp.k(183),pg_temp.k(50),'online_live',pg_temp.k(181),'completed',now()-interval '27 hours');
INSERT INTO session_staff(id,session_id,person_id,role) VALUES
 (gen_random_uuid(),pg_temp.k(183),pg_temp.k(2),'facilitator'),(gen_random_uuid(),pg_temp.k(183),pg_temp.k(7),'facilitator');
INSERT INTO session_participants(id,session_id,class_enrollment_id) VALUES (pg_temp.k(184),pg_temp.k(183),pg_temp.k(71)),(pg_temp.k(185),pg_temp.k(183),pg_temp.k(73));
INSERT INTO consent_scopes(id,controller_id,purpose,policy_version) VALUES (pg_temp.k(190),pg_temp.k(1),'instruction','v1');
INSERT INTO consents(id,subject_id,actor_id,purpose,policy_revision,decision,recorded_at,is_current,consent_scope_id)
VALUES (pg_temp.k(191),pg_temp.k(1),pg_temp.k(1),'instruction','v1','granted',now()-interval '1 hour',true,pg_temp.k(190));
INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,consent_id,valid_from,valid_to)
SELECT pg_temp.k(192),pg_temp.k(1),pg_temp.k(2),pg_temp.k(51),pg_temp.k(42),p.id,pg_temp.k(1),'instruction','consent',pg_temp.k(191),now()-interval '1 hour',now()+interval '1 day'
FROM permissions p WHERE p.code='write_attendance';

INSERT INTO field_trips(id,operation_id,event_id,destination,state,title) VALUES (pg_temp.k(200),pg_temp.k(1),pg_temp.k(182),'City museum','authorized','Museum visit');
INSERT INTO field_trip_participants(id,trip_id,enrollment_id,state,deployment_id,operation_id)
VALUES (pg_temp.k(201),pg_temp.k(200),pg_temp.k(63),'invited',pg_temp.k(209),pg_temp.k(1));
INSERT INTO course_change_requests(id,operation_id,learner_id,actor_id,kind,class_id,guardian_state,state)
VALUES (pg_temp.k(202),pg_temp.k(1),pg_temp.k(3),pg_temp.k(3),'drop',pg_temp.k(50),'pending','open');
INSERT INTO attendance_absence_notices(id,enrollment_id,attendance_date,reported_by,reason,state) VALUES
 (pg_temp.k(203),pg_temp.k(63),current_date-2,pg_temp.k(4),'PRIVATE REASON','submitted'),
 (pg_temp.k(204),pg_temp.k(63),current_date+2,pg_temp.k(4),'PRIVATE REASON','submitted');
INSERT INTO records_transfer_requests(id,operation_id,learner_id,actor_id,destination_name,last_day,state)
VALUES (pg_temp.k(205),pg_temp.k(1),pg_temp.k(3),pg_temp.k(4),'Lakeside School',current_date,'open');
INSERT INTO applications(id,deployment_id,person_id,submitted_at,state) VALUES
 (pg_temp.k(211),pg_temp.k(210),pg_temp.k(1),now()-interval '9 days','decided'),
 (pg_temp.k(212),pg_temp.k(210),pg_temp.k(3),now()-interval '8 days','submitted');
INSERT INTO admission_decisions(id,application_id,actor_id,decision,reason,decided_at) VALUES (pg_temp.k(213),pg_temp.k(211),pg_temp.k(6),'admit','Welcome',now()-interval '1 day');
INSERT INTO admission_offers(id,decision_id,expires_at,state) VALUES (pg_temp.k(214),pg_temp.k(213),now()+interval '2 days','pending');
INSERT INTO admission_application_review_items(id,application_id,item_kind,audience,body,state,created_by)
VALUES (pg_temp.k(215),pg_temp.k(212),'information_request','applicant','Which level?','open',pg_temp.k(6));

-- Reads as person n, by default with the operation selected.
CREATE FUNCTION pg_temp.read(n integer, kind text DEFAULT NULL, size integer DEFAULT 101, after_item jsonb DEFAULT NULL, operation uuid DEFAULT pg_temp.k(1), site_only boolean DEFAULT false)
RETURNS TABLE(items jsonb, counts jsonb) LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(n)::text,true),
    set_config('becomuna.workspace_organization_id',coalesce(operation::text,''),true),
    set_config('becomuna.workspace_operation_ids',coalesce(operation::text,''),true),set_config('becomuna.workspace_organization_wide','false',true);
  RETURN QUERY SELECT w.items,w.counts FROM becomuna_auth.my_work_items(pg_temp.k(30+n),'working-items-scenario-digest-value-'||n,operation,site_only,
    current_date,current_date::timestamptz,(current_date+1)::timestamptz,kind,size,
    (after_item->>'dated')::boolean,(after_item->>'at')::timestamptz,after_item->>'key') w;
END $$;
CREATE FUNCTION pg_temp.seen(n integer, operation uuid DEFAULT pg_temp.k(1)) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg((i->>'kind')||'/'||(i->>'urgency')||coalesce('/'||(i->>'state'),''),' ' ORDER BY position)
  FROM pg_temp.read(n,NULL,101,NULL,operation) r, jsonb_array_elements(r.items) WITH ORDINALITY x(i,position) $$;
CREATE FUNCTION pg_temp.expect(label text, seen text, wanted text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF seen IS DISTINCT FROM wanted THEN RAISE EXCEPTION '%: % instead of %',label,seen,wanted; END IF;
END $$;
DO $temp$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %1$I TO becomuna_app; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA %1$I TO becomuna_app',(SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END $temp$;
SET LOCAL ROLE becomuna_app;

DO $who$
DECLARE r record;
BEGIN
  PERFORM pg_temp.expect('learner',pg_temp.seen(1),
    'assignments/overdue/missing assignments/upcoming/reopened my-applications/upcoming/offer assignments/upcoming/due');
  PERFORM pg_temp.expect('learner with no workspace',pg_temp.seen(1,NULL),pg_temp.seen(1));
  PERFORM pg_temp.expect('teacher',pg_temp.seen(2),'session-attendance/overdue grade/waiting');
  PERFORM pg_temp.expect('child',pg_temp.seen(3),'my-applications/waiting/information');
  PERFORM pg_temp.expect('guardian',pg_temp.seen(4),
    'field-trips/upcoming my-applications/waiting/information family-course-changes/waiting/drop');
  PERFORM pg_temp.expect('registrar',pg_temp.seen(6),
    'absence-notices/overdue transfers/today/needs_transcript absence-notices/upcoming applications/waiting');
  PERFORM pg_temp.expect('former guardian',pg_temp.seen(5),NULL);
  PERFORM pg_temp.expect('former teacher',pg_temp.seen(7),NULL);
  PERFORM pg_temp.expect('revoked registrar',pg_temp.seen(8),NULL);
  PERFORM pg_temp.expect('other organization',pg_temp.seen(9,pg_temp.k(2)),NULL);
  -- One site is not the whole operation: only the transfer stays.
  SELECT string_agg(i->>'kind',' ') AS kinds INTO r FROM pg_temp.read(6,NULL,101,NULL,pg_temp.k(1),true) w,jsonb_array_elements(w.items) i;
  PERFORM pg_temp.expect('registrar of one site',r.kinds,'transfers');
  SELECT w.items->0 AS item INTO r FROM pg_temp.read(2) w;
  PERFORM pg_temp.expect('learners the teacher may record',concat_ws('/',r.item->>'count',r.item->>'total'),'2/2');
  SELECT string_agg(w.items::text,'') AS body INTO r FROM pg_temp.read(6) w;
  PERFORM pg_temp.expect('no reason is shown',(r.body LIKE '%PRIVATE%')::text,'false');
  SELECT w.items->0 AS item INTO r FROM pg_temp.read(4,'field-trips') w;
  PERFORM pg_temp.expect('whose permission',r.item->>'personName','Person 3 Working');
END $who$;

-- The same answers whichever way the planner joins: a hash join reads the
-- programs of every organization.
SET LOCAL enable_nestloop=off;
SET LOCAL enable_indexscan=off;
SET LOCAL enable_bitmapscan=off;
DO $plans$
BEGIN
  PERFORM pg_temp.expect('teacher, other plan',pg_temp.seen(2),'session-attendance/overdue grade/waiting');
  PERFORM pg_temp.expect('session attendance, other plan',(SELECT count(*) FROM becomuna_auth.session_attendance_history(pg_temp.k(183)))::text,'0');
END $plans$;
SET LOCAL enable_nestloop=on;
SET LOCAL enable_indexscan=on;
SET LOCAL enable_bitmapscan=on;

DO $refused$
DECLARE command text; expected text;
BEGIN
  FOR command,expected IN VALUES
    ($q$SELECT * FROM becomuna_auth.my_work_items(pg_temp.k(31),'working-items-scenario-digest-value-2',NULL,false,current_date,current_date,current_date+1,NULL,5,NULL,NULL,NULL)$q$,'invalid command session'),
    ($q$SELECT * FROM becomuna_auth.my_work_items(pg_temp.k(32),'working-items-scenario-digest-value-2',NULL,false,current_date,current_date,current_date+1,NULL,5,NULL,NULL,NULL)$q$,'invalid command session'),
    ($q$SELECT * FROM becomuna_auth.my_work_items(pg_temp.k(31),'working-items-scenario-digest-value-1',pg_temp.k(2),false,current_date,current_date,current_date+1,NULL,5,NULL,NULL,NULL)$q$,'outside the selected workspace'),
    ($q$SELECT * FROM becomuna_auth.my_work_items(pg_temp.k(31),'working-items-scenario-digest-value-1',NULL,false,current_date,current_date,current_date+9,NULL,5,NULL,NULL,NULL)$q$,'the day is not valid'),
    ($q$SELECT * FROM becomuna_auth.staff_work_rows(pg_temp.k(31),'working-items-scenario-digest-value-1',NULL,false,current_date,current_date,current_date+1)$q$,'permission denied')
  LOOP
    PERFORM pg_temp.read(1);
    BEGIN
      EXECUTE command;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE '%'||expected||'%' THEN RAISE; END IF;
      CONTINUE;
    END;
    RAISE EXCEPTION 'allowed: %',command;
  END LOOP;
  -- A registrar in another organization's workspace finds nothing there.
  PERFORM pg_temp.expect('registrar elsewhere',pg_temp.seen(6,pg_temp.k(2)),NULL);
END $refused$;

-- The learner hands in what was opened again, and the teacher now has it.
DO $done$
BEGIN
  PERFORM pg_temp.read(1);
  PERFORM becomuna_auth.submit_assignment(pg_temp.k(31),'working-items-scenario-digest-value-1',pg_temp.k(123),pg_temp.k(133),pg_temp.k(143),'{"text":"Again"}');
  PERFORM becomuna_auth.respond_admission_offer(pg_temp.k(31),'working-items-scenario-digest-value-1',pg_temp.k(214),'decline');
  PERFORM pg_temp.expect('learner after sending',pg_temp.seen(1),'assignments/overdue/missing assignments/upcoming/due');
  PERFORM pg_temp.expect('teacher after a second submission',pg_temp.seen(2),'session-attendance/overdue grade/waiting grade/waiting');
  PERFORM becomuna_auth.record_attendance(pg_temp.k(32),'working-items-scenario-digest-value-2',pg_temp.k(184),pg_temp.k(186),NULL,'present');
  PERFORM pg_temp.expect('teacher with one learner left',pg_temp.seen(2),'session-attendance/overdue grade/waiting grade/waiting');
  PERFORM becomuna_auth.record_attendance(pg_temp.k(32),'working-items-scenario-digest-value-2',pg_temp.k(185),pg_temp.k(187),NULL,'absent');
  PERFORM pg_temp.expect('teacher after attendance',pg_temp.seen(2),'grade/waiting grade/waiting');
  PERFORM pg_temp.read(4);
  PERFORM becomuna_auth.decide_guardian_course_change(pg_temp.k(34),'working-items-scenario-digest-value-4',pg_temp.k(202),'approved');
  PERFORM pg_temp.expect('guardian after deciding',pg_temp.seen(4),'field-trips/upcoming my-applications/waiting/information');
  PERFORM pg_temp.expect('registrar decides next',pg_temp.seen(6),
    'absence-notices/overdue transfers/today/needs_transcript absence-notices/upcoming applications/waiting course-changes/waiting/drop');
END $done$;

RESET ROLE;
-- Grading, release, a returned submission and one sent after the grade.
INSERT INTO evaluation_revisions(id,evaluation_id,class_enrollment_id,class_id,administration_key,revision,submission_revision_id,points,state,evaluator_id,recorded_at,disposition)
VALUES (pg_temp.k(176),pg_temp.k(164),pg_temp.k(71),pg_temp.k(50),'none',1,pg_temp.k(144),9,'finalized',pg_temp.k(2),now(),'scored');
SELECT pg_temp.expect('graded, not released',pg_temp.seen(2),'release/waiting grade/waiting');
UPDATE evaluation_revisions SET released_at=now() WHERE id=pg_temp.k(176);
SELECT pg_temp.expect('released',pg_temp.seen(2),'grade/waiting');
UPDATE submissions SET state='returned' WHERE id=pg_temp.k(133);
SELECT pg_temp.expect('returned work leaves the teacher',pg_temp.seen(2),NULL);
UPDATE guardian_authorities SET revoked_at=now() WHERE id=pg_temp.k(48);
SELECT pg_temp.expect('guardianship revoked',pg_temp.seen(4),NULL);
UPDATE attendance_absence_notices SET state='acknowledged',resolution_id=gen_random_uuid(),resolved_by=pg_temp.k(6),resolved_at=now() WHERE id=pg_temp.k(203);
UPDATE applications SET state='withdrawn' WHERE id=pg_temp.k(212);
SELECT pg_temp.expect('finished requests',pg_temp.seen(6),'transfers/today/needs_transcript absence-notices/upcoming course-changes/waiting/drop');

-- Many items with the same date: small pages hold each once, in one order.
INSERT INTO records_transfer_requests(id,operation_id,learner_id,actor_id,destination_name,last_day,state)
SELECT pg_temp.k(1000+n),pg_temp.k(1),pg_temp.k(1),pg_temp.k(1),'School '||n,CASE WHEN n%3=0 THEN NULL ELSE current_date+(n%4)-1 END,'cancelled' FROM generate_series(1,150) n;
UPDATE records_transfer_requests SET state='handoff' WHERE id BETWEEN pg_temp.k(1001) AND pg_temp.k(1150);
SET LOCAL ROLE becomuna_app;
DO $pages$
DECLARE size integer; kind text; r record; after_item jsonb; keys text[]; places text[]; counted bigint;
BEGIN
  FOR size,kind IN VALUES (7,NULL),(1,'transfers'),(100,NULL) LOOP
    keys:='{}'; places:='{}'; after_item:=NULL;
    LOOP
      SELECT * INTO r FROM pg_temp.read(6,kind,size,after_item);
      EXIT WHEN r.items='[]'::jsonb;
      keys:=keys||ARRAY(SELECT i->>'key' FROM jsonb_array_elements(r.items) i);
      places:=places||ARRAY(SELECT i->>'urgency' FROM jsonb_array_elements(r.items) i);
      after_item:=r.items->-1;
    END LOOP;
    -- Counts are complete on the empty last page too.
    SELECT sum((c->>'count')::bigint) INTO counted FROM jsonb_array_elements(r.counts) c WHERE kind IS NULL OR c->>'kind'=kind;
    PERFORM pg_temp.expect('every item',cardinality(keys)::text,(CASE WHEN kind IS NULL THEN 153 ELSE 151 END)::text);
    PERFORM pg_temp.expect('counted',counted::text,cardinality(keys)::text);
    PERFORM pg_temp.expect('each once',(SELECT count(DISTINCT x)::text FROM unnest(keys) x),cardinality(keys)::text);
    PERFORM pg_temp.expect('one order',(SELECT string_agg(p,' ' ORDER BY first) FROM (SELECT p,min(n) AS first FROM unnest(places) WITH ORDINALITY x(p,n) GROUP BY p) y),
      'overdue today upcoming waiting');
    PERFORM pg_temp.expect('sections are whole',(SELECT count(*)::text FROM (SELECT p,lag(p) OVER (ORDER BY n) AS before FROM unnest(places) WITH ORDINALITY x(p,n)) y WHERE p IS DISTINCT FROM before),'4');
  END LOOP;
END $pages$;
RESET ROLE;

-- A leader's work, an approval, and requests for a guardian and a registrar.
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES (pg_temp.k(300),pg_temp.k(1),'Working site','physical','UTC','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES (gen_random_uuid(),pg_temp.k(1),pg_temp.k(300),now()-interval '1 day');
INSERT INTO entity_refs(id,site_id,kind) VALUES (pg_temp.k(301),pg_temp.k(300),'site');
INSERT INTO brands(id,owner_id,name) VALUES (pg_temp.k(302),pg_temp.k(1),'Working brand');
INSERT INTO brand_versions(id,brand_id,revision,tokens,state) VALUES (pg_temp.k(303),pg_temp.k(302),1,'{"primary":"#123456"}','published');
INSERT INTO website_templates(id,code,name) VALUES (pg_temp.k(304),'working_items','Working template');
INSERT INTO website_template_versions(id,template_id,revision,contract,state) VALUES (pg_temp.k(305),pg_temp.k(304),1,'{}','published');
INSERT INTO websites(id,owner_id,name,status) VALUES (pg_temp.k(306),pg_temp.k(1),'Working website','active');
INSERT INTO website_bindings(id,website_id,entity_id) VALUES (gen_random_uuid(),pg_temp.k(306),pg_temp.k(301));
INSERT INTO website_revisions(id,website_id,revision,template_version_id,brand_version_id,content,state)
VALUES (pg_temp.k(307),pg_temp.k(306),1,pg_temp.k(305),pg_temp.k(303),'{"title":"Hello"}','published');
INSERT INTO qualification_definitions(id,owner_id,code,title) VALUES (pg_temp.k(308),pg_temp.k(1),'site-launch','Site launch');
INSERT INTO qualification_versions(id,definition_id,revision,state,purpose) VALUES (pg_temp.k(309),pg_temp.k(308),1,'published','base');
INSERT INTO qualification_applications(id,version_id,subject_id,applicant_id,state,submitted_at) VALUES (pg_temp.k(310),pg_temp.k(309),pg_temp.k(301),pg_temp.k(1),'submitted',now());
SELECT pg_temp.expect('leader',pg_temp.seen(10),'site-setup/waiting/not_started websites/waiting/not_published learning-hours/waiting launch-approvals/waiting');
SELECT pg_temp.expect('site opens in its organization',(SELECT r.items->0->>'organizationId' FROM pg_temp.read(10,'site-setup') r),pg_temp.k(1)::text);
INSERT INTO website_publications(id,website_revision_id,published_by,published_at,website_id) VALUES (gen_random_uuid(),pg_temp.k(307),pg_temp.k(10),now(),pg_temp.k(306));
SELECT pg_temp.expect('published website',(SELECT r.items::text FROM pg_temp.read(10,'websites') r),'[]');
-- A day at the site with a class nobody marked, a room duty, a child away
-- today and an excuse for it.
INSERT INTO spaces(id,site_id,name,kind,status) VALUES (pg_temp.k(330),pg_temp.k(300),'Studio','classroom','active');
INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES (gen_random_uuid(),pg_temp.k(209),pg_temp.k(300));
UPDATE operation_sites SET valid_from=now()-interval '9 days' WHERE operation_id=pg_temp.k(1);
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
 (pg_temp.k(331),pg_temp.k(180),'Studio class','instruction',(current_date-1)::timestamptz+interval '9 hours',(current_date-1)::timestamptz+interval '10 hours','scheduled'),
 (pg_temp.k(332),pg_temp.k(180),'Studio duty','supervision',now()-interval '1 minute',now()+interval '1 hour','scheduled');
INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
SELECT gen_random_uuid(),id,pg_temp.k(330),starts_at,ends_at,'confirmed' FROM calendar_events WHERE id=pg_temp.k(331);
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity,starts_at) VALUES (pg_temp.k(333),pg_temp.k(209),'Studio class','active','onsite',10,now()-interval '60 days');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
VALUES (pg_temp.k(334),pg_temp.k(333),pg_temp.k(63),pg_temp.k(3),'active','credit',now()-interval '60 days',pg_temp.k(209),pg_temp.k(1));
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES (pg_temp.k(335),pg_temp.k(333),'onsite',pg_temp.k(331),'completed');
INSERT INTO supervision_blocks(id,operation_id,event_id,space_id) VALUES (pg_temp.k(336),pg_temp.k(1),pg_temp.k(332),pg_temp.k(330));
INSERT INTO staff_assignments(id,operation_id,person_id,role,valid_from) VALUES (pg_temp.k(337),pg_temp.k(1),pg_temp.k(2),'facilitator',now()-interval '1 day');
INSERT INTO supervision_staff(id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at)
VALUES (pg_temp.k(338),pg_temp.k(336),pg_temp.k(2),'primary',pg_temp.k(337),pg_temp.k(1),pg_temp.k(10),now());
INSERT INTO daily_attendance(id,enrollment_id,attendance_date,state,recorded_by) VALUES (pg_temp.k(339),pg_temp.k(63),current_date,'absent',pg_temp.k(6));
INSERT INTO attendance_excuses(id,attendance_id,actor_id,reason,decision) VALUES (pg_temp.k(340),pg_temp.k(339),pg_temp.k(4),'PRIVATE REASON','pending');
SELECT pg_temp.expect('a day to complete',(SELECT concat_ws('/',i->>'dueOn',i->>'urgency',i->>'count',i->>'total') FROM pg_temp.read(10,'attendance-gaps') r,jsonb_array_elements(r.items) i),
  concat_ws('/',current_date-1,'overdue',1,1));
SELECT pg_temp.expect('room duty',pg_temp.seen(2),'room-duties/today');
UPDATE supervision_staff SET released_at=now() WHERE id=pg_temp.k(338);
SELECT pg_temp.expect('duty released',pg_temp.seen(2),NULL);
UPDATE role_assignments SET revoked_at=now() WHERE id=pg_temp.k(50);
SELECT pg_temp.expect('former leader',pg_temp.seen(10),NULL);

INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
VALUES (pg_temp.k(320),pg_temp.k(4),pg_temp.k(3),'{"kind":"care","enrollment":true,"instruction":true}',pg_temp.k(6),now()-interval '1 hour');
INSERT INTO guardian_declarations(id,guardian_id,dependent_id,authority_id,relationship,birth_date)
VALUES (pg_temp.k(321),pg_temp.k(4),pg_temp.k(3),pg_temp.k(320),'parent',current_date-interval '10 years');
INSERT INTO program_approvals(id,person_id,deployment_id) VALUES (pg_temp.k(322),pg_temp.k(3),pg_temp.k(210));
INSERT INTO person_contacts(id,person_id,kind,value,verified_at) VALUES (pg_temp.k(323),pg_temp.k(4),'email','working-guardian@example.test',now());
INSERT INTO guardian_requests(id,guardian_email,given_name,birth_date,expires_at) VALUES (pg_temp.k(324),'working-guardian@example.test','Robin',current_date-interval '9 years',now()+interval '5 days');
INSERT INTO consent_scopes(id,controller_id,scope_id,purpose,policy_version) VALUES (pg_temp.k(325),pg_temp.k(1),pg_temp.k(51),'study_group_participation','v1');
INSERT INTO study_groups(id,class_id,title,state,guardian_consent_scope_id) VALUES (pg_temp.k(326),pg_temp.k(50),'Study circle','active',pg_temp.k(325));
INSERT INTO study_group_members(id,group_id,class_enrollment_id,class_id,state) VALUES (pg_temp.k(327),pg_temp.k(326),pg_temp.k(73),pg_temp.k(50),'invited');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT pg_temp.k(328),pg_temp.k(4),r.id,pg_temp.k(91),'infinity' FROM roles r WHERE r.code='teacher';
INSERT INTO learner_requests(id,kind,operation_id,record_field,learner_id,requested_by,message) VALUES (pg_temp.k(329),'record_correction',pg_temp.k(1),'name',pg_temp.k(3),pg_temp.k(4),'PRIVATE REASON');
CREATE FUNCTION pg_temp.kinds(n integer) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(concat_ws('=',c->>'kind',c->>'count'),' ' ORDER BY c->>'kind') FROM pg_temp.read(n) r, jsonb_array_elements(r.counts) c $$;
SELECT pg_temp.expect('guardian''s decisions',pg_temp.kinds(4),'field-trips=1 guardian-requests=1 program-approvals=1 role-invitations=1 study-groups=1');
SELECT pg_temp.expect('registrar''s requests',pg_temp.kinds(6),'absence-calls=1 absence-notices=1 course-changes=1 excuses=1 guardians=1 record-corrections=1 transfers=151');
INSERT INTO attendance_excuses(id,attendance_id,actor_id,reason,decision) VALUES (gen_random_uuid(),pg_temp.k(339),pg_temp.k(6),'Agreed','approved');
UPDATE daily_attendance SET is_current=false WHERE id=pg_temp.k(339);
SELECT pg_temp.expect('registrar has called and reviewed',pg_temp.kinds(6),'absence-notices=1 course-changes=1 guardians=1 record-corrections=1 transfers=151');
SELECT pg_temp.expect('the child decides nothing for themselves',pg_temp.kinds(3),NULL);
UPDATE field_trips SET state='cancelled' WHERE id=pg_temp.k(200);
UPDATE guardian_requests SET expires_at=now() WHERE id=pg_temp.k(324);
UPDATE program_approvals SET decision='approved',decided_at=now(),decided_by=pg_temp.k(4) WHERE id=pg_temp.k(322);
UPDATE study_group_members SET state='left' WHERE id=pg_temp.k(327);
UPDATE role_assignments SET revoked_at=now() WHERE id=pg_temp.k(328);
SELECT pg_temp.expect('guardian has decided',pg_temp.kinds(4),NULL);

DO $privileges$
BEGIN
  IF has_function_privilege('public','becomuna_auth.my_work_items(uuid,text,uuid,boolean,date,timestamptz,timestamptz,text,integer,boolean,timestamptz,text)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.staff_work_rows(uuid,text,uuid,boolean,date,timestamptz,timestamptz)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.personal_work_rows(uuid,text,uuid,date,timestamptz,timestamptz)','EXECUTE') THEN
    RAISE EXCEPTION 'work item privileges are too wide';
  END IF;
END $privileges$;
ROLLBACK;
\echo 'my work items scenario passed'
