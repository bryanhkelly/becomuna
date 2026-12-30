-- Grade point averages and academic standing: a failed class counts, a retake
-- replaces it as the program chose, unresolved classes hold a transcript back,
-- and only staff decide a standing. Fixtures roll back.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fb000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Bible college','active'),(pg_temp.k(2),'Other college','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(3),pg_temp.k(1),'Degree program','school','active'),
  (pg_temp.k(4),pg_temp.k(2),'Other program','school','active'),(pg_temp.k(5),pg_temp.k(1),'Certificate program','school','active');
INSERT INTO entity_refs(id,organization_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,'organization'),(pg_temp.k(102),pg_temp.k(2),NULL,'organization'),
  (pg_temp.k(103),NULL,pg_temp.k(3),'operation'),(pg_temp.k(104),NULL,pg_temp.k(4),'operation'),(pg_temp.k(105),NULL,pg_temp.k(5),'operation');
INSERT INTO persons(id,given_name,family_name,status) VALUES (pg_temp.k(10),'Registrar','Average','active'),
  (pg_temp.k(11),'Student','Average','active'),(pg_temp.k(12),'Classmate','Average','active');
INSERT INTO academic_student_records(id,person_id,institution_id,student_number,status) VALUES
  (pg_temp.k(20),pg_temp.k(11),pg_temp.k(1),'B-1','active'),(pg_temp.k(21),pg_temp.k(12),pg_temp.k(2),'B-1','active');
INSERT INTO capabilities(id,code,name) VALUES (pg_temp.k(31),'institutional_academic_record','Official academic records') ON CONFLICT (code) DO NOTHING;
INSERT INTO operation_capabilities(id,operation_id,capability_id,capability_code,enabled)
  SELECT pg_temp.k(32),pg_temp.k(3),id,code,true FROM capabilities WHERE code='institutional_academic_record';
INSERT INTO roles(id,code,name) VALUES (pg_temp.k(40),'average_test_registrar','Registrar');
INSERT INTO permissions(id,code) VALUES (pg_temp.k(42),'issue_academic_record'),(pg_temp.k(43),'read_academic_record') ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT gen_random_uuid(),pg_temp.k(40),id FROM permissions WHERE code IN ('issue_academic_record','read_academic_record');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES (pg_temp.k(44),pg_temp.k(10),pg_temp.k(40),pg_temp.k(103),now()-interval '1 hour');
INSERT INTO accounts(id,status) VALUES (pg_temp.k(50),'active'),(pg_temp.k(51),'active'),(pg_temp.k(52),'active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  SELECT pg_temp.k(60+n),pg_temp.k(50+n),pg_temp.k(10+n),'self',now()-interval '1 hour' FROM generate_series(0,2) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(70+n),pg_temp.k(50+n),'average-'||n,now()+interval '1 hour',pg_temp.k(10+n),pg_temp.k(60+n),now()-interval '1 minute',now(),'password' FROM generate_series(0,2) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT pg_temp.k(80+n),pg_temp.k(70+n),pg_temp.k(50+n),pg_temp.k(10+n),pg_temp.k(60+n),'self','self',now()-interval '1 minute' FROM generate_series(0,2) n;
INSERT INTO academic_years(id,operation_id,name,starts_on,ends_on) VALUES (pg_temp.k(90),pg_temp.k(3),'2025-26','2025-08-01','2026-07-31'),
  (pg_temp.k(93),pg_temp.k(4),'2025-26','2025-08-01','2026-07-31');
INSERT INTO academic_terms(id,year_id,name,starts_on,ends_on) VALUES (pg_temp.k(91),pg_temp.k(90),'Fall','2025-08-01','2025-12-31'),
  (pg_temp.k(92),pg_temp.k(90),'Spring','2026-01-01','2026-05-31'),(pg_temp.k(94),pg_temp.k(93),'Fall','2025-08-01','2025-12-31');
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(110),pg_temp.k(1),'Theology','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(111),pg_temp.k(110),1,'Theology','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(112),pg_temp.k(110),'Theology','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(113),pg_temp.k(112),pg_temp.k(111),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(114),pg_temp.k(3),pg_temp.k(113),'Theology','active');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES (pg_temp.k(115),pg_temp.k(11),pg_temp.k(114),'active',now()-interval '1 day');
INSERT INTO grading_policies(id,owner_id,name) VALUES (pg_temp.k(116),pg_temp.k(1),'Letters');
INSERT INTO grading_policy_versions(id,policy_id,revision,rules,state) VALUES (pg_temp.k(117),pg_temp.k(116),1,'{}','published');
-- Fall: Bible F, Greek A, Chapel P, English B. Spring: Bible again B, History C, English again D.
CREATE TEMP TABLE taken(n integer, title text, term integer, grade text) ON COMMIT DROP;
INSERT INTO taken VALUES (0,'Bible survey',91,'F'),(1,'Greek',91,'a '),(2,'Chapel',91,'P'),(3,'English',91,'B'),
  (4,'Bible survey retake',92,'B'),(5,'History',92,'C'),(6,'English retake',92,'D');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode) SELECT pg_temp.k(200+n),pg_temp.k(114),title,'active','onsite' FROM taken;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
  SELECT pg_temp.k(210+n),pg_temp.k(200+n),pg_temp.k(115),pg_temp.k(11),'active','credit',now()-interval '1 day',pg_temp.k(114),pg_temp.k(3) FROM taken;
INSERT INTO class_grade_checkpoints(id,class_id,code,title,kind) SELECT pg_temp.k(220+n),pg_temp.k(200+n),'final','Final','final' FROM taken;
INSERT INTO class_grade_checkpoints(id,class_id,code,title,kind) VALUES (pg_temp.k(229),pg_temp.k(201),'mid','Midterm','interim');
INSERT INTO class_outcomes(id,class_enrollment_id,class_id,kind,result,policy_version_id,actor_id,decided_at,grade_checkpoint_id)
  SELECT pg_temp.k(230+n),pg_temp.k(210+n),pg_temp.k(200+n),'grade',jsonb_build_object('grade',grade),pg_temp.k(117),pg_temp.k(10),now(),pg_temp.k(220+n) FROM taken
  UNION ALL SELECT pg_temp.k(239),pg_temp.k(211),pg_temp.k(201),'grade','{"grade":"F"}',pg_temp.k(117),pg_temp.k(10),now(),pg_temp.k(229);
INSERT INTO official_academic_grades(id,student_record_id,issuer_id,operation_id,operation_capability_id,capability_code,capability_enabled,outcome_id,term_id,actor_id,result,finalized_at,class_enrollment_id,grade_checkpoint_id)
  SELECT pg_temp.k(240+n),pg_temp.k(20),pg_temp.k(1),pg_temp.k(3),pg_temp.k(32),'institutional_academic_record',true,pg_temp.k(230+n),pg_temp.k(term),pg_temp.k(10),
    jsonb_build_object('grade',grade),now(),pg_temp.k(210+n),pg_temp.k(220+n) FROM taken
  -- A midterm grade is official too, and never in the average.
  UNION ALL SELECT pg_temp.k(249),pg_temp.k(20),pg_temp.k(1),pg_temp.k(3),pg_temp.k(32),'institutional_academic_record',true,pg_temp.k(239),pg_temp.k(91),pg_temp.k(10),
    '{"grade":"F"}',now(),pg_temp.k(211),pg_temp.k(229);
SET LOCAL ROLE becomuna_app;

DO $scenario$
DECLARE
  op uuid := pg_temp.k(3); student uuid := pg_temp.k(20); sess uuid := pg_temp.k(70); digest text := 'average-0';
  scale jsonb := '[{"grade":"A","points":"4"},{"grade":"B","points":"3.0"},{"grade":"C","points":"2"},{"grade":"D","points":"1"},{"grade":"F","points":"0"}]';
  full_scale jsonb; got record; n integer; codes text[] := ARRAY['BIB 101','GRK 101',NULL,'ENG 101','bib 101','HIS 201','ENG 101'];
  worth numeric[] := ARRAY[3,4,1,2,3,3,2]; first_standing uuid := pg_temp.k(300); summary jsonb;
BEGIN
  full_scale := scale || '[{"grade":"P"}]';
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(10)::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',pg_temp.k(1)::text,true);
  PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);

  -- Without grade points there is no average, and transcripts work as before.
  SELECT * INTO got FROM becomuna_auth.student_grade_average(student,op);
  IF got.summary IS NOT NULL OR got.suggested IS NOT NULL OR got.standings <> '[]' THEN RAISE EXCEPTION 'an average without grade points'; END IF;
  PERFORM becomuna_auth.issue_transcript(sess,digest,student,op,pg_temp.k(400),NULL);

  -- Lists that would mislead are refused.
  FOR got IN SELECT * FROM (VALUES
    ('[]'::jsonb,'latest',2.0,0), ('[{"grade":"P"}]','latest',0,0), (scale||'[{"grade":"a","points":"3"}]','latest',2,0),
    (scale,'average',2,0), (scale,'latest',4.1,0), ('[{"grade":"A","points":"-1"}]','latest',0,0), ('[{"grade":" ","points":"1"}]','latest',0,0)
  ) v(grades,repeats,minimum,credits) LOOP
    BEGIN
      PERFORM becomuna_auth.publish_gpa_policy(sess,digest,op,gen_random_uuid(),got.grades,got.repeats,got.minimum,got.credits);
      RAISE EXCEPTION 'accepted % %', got.grades, got.repeats USING ERRCODE='assert_failure';
    EXCEPTION WHEN check_violation THEN NULL; END;
  END LOOP;

  IF becomuna_auth.publish_gpa_policy(sess,digest,op,pg_temp.k(250),scale,'latest',2.0,6) <> 1
    OR becomuna_auth.publish_gpa_policy(sess,digest,op,pg_temp.k(250),scale,'latest',2.00,6) <> 1 THEN RAISE EXCEPTION 'publishing did not replay'; END IF;
  BEGIN
    PERFORM becomuna_auth.publish_gpa_policy(sess,digest,op,pg_temp.k(250),scale,'all',2.0,6);
    RAISE EXCEPTION 'a changed replay was accepted' USING ERRCODE='assert_failure';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- Chapel's P is not listed and no class has credits yet: nothing is guessed.
  SELECT * INTO got FROM becomuna_auth.student_grade_average(student,op);
  IF (got.summary->>'complete')::boolean OR got.summary->>'cumulative' IS NOT NULL OR got.suggested IS NOT NULL
    OR (SELECT count(*) FROM jsonb_array_elements(got.summary->'classes') c WHERE c->>'treatment'='needs_credits') <> 6
    OR (SELECT count(*) FROM jsonb_array_elements(got.summary->'classes') c WHERE c->>'treatment'='needs_points') <> 1 THEN
    RAISE EXCEPTION 'unresolved classes were hidden: %', got.summary; END IF;
  BEGIN
    PERFORM becomuna_auth.issue_transcript(sess,digest,student,op,pg_temp.k(401),NULL);
    RAISE EXCEPTION 'a transcript was issued with an incomplete average' USING ERRCODE='assert_failure';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- Credit awarded to a class stands in until the class has its own value.
  PERFORM becomuna_auth.award_academic_credit(sess,digest,pg_temp.k(260),pg_temp.k(241),4,'Greek');
  SELECT s.summary INTO summary FROM becomuna_auth.student_grade_average(student,op) s;
  IF summary->>'cumulative' <> '4.00' OR (summary->>'complete')::boolean THEN RAISE EXCEPTION 'awarded credit was not used: %', summary; END IF;
  IF (SELECT count(*) FROM becomuna_auth.list_class_credit_values(op,100) WHERE credits IS NULL) <> 7 THEN RAISE EXCEPTION 'classes without credits are not listed'; END IF;
  FOR n IN 0..6 LOOP PERFORM becomuna_auth.set_class_credit_value(sess,digest,op,pg_temp.k(200+n),worth[n+1],codes[n+1]); END LOOP;
  IF (SELECT count(*) FROM becomuna_auth.list_class_credit_values(op,100) WHERE credits IS NULL) <> 0 THEN RAISE EXCEPTION 'class credits were not kept'; END IF;
  BEGIN
    PERFORM becomuna_auth.set_class_credit_value(sess,digest,op,pg_temp.k(200),-1,NULL);
    RAISE EXCEPTION 'negative credits were accepted' USING ERRCODE='assert_failure';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- The three ways to count a repeated class. The course code ignores case.
  FOR got IN SELECT * FROM (VALUES (251,'latest','2.75','12'),(252,'highest','3.08','12'),(253,'all','2.29','17')) v(id,repeats,gpa,credits) LOOP
    PERFORM becomuna_auth.publish_gpa_policy(sess,digest,op,pg_temp.k(got.id),full_scale,got.repeats,2.5,6);
    SELECT s.summary INTO summary FROM becomuna_auth.student_grade_average(student,op) s;
    IF summary->>'cumulative' <> got.gpa OR summary->>'credits' <> got.credits OR NOT (summary->>'complete')::boolean
      -- A term's own average keeps every class taken in it, the failed one included.
      OR summary->'terms'->0->>'gpa' <> '2.44' OR summary->'terms'->1->>'gpa' <> '2.13' THEN
      RAISE EXCEPTION '% repeats: expected % over %, saw %', got.repeats, got.gpa, got.credits, summary; END IF;
  END LOOP;
  IF (SELECT array_agg(state ORDER BY revision) FROM becomuna_auth.list_gpa_policies(op)) <> ARRAY['retired','retired','retired','published'] THEN
    RAISE EXCEPTION 'publishing did not retire the earlier list'; END IF;

  -- 2.29 is under 2.5, so the average suggests probation. Staff decide, with a reason.
  SELECT * INTO got FROM becomuna_auth.student_grade_average(student,op);
  IF got.suggested <> 'probation' THEN RAISE EXCEPTION 'suggested %', got.suggested; END IF;
  BEGIN
    PERFORM becomuna_auth.record_academic_standing(sess,digest,first_standing,op,student,pg_temp.k(92),'probation',' ',NULL);
    RAISE EXCEPTION 'probation without a reason' USING ERRCODE='assert_failure';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.record_academic_standing(sess,digest,first_standing,op,student,pg_temp.k(94),'good',NULL,NULL);
    RAISE EXCEPTION 'another school''s term was accepted' USING ERRCODE='assert_failure';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM becomuna_auth.record_academic_standing(sess,digest,first_standing,op,student,pg_temp.k(92),'probation','Below 2.5',NULL);
  PERFORM becomuna_auth.record_academic_standing(sess,digest,first_standing,op,student,pg_temp.k(92),'probation','Below 2.5',NULL);
  BEGIN
    PERFORM becomuna_auth.record_academic_standing(sess,digest,pg_temp.k(301),op,student,pg_temp.k(92),'good',NULL,NULL);
    RAISE EXCEPTION 'a second standing ignored the first' USING ERRCODE='assert_failure';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM becomuna_auth.record_academic_standing(sess,digest,pg_temp.k(301),op,student,pg_temp.k(92),'warning','Appeal accepted',first_standing);
  SELECT * INTO got FROM becomuna_auth.student_grade_average(student,op);
  IF jsonb_array_length(got.standings) <> 1 OR got.standings->0->>'standing' <> 'warning' OR got.standings->0->>'gpa' <> '2.29'
    OR NOT (got.standings->0->>'corrected')::boolean THEN RAISE EXCEPTION 'the correction is not current: %', got.standings; END IF;

  -- The transcript keeps the average it was issued with.
  PERFORM becomuna_auth.issue_transcript(sess,digest,student,op,pg_temp.k(402),NULL);
  PERFORM becomuna_auth.set_class_credit_value(sess,digest,op,pg_temp.k(200),6,'BIB 101');
  BEGIN
    PERFORM becomuna_auth.record_academic_standing(sess,digest,pg_temp.k(302),op,pg_temp.k(21),pg_temp.k(92),'good',NULL,NULL);
    RAISE EXCEPTION 'another school''s student was accepted' USING ERRCODE='assert_failure';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- The student reads the average and standing, without the staff suggestion.
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(11)::text,true);
  SELECT * INTO got FROM becomuna_auth.student_grade_average(student,op);
  IF got.summary->>'cumulative' IS NULL OR got.suggested IS NOT NULL OR jsonb_array_length(got.standings) <> 1 THEN RAISE EXCEPTION 'the student read is wrong'; END IF;
  FOR n IN 1..5 LOOP
    BEGIN
      CASE n
        WHEN 1 THEN PERFORM becomuna_auth.record_academic_standing(pg_temp.k(71),'average-1',pg_temp.k(303),op,student,pg_temp.k(91),'good',NULL,NULL);
        WHEN 2 THEN PERFORM becomuna_auth.set_class_credit_value(pg_temp.k(71),'average-1',op,pg_temp.k(200),0,NULL);
        WHEN 3 THEN PERFORM becomuna_auth.publish_gpa_policy(pg_temp.k(71),'average-1',op,pg_temp.k(255),scale,'latest',0,0);
        WHEN 4 THEN PERFORM becomuna_auth.list_class_credit_values(op,100);
        ELSE PERFORM becomuna_auth.list_gpa_policies(op); END CASE;
      RAISE EXCEPTION 'the student did staff work %', n USING ERRCODE='assert_failure';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
  -- A classmate reads none of it, and nobody calls the unguarded helpers.
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(12)::text,true);
  BEGIN
    PERFORM becomuna_auth.student_grade_average(student,op);
    RAISE EXCEPTION 'a classmate read the average' USING ERRCODE='assert_failure';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.gpa_summary(student,pg_temp.k(253));
    RAISE EXCEPTION 'the summary was read directly' USING ERRCODE='assert_failure';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $scenario$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT snapshot ? 'gpa' OR gpa_policy_id IS NOT NULL FROM academic_record_issuances WHERE id=pg_temp.k(400))
    OR (SELECT snapshot->'gpa'->>'cumulative' <> '2.29' OR gpa_policy_id <> pg_temp.k(253) FROM academic_record_issuances WHERE id=pg_temp.k(402)) THEN
    RAISE EXCEPTION 'issued transcripts did not keep their average';
  END IF;
  IF (SELECT count(*) FROM academic_standing_decisions WHERE student_record_id=pg_temp.k(20)) <> 2 THEN RAISE EXCEPTION 'the corrected standing was lost'; END IF;
END $$;
ROLLBACK;
