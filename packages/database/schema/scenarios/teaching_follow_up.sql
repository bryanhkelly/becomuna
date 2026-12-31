-- Following up with learners: extra days become a later date and never an earlier one,
-- notes stay with the class's own teachers, and nobody reads the tables directly. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f9200000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Follow-up college','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(3),pg_temp.k(1),'Follow-up learning','school','active');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n),name,'Fixture','active' FROM (VALUES (10,'Nora'),(11,'Omar'),(12,'Tess'),(13,'Cole')) v(n,name);
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(20),pg_temp.k(1),'Leadership','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(21),pg_temp.k(20),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(22),pg_temp.k(20),'Leadership','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(23),pg_temp.k(22),pg_temp.k(21),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(24),pg_temp.k(3),pg_temp.k(23),'Run','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at) VALUES
  (pg_temp.k(30),pg_temp.k(24),'Leading together','active','self_paced',now()-interval '40 days'),
  (pg_temp.k(31),pg_temp.k(24),'Another class','active','self_paced',now()-interval '40 days');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) SELECT pg_temp.k(30+n),pg_temp.k(n),pg_temp.k(24),'active',now()-interval '20 days' FROM generate_series(10,11) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
  SELECT pg_temp.k(40+n),pg_temp.k(30),pg_temp.k(30+n),pg_temp.k(n),'active','noncredit',now()-interval '20 days',pg_temp.k(24),pg_temp.k(3) FROM generate_series(10,11) n;
INSERT INTO roles(id,code,name) VALUES (pg_temp.k(60),'follow_up_fixture','Teacher');
INSERT INTO permissions(id,code) VALUES (gen_random_uuid(),'write_gradebook') ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id) SELECT gen_random_uuid(),pg_temp.k(60),id FROM permissions WHERE code='write_gradebook';
INSERT INTO entity_refs(id,kind,operation_id) VALUES (pg_temp.k(61),'operation',pg_temp.k(3));
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(),pg_temp.k(n),pg_temp.k(60),pg_temp.k(61),now()-interval '1 day' FROM generate_series(12,13) n;
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES
  (gen_random_uuid(),pg_temp.k(30),pg_temp.k(12),'teacher',now()-interval '1 day'), (gen_random_uuid(),pg_temp.k(31),pg_temp.k(13),'teacher',now()-interval '1 day');
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM generate_series(10,13) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(10,13) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-follow-up-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,13) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(10,13) n;

-- Work due in two days, work three days late, and work without a date.
INSERT INTO assignments(id,class_id,title,state) SELECT pg_temp.k(70+n),pg_temp.k(30),title,'published' FROM (VALUES (1,'Open'),(2,'Late'),(3,'Undated'),(4,'Long gone')) v(n,title);
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,due_at,published_at) SELECT pg_temp.k(80+n),pg_temp.k(70+n),1,'Fixture',due,now()-interval '15 days'
  FROM (VALUES (1,now()+interval '2 days'),(2,now()-interval '3 days'),(3,NULL::timestamptz),(4,now()-interval '12 days')) v(n,due);
INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id) SELECT pg_temp.k(n*100+who),pg_temp.k(80+n),pg_temp.k(40+who) FROM generate_series(1,4) n, generate_series(10,11) who;

CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;
CREATE FUNCTION pg_temp.act(n integer) RETURNS void LANGUAGE sql AS $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true) $$;
CREATE FUNCTION pg_temp.adjust(teacher integer, revision integer, days integer) RETURNS integer LANGUAGE plpgsql AS $$
BEGIN PERFORM pg_temp.act(teacher);
  RETURN becomuna_auth.set_class_learning_adjustment(pg_temp.k(600+teacher),'fixture-follow-up-'||teacher,pg_temp.k(30),pg_temp.k(50),revision,days,'{}'); END $$;
CREATE FUNCTION pg_temp.needs(who integer) RETURNS text LANGUAGE plpgsql AS $$
BEGIN PERFORM pg_temp.act(12);
  RETURN (SELECT string_agg(concat_ws(' ', w->>'title', w->>'need'), ', ' ORDER BY w->>'title') FROM becomuna_auth.class_learner_progress(pg_temp.k(30)) p, jsonb_array_elements(p.open_work) w WHERE p.person_id=pg_temp.k(who)); END $$;
CREATE FUNCTION pg_temp.later(n integer) RETURNS text LANGUAGE sql AS $$
  SELECT count(*)||' '||coalesce(round(extract(epoch FROM max(o.submit_by)-now())/86400)::text,'-') FROM work_reopenings o WHERE o.recipient_id=pg_temp.k(n*100+10) $$;

SELECT pg_temp.same(pg_temp.needs(10),'Late missing, Long gone missing, Open due','before any change');
-- Five days: work still open moves. Late work stays closed until the teacher opens it, and work without a date needs none.
SELECT pg_temp.adjust(12,0,5);
SELECT pg_temp.same(pg_temp.later(1),'1 7','work still open');
SELECT pg_temp.same(pg_temp.later(2),'0 -','late work inside the extra days');
SELECT pg_temp.same(pg_temp.later(3),'0 -','work without a date');
SELECT pg_temp.same(pg_temp.later(4),'0 -','work past its extra days');
SELECT pg_temp.same(pg_temp.needs(11),'Late missing, Long gone missing, Open due','another learner');
-- Fewer days later on take nothing back; more days reach further.
SELECT pg_temp.adjust(12,1,1);
SELECT pg_temp.same(pg_temp.later(1),'1 7','dates already given stay');
SELECT pg_temp.adjust(12,2,9);
SELECT pg_temp.same(pg_temp.later(1),'2 11','more days');
-- Work published from now on has them from the start.
INSERT INTO assignments(id,class_id,title,state) VALUES (pg_temp.k(75),pg_temp.k(30),'New','published');
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,due_at,published_at) VALUES (pg_temp.k(85),pg_temp.k(75),1,'Fixture',now()+interval '1 day',NULL);
INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id) VALUES (pg_temp.k(510),pg_temp.k(85),pg_temp.k(50));
SELECT pg_temp.same(pg_temp.later(5),'0 -','a draft');
UPDATE assignment_revisions SET published_at=now() WHERE id=pg_temp.k(85);
SELECT pg_temp.same(pg_temp.later(5),'1 10','once published');

-- Only the class's own teachers, and only through the functions.
CREATE FUNCTION pg_temp.denied(statement text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE statement; RAISE EXCEPTION '%', why USING ERRCODE='P0002';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.denied(format('SELECT pg_temp.adjust(%s,3,2)',n), 'an adjustment by person '||n) FROM unnest(ARRAY[10,13]) n;
SELECT pg_temp.act(13);
SELECT pg_temp.denied(format('SELECT becomuna_auth.record_class_follow_up(%L,%L,%L,%L,%L,%L,%L,NULL)',pg_temp.k(613),'fixture-follow-up-13',pg_temp.k(31),pg_temp.k(50),pg_temp.k(900),'note','No.'),'a note through another class');
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.class_learner_progress(pg_temp.k(30))),'0','a teacher of another class');
SELECT pg_temp.act(10);
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.class_learner_progress(pg_temp.k(30))),'0','the learner');
SELECT pg_temp.denied('SELECT 1 FROM '||t,'the app read '||t) FROM unnest(ARRAY['class_follow_ups','class_learning_adjustments','lesson_plans','class_session_lesson_plans']) t;
SELECT pg_temp.denied(format('SELECT becomuna_auth.apply_extra_days(%L)',pg_temp.k(110)),'the app gave extra days itself');
RESET ROLE;
ROLLBACK;
