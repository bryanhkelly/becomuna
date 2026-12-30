-- Corrections acceptance on the synthetic core fixture: joining late, changing
-- published work, removing it, and comments on what was handed in. Everything
-- a teacher or learner does runs as the restricted application role. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'corrections acceptance requires a disposable test database';
  END IF;
END $guard$;

-- People, a class and one past-due essay, as in gradebook_basics.sql.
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
INSERT INTO gradebook_fixture SELECT 'late',* FROM pg_temp.gradebook_actor('gb-late',ARRAY[]::text[],'00000000-0000-4000-8000-000000000014');
GRANT SELECT ON gradebook_fixture TO becomuna_app;
UPDATE classes SET capacity=30 WHERE id='00000000-0000-4000-8000-000000000010';
INSERT INTO consents SELECT (jsonb_populate_record(c,'{"id":"6d000000-0000-4000-8000-0000000000a9","person_id":"00000000-0000-4000-8000-000000000014","subject_id":"00000000-0000-4000-8000-000000000014","granted_by":"00000000-0000-4000-8000-000000000014"}')).*
FROM consents c WHERE c.id='00000000-0000-4000-8000-0000000000a9';
INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,consent_id,valid_from,valid_to)
SELECT gen_random_uuid(),'00000000-0000-4000-8000-000000000014',f.person_id,'00000000-0000-4000-8000-0000000000a4',f.assignment_id,p.id,
 '00000000-0000-4000-8000-000000000014','instruction','consent','6d000000-0000-4000-8000-0000000000a9',now()-interval '1 hour',now()+interval '1 day'
FROM gradebook_fixture f,permissions p WHERE f.kind='teacher' AND p.code IN ('write_gradebook','read_gradebook');

SET LOCAL TRANSACTION ISOLATION LEVEL READ COMMITTED;
CREATE FUNCTION pg_temp.act_as(p_kind text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE f record;
BEGIN
 SELECT * INTO STRICT f FROM gradebook_fixture WHERE kind=p_kind;
 PERFORM set_config('becomuna.workspace_organization_id','00000000-0000-4000-8000-000000000001',true),
  set_config('becomuna.workspace_operation_ids','00000000-0000-4000-8000-000000000004',true),
  set_config('becomuna.workspace_organization_wide','false',true),set_config('becomuna.actor_person_id',f.person_id::text,true);
 RETURN f.session_id;
END $$;

-- An open assignment for everyone, one for chosen learners, and the fixture's
-- past-due essay made one for everyone.
SET LOCAL ROLE becomuna_app;
DO $publish$
DECLARE cls uuid:='00000000-0000-4000-8000-000000000010'; ada uuid:='00000000-0000-4000-8000-000000000012'; tea uuid:=pg_temp.act_as('teacher'); n integer;
BEGIN
 FOR n IN 1..2 LOOP
  PERFORM becomuna_auth.create_assignment(tea,'gb-teacher',cls,('6d000000-0000-4000-8000-00000000001'||n)::uuid,('6d000000-0000-4000-8000-00000000002'||n)::uuid,'Report '||n,'Write it',now()+interval '7 days');
  PERFORM becomuna_auth.publish_assignment(tea,'gb-teacher',('6d000000-0000-4000-8000-00000000001'||n)::uuid,('6d000000-0000-4000-8000-00000000002'||n)::uuid,('6d000000-0000-4000-8000-00000000003'||n)::uuid,20,
   jsonb_build_array(jsonb_build_object('recipientId','6d000000-0000-4000-8000-00000000004'||n,'classEnrollmentId',ada,'evaluationId','6d000000-0000-4000-8000-00000000005'||n)));
 END LOOP;
 PERFORM becomuna_auth.set_assignment_for_everyone(tea,'gb-teacher','6d000000-0000-4000-8000-000000000011',true);
 PERFORM becomuna_auth.set_assignment_for_everyone(tea,'gb-teacher','6b000000-0000-4000-8000-000000000001',true);
 PERFORM pg_temp.act_as('learner');
 BEGIN PERFORM becomuna_auth.set_assignment_for_everyone((SELECT session_id FROM gradebook_fixture WHERE kind='learner'),'gb-learner','6d000000-0000-4000-8000-000000000012',true);
  RAISE EXCEPTION 'learner chose who receives work'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $publish$;
RESET ROLE;

-- Publishing stamps the wall clock, which is after this one transaction began.
UPDATE assignment_revisions SET published_at=now() WHERE published_at>now();
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
VALUES('6d000000-0000-4000-8000-000000000060','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000018',
 '00000000-0000-4000-8000-000000000014','active','noncredit',now()-interval '1 minute','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000004');
INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES('6d000000-0000-4000-8000-000000000070','00000000-0000-4000-8000-000000000001','fixture/report','application/pdf',encode(sha256(convert_to('published-work-fixture','UTF8')),'hex'),'restricted');

SET LOCAL ROLE becomuna_app;
DO $scenario$
DECLARE
 cls uuid:='00000000-0000-4000-8000-000000000010'; ada uuid:='00000000-0000-4000-8000-000000000012'; late uuid:='6d000000-0000-4000-8000-000000000060';
 one uuid:='6d000000-0000-4000-8000-000000000011'; two uuid:='6d000000-0000-4000-8000-000000000012'; item_one uuid:='6d000000-0000-4000-8000-000000000031';
 essay uuid:='6b000000-0000-4000-8000-000000000001'; essay_item uuid:='6b000000-0000-4000-8000-000000000004'; paper uuid:='6d000000-0000-4000-8000-000000000080';
 ada_p uuid:='00000000-0000-4000-8000-00000000000b'; late_p uuid:='00000000-0000-4000-8000-000000000014';
 soon timestamptz:=now()+interval '9 days'; held timestamptz:=date_trunc('second',now()-interval '1 day'); tea uuid; out_s uuid; learner_s uuid; g record; r record; seen text[]; shown jsonb; n uuid;
BEGIN
 -- Joining: the open assignment for everyone arrives, the past-due one and the
 -- one for chosen learners do not, and nothing counts as missing.
 PERFORM pg_temp.act_as('late');
 seen:=ARRAY(SELECT title FROM becomuna_auth.my_assignments(cls,50,NULL) ORDER BY 1);
 IF seen<>ARRAY['Report 1'] THEN RAISE EXCEPTION 'late learner received %',seen; END IF;
 SELECT * INTO g FROM becomuna_auth.learner_class_current_grade(late_p,cls);
 IF g.missing_count<>0 THEN RAISE EXCEPTION 'late learner is missing work %',g; END IF;
 tea:=pg_temp.act_as('teacher');
 IF ARRAY(SELECT class_enrollment_id FROM becomuna_auth.staff_learners_without_assignment(cls,two,50,NULL))<>ARRAY[late]
  OR EXISTS(SELECT 1 FROM becomuna_auth.staff_learners_without_assignment(cls,one,50,NULL)) THEN RAISE EXCEPTION 'learners without the assignment'; END IF;
 PERFORM becomuna_auth.give_assignment_to_learner(tea,'gb-teacher',cls,two,late,NULL,NULL,NULL);
 PERFORM becomuna_auth.give_assignment_to_learner(tea,'gb-teacher',cls,two,late,NULL,NULL,NULL);
 BEGIN PERFORM becomuna_auth.give_assignment_to_learner(tea,'gb-teacher',cls,essay,late,gen_random_uuid(),'Welcome',NULL);
  RAISE EXCEPTION 'past-due work given without a date'; EXCEPTION WHEN check_violation THEN NULL; END;
 n:=gen_random_uuid();
 PERFORM becomuna_auth.give_assignment_to_learner(tea,'gb-teacher',cls,essay,late,n,'Welcome',soon);
 PERFORM becomuna_auth.give_assignment_to_learner(tea,'gb-teacher',cls,essay,late,n,'Welcome',soon);
 out_s:=pg_temp.act_as('outsider');
 BEGIN PERFORM becomuna_auth.give_assignment_to_learner(out_s,'gb-outsider',cls,two,late,NULL,NULL,NULL);
  RAISE EXCEPTION 'outsider gave work'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT 1 FROM becomuna_auth.staff_learners_without_assignment(cls,two,50,NULL)) THEN RAISE EXCEPTION 'outsider listed learners'; END IF;
 learner_s:=pg_temp.act_as('late');
 IF (SELECT count(*) FROM becomuna_auth.my_assignments(cls,50,NULL))<>3 OR NOT (SELECT open FROM becomuna_auth.my_assignment_reopening(essay)) THEN RAISE EXCEPTION 'given work'; END IF;
 IF (SELECT missing_count FROM becomuna_auth.learner_class_current_grade(late_p,cls))<>0 THEN RAISE EXCEPTION 'given work is missing'; END IF;

 -- Ada hands in the first report, then the teacher corrects it.
 learner_s:=pg_temp.act_as('learner');
 PERFORM becomuna_auth.submit_assignment(learner_s,'gb-learner','6d000000-0000-4000-8000-000000000041','6d000000-0000-4000-8000-000000000090','6d000000-0000-4000-8000-000000000091','{"text":"Ice melts 🧊 in the sun"}');
 tea:=pg_temp.act_as('teacher');
 PERFORM becomuna_auth.grade_submission(tea,'gb-teacher','6d000000-0000-4000-8000-000000000051','6d000000-0000-4000-8000-000000000091',gen_random_uuid(),0,18,'Good',NULL);
 n:=gen_random_uuid();
 IF becomuna_auth.correct_published_assignment(tea,'gb-teacher',one,n,1,'Report one','Write two pages',soon,25)<>2
  OR becomuna_auth.correct_published_assignment(tea,'gb-teacher',one,n,1,'Report one','Write two pages',soon,25)<>2 THEN RAISE EXCEPTION 'correction revision'; END IF;
 BEGIN PERFORM becomuna_auth.correct_published_assignment(tea,'gb-teacher',one,gen_random_uuid(),1,'Report','Stale',soon,25);
  RAISE EXCEPTION 'stale correction accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM becomuna_auth.correct_published_assignment(tea,'gb-teacher',one,gen_random_uuid(),2,'Report','Late',now()-interval '1 day',25);
  RAISE EXCEPTION 'past due date accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM becomuna_auth.correct_published_assignment(tea,'gb-teacher',one,gen_random_uuid(),2,'Report','Fewer',soon,17);
  RAISE EXCEPTION 'points below a recorded score accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 SELECT * INTO STRICT r FROM becomuna_auth.staff_class_assignments(cls,50,NULL) x WHERE x.assignment_id=one;
 IF (r.title,r.revision,r.max_points,r.for_everyone,r.item_id) IS DISTINCT FROM ('Report one',2,25::numeric,true,item_one) THEN RAISE EXCEPTION 'corrected assignment %',r; END IF;
 SELECT * INTO STRICT r FROM becomuna_auth.class_submissions(cls,50,NULL) x WHERE x.assignment_id=one;
 IF r.points<>18 OR r.expected_head<>1 THEN RAISE EXCEPTION 'submission after correction %',r; END IF;
 PERFORM pg_temp.act_as('outsider');
 BEGIN PERFORM becomuna_auth.correct_published_assignment(out_s,'gb-outsider',one,gen_random_uuid(),2,'Mine','Mine',soon,25);
  RAISE EXCEPTION 'outsider corrected work'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- Comments stay with the teacher until the grade is released.
 PERFORM pg_temp.act_as('teacher');
 n:=gen_random_uuid();
 PERFORM becomuna_auth.comment_on_submission(tea,'gb-teacher',cls,'6d000000-0000-4000-8000-000000000091',n,'{"kind":"text","start":10,"end":12,"quote":"🧊"}',' Nice ');
 PERFORM becomuna_auth.comment_on_submission(tea,'gb-teacher',cls,'6d000000-0000-4000-8000-000000000091',n,'{"kind":"text","start":10,"end":12,"quote":"🧊"}','Nice');
 FOR shown IN SELECT * FROM jsonb_array_elements('[{"kind":"text","start":0,"end":3,"quote":"not there"},{"kind":"text","start":3,"end":3,"quote":"Ice"},{"kind":"text","start":"0","end":3,"quote":"Ice"},{"kind":"file","assetId":"6d000000-0000-4000-8000-000000000070"},{"kind":"other"},{"kind":"text","start":0,"end":3,"quote":"Ice","more":1},{}]') LOOP
  BEGIN PERFORM becomuna_auth.comment_on_submission(tea,'gb-teacher',cls,'6d000000-0000-4000-8000-000000000091',gen_random_uuid(),shown,'x');
   RAISE EXCEPTION 'comment accepted on %',shown; EXCEPTION WHEN check_violation THEN NULL; END;
 END LOOP;
 IF (SELECT count(*) FROM becomuna_auth.staff_submission_comments(cls,'6d000000-0000-4000-8000-000000000091',50,NULL) x WHERE x.own AND NOT x.shown AND x.comment='Nice')<>1 THEN RAISE EXCEPTION 'staff comments'; END IF;
 PERFORM pg_temp.act_as('learner');
 IF EXISTS(SELECT 1 FROM becomuna_auth.learner_submission_comments(ada_p,cls,50,NULL)) THEN RAISE EXCEPTION 'comment shown before release'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.staff_submission_comments(cls,'6d000000-0000-4000-8000-000000000091',50,NULL)) THEN RAISE EXCEPTION 'learner read staff comments'; END IF;
 BEGIN PERFORM becomuna_auth.comment_on_submission(learner_s,'gb-learner',cls,'6d000000-0000-4000-8000-000000000091',gen_random_uuid(),'{"kind":"text","start":0,"end":3,"quote":"Ice"}','x');
  RAISE EXCEPTION 'learner commented'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM pg_temp.act_as('teacher');
 PERFORM becomuna_auth.release_grade(tea,'gb-teacher',(SELECT x.releasable_grade_revision_id FROM becomuna_auth.staff_submission_review(cls,50,NULL) x WHERE x.assignment_id=one));
 PERFORM pg_temp.act_as('learner');
 IF (SELECT count(*) FROM becomuna_auth.learner_submission_comments(ada_p,cls,50,NULL) x WHERE x.assignment_id=one AND x.anchor->>'quote'='🧊')<>1 THEN RAISE EXCEPTION 'released comment'; END IF;
 PERFORM pg_temp.act_as('late');
 IF EXISTS(SELECT 1 FROM becomuna_auth.learner_submission_comments(ada_p,cls,50,NULL)) THEN RAISE EXCEPTION 'another learner read comments'; END IF;
 PERFORM pg_temp.act_as('teacher');
 PERFORM becomuna_auth.remove_submission_comment(tea,'gb-teacher',cls,n);
 PERFORM pg_temp.act_as('learner');
 IF EXISTS(SELECT 1 FROM becomuna_auth.learner_submission_comments(ada_p,cls,50,NULL)) THEN RAISE EXCEPTION 'removed comment shown'; END IF;

 -- Offline work is corrected, removed and put back with its result.
 PERFORM pg_temp.act_as('teacher');
 PERFORM becomuna_auth.create_gradebook_item(tea,'gb-teacher',cls,paper,'Papr test','offline_work',50,held);
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ada,NULL,gen_random_uuid(),gen_random_uuid(),0,'scored',10,NULL,NULL,true);
 shown:=jsonb_build_object('title','Papr test','maxPoints','50','countsAt',held);
 PERFORM becomuna_auth.correct_gradebook_item(tea,'gb-teacher',cls,paper,'Paper test',40,held,shown);
 PERFORM becomuna_auth.correct_gradebook_item(tea,'gb-teacher',cls,paper,'Paper test',40,held,shown);
 BEGIN PERFORM becomuna_auth.correct_gradebook_item(tea,'gb-teacher',cls,paper,'Other',40,held,shown);
  RAISE EXCEPTION 'stale item correction accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM becomuna_auth.correct_gradebook_item(tea,'gb-teacher',cls,paper,'Paper test',9,held,shown||'{"title":"Paper test","maxPoints":"40"}');
  RAISE EXCEPTION 'points below a score accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM becomuna_auth.correct_gradebook_item(tea,'gb-teacher',cls,item_one,'Paper test',9,held,shown);
  RAISE EXCEPTION 'assignment corrected as offline work'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO g FROM becomuna_auth.staff_class_current_grades(cls,50,NULL) x WHERE x.class_enrollment_id=ada;
 PERFORM becomuna_auth.set_graded_work_removed(tea,'gb-teacher',cls,paper,true);
 PERFORM becomuna_auth.set_graded_work_removed(tea,'gb-teacher',cls,paper,true);
 SELECT * INTO r FROM becomuna_auth.staff_class_current_grades(cls,50,NULL) x WHERE x.class_enrollment_id=ada;
 IF g.possible_points-r.possible_points<>40 OR EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL) x WHERE x.item_id=paper)
  OR (SELECT count(*) FROM becomuna_auth.staff_removed_work(cls,50,NULL) x WHERE x.item_id=paper AND x.recorded=1)<>1 THEN RAISE EXCEPTION 'removed item % %',g,r; END IF;
 BEGIN PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ada,NULL,gen_random_uuid(),gen_random_uuid(),1,'scored',11,NULL,'x',true);
  RAISE EXCEPTION 'removed work graded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM pg_temp.act_as('learner');
 IF EXISTS(SELECT 1 FROM becomuna_auth.released_gradebook(ada_p,cls,50,NULL) x WHERE x.item_id=paper) THEN RAISE EXCEPTION 'learner sees removed work'; END IF;
 PERFORM pg_temp.act_as('teacher');
 PERFORM becomuna_auth.set_graded_work_removed(tea,'gb-teacher',cls,paper,false);
 SELECT * INTO r FROM becomuna_auth.staff_class_current_grades(cls,50,NULL) x WHERE x.class_enrollment_id=ada;
 IF r IS DISTINCT FROM g THEN RAISE EXCEPTION 'restored item % %',g,r; END IF;

 -- The essay recorded as missing opens again when its date moves; removed, it
 -- leaves the learner's list, and it returns with everything it had.
 PERFORM becomuna_auth.record_missing_work(tea,'gb-teacher','6b000000-0000-4000-8000-000000000005',gen_random_uuid(),0,NULL);
 PERFORM becomuna_auth.correct_published_assignment(tea,'gb-teacher',essay,gen_random_uuid(),1,'Essay','Write',soon,100);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_item_results(cls,essay_item,50,NULL) x WHERE x.class_enrollment_id=ada AND x.disposition='ungraded')
  THEN RAISE EXCEPTION 'missing mark after a new due date'; END IF;
 PERFORM becomuna_auth.set_graded_work_removed(tea,'gb-teacher',cls,essay_item,true);
 PERFORM pg_temp.act_as('learner');
 IF EXISTS(SELECT 1 FROM becomuna_auth.my_assignments(cls,50,NULL) x WHERE x.assignment_id=essay) OR EXISTS(SELECT 1 FROM becomuna_auth.my_assignment_recipient_by_id(essay)) THEN RAISE EXCEPTION 'withdrawn assignment listed'; END IF;
 BEGIN PERFORM becomuna_auth.submit_assignment(learner_s,'gb-learner','6b000000-0000-4000-8000-000000000003',gen_random_uuid(),gen_random_uuid(),'{"text":"x"}');
  RAISE EXCEPTION 'withdrawn assignment accepted work'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM pg_temp.act_as('teacher');
 PERFORM becomuna_auth.set_graded_work_removed(tea,'gb-teacher',cls,essay_item,false);
 PERFORM pg_temp.act_as('learner');
 PERFORM becomuna_auth.submit_assignment(learner_s,'gb-learner','6b000000-0000-4000-8000-000000000003',gen_random_uuid(),gen_random_uuid(),'{"text":"x"}');
 PERFORM pg_temp.act_as('outsider');
 BEGIN PERFORM becomuna_auth.set_graded_work_removed(out_s,'gb-outsider',cls,paper,true);
  RAISE EXCEPTION 'outsider removed work'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT 1 FROM becomuna_auth.staff_removed_work(cls,50,NULL)) THEN RAISE EXCEPTION 'outsider read removed work'; END IF;

 -- Saved comments are the teacher's own.
 PERFORM pg_temp.act_as('teacher'); n:=gen_random_uuid();
 PERFORM becomuna_auth.save_teacher_comment(tea,'gb-teacher',n,'Show your working'); PERFORM becomuna_auth.save_teacher_comment(tea,'gb-teacher',n,'Show your working');
 IF becomuna_auth.save_teacher_comment(tea,'gb-teacher',gen_random_uuid(),' Show your working ')<>n OR (SELECT count(*) FROM becomuna_auth.my_teacher_comments())<>1 THEN RAISE EXCEPTION 'saved comment repeated'; END IF;
 PERFORM pg_temp.act_as('learner');
 IF EXISTS(SELECT 1 FROM becomuna_auth.my_teacher_comments()) THEN RAISE EXCEPTION 'someone else reads saved comments'; END IF;
 BEGIN PERFORM becomuna_auth.save_teacher_comment(learner_s,'gb-learner',gen_random_uuid(),'x'); RAISE EXCEPTION 'learner saved a comment'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM becomuna_auth.remove_teacher_comment(learner_s,'gb-learner',n);
 PERFORM pg_temp.act_as('teacher');
 IF (SELECT count(*) FROM becomuna_auth.my_teacher_comments())<>1 THEN RAISE EXCEPTION 'someone else removed a saved comment'; END IF;
 PERFORM becomuna_auth.remove_teacher_comment(tea,'gb-teacher',n);
 IF EXISTS(SELECT 1 FROM becomuna_auth.my_teacher_comments()) THEN RAISE EXCEPTION 'saved comment kept'; END IF;
 BEGIN PERFORM 1 FROM teacher_saved_comments; RAISE EXCEPTION 'table is readable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $scenario$;
RESET ROLE;

-- A comment on a page of a file the learner handed in.
INSERT INTO submission_assets(id,revision_id,asset_id) VALUES(gen_random_uuid(),'6d000000-0000-4000-8000-000000000091','6d000000-0000-4000-8000-000000000070');
SET LOCAL ROLE becomuna_app;
DO $file$
DECLARE tea uuid:=pg_temp.act_as('teacher'); page jsonb;
BEGIN
 PERFORM becomuna_auth.comment_on_submission(tea,'gb-teacher','00000000-0000-4000-8000-000000000010','6d000000-0000-4000-8000-000000000091',gen_random_uuid(),'{"kind":"file","assetId":"6d000000-0000-4000-8000-000000000070","page":2}','See here');
 FOR page IN SELECT * FROM jsonb_array_elements('[0,1.5,"2",null,10001]') LOOP
  BEGIN PERFORM becomuna_auth.comment_on_submission(tea,'gb-teacher','00000000-0000-4000-8000-000000000010','6d000000-0000-4000-8000-000000000091',gen_random_uuid(),jsonb_build_object('kind','file','assetId','6d000000-0000-4000-8000-000000000070','page',page),'x');
   RAISE EXCEPTION 'page % accepted',page; EXCEPTION WHEN check_violation THEN NULL; END;
 END LOOP;
END $file$;
RESET ROLE;
DO $$
BEGIN
 IF (SELECT count(*) FROM audit_events WHERE action='assignment.corrected')<>2 OR (SELECT count(*) FROM audit_events WHERE action='assignment.learner_added')<>2
  OR (SELECT count(*) FROM audit_events WHERE action IN ('gradebook.item_removed','gradebook.item_restored'))<>4 THEN RAISE EXCEPTION 'changes are not audited once each'; END IF;
 IF has_function_privilege('becomuna_app','becomuna_auth.give_assignment(uuid,uuid)','EXECUTE')
  OR has_function_privilege('becomuna_app','becomuna_auth.give_open_assignments(uuid,uuid)','EXECUTE')
  OR has_function_privilege('public','becomuna_auth.set_graded_work_removed(uuid,text,uuid,uuid,boolean)','EXECUTE')
  OR has_function_privilege('public','becomuna_auth.staff_class_assignments(uuid,integer,uuid)','EXECUTE') THEN RAISE EXCEPTION 'corrections privileges too wide'; END IF;
END $$;
ROLLBACK;
