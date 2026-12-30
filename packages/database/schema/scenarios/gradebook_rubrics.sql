-- Rubric acceptance on the synthetic core fixture: attaching criteria, scoring
-- on them, and what a learner sees. Everything a teacher or learner does runs
-- as the restricted application role. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'rubric acceptance requires a disposable test database';
  END IF;
END $guard$;

DO $criteria$
DECLARE bad jsonb;
BEGIN
 IF becomuna_auth.complete_rubric_criteria('[{"title":" Ideas ","description":" ","points":"60.50"},{"title":"Style","points":39.5}]')
  IS DISTINCT FROM '[{"title":"Ideas","description":null,"points":60.5},{"title":"Style","description":null,"points":39.5}]'::jsonb THEN
  RAISE EXCEPTION 'criteria were not completed'; END IF;
 FOR bad IN SELECT v FROM (VALUES ('[]'::jsonb),('{}'),('null'),(NULL),('[1]'),('[{"title":"A"}]'),('[{"title":" ","points":1}]'),
   ('[{"title":"A","points":0}]'),('[{"title":"A","points":-1}]'),('[{"title":"A","points":"x"}]'),('[{"title":"A","points":0.0000001}]'),
   ('[{"title":"A","points":1,"extra":1}]'),('[{"title":7,"points":1}]'),
   ((SELECT jsonb_agg('{"title":"A","points":1}'::jsonb) FROM generate_series(1,21)))) x(v) LOOP
  IF becomuna_auth.complete_rubric_criteria(bad) IS NOT NULL THEN RAISE EXCEPTION 'accepted %',bad; END IF;
 END LOOP;
END $criteria$;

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
INSERT INTO gradebook_fixture SELECT 'teacher',* FROM pg_temp.gradebook_actor('rb-teacher',ARRAY['write_gradebook','read_gradebook']);
INSERT INTO gradebook_fixture SELECT 'outsider',* FROM pg_temp.gradebook_actor('rb-outsider',ARRAY['write_gradebook','read_gradebook']);
INSERT INTO gradebook_fixture SELECT 'registrar',* FROM pg_temp.gradebook_actor('rb-registrar',ARRAY['issue_academic_record']);
INSERT INTO gradebook_fixture SELECT 'learner',* FROM pg_temp.gradebook_actor('rb-learner',ARRAY[]::text[],'00000000-0000-4000-8000-00000000000b');
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from)
SELECT gen_random_uuid(),'00000000-0000-4000-8000-000000000010',person_id,'teacher',now()-interval '1 hour'
FROM gradebook_fixture WHERE kind='teacher';
INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,consent_id,valid_from,valid_to)
SELECT gen_random_uuid(),'00000000-0000-4000-8000-00000000000b',f.person_id,'00000000-0000-4000-8000-0000000000a4',f.assignment_id,p.id,
 '00000000-0000-4000-8000-00000000000b','instruction','consent','00000000-0000-4000-8000-0000000000a9',now()-interval '1 hour',now()+interval '1 day'
FROM gradebook_fixture f,permissions p WHERE f.kind='teacher' AND p.code IN ('write_gradebook','read_gradebook');
INSERT INTO assignments(id,class_id,title,state) VALUES('6c000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000010','Essay','published');
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,due_at,published_at)
VALUES('6c000000-0000-4000-8000-000000000002','6c000000-0000-4000-8000-000000000001',1,'Write',now()-interval '3 days',now()-interval '9 days');
INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id)
VALUES('6c000000-0000-4000-8000-000000000003','6c000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000012');
INSERT INTO gradebook_items(id,class_id,assignment_id,administration_key,title,category,max_points)
VALUES('6c000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000010','6c000000-0000-4000-8000-000000000001','none','Essay','assignment',100);
INSERT INTO evaluations(id,item_id,administration_key,class_enrollment_id,class_id)
VALUES('6c000000-0000-4000-8000-000000000005','6c000000-0000-4000-8000-000000000004','none','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000010');
GRANT SELECT ON gradebook_fixture TO becomuna_app;

SET LOCAL TRANSACTION ISOLATION LEVEL READ COMMITTED;
SET LOCAL ROLE becomuna_app;
DO $scenario$
DECLARE
 op uuid:='00000000-0000-4000-8000-000000000004'; cls uuid:='00000000-0000-4000-8000-000000000010';
 ce uuid:='00000000-0000-4000-8000-000000000012'; learner uuid:='00000000-0000-4000-8000-00000000000b';
 essay uuid:='6c000000-0000-4000-8000-000000000004'; talk uuid:='6c000000-0000-4000-8000-000000000010';
 v1 uuid:='6c000000-0000-4000-8000-000000000030'; v2 uuid:='6c000000-0000-4000-8000-000000000031';
 v3 uuid:='6c000000-0000-4000-8000-000000000032';
 r1 uuid:='6c000000-0000-4000-8000-000000000020'; r2 uuid:='6c000000-0000-4000-8000-000000000021';
 two jsonb:='[{"title":"Content","description":"Clear main point","points":12},{"title":"Delivery","points":8}]';
 tea uuid; tea_p uuid; out_s uuid; out_p uuid; a uuid; b uuid; bad jsonb; g record; good jsonb;
BEGIN
 SELECT session_id,person_id INTO STRICT tea,tea_p FROM gradebook_fixture WHERE kind='teacher';
 SELECT session_id,person_id INTO STRICT out_s,out_p FROM gradebook_fixture WHERE kind='outsider';
 PERFORM set_config('becomuna.workspace_organization_id','00000000-0000-4000-8000-000000000001',true);
 PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 PERFORM becomuna_auth.create_gradebook_item(tea,'rb-teacher',cls,talk,'Talk','presentation',20,date_trunc('hour',now())-interval '2 days');

 -- Only the class's teacher; the points must match the work.
 PERFORM set_config('becomuna.actor_person_id',out_p::text,true);
 BEGIN PERFORM becomuna_auth.set_gradebook_item_rubric(out_s,'rb-outsider',cls,talk,v1,two);
  RAISE EXCEPTION 'outsider set a rubric'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 BEGIN PERFORM becomuna_auth.set_gradebook_item_rubric(tea,'rb-teacher',cls,essay,v1,two);
  RAISE EXCEPTION 'criteria that do not add up accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM becomuna_auth.set_gradebook_item_rubric(tea,'rb-teacher',cls,gen_random_uuid(),v1,two);
  RAISE EXCEPTION 'unknown work accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF becomuna_auth.set_gradebook_item_rubric(tea,'rb-teacher',cls,talk,v1,two)<>v1
  OR becomuna_auth.set_gradebook_item_rubric(tea,'rb-teacher',cls,talk,v1,two)<>v1
  OR becomuna_auth.set_gradebook_item_rubric(tea,'rb-teacher',cls,talk,gen_random_uuid(),two)<>v1 THEN RAISE EXCEPTION 'rubric replay'; END IF;
 BEGIN PERFORM becomuna_auth.set_gradebook_item_rubric(tea,'rb-teacher',cls,talk,v1,'[{"title":"All","points":20}]');
  RAISE EXCEPTION 'changed rubric replay accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM becomuna_auth.set_gradebook_item_rubric(tea,'rb-teacher',cls,essay,v1,'[{"title":"All","points":100}]');
  RAISE EXCEPTION 'a version of other work accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM becomuna_auth.set_gradebook_item_rubric(tea,'rb-teacher',cls,essay,v3,'[{"title":"All","points":100}]');
 SELECT * INTO STRICT g FROM becomuna_auth.staff_class_rubrics(cls,50,NULL) x WHERE x.item_id=talk;
 IF g.criteria->0->>'title'<>'Content' OR g.criteria->1->>'title'<>'Delivery' OR (g.criteria->0->>'points')::numeric<>12 THEN RAISE EXCEPTION 'rubric readback %',g; END IF;
 a:=(g.criteria->0->>'id')::uuid; b:=(g.criteria->1->>'id')::uuid;
 good:=jsonb_build_array(jsonb_build_object('criterionId',a,'points',10,'feedback','Strong'),jsonb_build_object('criterionId',b,'points',6.5));

 -- Every criterion once, within its points, adding up to the grade.
 PERFORM becomuna_auth.record_gradebook_result(tea,'rb-teacher',cls,talk,ce,NULL,gen_random_uuid(),r1,0,'scored',16.5,NULL,NULL,false);
 FOR bad IN SELECT v FROM (VALUES ('[]'::jsonb),('null'),(good-1),(jsonb_build_array(good->0,good->0)),
   (jsonb_set(good,'{0,points}','13')),(jsonb_set(good,'{0,points}','-1')),(jsonb_set(good,'{0,points}','9')),(jsonb_set(good,'{0,points}','null')),
   (jsonb_set(good,'{0,criterionId}',to_jsonb(gen_random_uuid())))) x(v) LOOP
  BEGIN PERFORM becomuna_auth.record_rubric_scores(tea,'rb-teacher',r1,bad);
   RAISE EXCEPTION 'accepted scores %',bad; EXCEPTION WHEN check_violation THEN NULL; END;
 END LOOP;
 PERFORM set_config('becomuna.actor_person_id',out_p::text,true);
 BEGIN PERFORM becomuna_auth.record_rubric_scores(out_s,'rb-outsider',r1,good);
  RAISE EXCEPTION 'outsider scored a rubric'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT 1 FROM becomuna_auth.staff_class_rubrics(cls,50,NULL)) OR EXISTS(SELECT 1 FROM becomuna_auth.learner_class_rubrics(learner,cls,50,NULL)) THEN
  RAISE EXCEPTION 'outsider read rubrics'; END IF;
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 PERFORM becomuna_auth.record_rubric_scores(tea,'rb-teacher',r1,good);
 PERFORM becomuna_auth.record_rubric_scores(tea,'rb-teacher',r1,good);
 BEGIN PERFORM becomuna_auth.record_rubric_scores(tea,'rb-teacher',r1,jsonb_set(good,'{0,feedback}','"Other"'));
  RAISE EXCEPTION 'changed scores replay accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF (SELECT x.scores->0->>'feedback' FROM becomuna_auth.staff_item_rubric_scores(cls,talk,50,NULL) x WHERE x.class_enrollment_id=ce AND x.revision_id=r1) IS DISTINCT FROM 'Strong' THEN
  RAISE EXCEPTION 'staff rubric scores'; END IF;

 -- The learner sees an assignment's criteria at once, and scores once released.
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.learner_class_rubrics(learner,cls,50,NULL) x WHERE x.item_id=essay AND x.scores IS NULL AND jsonb_array_length(x.criteria)=1)
  OR EXISTS(SELECT 1 FROM becomuna_auth.learner_class_rubrics(learner,cls,50,NULL) x WHERE x.item_id=talk)
  OR EXISTS(SELECT 1 FROM becomuna_auth.staff_item_rubric_scores(cls,talk,50,NULL)) THEN RAISE EXCEPTION 'unreleased rubric scores reached the learner'; END IF;
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 PERFORM becomuna_auth.release_grade(tea,'rb-teacher',r1);

 -- New criteria leave the released scores with the ones they were given on.
 PERFORM becomuna_auth.set_gradebook_item_rubric(tea,'rb-teacher',cls,talk,v2,'[{"title":"Overall","points":20}]');
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 SELECT * INTO STRICT g FROM becomuna_auth.learner_class_rubrics(learner,cls,50,NULL) x WHERE x.item_id=talk;
 IF g.criteria->0->>'title'<>'Content' OR (g.scores->1->>'points')::numeric<>6.5 THEN RAISE EXCEPTION 'released rubric changed %',g; END IF;
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 PERFORM becomuna_auth.record_gradebook_result(tea,'rb-teacher',cls,talk,ce,NULL,gen_random_uuid(),r2,1,'scored',16.5,NULL,'Recount',true);
 BEGIN PERFORM becomuna_auth.record_rubric_scores(tea,'rb-teacher',r2,good);
  RAISE EXCEPTION 'scored on an earlier rubric'; EXCEPTION WHEN check_violation THEN NULL; END;

 -- Taken off, the work can still be graded by points, and earlier versions stay.
 IF becomuna_auth.set_gradebook_item_rubric(tea,'rb-teacher',cls,talk,NULL,'[]') IS NOT NULL THEN RAISE EXCEPTION 'a removed rubric has no version'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.staff_class_rubrics(cls,50,NULL) x WHERE x.item_id=talk) THEN RAISE EXCEPTION 'rubric was not removed'; END IF;
 PERFORM becomuna_auth.set_gradebook_item_rubric(tea,'rb-teacher',cls,talk,gen_random_uuid(),two);
 BEGIN PERFORM 1 FROM public.rubric_scores; RAISE EXCEPTION 'rubric tables are readable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $scenario$;
RESET ROLE;
DO $after$
BEGIN
 IF (SELECT array_agg(revision ORDER BY revision) FROM rubric_versions v JOIN rubrics r ON r.id=v.rubric_id WHERE r.title='Talk')<>ARRAY[1,2,3]
  OR (SELECT count(*) FROM audit_events WHERE action='gradebook.rubric_changed' AND object_id='6c000000-0000-4000-8000-000000000010')<>4 THEN
  RAISE EXCEPTION 'rubric history'; END IF;
END $after$;
ROLLBACK;
