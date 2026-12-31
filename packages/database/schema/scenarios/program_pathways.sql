-- A program's pathway: earlier classes first on every way in, one answer to where a learner stands, and who is on track. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f9000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;

INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Pathway school','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES (pg_temp.k(3),'Hall','physical','America/Los_Angeles','active',pg_temp.k(1));
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Pathway operation','community_learning','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES (gen_random_uuid(),pg_temp.k(4),pg_temp.k(3),now()-interval '1 day');
INSERT INTO entity_refs(id,operation_id,kind) VALUES (pg_temp.k(104),pg_temp.k(4),'operation');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n), name, 'Fixture', 'active'
  FROM (VALUES (12,'Teacher'),(14,'Registrar'),(20,'Ada'),(21,'Ben'),(22,'Cy'),(23,'Di')) v(n,name);
INSERT INTO roles(id,code,name) SELECT gen_random_uuid(), code, code FROM unnest(ARRAY['registrar','teacher']) code ON CONFLICT (code) DO NOTHING;
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='registrar'),'write_enrollment');
DELETE FROM role_permissions WHERE role_id=(SELECT id FROM roles WHERE code='teacher');
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='teacher'),'read_learner');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(), pg_temp.k(n), r.id, pg_temp.k(104), now()-interval '1 day'
  FROM (VALUES (14,'registrar'),(12,'teacher')) v(n,code) JOIN roles r ON r.code=v.code;
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(50),pg_temp.k(1),'Pathway program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(51),pg_temp.k(50),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(52),pg_temp.k(50),'Pathway offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(53),pg_temp.k(52),pg_temp.k(51),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(54),pg_temp.k(4),pg_temp.k(53),'Pathway','active');
INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES (gen_random_uuid(),pg_temp.k(54),pg_temp.k(3));
-- Course 6n is taught by class 7n. Course 61 has a second class, 75.
INSERT INTO courses(id,publisher_id,title) SELECT pg_temp.k(160+n), pg_temp.k(1), 'Course '||n FROM generate_series(1,3) n;
INSERT INTO course_versions(id,course_id,revision,title,state,published_at) SELECT pg_temp.k(60+n), pg_temp.k(160+n), 1, 'Course '||n, 'published', now() FROM generate_series(1,3) n;
INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from) SELECT pg_temp.k(80+n), pg_temp.k(4), pg_temp.k(60+n), pg_temp.k(14), now()-interval '1 day' FROM generate_series(1,3) n;
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) SELECT pg_temp.k(70+n), pg_temp.k(54), 'Class '||n, 'active','onsite',20 FROM unnest(ARRAY[1,2,3,5]) n;
INSERT INTO class_curriculum_adoptions(id,class_id,adoption_id,valid_from) SELECT gen_random_uuid(), pg_temp.k(70+n), pg_temp.k(80+CASE n WHEN 5 THEN 1 ELSE n END), now()-interval '1 day' FROM unnest(ARRAY[1,2,3,5]) n;
-- Everyone completes 1 then 2; 3 is a choice of one.
INSERT INTO learning_requirements(id,offering_version_id,required_course_version_id,rule) SELECT pg_temp.k(90+n), pg_temp.k(53), pg_temp.k(60+n), jsonb_build_object('title','Step '||n) FROM generate_series(1,3) n;
INSERT INTO learning_requirement_sections(id,offering_version_id,title,choose_count,position,created_by) VALUES (pg_temp.k(98),pg_temp.k(53),'Choose',1,1,pg_temp.k(14));
INSERT INTO learning_requirement_placements(requirement_id,section_id,position) VALUES (pg_temp.k(91),NULL,0), (pg_temp.k(92),NULL,1), (pg_temp.k(93),pg_temp.k(98),0);
INSERT INTO learning_requirement_prerequisites(requirement_id,prerequisite_id) VALUES (pg_temp.k(92),pg_temp.k(91));
INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,audience,eligibility,state) VALUES (pg_temp.k(99),pg_temp.k(54),pg_temp.k(72),now()-interval '1 day','open','{}','open');

CREATE FUNCTION pg_temp.enroll(n integer) RETURNS void LANGUAGE sql AS $$
  INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES (pg_temp.k(200+n),pg_temp.k(n),pg_temp.k(54),'active',now()-interval '40 days') $$;
CREATE FUNCTION pg_temp.place(n integer, class integer, moved_from uuid DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id,previous_id)
  VALUES (pg_temp.k(1000*class+n),pg_temp.k(class),pg_temp.k(200+n),pg_temp.k(n),'active','noncredit',now(),pg_temp.k(54),pg_temp.k(4),moved_from);
  RETURN 'placed';
EXCEPTION WHEN check_violation THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.queue(n integer) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO waitlist_entries(id,window_id,person_id,state,queued_at) VALUES (gen_random_uuid(),pg_temp.k(99),pg_temp.k(n),'waiting',now());
  RETURN 'waiting';
EXCEPTION WHEN check_violation THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.steps(n integer) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(i.status, ', ' ORDER BY i.item_order) FROM becomuna_auth.program_pathway_items(ARRAY[pg_temp.k(200+n)]) i $$;
CREATE FUNCTION pg_temp.standing(n integer) RETURNS text LANGUAGE sql AS $$
  SELECT p.status||' '||p.met||'/'||p.needed FROM becomuna_auth.program_learner_progress(pg_temp.k(54)) p WHERE p.enrollment_id = pg_temp.k(200+n) $$;

-- Someone not yet in the program cannot wait for or take a later class.
SELECT pg_temp.same(pg_temp.queue(23),'earlier program classes come first','the waiting list keeps the order too');
SELECT pg_temp.enroll(n) FROM generate_series(20,23) n;
SELECT pg_temp.same(pg_temp.steps(20),'available, waiting, available','nothing started');
SELECT pg_temp.same(pg_temp.standing(20),'not_started 0/3','enrolled and nothing started');
SELECT pg_temp.same(pg_temp.place(20,72),'earlier program classes come first','the later class waits');
-- A place in the earlier class is enough to plan the next one.
SELECT pg_temp.same(pg_temp.place(20,71),'placed','the first class');
SELECT pg_temp.same(pg_temp.queue(20),'waiting','the later class may be waited for');
SELECT pg_temp.same(pg_temp.place(20,72),'placed','the later class once the earlier is under way');
SELECT pg_temp.same(pg_temp.standing(20),'on_track 0/3','under way');
-- Any class that teaches the course counts, and other classes are not held back.
SELECT pg_temp.same(pg_temp.place(21,75),'placed','another class of the first course');
SELECT pg_temp.same(pg_temp.place(21,73),'placed','a class nothing waits for');
SELECT pg_temp.same(pg_temp.steps(21),'in_progress, available, in_progress','the second class of course 1 counts');
-- Staff waive or cancel the earlier requirement and the learner goes ahead.
UPDATE learner_requirement_assignments SET state='waived' WHERE enrollment_id=pg_temp.k(222) AND requirement_id=pg_temp.k(91);
SELECT pg_temp.same(pg_temp.standing(22),'stalled 1/3','nothing under way for a month');
SELECT pg_temp.same(pg_temp.place(22,72),'placed','a waived requirement holds nobody back');
SELECT pg_temp.same(pg_temp.steps(22),'waived, in_progress, available','a waiver counts as met');
UPDATE learner_requirement_assignments SET state='cancelled' WHERE enrollment_id=pg_temp.k(223) AND requirement_id=pg_temp.k(91);
SELECT pg_temp.same(pg_temp.place(23,72),'placed','nor does a cancelled one');
SELECT pg_temp.same(pg_temp.standing(23),'on_track 0/2','a cancelled requirement is not counted');
-- A cancelled requirement is not given again to everyone.
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.enrollments_missing_requirements(pg_temp.k(54))),'0','nobody is missing one');
-- A due date that passed is late; one today is not. Days are the school's.
UPDATE learner_requirement_assignments SET due_at=now()-interval '2 days' WHERE enrollment_id=pg_temp.k(221) AND requirement_id=pg_temp.k(92);
SELECT pg_temp.same(pg_temp.standing(21),'late 0/3','past due');
UPDATE learner_requirement_assignments SET due_at=now() WHERE enrollment_id=pg_temp.k(221) AND requirement_id=pg_temp.k(92);
SELECT pg_temp.same(pg_temp.standing(21),'on_track 0/3','due today');

-- Who reads what. The teacher role here holds no enrollment duty.
CREATE FUNCTION pg_temp.reads(n integer) RETURNS text LANGUAGE sql AS $$
  SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true);
  SELECT (SELECT count(*) FROM becomuna_auth.deployment_program_progress(pg_temp.k(54),NULL,50,NULL))||' people, '||
    (SELECT count(*) FROM becomuna_auth.enrollment_pathway(pg_temp.k(220)))||' of Ada, '||
    (SELECT count(*) FROM becomuna_auth.my_program_pathways(50,NULL))||' own' $$;
SELECT pg_temp.same(pg_temp.reads(14),'4 people, 1 of Ada, 0 own','the registrar');
SELECT pg_temp.same(pg_temp.reads(12),'0 people, 0 of Ada, 0 own','a teacher without enrollment duty');
SELECT pg_temp.same(pg_temp.reads(20),'0 people, 1 of Ada, 1 own','Ada');
SELECT pg_temp.same(pg_temp.reads(21),'0 people, 0 of Ada, 1 own','Ben');

-- The evaluator and the triggers are not callable; only what the API uses is.
SELECT pg_temp.same((SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace
  WHERE s.nspname='becomuna_auth' AND has_function_privilege('becomuna_app',p.oid,'EXECUTE') AND p.proname IN (
    'program_pathway_items','program_pathway_totals','program_pathways','program_pathway_credentials','program_learner_progress','program_class_courses',
    'pathway_award_outcomes','class_waits_for_earlier','enrollments_missing_requirements','issue_pathway_awards','require_pathway_author',
    'enrollment_pathway','my_program_pathways')),'enrollment_pathway, my_program_pathways','callable functions');
SELECT pg_temp.same((SELECT count(*)::text FROM unnest(ARRAY['learning_requirement_sections','learning_requirement_placements','learning_requirement_prerequisites','credential_version_pathways']) t
  WHERE has_table_privilege('becomuna_app',t,'SELECT, INSERT, UPDATE, DELETE')),'0','no direct table access');
ROLLBACK;
