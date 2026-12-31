-- Learning done elsewhere counts through the one pathway, never as a class taken here; plans, pauses and waivers on return. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fa000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;

INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Recognition school','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES (pg_temp.k(3),'Hall','physical','America/Los_Angeles','active',pg_temp.k(1));
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Recognition operation','community_learning','active'),
  (pg_temp.k(5),pg_temp.k(1),'Second operation','community_learning','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) SELECT gen_random_uuid(),pg_temp.k(n),pg_temp.k(3),now()-interval '1 day' FROM unnest(ARRAY[4,5]) n;
INSERT INTO entity_refs(id,operation_id,kind) VALUES (pg_temp.k(104),pg_temp.k(4),'operation'),(pg_temp.k(105),pg_temp.k(5),'operation');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n), name, 'Fixture', 'active'
  FROM (VALUES (12,'Teacher'),(14,'Registrar'),(15,'Second registrar'),(20,'Ada'),(21,'Ben'),(22,'Cy'),(23,'Di')) v(n,name);
INSERT INTO roles(id,code,name) SELECT gen_random_uuid(), code, code FROM unnest(ARRAY['registrar','teacher']) code ON CONFLICT (code) DO NOTHING;
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='registrar'),'write_enrollment');
DELETE FROM role_permissions WHERE role_id=(SELECT id FROM roles WHERE code='teacher');
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='teacher'),'read_learner');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(), pg_temp.k(n), r.id, pg_temp.k(scope), now()-interval '1 day'
  FROM (VALUES (14,'registrar',104),(15,'registrar',105),(12,'teacher',104)) v(n,code,scope) JOIN roles r ON r.code=v.code;
-- Program 5 runs as 54, in the second operation. Program 6 runs as 56.
INSERT INTO programs(id,publisher_id,title,status) SELECT pg_temp.k(n), pg_temp.k(1), 'Program '||n, 'active' FROM unnest(ARRAY[50,60]) n;
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) SELECT pg_temp.k(n+1), pg_temp.k(n), 1, 'Fixture', '{}', 'published' FROM unnest(ARRAY[50,60]) n;
INSERT INTO offerings(id,program_id,title,status) SELECT pg_temp.k(n+2), pg_temp.k(n), 'Offering '||n, 'available' FROM unnest(ARRAY[50,60]) n;
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) SELECT pg_temp.k(n+3), pg_temp.k(n+2), pg_temp.k(n+1), 1, '{}', 'published' FROM unnest(ARRAY[50,60]) n;
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(54),pg_temp.k(5),pg_temp.k(53),'First program','active'),
  (pg_temp.k(56),pg_temp.k(4),pg_temp.k(63),'Second program','active');
INSERT INTO deployment_sites(id,deployment_id,site_id) SELECT gen_random_uuid(),pg_temp.k(n),pg_temp.k(3) FROM unnest(ARRAY[54,56]) n;
-- Course 1 has two versions: the first is taught in class 71 of the first
-- program, the second is what the second program asks for. Class 72 teaches 2.
INSERT INTO courses(id,publisher_id,title) SELECT pg_temp.k(160+n), pg_temp.k(1), 'Course '||n FROM generate_series(1,3) n;
INSERT INTO course_versions(id,course_id,revision,title,state,published_at) VALUES
  (pg_temp.k(171),pg_temp.k(161),1,'Course 1','published',now()), (pg_temp.k(181),pg_temp.k(161),2,'Course 1','published',now()),
  (pg_temp.k(172),pg_temp.k(162),1,'Course 2','published',now()), (pg_temp.k(173),pg_temp.k(163),1,'Course 3','published',now());
INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from) VALUES
  (pg_temp.k(191),pg_temp.k(5),pg_temp.k(171),pg_temp.k(14),now()-interval '90 days'), (pg_temp.k(192),pg_temp.k(4),pg_temp.k(172),pg_temp.k(14),now()-interval '90 days');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES (pg_temp.k(71),pg_temp.k(54),'Class 1','active','onsite',20), (pg_temp.k(72),pg_temp.k(56),'Class 2','active','onsite',20);
INSERT INTO class_curriculum_adoptions(id,class_id,adoption_id,valid_from) VALUES (gen_random_uuid(),pg_temp.k(71),pg_temp.k(191),now()-interval '90 days'), (gen_random_uuid(),pg_temp.k(72),pg_temp.k(192),now()-interval '90 days');
INSERT INTO learning_requirements(id,offering_version_id,required_course_version_id,rule) VALUES
  (pg_temp.k(91),pg_temp.k(63),pg_temp.k(181),'{"title":"Step 1"}'), (pg_temp.k(92),pg_temp.k(63),pg_temp.k(172),'{"title":"Step 2"}'), (pg_temp.k(93),pg_temp.k(63),pg_temp.k(173),'{"title":"Step 3"}');
INSERT INTO learning_requirement_placements(requirement_id,section_id,position) VALUES (pg_temp.k(91),NULL,0), (pg_temp.k(92),NULL,1), (pg_temp.k(93),NULL,2);
INSERT INTO learning_requirement_prerequisites(requirement_id,prerequisite_id) VALUES (pg_temp.k(92),pg_temp.k(91));
INSERT INTO completion_policy_versions(id,owner_id,code,revision,requires_course_completion,requires_verified_time,rules,state)
  VALUES (pg_temp.k(95),pg_temp.k(1),'recognition',1,false,false,'{}','published');
-- Finishing the second program earns a certificate.
INSERT INTO credential_definitions(id,issuer_id,title) VALUES (pg_temp.k(96),pg_temp.k(1),'Certificate');
INSERT INTO credential_versions(id,definition_id,revision,requires_completion,requirements,state,award_kind,award_deployment_id,award_author_id)
  VALUES (pg_temp.k(97),pg_temp.k(96),1,true,'{}','draft','completion_certificate',pg_temp.k(56),pg_temp.k(12));
INSERT INTO credential_version_pathways(credential_version_id) VALUES (pg_temp.k(97));
INSERT INTO credential_version_class_requirements(id,credential_version_id,class_id) VALUES (gen_random_uuid(),pg_temp.k(97),pg_temp.k(72));
UPDATE credential_versions SET state='published', award_approver_id=pg_temp.k(14) WHERE id=pg_temp.k(97);

-- Enrollment n in the second program is 200+n, in the first 300+n.
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) SELECT pg_temp.k(200+n),pg_temp.k(n),pg_temp.k(56),'active',now()-interval '60 days' FROM generate_series(20,23) n;
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES (pg_temp.k(320),pg_temp.k(20),pg_temp.k(54),'active',now()-interval '80 days');
CREATE FUNCTION pg_temp.finish(n integer, class integer, program integer, operation integer) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,ends_at,deployment_id,operation_id)
  VALUES (pg_temp.k(1000*class+n),pg_temp.k(class),pg_temp.k(CASE program WHEN 54 THEN 300 ELSE 200 END+n),pg_temp.k(n),'active','noncredit',now()-interval '50 days',NULL,pg_temp.k(program),pg_temp.k(operation));
  UPDATE class_enrollments SET state='completed', ends_at=now()-interval '40 days' WHERE id=pg_temp.k(1000*class+n);
  INSERT INTO class_outcomes(id,class_enrollment_id,class_id,kind,result,actor_id,decided_at,completion_policy_version_id)
  VALUES (pg_temp.k(2000*class+n),pg_temp.k(1000*class+n),pg_temp.k(class),'completion','{"status":"completed"}',pg_temp.k(12),now()-interval '40 days',pg_temp.k(95));
END $$;
CREATE FUNCTION pg_temp.steps(n integer) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(i.status, ', ' ORDER BY i.item_order) FROM becomuna_auth.program_pathway_items(ARRAY[pg_temp.k(200+n)]) i $$;
CREATE FUNCTION pg_temp.standing(n integer) RETURNS text LANGUAGE sql AS $$
  SELECT p.status||' '||p.met||'/'||p.needed FROM becomuna_auth.program_learner_standing(pg_temp.k(56)) p WHERE p.enrollment_id = pg_temp.k(200+n) $$;
CREATE FUNCTION pg_temp.choices(actor integer, enrollment integer) RETURNS text LANGUAGE sql AS $$
  SELECT set_config('becomuna.actor_person_id', pg_temp.k(actor)::text, true);
  SELECT coalesce(string_agg(s.title||' from '||s.program, ', '), 'none') FROM becomuna_auth.recognition_sources(pg_temp.k(enrollment)) s $$;
CREATE FUNCTION pg_temp.recognize(id integer, n integer, requirement integer, source uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
  INSERT INTO requirement_recognitions(id,person_id,requirement_id,operation_id,enrollment_id,requested_by,source_class_enrollment_id,learned,learned_where)
  VALUES (pg_temp.k(id),pg_temp.k(n),pg_temp.k(requirement),pg_temp.k(4),pg_temp.k(200+n),pg_temp.k(n),source,CASE WHEN source IS NULL THEN 'A course' END,CASE WHEN source IS NULL THEN 'Harbor College' END);
  UPDATE requirement_recognitions SET state='recognized', decided_by=pg_temp.k(14), decided_at=now(), decision_reason='Same course' WHERE requirement_recognitions.id=pg_temp.k(recognize.id) $$;

-- Another version of the same course, finished in another program.
SELECT pg_temp.finish(20,71,54,5);
SELECT pg_temp.same(pg_temp.steps(20),'available, waiting, available','finishing it elsewhere counts for nothing by itself');
SELECT pg_temp.same(pg_temp.choices(20,220),'Class 1 from First program','Ada may bring it over');
SELECT pg_temp.same(pg_temp.choices(14,220),'none','staff see no program they do not enroll for');
SELECT pg_temp.same(pg_temp.choices(21,220),'none','another learner sees nothing');
INSERT INTO requirement_recognitions(id,person_id,requirement_id,operation_id,enrollment_id,requested_by,source_class_enrollment_id)
  VALUES (pg_temp.k(400),pg_temp.k(20),pg_temp.k(91),pg_temp.k(4),pg_temp.k(220),pg_temp.k(20),pg_temp.k(71020));
SELECT pg_temp.same(pg_temp.steps(20),'available, waiting, available','asking changes nothing');
UPDATE requirement_recognitions SET state='recognized', decided_by=pg_temp.k(14), decided_at=now(), decision_reason='Same course' WHERE id=pg_temp.k(400);
SELECT pg_temp.same(pg_temp.steps(20),'recognized, available, available','it counts, and the next one opens');
SELECT pg_temp.same((SELECT concat_ws(' ', i.completed_on, i.class_id) FROM becomuna_auth.program_pathway_items(ARRAY[pg_temp.k(220)]) i WHERE i.requirement_id=pg_temp.k(91)),'','no class and no completion here');
SELECT pg_temp.same((SELECT count(*)::text FROM class_outcomes o JOIN class_enrollments ce ON ce.id=o.class_enrollment_id WHERE ce.person_id=pg_temp.k(20)),'1','no outcome is written');
SELECT pg_temp.same((SELECT count(*)::text FROM academic_recognition_decisions WHERE decided_at > now()-interval '1 minute'),'0','nor an academic record');
SELECT pg_temp.same((SELECT string_agg(a.state, ', ') FROM learner_requirement_assignments a WHERE a.enrollment_id=pg_temp.k(220) AND a.requirement_id=pg_temp.k(91)),'assigned','the requirement itself is not marked completed');

-- The certificate rests on classes here too, and holds what it counted.
SELECT pg_temp.recognize(401,20,93);
SELECT pg_temp.finish(20,72,56,4);
SET CONSTRAINTS ALL IMMEDIATE;
SELECT pg_temp.same(pg_temp.steps(20),'recognized, completed, recognized','a class here is told as completed');
SELECT pg_temp.same((SELECT count(*)::text FROM credential_issuances WHERE person_id=pg_temp.k(20)),'1','finishing with recognized learning earns the certificate');
SELECT pg_temp.same(becomuna_auth.recognition_award_active(pg_temp.k(400))::text,'true','the certificate counted the recognition');
SELECT pg_temp.same(becomuna_auth.class_completion_award_active(pg_temp.k(71020))::text,'true','so the class behind it is not undone under it');
-- Recognition as the last step issues it too, and recognition alone never does.
SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.recognize(410,22,91);
SELECT pg_temp.finish(22,72,56,4);
SELECT pg_temp.recognize(411,22,93);
SELECT pg_temp.recognize(412,23,n) FROM unnest(ARRAY[91]) n;
SELECT pg_temp.recognize(413,23,92);
SELECT pg_temp.recognize(414,23,93);
SET CONSTRAINTS ALL IMMEDIATE;
SELECT pg_temp.same((SELECT count(*)::text FROM credential_issuances WHERE person_id=pg_temp.k(22)),'1','recognized last');
SELECT pg_temp.same(pg_temp.standing(23),'completed 3/3','everything recognized finishes the program');
SELECT pg_temp.same((SELECT count(*)::text FROM credential_issuances WHERE person_id=pg_temp.k(23)),'0','but no certificate without a class here');
-- Taken back at the source, it stops counting.
UPDATE class_outcomes SET is_current=false WHERE id=pg_temp.k(142020);
SELECT pg_temp.same(pg_temp.steps(20),'available, completed, recognized','what it rested on is gone');

-- A plan, a pause and a way back.
SELECT pg_temp.same(pg_temp.standing(21),'not_started 0/3','enrolled only');
UPDATE learner_requirement_assignments SET state='waived' WHERE enrollment_id=pg_temp.k(221) AND requirement_id=pg_temp.k(91);
SELECT pg_temp.same(pg_temp.standing(21),'stalled 1/3','nothing for two months');
INSERT INTO enrollment_plan_steps(assignment_id,planned_on,updated_by) SELECT a.id, (now() AT TIME ZONE 'America/Los_Angeles')::date+10, pg_temp.k(21)
  FROM learner_requirement_assignments a WHERE a.enrollment_id=pg_temp.k(221) AND a.requirement_id=pg_temp.k(92);
SELECT pg_temp.same(pg_temp.standing(21),'on_track 1/3','a plan ahead');
UPDATE enrollment_plan_steps SET planned_on=(now() AT TIME ZONE 'America/Los_Angeles')::date;
SELECT pg_temp.same(pg_temp.standing(21),'on_track 1/3','planned for today');
UPDATE enrollment_plan_steps SET planned_on=planned_on-1;
SELECT pg_temp.same(pg_temp.standing(21),'behind_plan 1/3','the day has passed');
UPDATE enrollments SET state='pending' WHERE id=pg_temp.k(221);
INSERT INTO enrollment_deferrals(id,enrollment_id,return_on,reason,recorded_by) VALUES (gen_random_uuid(),pg_temp.k(221),current_date+30,'Break',pg_temp.k(14));
SELECT pg_temp.same(pg_temp.standing(21),'paused 1/3','paused, not behind');
-- Ben leaves with one waived and one recognized, and enrolls again.
SELECT pg_temp.recognize(420,21,93);
UPDATE enrollments SET state='withdrawn', ends_at=now() WHERE id=pg_temp.k(221);
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES (pg_temp.k(421),pg_temp.k(21),pg_temp.k(56),'active',now());
SELECT pg_temp.same((SELECT string_agg(i.status, ', ' ORDER BY i.item_order) FROM becomuna_auth.program_pathway_items(ARRAY[pg_temp.k(421)]) i),'waived, available, recognized','both are kept');

-- Who reads what.
CREATE FUNCTION pg_temp.reads(n integer) RETURNS text LANGUAGE sql AS $$
  SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true);
  SELECT coalesce((SELECT jsonb_array_length(r.items)||' of Cy'||CASE WHEN r.may_decide THEN ', decides' ELSE '' END FROM becomuna_auth.enrollment_recognitions(pg_temp.k(222)) r),'nothing')||', '||
    (SELECT count(*) FILTER (WHERE enrollment_id IS NOT NULL) FROM becomuna_auth.deployment_learner_standing(pg_temp.k(56),NULL,50,NULL))||' people' $$;
SELECT pg_temp.same(pg_temp.reads(14),'2 of Cy, decides, 4 people','the registrar');
SELECT pg_temp.same(pg_temp.reads(12),'nothing, 0 people','a teacher without enrollment duty');
SELECT pg_temp.same(pg_temp.reads(15),'nothing, 0 people','a registrar of another operation');
SELECT pg_temp.same(pg_temp.reads(22),'2 of Cy, 0 people','Cy');
SELECT pg_temp.same(pg_temp.reads(20),'nothing, 0 people','Ada');
SELECT pg_temp.same((SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace
  WHERE s.nspname='becomuna_auth' AND has_function_privilege('becomuna_app',p.oid,'EXECUTE') AND p.proname IN ('recognition_access','require_recognition_actor',
    'recognition_stands','recognition_sources','recognition_award_active','program_learner_standing','notify_requirement_recognition','enrollment_recognitions')),'enrollment_recognitions','callable functions');
SELECT pg_temp.same((SELECT count(*)::text FROM unnest(ARRAY['requirement_recognitions','requirement_recognition_files','enrollment_plan_steps']) t
  WHERE has_table_privilege('becomuna_app',t,'SELECT, INSERT, UPDATE, DELETE')),'0','no direct table access');
ROLLBACK;
