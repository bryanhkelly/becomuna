-- WS-GRADEBOOK slice 1 acceptance on the synthetic core fixture. Everything a
-- teacher, learner or administrator does runs as the restricted application
-- role. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'gradebook acceptance requires a disposable test database';
  END IF;
END $guard$;

-- Prerequisites: people with sessions, a learner grant and one past-due
-- assignment, which publishing cannot create because its due time has passed.
CREATE FUNCTION pg_temp.gradebook_actor(p_label text, p_permissions text[], p_person uuid DEFAULT NULL)
RETURNS TABLE(person_id uuid, session_id uuid, assignment_id uuid) LANGUAGE plpgsql AS $$
DECLARE person uuid:=coalesce(p_person,gen_random_uuid()); acct uuid:=gen_random_uuid(); self_grant uuid:=gen_random_uuid();
 sess uuid:=gen_random_uuid(); role_id uuid:=gen_random_uuid(); held uuid:=gen_random_uuid(); wanted text; perm uuid;
BEGIN
 IF p_person IS NULL THEN INSERT INTO persons(id,given_name,family_name,status) VALUES(person,'Synthetic',p_label,'active'); END IF;
 IF cardinality(p_permissions)>0 THEN
  INSERT INTO roles(id,code,name) VALUES(role_id,'gradebook_'||role_id,'Gradebook acceptance');
  FOREACH wanted IN ARRAY p_permissions LOOP
   INSERT INTO permissions AS p(id,code) VALUES(gen_random_uuid(),wanted) ON CONFLICT ON CONSTRAINT permissions_code_key DO NOTHING;
   SELECT p.id INTO STRICT perm FROM permissions p WHERE p.code=wanted;
   INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_id,perm);
  END LOOP;
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  VALUES(held,person,role_id,'00000000-0000-4000-8000-0000000000a4',now()-interval '1 hour');
 END IF;
 INSERT INTO accounts(id,status) VALUES(acct,'active');
 INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
 VALUES(self_grant,acct,person,'self',now()-interval '1 hour');
 INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,
  authenticated_at,last_activity_at,authentication_method)
 VALUES(sess,acct,p_label,now()+interval '1 hour',person,self_grant,now()-interval '1 minute',now(),'password');
 INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES(gen_random_uuid(),sess,acct,person,self_grant,'self','self',now()-interval '1 minute');
 RETURN QUERY SELECT person,sess,held;
END $$;
CREATE TEMP TABLE gradebook_fixture(kind text PRIMARY KEY, person_id uuid, session_id uuid, assignment_id uuid);
INSERT INTO gradebook_fixture SELECT 'teacher',* FROM pg_temp.gradebook_actor('gb-teacher',ARRAY['write_gradebook','read_gradebook']);
INSERT INTO gradebook_fixture SELECT 'outsider',* FROM pg_temp.gradebook_actor('gb-outsider',ARRAY['write_gradebook','read_gradebook']);
INSERT INTO gradebook_fixture SELECT 'learner',* FROM pg_temp.gradebook_actor('gb-learner',ARRAY[]::text[],'00000000-0000-4000-8000-00000000000b');
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from)
SELECT gen_random_uuid(),'00000000-0000-4000-8000-000000000010',person_id,'teacher',now()-interval '1 hour'
FROM gradebook_fixture WHERE kind='teacher';
INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,consent_id,valid_from,valid_to)
SELECT gen_random_uuid(),'00000000-0000-4000-8000-00000000000b',f.person_id,'00000000-0000-4000-8000-0000000000a4',f.assignment_id,p.id,
 '00000000-0000-4000-8000-00000000000b','instruction','consent','00000000-0000-4000-8000-0000000000a9',now()-interval '1 hour',now()+interval '1 day'
FROM gradebook_fixture f,permissions p WHERE f.kind='teacher' AND p.code IN ('write_gradebook','read_gradebook');
INSERT INTO assignments(id,class_id,title,state) VALUES('6b000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000010','Essay','published');
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,due_at,published_at)
VALUES('6b000000-0000-4000-8000-000000000002','6b000000-0000-4000-8000-000000000001',1,'Write',now()-interval '3 days',now()-interval '9 days');
INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id)
VALUES('6b000000-0000-4000-8000-000000000003','6b000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000012');
INSERT INTO gradebook_items(id,class_id,assignment_id,administration_key,title,category,max_points)
VALUES('6b000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000010','6b000000-0000-4000-8000-000000000001','none','Essay','assignment',100);
INSERT INTO evaluations(id,item_id,administration_key,class_enrollment_id,class_id)
VALUES('6b000000-0000-4000-8000-000000000005','6b000000-0000-4000-8000-000000000004','none','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000010');
GRANT SELECT ON gradebook_fixture TO becomuna_app;

SET LOCAL TRANSACTION ISOLATION LEVEL READ COMMITTED;
SET LOCAL ROLE becomuna_app;
DO $scenario$
DECLARE
 op uuid:='00000000-0000-4000-8000-000000000004'; cls uuid:='00000000-0000-4000-8000-000000000010';
 ce uuid:='00000000-0000-4000-8000-000000000012'; learner uuid:='00000000-0000-4000-8000-00000000000b';
 essay uuid:='6b000000-0000-4000-8000-000000000004';
 paper uuid:='6b000000-0000-4000-8000-000000000010'; talk uuid:='6b000000-0000-4000-8000-000000000011';
 r1 uuid:='6b000000-0000-4000-8000-000000000020';
 pass_bands jsonb:='[{"label":"Pass","minPercent":70},{"label":"Not yet","minPercent":0}]';
 starts timestamptz:=now()-interval '30 days'; ends timestamptz:=now()-interval '1 hour';
 tea uuid; tea_p uuid; out_s uuid; out_p uuid; checkpoint uuid; row_ record; g record; scenario record; n integer:=0;
BEGIN
 SELECT session_id,person_id INTO STRICT tea,tea_p FROM gradebook_fixture WHERE kind='teacher';
 SELECT session_id,person_id INTO STRICT out_s,out_p FROM gradebook_fixture WHERE kind='outsider';
 PERFORM set_config('becomuna.workspace_organization_id','00000000-0000-4000-8000-000000000001',true);
 PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);

 -- Someone who does not teach the class can neither add nor read.
 PERFORM set_config('becomuna.actor_person_id',out_p::text,true);
 BEGIN PERFORM becomuna_auth.create_gradebook_item(out_s,'gb-outsider',cls,paper,'Paper test','offline_work',50,now()-interval '2 days');
  RAISE EXCEPTION 'outsider added an item'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL)) OR EXISTS(SELECT 1 FROM becomuna_auth.staff_class_current_grades(cls,50,NULL))
  OR EXISTS(SELECT 1 FROM becomuna_auth.class_result_setup(cls)) THEN RAISE EXCEPTION 'outsider read the gradebook'; END IF;

 -- A paper test and a talk, with no online submission.
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 PERFORM becomuna_auth.create_gradebook_item(tea,'gb-teacher',cls,paper,'Paper test','offline_work',50,date_trunc('hour',now())-interval '2 days');
 PERFORM becomuna_auth.create_gradebook_item(tea,'gb-teacher',cls,paper,'Paper test','offline_work',50,date_trunc('hour',now())-interval '2 days');
 BEGIN PERFORM becomuna_auth.create_gradebook_item(tea,'gb-teacher',cls,paper,'Paper test','offline_work',60,date_trunc('hour',now())-interval '2 days');
  RAISE EXCEPTION 'changed item replay accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM becomuna_auth.create_gradebook_item(tea,'gb-teacher',cls,talk,'Talk','presentation',50,date_trunc('hour',now())-interval '2 days');
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ce,gen_random_uuid(),r1,0,'scored',40,'Good',NULL,false);
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ce,gen_random_uuid(),r1,0,'scored',40,'Good',NULL,false);
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ce,gen_random_uuid(),r1,0,'scored',41,'Good',NULL,false);
  RAISE EXCEPTION 'changed result replay accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ce,gen_random_uuid(),gen_random_uuid(),1,'scored',51,NULL,'Recount',false);
  RAISE EXCEPTION 'score above the maximum accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ce,gen_random_uuid(),gen_random_uuid(),1,'scored',45,NULL,NULL,false);
  RAISE EXCEPTION 'correction without a reason accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ce,gen_random_uuid(),gen_random_uuid(),0,'scored',45,NULL,'Recount',false);
  RAISE EXCEPTION 'stale correction accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,talk,ce,gen_random_uuid(),gen_random_uuid(),0,'excused',NULL,NULL,NULL,false);
  RAISE EXCEPTION 'excused without a reason'; EXCEPTION WHEN check_violation THEN NULL; END;

 -- An unreleased score is the teacher's only. Released, the learner sees it.
 -- The core fixture already holds one released 90 of 100.
 SELECT * INTO g FROM becomuna_auth.staff_class_current_grades(cls,50,NULL) x WHERE x.class_enrollment_id=ce;
 IF g.percentage IS DISTINCT FROM 86.67 OR g.waiting_count<>1 OR g.missing_count<>1 THEN RAISE EXCEPTION 'staff current grade %',g; END IF;
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 SELECT * INTO g FROM becomuna_auth.learner_class_current_grade(learner,cls);
 IF g.percentage IS DISTINCT FROM 90.00 OR g.scored_count<>1 THEN RAISE EXCEPTION 'unreleased score reached the learner %',g; END IF;
 PERFORM set_config('becomuna.actor_person_id',out_p::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.learner_class_current_grade(learner,cls)) THEN RAISE EXCEPTION 'outsider read a current grade'; END IF;
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 PERFORM becomuna_auth.release_grade(tea,'gb-teacher',r1);
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,talk,ce,gen_random_uuid(),gen_random_uuid(),0,'excused',NULL,NULL,'Family emergency',false);
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 SELECT * INTO g FROM becomuna_auth.learner_class_current_grade(learner,cls);
 IF g.percentage IS DISTINCT FROM 86.67 OR g.excused_count<>1 OR g.final_label IS NOT NULL THEN RAISE EXCEPTION 'learner current grade %',g; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_item_results(cls,paper,50,NULL)) THEN RAISE EXCEPTION 'learner read staff results'; END IF;

 -- The essay is three days late with nothing handed in. The same facts under
 -- each choice for missing work: 40 of 50 scored, essay worth 100. The core
 -- fixture's graded item has no due date, so it blocks unless left out.
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 FOR scenario IN SELECT * FROM (VALUES
   ('{"missing":"zero"}'::jsonb,NULL::numeric,'due_date_required'),
   ('{"missing":"block","undated":"exclude"}',NULL,'not_graded'),
   ('{"missing":"zero","undated":"exclude"}',26.666667,NULL),
   ('{"missing":"percent","missingPercent":50,"undated":"exclude"}',60,NULL),
   ('{"missing":"exclude","undated":"exclude"}',80,NULL),
   ('{"missing":"zero","missingGraceDays":7,"undated":"exclude"}',NULL,'not_graded'),
   ('{"missing":"zero","missingGraceDays":7,"ungraded":"exclude","undated":"exclude"}',80,NULL)) v(settings,pct,blocker) LOOP
  n:=n+1;
  checkpoint:=becomuna_auth.configure_class_result(tea,'gb-teacher',cls,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
   ('6b000000-0000-4000-8000-0000000001'||lpad(n::text,2,'0'))::uuid,gen_random_uuid(),gen_random_uuid(),'Course result',pass_bands,starts,ends,scenario.settings);
  SELECT * INTO STRICT row_ FROM becomuna_auth.preview_teacher_period_grades(tea,'gb-teacher',cls,checkpoint,50,NULL);
  IF (row_.result->>'percentage')::numeric IS DISTINCT FROM scenario.pct
   OR row_.blockers->0->>'reason' IS DISTINCT FROM scenario.blocker
   OR (scenario.pct IS NOT NULL AND jsonb_array_length(row_.result->'adjustments')<>2) THEN
   RAISE EXCEPTION 'policy % gave %',scenario.settings,row_; END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.class_result_setup(cls) s WHERE s.title='Course result' AND s.settings->>'missingGraceDays'='7' AND NOT s.finalized AND NOT s.institution_managed)
 THEN RAISE EXCEPTION 'class result setup readback failed'; END IF;
 BEGIN PERFORM becomuna_auth.configure_class_result(tea,'gb-teacher',cls,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
   gen_random_uuid(),gen_random_uuid(),'Course result',pass_bands,starts,ends,'{"missing":"percent"}');
  RAISE EXCEPTION 'percent without a value accepted'; EXCEPTION WHEN check_violation THEN NULL; END;

 -- The teacher overrides the automatic result for this learner.
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,essay,ce,gen_random_uuid(),gen_random_uuid(),0,'ungraded',NULL,NULL,'Clear',false);
  RAISE EXCEPTION 'cleared nothing'; EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,essay,ce,gen_random_uuid(),gen_random_uuid(),0,'missing',NULL,NULL,NULL,false);
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,essay,ce,gen_random_uuid(),gen_random_uuid(),1,'scored',80,NULL,'Handed in on paper',true);
 PERFORM becomuna_auth.configure_class_result(tea,'gb-teacher',cls,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'6b000000-0000-4000-8000-000000000150',
   gen_random_uuid(),gen_random_uuid(),'Course result',pass_bands,starts,ends,'{"missing":"zero","undated":"exclude"}');
END $scenario$;
RESET ROLE;
-- Finalizing needs a serializable transaction, so the wanted state is checked
-- here and the command itself in the API suite.
DO $$
DECLARE e record;
BEGIN
 SELECT * INTO STRICT e FROM becomuna_auth.period_grade_evidence('00000000-0000-4000-8000-000000000010',
  (SELECT id FROM class_grade_checkpoints WHERE class_id='00000000-0000-4000-8000-000000000010' AND code='class-result'),'00000000-0000-4000-8000-000000000012');
 IF e.grade_result->>'grade' IS DISTINCT FROM 'Pass' OR (e.grade_result->>'percentage')::numeric<>80
  OR e.grade_result->'adjustments'->0->>'treatment' IS DISTINCT FROM 'undated_left_out' OR jsonb_array_length(e.grade_result->'adjustments')<>1 OR jsonb_array_length(e.blockers)<>0 OR cardinality(e.pins)<>3 THEN
  RAISE EXCEPTION 'class result evidence %',e; END IF;
 IF has_function_privilege('becomuna_app','becomuna_auth.class_current_grade(uuid,boolean)','EXECUTE')
  OR has_function_privilege('becomuna_app','becomuna_auth.period_grade_evidence(uuid,uuid,uuid)','EXECUTE')
  OR has_table_privilege('becomuna_app','gradebook_default_revisions','SELECT')
  OR has_function_privilege('public','becomuna_auth.record_gradebook_result(uuid,text,uuid,uuid,uuid,uuid,uuid,integer,text,numeric,text,text,boolean)','EXECUTE') THEN
  RAISE EXCEPTION 'gradebook privileges too wide'; END IF;
 -- A policy recorded before these settings existed keeps its meaning.
 IF becomuna_auth.complete_grading_settings('{"method":"total_points","missing":"block","excused":"exclude"}')
  IS DISTINCT FROM '{"method":"total_points","missing":"block","missingGraceDays":0,"ungraded":"block","undated":"block","excused":"exclude"}'::jsonb
  OR becomuna_auth.complete_grading_settings('{"missing":"nothing"}') IS NOT NULL
  OR becomuna_auth.complete_grading_settings('{"surprise":1}') IS NOT NULL
  OR becomuna_auth.complete_grading_settings('{"missing":null}') IS NOT NULL THEN RAISE EXCEPTION 'grading settings validation'; END IF;
 -- An organization's locked default is what every new policy gets.
 INSERT INTO gradebook_default_revisions(id,organization_id,revision,settings,locked,set_by)
 VALUES(gen_random_uuid(),'00000000-0000-4000-8000-000000000001',1,becomuna_auth.complete_grading_settings('{"missing":"percent","missingPercent":50}'),true,'00000000-0000-4000-8000-00000000000b');
 IF becomuna_auth.resolve_grading_settings('00000000-0000-4000-8000-000000000001',NULL)->>'missingPercent'<>'50' THEN RAISE EXCEPTION 'default not applied'; END IF;
 BEGIN PERFORM becomuna_auth.resolve_grading_settings('00000000-0000-4000-8000-000000000001','{"missing":"zero"}');
  RAISE EXCEPTION 'locked default overridden'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%locked%' THEN RAISE; END IF; END;
 UPDATE gradebook_default_revisions SET locked=false;
 IF becomuna_auth.resolve_grading_settings('00000000-0000-4000-8000-000000000001','{"missing":"zero"}') ? 'missingPercent' THEN RAISE EXCEPTION 'class choice kept a stale percent'; END IF;
END $$;
ROLLBACK;
\echo 'gradebook basics passed (rolled back)'
