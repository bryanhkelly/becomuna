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
INSERT INTO gradebook_fixture SELECT 'registrar',* FROM pg_temp.gradebook_actor('gb-registrar',ARRAY['issue_academic_record']);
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
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ce,NULL,gen_random_uuid(),r1,0,'scored',40,'Good',NULL,false);
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ce,NULL,gen_random_uuid(),r1,0,'scored',40,'Good',NULL,false);
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ce,NULL,gen_random_uuid(),r1,0,'scored',41,'Good',NULL,false);
  RAISE EXCEPTION 'changed result replay accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ce,NULL,gen_random_uuid(),gen_random_uuid(),1,'scored',51,NULL,'Recount',false);
  RAISE EXCEPTION 'score above the maximum accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ce,NULL,gen_random_uuid(),gen_random_uuid(),1,'scored',45,NULL,NULL,false);
  RAISE EXCEPTION 'correction without a reason accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ce,NULL,gen_random_uuid(),gen_random_uuid(),0,'scored',45,NULL,'Recount',false);
  RAISE EXCEPTION 'stale correction accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,talk,ce,NULL,gen_random_uuid(),gen_random_uuid(),0,'excused',NULL,NULL,NULL,false);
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
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,talk,ce,NULL,gen_random_uuid(),gen_random_uuid(),0,'excused',NULL,NULL,'Family emergency',false);
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 SELECT * INTO g FROM becomuna_auth.learner_class_current_grade(learner,cls);
 IF g.percentage IS DISTINCT FROM 86.67 OR g.excused_count<>1 OR g.final_label IS NOT NULL THEN RAISE EXCEPTION 'learner current grade %',g; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_item_results(cls,paper,50,NULL)) THEN RAISE EXCEPTION 'learner read staff results'; END IF;
 -- The learner sees why a released result has no score, and an outsider nothing.
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.released_gradebook(learner,cls,50,NULL) x WHERE x.item_id=talk AND x.points IS NULL AND x.disposition='excused')
  OR NOT EXISTS(SELECT 1 FROM becomuna_auth.released_gradebook(learner,cls,50,NULL) x WHERE x.item_id=paper AND x.points=40 AND x.disposition='scored')
  OR (SELECT count(*) FROM becomuna_auth.released_gradebook(learner,cls,50,NULL))<>(SELECT count(*) FROM becomuna_auth.authorized_class_gradebook(learner,cls,50,NULL))
 THEN RAISE EXCEPTION 'released gradebook status'; END IF;
 PERFORM set_config('becomuna.actor_person_id',out_p::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.released_gradebook(learner,cls,50,NULL)) THEN RAISE EXCEPTION 'outsider read released results'; END IF;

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
  -- The learner's list names the essay whenever their count includes it.
  PERFORM set_config('becomuna.actor_person_id',learner::text,true);
  SELECT * INTO g FROM becomuna_auth.learner_class_current_grade(learner,cls);
  IF (SELECT count(*) FROM becomuna_auth.learner_unrecorded_missing_work(learner,cls,50,NULL))<>g.missing_count
   OR g.missing_count<>(CASE WHEN scenario.settings ? 'missingGraceDays' THEN 0 ELSE 1 END)
   OR EXISTS(SELECT 1 FROM becomuna_auth.learner_unrecorded_missing_work(learner,cls,50,NULL) m
     WHERE (m.work_id,m.kind,m.title,m.max_points,m.counts_as) IS DISTINCT FROM (essay,'assignment','Essay',100::numeric,scenario.settings->>'missing')
      OR m.counts_percent IS DISTINCT FROM (scenario.settings->>'missingPercent')::numeric OR m.due_at IS NULL)
   OR EXISTS(SELECT 1 FROM becomuna_auth.learner_unrecorded_missing_work(learner,cls,50,essay)) THEN
   RAISE EXCEPTION 'missing work under % does not match the count %',scenario.settings,g; END IF;
  PERFORM set_config('becomuna.actor_person_id',out_p::text,true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.learner_unrecorded_missing_work(learner,cls,50,NULL)) THEN RAISE EXCEPTION 'outsider read missing work'; END IF;
  PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.class_result_setup(cls) s WHERE s.title='Course result' AND s.settings->>'missingGraceDays'='7' AND NOT s.finalized AND NOT s.institution_managed)
 THEN RAISE EXCEPTION 'class result setup readback failed'; END IF;
 BEGIN PERFORM becomuna_auth.configure_class_result(tea,'gb-teacher',cls,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
   gen_random_uuid(),gen_random_uuid(),'Course result',pass_bands,starts,ends,'{"missing":"percent"}');
  RAISE EXCEPTION 'percent without a value accepted'; EXCEPTION WHEN check_violation THEN NULL; END;

 -- The teacher overrides the automatic result for this learner.
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,essay,ce,NULL,gen_random_uuid(),gen_random_uuid(),0,'ungraded',NULL,NULL,'Clear',false);
  RAISE EXCEPTION 'cleared nothing'; EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,essay,ce,NULL,gen_random_uuid(),gen_random_uuid(),0,'missing',NULL,NULL,NULL,false);
 -- Recorded, it is a released result and leaves the list; the count stays.
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 SELECT * INTO g FROM becomuna_auth.learner_class_current_grade(learner,cls);
 IF g.missing_count<>1 OR EXISTS(SELECT 1 FROM becomuna_auth.learner_unrecorded_missing_work(learner,cls,50,NULL)) THEN RAISE EXCEPTION 'recorded missing work listed twice %',g; END IF;
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,essay,ce,NULL,gen_random_uuid(),gen_random_uuid(),1,'scored',80,NULL,'Handed in on paper',true);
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
  OR has_function_privilege('public','becomuna_auth.record_gradebook_result(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,integer,text,numeric,text,text,boolean)','EXECUTE') THEN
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
 IF becomuna_auth.resolve_grading_settings('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005',NULL)->>'missingPercent'<>'50' THEN RAISE EXCEPTION 'default not applied'; END IF;
 BEGIN PERFORM becomuna_auth.resolve_grading_settings('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005','{"missing":"zero"}');
  RAISE EXCEPTION 'locked default overridden'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%locked%' THEN RAISE; END IF; END;
 UPDATE gradebook_default_revisions SET locked=false;
 IF becomuna_auth.resolve_grading_settings('00000000-0000-4000-8000-000000000001',NULL,'{"missing":"zero"}') ? 'missingPercent' THEN RAISE EXCEPTION 'class choice kept a stale percent'; END IF;
 -- A program's own settings come next, for that organization and program only.
 -- The organization's lock overrides them, and clearing them follows it again.
 INSERT INTO gradebook_default_revisions(id,organization_id,program_id,revision,settings,locked,set_by)
 VALUES(gen_random_uuid(),'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005',1,becomuna_auth.complete_grading_settings('{"missing":"exclude"}'),true,'00000000-0000-4000-8000-00000000000b');
 IF becomuna_auth.class_program('00000000-0000-4000-8000-000000000010') IS DISTINCT FROM '00000000-0000-4000-8000-000000000005'
  OR becomuna_auth.resolve_grading_settings('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005',NULL)->>'missing'<>'exclude'
  OR becomuna_auth.resolve_grading_settings('00000000-0000-4000-8000-000000000001',gen_random_uuid(),NULL)->>'missing'<>'percent' THEN RAISE EXCEPTION 'program default not applied'; END IF;
 BEGIN PERFORM becomuna_auth.resolve_grading_settings('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005','{"missing":"zero"}');
  RAISE EXCEPTION 'locked program default overridden'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%locked by the program%' THEN RAISE; END IF; END;
 UPDATE gradebook_default_revisions SET locked=true WHERE program_id IS NULL;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.effective_gradebook_defaults('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005') d
  WHERE d.locked AND d.source='organization' AND d.settings->>'missing'='percent') THEN RAISE EXCEPTION 'organization lock did not override the program'; END IF;
 UPDATE gradebook_default_revisions SET locked=false WHERE program_id IS NULL;
 INSERT INTO gradebook_default_revisions(id,organization_id,program_id,revision,settings,locked,set_by)
 VALUES(gen_random_uuid(),'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005',2,NULL,false,'00000000-0000-4000-8000-00000000000b');
 IF becomuna_auth.resolve_grading_settings('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005',NULL)->>'missing'<>'percent' THEN RAISE EXCEPTION 'cleared program default still applies'; END IF;
END $$;

-- An online test worth 30 that closed two days ago and nobody took. It has no
-- gradebook item, so it is named by its administration.
INSERT INTO assessments(id,owner_id,title) VALUES('6b000000-0000-4000-8000-000000000200','00000000-0000-4000-8000-000000000001','Quiz');
INSERT INTO assessment_versions(id,assessment_id,revision,configuration,state,published_at)
VALUES('6b000000-0000-4000-8000-000000000201','6b000000-0000-4000-8000-000000000200',1,'{"title":"Quiz"}','published',now());
INSERT INTO item_banks(id,owner_id,name) VALUES('6b000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000001','Quiz bank');
INSERT INTO assessment_items(id,bank_id,kind) VALUES('6b000000-0000-4000-8000-000000000203','6b000000-0000-4000-8000-000000000202','single_choice');
INSERT INTO item_versions(id,item_id,revision,prompt,max_points,state) VALUES
 ('6b000000-0000-4000-8000-000000000204','6b000000-0000-4000-8000-000000000203',1,'{"text":"One"}',10,'published'),
 ('6b000000-0000-4000-8000-000000000205','6b000000-0000-4000-8000-000000000203',2,'{"text":"Two"}',20,'published');
INSERT INTO assessment_version_items(id,assessment_version_id,item_version_id,position) VALUES
 (gen_random_uuid(),'6b000000-0000-4000-8000-000000000201','6b000000-0000-4000-8000-000000000204',1),
 (gen_random_uuid(),'6b000000-0000-4000-8000-000000000201','6b000000-0000-4000-8000-000000000205',2);
INSERT INTO assessment_administrations(id,assessment_version_id,class_id,opens_at,closes_at,state,purpose)
VALUES('6b000000-0000-4000-8000-000000000206','6b000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000010',now()-interval '9 days',now()-interval '2 days','closed','assessed');
INSERT INTO capabilities(id,code,name) SELECT gen_random_uuid(),'institutional_academic_record','Academic record'
WHERE NOT EXISTS(SELECT 1 FROM capabilities WHERE code='institutional_academic_record');
INSERT INTO operation_capabilities(id,operation_id,capability_id,capability_code,enabled)
SELECT gen_random_uuid(),'00000000-0000-4000-8000-000000000004',id,code,true FROM capabilities WHERE code='institutional_academic_record'
ON CONFLICT(operation_id,capability_id) DO UPDATE SET enabled=true;
SET LOCAL ROLE becomuna_app;
-- The registrar reads back the settings each policy was given.
DO $registrar$
DECLARE reg uuid; reg_p uuid; tea uuid;
BEGIN
 SELECT session_id,person_id INTO reg,reg_p FROM gradebook_fixture WHERE kind='registrar';
 SELECT session_id INTO tea FROM gradebook_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',reg_p::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.class_period_policies_with_settings(reg,'gb-registrar','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000010',50,NULL) p
  WHERE p.name='Course result' AND p.settings->>'missing'='zero' AND p.settings->>'undated'='exclude' AND jsonb_array_length(p.bands)=2) THEN
  RAISE EXCEPTION 'policy settings readback'; END IF;
 BEGIN PERFORM * FROM becomuna_auth.class_period_policies_with_settings(tea,'gb-teacher','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000010',50,NULL);
  RAISE EXCEPTION 'teacher read the registrar list'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $registrar$;
DO $assessment$
DECLARE cls uuid:='00000000-0000-4000-8000-000000000010'; ce uuid:='00000000-0000-4000-8000-000000000012';
 quiz uuid:='6b000000-0000-4000-8000-000000000206'; item uuid:='6b000000-0000-4000-8000-000000000207';
 r1 uuid:='6b000000-0000-4000-8000-000000000208'; ev uuid:='6b000000-0000-4000-8000-000000000209';
 bands jsonb:='[{"label":"Pass","minPercent":70},{"label":"Not yet","minPercent":0}]'; starts timestamptz:=now()-interval '30 days'; ends timestamptz:=now()-interval '1 hour';
 tea uuid; tea_p uuid; out_s uuid; out_p uuid; checkpoint uuid; row_ record; g record; scenario record; n integer:=60;
BEGIN
 SELECT session_id,person_id INTO tea,tea_p FROM gradebook_fixture WHERE kind='teacher';
 SELECT session_id,person_id INTO out_s,out_p FROM gradebook_fixture WHERE kind='outsider';
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL) i WHERE i.item_id=quiz AND i.source='assessment' AND i.max_points=30 AND i.learners>=1 AND i.recorded=0)
  OR NOT EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_item_results(cls,quiz,50,NULL) x WHERE x.class_enrollment_id=ce AND x.expected_head=0 AND NOT x.submitted)
 THEN RAISE EXCEPTION 'unscored assessment is not in the gradebook'; END IF;
 -- 120 of 150 without the quiz.
 FOR scenario IN SELECT * FROM (VALUES
   ('{"missing":"block","undated":"exclude"}'::jsonb,NULL::numeric,'not_graded'),
   ('{"missing":"zero","undated":"exclude"}',66.666667,NULL),
   ('{"missing":"zero","missingGraceDays":7,"undated":"exclude"}',NULL,'not_graded'),
   ('{"missing":"percent","missingPercent":50,"undated":"exclude"}',75,NULL)) v(settings,pct,blocker) LOOP
  n:=n+1;
  checkpoint:=becomuna_auth.configure_class_result(tea,'gb-teacher',cls,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
   ('6b000000-0000-4000-8000-0000000001'||n)::uuid,gen_random_uuid(),gen_random_uuid(),'Course result',bands,starts,ends,scenario.settings);
  SELECT * INTO STRICT row_ FROM becomuna_auth.preview_teacher_period_grades(tea,'gb-teacher',cls,checkpoint,50,NULL);
  IF (row_.result->>'percentage')::numeric IS DISTINCT FROM scenario.pct OR row_.blockers->0->>'reason' IS DISTINCT FROM scenario.blocker
   OR (scenario.blocker IS NOT NULL AND row_.blockers->0->>'title'<>'Quiz') THEN RAISE EXCEPTION 'assessment policy % gave %',scenario.settings,row_; END IF;
 END LOOP;
 -- The current grade agrees with the 75 percent above; the undated 90 of 100 is in it too.
 SELECT * INTO g FROM becomuna_auth.staff_class_current_grades(cls,50,NULL) x WHERE x.class_enrollment_id=ce;
 IF g.percentage IS DISTINCT FROM 80.36 OR g.missing_count<>1 THEN RAISE EXCEPTION 'assessment missing from the current grade %',g; END IF;
 PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.learner_unrecorded_missing_work('00000000-0000-4000-8000-00000000000b',cls,50,NULL) m
   WHERE m.work_id=quiz AND m.kind='assessment' AND m.title='Quiz' AND m.max_points=30 AND m.counts_as='percent' AND m.counts_percent=50)
  OR (SELECT count(*) FROM becomuna_auth.learner_unrecorded_missing_work('00000000-0000-4000-8000-00000000000b',cls,50,NULL))<>1 THEN RAISE EXCEPTION 'untaken assessment is not listed as missing'; END IF;
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,quiz,ce,item,ev,gen_random_uuid(),0,'scored',10,NULL,NULL,true);
  RAISE EXCEPTION 'assessment scored by hand'; EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id',out_p::text,true);
 BEGIN PERFORM becomuna_auth.record_gradebook_result(out_s,'gb-outsider',cls,quiz,ce,item,ev,gen_random_uuid(),0,'excused',NULL,NULL,'Mine',true);
  RAISE EXCEPTION 'outsider excused an assessment'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,quiz,ce,item,ev,r1,0,'excused',NULL,NULL,'Was ill',false);
 IF becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,quiz,ce,item,ev,r1,0,'excused',NULL,NULL,'Was ill',false)<>r1 THEN RAISE EXCEPTION 'excused replay'; END IF;
 SELECT * INTO STRICT row_ FROM becomuna_auth.preview_teacher_period_grades(tea,'gb-teacher',cls,checkpoint,50,NULL);
 IF (row_.result->>'percentage')::numeric IS DISTINCT FROM 80 THEN RAISE EXCEPTION 'excused assessment still counts %',row_; END IF;
 SELECT * INTO g FROM becomuna_auth.staff_class_current_grades(cls,50,NULL) x WHERE x.class_enrollment_id=ce;
 IF g.percentage IS DISTINCT FROM 84.00 OR g.missing_count<>0 OR g.excused_count<>2 THEN RAISE EXCEPTION 'excused assessment in the current grade %',g; END IF;
 -- One item and one evaluation serve every later result.
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL) i WHERE i.item_id=quiz AND i.recorded=1)
  OR EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL) i WHERE i.item_id=item) THEN RAISE EXCEPTION 'assessment listed twice'; END IF;
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,quiz,ce,item,ev,gen_random_uuid(),1,'missing',NULL,NULL,'Did not make it up',false);
END $assessment$;
RESET ROLE;
DO $$
DECLARE listed integer;
BEGIN
 -- A score still needs the accepted result behind it.
 BEGIN INSERT INTO evaluation_revisions(id,evaluation_id,class_enrollment_id,class_id,administration_key,administration_id,revision,points,state,recorded_at,disposition)
  VALUES(gen_random_uuid(),'6b000000-0000-4000-8000-000000000209','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000010',
   '6b000000-0000-4000-8000-000000000206','6b000000-0000-4000-8000-000000000206',9,10,'finalized',now(),'scored');
  RAISE EXCEPTION 'unsupported assessment score stored'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- A started attempt is never counted as missing on its own.
 IF NOT becomuna_auth.assessment_is_missing('6b000000-0000-4000-8000-000000000206','00000000-0000-4000-8000-000000000012',0) THEN RAISE EXCEPTION 'untaken assessment is not missing'; END IF;
 INSERT INTO assessment_attempts(id,administration_id,class_enrollment_id,attempt_no,state,started_at,class_id,purpose,requires_access_grant)
 VALUES(gen_random_uuid(),'6b000000-0000-4000-8000-000000000206','00000000-0000-4000-8000-000000000012',1,'started',now()-interval '3 days','00000000-0000-4000-8000-000000000010','assessed',false);
 IF becomuna_auth.assessment_is_missing('6b000000-0000-4000-8000-000000000206','00000000-0000-4000-8000-000000000012',0) THEN RAISE EXCEPTION 'started attempt counted as missing'; END IF;
 -- Work a teacher reopened is not missing until the new time has passed.
 IF NOT becomuna_auth.assigned_work_is_missing('6b000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000012',now()-interval '3 days',0) THEN RAISE EXCEPTION 'overdue work is not missing'; END IF;
 -- The teacher's list of outstanding work follows the same rule. The essay was
 -- scored above, so it is first recorded as missing.
 INSERT INTO evaluation_revisions(id,evaluation_id,class_enrollment_id,class_id,administration_key,revision,state,recorded_at,disposition)
 VALUES(gen_random_uuid(),'6b000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000010',
  'none',3,'finalized',now(),'missing');
 PERFORM set_config('becomuna.actor_person_id',(SELECT person_id::text FROM gradebook_fixture WHERE kind='teacher'),true);
 listed:=(SELECT count(*) FROM becomuna_auth.staff_outstanding_work('00000000-0000-4000-8000-000000000010',100,NULL));
 IF listed<>1 THEN RAISE EXCEPTION 'overdue work is not outstanding'; END IF;
 INSERT INTO work_reopenings(id,created_at,recipient_id,reopened_by,note,submit_by)
 VALUES('6b000000-0000-4000-8000-000000000207',now()-interval '1 day','6b000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-00000000000b','More time',now()+interval '1 day');
 IF becomuna_auth.assigned_work_is_missing('6b000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000012',now()-interval '3 days',0) THEN RAISE EXCEPTION 'reopened work counted as missing'; END IF;
 IF (SELECT count(*) FROM becomuna_auth.staff_outstanding_work('00000000-0000-4000-8000-000000000010',100,NULL))<>listed-1 THEN RAISE EXCEPTION 'reopened work is still outstanding'; END IF;
 UPDATE work_reopenings SET submit_by=now()-interval '1 hour' WHERE id='6b000000-0000-4000-8000-000000000207';
 IF NOT becomuna_auth.assigned_work_is_missing('6b000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000012',now()-interval '3 days',0) THEN RAISE EXCEPTION 'work not handed in after the new time is not missing'; END IF;
 IF (SELECT count(*) FROM becomuna_auth.staff_outstanding_work('00000000-0000-4000-8000-000000000010',100,NULL))<>listed THEN RAISE EXCEPTION 'work not handed in after the new time is not outstanding'; END IF;
END $$;
ROLLBACK;
\echo 'gradebook basics passed (rolled back)'
