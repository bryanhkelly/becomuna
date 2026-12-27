-- Canonical 0201 class completion on the synthetic core fixture: who may
-- record, choose the policy and undo; every activity of the adopted course is
-- needed; undoing reopens the enrollment and lets completion be recorded
-- again; a current certificate blocks undoing. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'class completion acceptance requires a disposable test database';
  END IF;
END $guard$;

INSERT INTO entity_refs(id,organization_id,kind)
SELECT '20100000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-000000000001','organization'
WHERE NOT EXISTS (SELECT 1 FROM entity_refs WHERE kind='organization' AND organization_id='00000000-0000-4000-8000-000000000001');
INSERT INTO entity_refs(id,organization_id,kind)
SELECT '20100000-0000-4000-8000-0000000000a2','00000000-0000-4000-8000-000000000002','organization'
WHERE NOT EXISTS (SELECT 1 FROM entity_refs WHERE kind='organization' AND organization_id='00000000-0000-4000-8000-000000000002');
INSERT INTO entity_refs(id,operation_id,kind)
SELECT '20100000-0000-4000-8000-0000000000a3','00000000-0000-4000-8000-000000000004','operation'
WHERE NOT EXISTS (SELECT 1 FROM entity_refs WHERE kind='operation' AND operation_id='00000000-0000-4000-8000-000000000004');

-- 1 teacher, 2 teacher not assigned to the class, 3 registrar,
-- 4 administrator, 5 registrar elsewhere, 6 learner on the teacher's roster,
-- 7 learner not on it, 8 assistant with the teacher role.
INSERT INTO persons(id,given_name,family_name,status)
SELECT ('20100000-0000-4000-8000-00000000000'||n)::uuid,'Person '||n,'Completion','active' FROM generate_series(1,8) n;
INSERT INTO accounts(id,status)
SELECT ('20100000-0000-4000-8000-00000000001'||n)::uuid,'active' FROM generate_series(1,8) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
SELECT ('20100000-0000-4000-8000-00000000002'||n)::uuid,('20100000-0000-4000-8000-00000000001'||n)::uuid,
  ('20100000-0000-4000-8000-00000000000'||n)::uuid,'self',now()-interval '1 hour' FROM generate_series(1,8) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
SELECT ('20100000-0000-4000-8000-00000000003'||n)::uuid,('20100000-0000-4000-8000-00000000001'||n)::uuid,'completion-'||n,
  now()+interval '1 hour',('20100000-0000-4000-8000-00000000000'||n)::uuid,('20100000-0000-4000-8000-00000000002'||n)::uuid,
  now(),now(),'password' FROM generate_series(1,8) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,grant_kind,mode,valid_from)
SELECT gen_random_uuid(),id,account_id,actor_person_id,self_grant_id,'self','self',now()
FROM auth_sessions WHERE token_digest LIKE 'completion-%';
SELECT becomuna_auth.ensure_role('teacher','Teacher');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT ('20100000-0000-4000-8000-00000000004'||v.n)::uuid,('20100000-0000-4000-8000-00000000000'||v.n)::uuid,
  becomuna_auth.staff_role(v.role,v.kind),e.id,now()-interval '1 hour'
FROM (VALUES
  (1,'teacher','operation','00000000-0000-4000-8000-000000000004'::uuid),
  (2,'teacher','operation','00000000-0000-4000-8000-000000000004'),
  (3,'registrar','organization','00000000-0000-4000-8000-000000000001'),
  (4,'organization_administrator','organization','00000000-0000-4000-8000-000000000001'),
  (5,'registrar','organization','00000000-0000-4000-8000-000000000002'),
  (8,'teacher','operation','00000000-0000-4000-8000-000000000004')
) AS v(n,role,kind,target)
JOIN entity_refs e ON e.kind=v.kind AND coalesce(e.organization_id,e.operation_id)=v.target;
SELECT becomuna_auth.ensure_role_permission(r.id,'read_learner') FROM roles r WHERE r.code='teacher';

INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity,starts_at) VALUES
 ('20100000-0000-4000-8000-000000000050','00000000-0000-4000-8000-000000000009','Completion practice','active','self_paced',10,now()-interval '1 day');
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES
 (gen_random_uuid(),'20100000-0000-4000-8000-000000000050','20100000-0000-4000-8000-000000000001','teacher',now()-interval '1 hour'),
 (gen_random_uuid(),'20100000-0000-4000-8000-000000000050','20100000-0000-4000-8000-000000000008','assistant',now()-interval '1 hour');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at)
SELECT ('20100000-0000-4000-8000-00000000005'||n)::uuid,('20100000-0000-4000-8000-00000000000'||n)::uuid,
  '00000000-0000-4000-8000-000000000009','active',now()-interval '1 day' FROM generate_series(6,7) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,ends_at,deployment_id,operation_id)
SELECT ('20100000-0000-4000-8000-00000000006'||n)::uuid,'20100000-0000-4000-8000-000000000050',
  ('20100000-0000-4000-8000-00000000005'||n)::uuid,('20100000-0000-4000-8000-00000000000'||n)::uuid,'active','noncredit',
  now()-interval '1 day',CASE n WHEN 6 THEN date_trunc('day',now())+interval '30 days' END,
  '00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000004' FROM generate_series(6,7) n;
INSERT INTO consent_scopes(id,controller_id,purpose,policy_version) VALUES
 ('20100000-0000-4000-8000-000000000070','00000000-0000-4000-8000-000000000001','instruction','v1');
INSERT INTO consents(id,subject_id,actor_id,purpose,policy_revision,decision,recorded_at,is_current,consent_scope_id) VALUES
 ('20100000-0000-4000-8000-000000000071','20100000-0000-4000-8000-000000000006','20100000-0000-4000-8000-000000000006',
  'instruction','v1','granted',now()-interval '1 hour',true,'20100000-0000-4000-8000-000000000070');
INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,consent_id,valid_from,valid_to)
SELECT gen_random_uuid(),'20100000-0000-4000-8000-000000000006',ra.person_id,ra.scope_id,ra.id,p.id,
  '20100000-0000-4000-8000-000000000006','instruction','consent','20100000-0000-4000-8000-000000000071',now()-interval '1 hour',now()+interval '1 day'
FROM role_assignments ra, permissions p
WHERE ra.id IN ('20100000-0000-4000-8000-000000000041','20100000-0000-4000-8000-000000000042','20100000-0000-4000-8000-000000000048')
  AND p.code='read_learner';

-- A course of two activities, adopted by the class.
INSERT INTO courses(id,publisher_id,title) VALUES ('20100000-0000-4000-8000-000000000080','00000000-0000-4000-8000-000000000001','Completion course');
INSERT INTO course_versions(id,course_id,revision,title,state,published_at) VALUES
 ('20100000-0000-4000-8000-000000000081','20100000-0000-4000-8000-000000000080',1,'Completion course','published',now()-interval '1 day');
INSERT INTO course_units(id,course_version_id,title,position) VALUES ('20100000-0000-4000-8000-000000000082','20100000-0000-4000-8000-000000000081','Unit',1);
INSERT INTO lessons(id,unit_id,title,position) VALUES ('20100000-0000-4000-8000-000000000083','20100000-0000-4000-8000-000000000082','Lesson',1);
INSERT INTO activities(id,lesson_id,title,kind,position,configuration) VALUES
 ('20100000-0000-4000-8000-000000000084','20100000-0000-4000-8000-000000000083','First','reading',1,'{}'),
 ('20100000-0000-4000-8000-000000000085','20100000-0000-4000-8000-000000000083','Second','exercise',2,'{}');
INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from) VALUES
 ('20100000-0000-4000-8000-000000000086','00000000-0000-4000-8000-000000000004','20100000-0000-4000-8000-000000000081','20100000-0000-4000-8000-000000000003',now()-interval '1 day');
INSERT INTO class_curriculum_adoptions(id,class_id,adoption_id,valid_from) VALUES
 ('20100000-0000-4000-8000-000000000087','20100000-0000-4000-8000-000000000050','20100000-0000-4000-8000-000000000086',now()-interval '1 day');
INSERT INTO learning_requirements(id,offering_version_id,required_course_version_id,rule) VALUES
 ('20100000-0000-4000-8000-000000000088','00000000-0000-4000-8000-000000000008','20100000-0000-4000-8000-000000000081','{"title":"Finish the course"}');
INSERT INTO learner_requirement_assignments(id,enrollment_id,requirement_id,state) VALUES
 ('20100000-0000-4000-8000-000000000089','20100000-0000-4000-8000-000000000056','20100000-0000-4000-8000-000000000088','assigned');
INSERT INTO completion_policy_versions(id,owner_id,code,revision,requires_course_completion,requires_verified_time,rules,state) VALUES
 ('20100000-0000-4000-8000-000000000090','00000000-0000-4000-8000-000000000001','completion-course',1,false,false,'{}','published'),
 ('20100000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000001','completion-course',2,true,false,'{}','published'),
 ('20100000-0000-4000-8000-000000000092','00000000-0000-4000-8000-000000000001','completion-graded',1,false,false,'{"requiresFinalGrade":true}','published');
-- What the first activity alone allowed before 0201.
INSERT INTO activity_completions(id,class_enrollment_id,activity_id,completed_at,basis)
VALUES (gen_random_uuid(),'20100000-0000-4000-8000-000000000066','20100000-0000-4000-8000-000000000084',now(),'{}');

-- Acts as person n and expects a refusal with this message.
CREATE FUNCTION pg_temp.refused(n integer, command text, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('becomuna.actor_person_id','20100000-0000-4000-8000-00000000000'||n,true);
  BEGIN
    EXECUTE command USING ('20100000-0000-4000-8000-00000000003'||n)::uuid,'completion-'||n;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%'||expected||'%' THEN RAISE; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'person % was allowed: %',n,command;
END $$;
CREATE FUNCTION pg_temp.done(n integer, command text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('becomuna.actor_person_id','20100000-0000-4000-8000-00000000000'||n,true);
  EXECUTE command USING ('20100000-0000-4000-8000-00000000003'||n)::uuid,'completion-'||n;
END $$;
DO $temp$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO becomuna_app',(SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END $temp$;
GRANT EXECUTE ON FUNCTION pg_temp.refused(integer,text,text), pg_temp.done(integer,text) TO becomuna_app;
SET LOCAL ROLE becomuna_app;

-- Policy: registrars and administrators choose it, teachers do not.
DO $policy$
DECLARE adopt text := $q$SELECT * FROM becomuna_auth.adopt_class_completion_policy($1,$2,'20100000-0000-4000-8000-0000000000%s',
    '20100000-0000-4000-8000-000000000050','20100000-0000-4000-8000-000000000091',now()-interval '%s minutes')$q$;
BEGIN
  PERFORM pg_temp.refused(1,format(adopt,'b1',30),'not authorized');
  PERFORM pg_temp.refused(5,format(adopt,'b1',30),'not authorized');
  PERFORM pg_temp.refused(6,format(adopt,'b1',30),'not authorized');
  PERFORM pg_temp.done(3,format(adopt,'b1',30));
  PERFORM pg_temp.done(4,format(adopt,'b2',20));
  PERFORM set_config('becomuna.actor_person_id','20100000-0000-4000-8000-000000000004',true);
  IF (SELECT array_agg(code||' '||revision ORDER BY code) FROM becomuna_auth.class_completion_policy_options('20100000-0000-4000-8000-000000000050')
      WHERE code LIKE 'completion-%') IS DISTINCT FROM ARRAY['completion-course 2','completion-graded 1'] THEN
    RAISE EXCEPTION 'policy options are not the latest published revisions'; END IF;
  PERFORM set_config('becomuna.actor_person_id','20100000-0000-4000-8000-000000000001',true);
  IF (SELECT count(*) FROM becomuna_auth.class_completion_policy_options('20100000-0000-4000-8000-000000000050'))<>0 THEN
    RAISE EXCEPTION 'a teacher read the policy options'; END IF;
END $policy$;

-- Reads: teachers see their roster only; nobody without authority sees a row.
DO $reads$
DECLARE v record; n integer; learners integer; seen text;
BEGIN
  FOR v IN SELECT * FROM (VALUES (1,'record',1),(2,NULL,0),(3,'manage',2),(4,'manage',2),(5,NULL,0),(6,NULL,0),(8,NULL,0)) AS x(person,authority,learners) LOOP
    PERFORM set_config('becomuna.actor_person_id','20100000-0000-4000-8000-00000000000'||v.person,true);
    SELECT s.authority INTO seen FROM becomuna_auth.class_completion_settings('20100000-0000-4000-8000-000000000050') s;
    IF seen IS DISTINCT FROM v.authority THEN RAISE EXCEPTION 'person % authority: %',v.person,seen; END IF;
    SELECT count(*) INTO learners FROM becomuna_auth.class_completion_learners('20100000-0000-4000-8000-000000000050');
    IF learners<>v.learners THEN RAISE EXCEPTION 'person % saw % learners',v.person,learners; END IF;
  END LOOP;
  PERFORM set_config('becomuna.actor_person_id','20100000-0000-4000-8000-000000000001',true);
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.class_completion_learners('20100000-0000-4000-8000-000000000050')
      WHERE activity_count=2 AND completed_activity_count=1 AND missing=ARRAY['activities'] AND outcome_id IS NULL) THEN
    RAISE EXCEPTION 'unfinished activities are not reported'; END IF;
END $reads$;

SELECT pg_temp.refused(1,$q$SELECT * FROM becomuna_auth.record_class_completion($1,$2,'20100000-0000-4000-8000-000000000066',
  '20100000-0000-4000-8000-0000000000c1','20100000-0000-4000-8000-000000000091','{}')$q$,'course completion evidence unmet');
RESET ROLE;
INSERT INTO activity_completions(id,class_enrollment_id,activity_id,completed_at,basis)
VALUES (gen_random_uuid(),'20100000-0000-4000-8000-000000000066','20100000-0000-4000-8000-000000000085',now(),'{}');
SET LOCAL ROLE becomuna_app;

DO $record$
DECLARE record text := $q$SELECT * FROM becomuna_auth.record_class_completion($1,$2,'20100000-0000-4000-8000-0000000000%s',
    '20100000-0000-4000-8000-0000000000%s','20100000-0000-4000-8000-000000000091','%s')$q$;
  reverse text := $q$SELECT * FROM becomuna_auth.reverse_class_completion($1,$2,'20100000-0000-4000-8000-000000000066',
    '20100000-0000-4000-8000-0000000000%s','20100000-0000-4000-8000-0000000000%s',%L)$q$;
BEGIN
  -- Refused: a teacher of another class, an assistant, a registrar elsewhere,
  -- the learner, a learner off the roster, and result details from a teacher.
  PERFORM pg_temp.refused(2,format(record,'66','c1','{}'),'not authorized');
  PERFORM pg_temp.refused(8,format(record,'66','c1','{}'),'not authorized');
  PERFORM pg_temp.refused(5,format(record,'66','c1','{}'),'not authorized');
  PERFORM pg_temp.refused(6,format(record,'66','c1','{}'),'not authorized');
  PERFORM pg_temp.refused(1,format(record,'67','c1','{}'),'not authorized');
  PERFORM pg_temp.refused(1,format(record,'66','c1','{"competencyVersionId":"x"}'),'not authorized');
  PERFORM pg_temp.done(1,format(record,'66','c1','{}'));
  PERFORM pg_temp.done(1,format(record,'66','c1','{}'));
  -- A teacher neither decides again nor undoes.
  PERFORM pg_temp.refused(1,format(record,'66','c2','{}'),'needs an active enrollment');
  PERFORM pg_temp.refused(1,format(reverse,'c1','d1','Wrong learner'),'not authorized');
  PERFORM pg_temp.refused(5,format(reverse,'c1','d1','Wrong learner'),'not authorized');
  PERFORM pg_temp.refused(3,format(reverse,'c1','d1','   '),'reason required');
END $record$;
RESET ROLE;
DO $recorded$ BEGIN
  IF (SELECT state FROM class_enrollments WHERE id='20100000-0000-4000-8000-000000000066')<>'completed'
    OR (SELECT count(*) FROM class_outcome_evidence WHERE outcome_id='20100000-0000-4000-8000-0000000000c1')<>2
    OR (SELECT state FROM learner_requirement_assignments WHERE id='20100000-0000-4000-8000-000000000089')<>'satisfied' THEN
    RAISE EXCEPTION 'completion was not recorded in full'; END IF;
END $recorded$;

-- A current certificate blocks undoing; a revoked one does not.
INSERT INTO credential_definitions(id,issuer_id,title) VALUES ('20100000-0000-4000-8000-0000000000e0','00000000-0000-4000-8000-000000000001','Completion certificate');
INSERT INTO credential_versions(id,definition_id,revision,requires_completion,requirements,state,award_kind,award_class_id,award_author_id,award_approver_id)
VALUES ('20100000-0000-4000-8000-0000000000e1','20100000-0000-4000-8000-0000000000e0',1,true,'{}','published','completion_certificate',
  '20100000-0000-4000-8000-000000000050','20100000-0000-4000-8000-000000000001','20100000-0000-4000-8000-000000000003');
INSERT INTO credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,issuer_id,verification_code)
VALUES ('20100000-0000-4000-8000-0000000000e2','20100000-0000-4000-8000-0000000000e1','20100000-0000-4000-8000-000000000006',
  '20100000-0000-4000-8000-000000000003',now(),'{}','00000000-0000-4000-8000-000000000001','completion-scenario');
INSERT INTO credential_outcome_evidence(id,issuance_id,outcome_id)
VALUES (gen_random_uuid(),'20100000-0000-4000-8000-0000000000e2','20100000-0000-4000-8000-0000000000c1');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.refused(3,$q$SELECT * FROM becomuna_auth.reverse_class_completion($1,$2,'20100000-0000-4000-8000-000000000066',
  '20100000-0000-4000-8000-0000000000c1','20100000-0000-4000-8000-0000000000d1','Wrong learner')$q$,'award must be revoked first');
RESET ROLE;
UPDATE credential_issuances SET revoked_at=now(),revoked_by='20100000-0000-4000-8000-000000000003',revocation_reason='Mistake'
WHERE id='20100000-0000-4000-8000-0000000000e2';
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.done(4,$q$SELECT * FROM becomuna_auth.reverse_class_completion($1,$2,'20100000-0000-4000-8000-000000000066',
  '20100000-0000-4000-8000-0000000000c1','20100000-0000-4000-8000-0000000000d1',' Wrong learner ')$q$);
SELECT pg_temp.done(4,$q$SELECT * FROM becomuna_auth.reverse_class_completion($1,$2,'20100000-0000-4000-8000-000000000066',
  '20100000-0000-4000-8000-0000000000c1','20100000-0000-4000-8000-0000000000d1','Wrong learner')$q$);
SELECT pg_temp.refused(3,$q$SELECT * FROM becomuna_auth.reverse_class_completion($1,$2,'20100000-0000-4000-8000-000000000066',
  '20100000-0000-4000-8000-0000000000c1','20100000-0000-4000-8000-0000000000d2','Again')$q$,'revision conflict');
DO $reason$ BEGIN
  PERFORM set_config('becomuna.actor_person_id','20100000-0000-4000-8000-000000000003',true);
  IF (SELECT reversal_reason FROM becomuna_auth.class_completion_learners('20100000-0000-4000-8000-000000000050')
      WHERE class_enrollment_id='20100000-0000-4000-8000-000000000066') IS DISTINCT FROM 'Wrong learner' THEN
    RAISE EXCEPTION 'a registrar does not see why it was undone'; END IF;
  PERFORM set_config('becomuna.actor_person_id','20100000-0000-4000-8000-000000000001',true);
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.class_completion_learners('20100000-0000-4000-8000-000000000050')
      WHERE reversed_at IS NOT NULL AND reversal_reason IS NULL AND missing='{}') THEN
    RAISE EXCEPTION 'the reason reached a teacher, or the undo did not'; END IF;
END $reason$;
RESET ROLE;
DO $reversed$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM class_enrollments WHERE id='20100000-0000-4000-8000-000000000066' AND state='active'
      AND ends_at=date_trunc('day',now())+interval '30 days') THEN RAISE EXCEPTION 'the enrollment was not reopened as it was'; END IF;
  IF (SELECT is_current FROM class_outcomes WHERE id='20100000-0000-4000-8000-0000000000c1') THEN RAISE EXCEPTION 'the undone completion is current'; END IF;
  IF NOT EXISTS (SELECT 1 FROM learner_requirement_assignments WHERE id='20100000-0000-4000-8000-000000000089' AND state='assigned' AND outcome_id IS NULL)
    THEN RAISE EXCEPTION 'the requirement stayed met'; END IF;
  IF (SELECT count(*) FROM class_completion_reversals WHERE outcome_id='20100000-0000-4000-8000-0000000000c1')<>1
    OR (SELECT count(*) FROM audit_events WHERE action='class_completion.reverse' AND object_id='20100000-0000-4000-8000-0000000000c1')<>1
    THEN RAISE EXCEPTION 'the reversal record is wrong'; END IF;
END $reversed$;

-- Recording again follows the undone completion.
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.done(1,$q$SELECT * FROM becomuna_auth.record_class_completion($1,$2,'20100000-0000-4000-8000-000000000066',
  '20100000-0000-4000-8000-0000000000c3','20100000-0000-4000-8000-000000000091','{}')$q$);
-- A policy may need a final grade.
SELECT pg_temp.done(3,$q$SELECT * FROM becomuna_auth.adopt_class_completion_policy($1,$2,'20100000-0000-4000-8000-0000000000b3',
  '20100000-0000-4000-8000-000000000050','20100000-0000-4000-8000-000000000092',now()-interval '10 minutes')$q$);
SELECT pg_temp.refused(3,$q$SELECT * FROM becomuna_auth.record_class_completion($1,$2,'20100000-0000-4000-8000-000000000067',
  '20100000-0000-4000-8000-0000000000c4','20100000-0000-4000-8000-000000000092','{}')$q$,'final grade unmet');
RESET ROLE;
DO $final$ BEGIN
  IF (SELECT supersedes_id FROM class_outcomes WHERE id='20100000-0000-4000-8000-0000000000c3' AND is_current)
    IS DISTINCT FROM '20100000-0000-4000-8000-0000000000c1'::uuid THEN RAISE EXCEPTION 'the new completion lost its history'; END IF;
END $final$;
INSERT INTO class_grade_checkpoints(id,class_id,code,title,kind) VALUES
 ('20100000-0000-4000-8000-0000000000f0','20100000-0000-4000-8000-000000000050','final','Final','final');
INSERT INTO grading_policies(id,owner_id,name) VALUES ('20100000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-000000000001','Completion grades');
INSERT INTO grading_policy_versions(id,policy_id,revision,rules,state) VALUES ('20100000-0000-4000-8000-0000000000f2','20100000-0000-4000-8000-0000000000f1',1,'{}','published');
INSERT INTO class_outcomes(id,class_enrollment_id,class_id,kind,result,policy_version_id,actor_id,decided_at,grade_checkpoint_id) VALUES
 ('20100000-0000-4000-8000-0000000000f3','20100000-0000-4000-8000-000000000067','20100000-0000-4000-8000-000000000050','grade','{"letter":"A"}',
  '20100000-0000-4000-8000-0000000000f2','20100000-0000-4000-8000-000000000001',now(),'20100000-0000-4000-8000-0000000000f0');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.done(3,$q$SELECT * FROM becomuna_auth.record_class_completion($1,$2,'20100000-0000-4000-8000-000000000067',
  '20100000-0000-4000-8000-0000000000c4','20100000-0000-4000-8000-000000000092','{}')$q$);
RESET ROLE;
DO $grants$ BEGIN
  IF has_table_privilege('becomuna_app','class_completion_reversals','SELECT')
    OR has_function_privilege('public','becomuna_auth.reverse_class_completion(uuid,text,uuid,uuid,uuid,text)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.class_completion_authority(uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.staff_role(text,text)','EXECUTE')
    THEN RAISE EXCEPTION 'execute privilege mismatch'; END IF;
END $grants$;
ROLLBACK;
