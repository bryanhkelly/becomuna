-- Grade category acceptance on the synthetic core fixture: weights, dropped
-- scores, and putting work in a category. Everything a teacher or learner
-- does runs as the restricted application role. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'grade category acceptance requires a disposable test database';
  END IF;
END $guard$;

-- Settings, category choice and the calculation, without any class.
DO $rules$
DECLARE bad jsonb; g record; w jsonb; best numeric; extra numeric; n integer; trial integer;
 weighted jsonb:='{"method":"weighted_categories","categories":[
  {"key":"homework","name":" Homework ","weight":40,"dropLowest":1,"kinds":["assignment"]},{"key":"tests","name":"Tests","weight":60}]}';
BEGIN
 IF becomuna_auth.complete_grading_settings(weighted)->'categories' IS DISTINCT FROM '[
  {"key":"homework","name":"Homework","weight":40,"dropLowest":1,"kinds":["assignment"]},
  {"key":"tests","name":"Tests","weight":60,"dropLowest":0,"kinds":[]}]'::jsonb THEN RAISE EXCEPTION 'categories were not completed'; END IF;
 FOR bad IN SELECT v FROM (VALUES
   ('{"method":"weighted_categories"}'::jsonb),
   ('{"method":"weighted_categories","categories":[]}'),
   ('{"method":"weighted_categories","categories":null}'),
   ('{"method":"weighted_categories","categories":[{"key":"a","name":"A","weight":99}]}'),
   ('{"method":"weighted_categories","categories":[{"key":"a","name":"A"}]}'),
   ('{"method":"weighted_categories","categories":[{"key":"a","name":"A","weight":"100"}]}'),
   ('{"method":"weighted_categories","categories":[{"key":"a","name":"A","weight":50},{"key":"a","name":"B","weight":50}]}'),
   ('{"method":"weighted_categories","categories":[{"key":"a","name":"A","weight":50},{"key":"b","name":" a","weight":50}]}'),
   ('{"method":"weighted_categories","categories":[{"key":"a","name":"A","weight":50,"kinds":["other"]},{"key":"b","name":"B","weight":50,"kinds":["other"]}]}'),
   ('{"method":"weighted_categories","categories":[{"key":"a","name":"A","weight":100,"kinds":["essay"]}]}'),
   ('{"method":"weighted_categories","categories":[{"key":"assignment","name":"A","weight":100}]}'),
   ('{"method":"weighted_categories","categories":[{"key":"a","name":"A","weight":100,"dropLowest":-1}]}'),
   ('{"method":"weighted_categories","categories":[{"key":"a","name":"A","weight":100,"dropLowest":1.5}]}'),
   ('{"method":"weighted_categories","categories":[{"key":"a","name":"A","weight":100,"surprise":1}]}'),
   ('{"method":"total_points","categories":[{"key":"a","name":"A","weight":100}]}'),
   ('{"method":"curve"}')) x(v) LOOP
  IF becomuna_auth.complete_grading_settings(bad) IS NOT NULL THEN RAISE EXCEPTION 'accepted %',bad; END IF;
 END LOOP;
 -- Without categories nothing changes, and naming a method drops inherited ones.
 IF becomuna_auth.merge_grading_settings(becomuna_auth.complete_grading_settings(weighted),'{"missing":"zero"}')->>'method'<>'weighted_categories'
  OR becomuna_auth.merge_grading_settings(becomuna_auth.complete_grading_settings(weighted),'{"method":"total_points"}') ? 'categories'
  OR becomuna_auth.merge_grading_settings('{"missing":"percent","missingPercent":50}','{"missing":"zero"}') ? 'missingPercent' THEN RAISE EXCEPTION 'settings merge'; END IF;
 -- The category work was put in comes before the one that takes its kind.
 weighted:=becomuna_auth.complete_grading_settings(weighted);
 IF becomuna_auth.grade_category_of(weighted,'assignment','assignment') IS DISTINCT FROM 'homework'
  OR becomuna_auth.grade_category_of(weighted,'tests','assignment') IS DISTINCT FROM 'tests'
  OR becomuna_auth.grade_category_of(weighted,'removed-category','assignment') IS DISTINCT FROM 'homework'
  OR becomuna_auth.grade_category_of(weighted,'participation','manual') IS NOT NULL
  OR becomuna_auth.grade_category_of('{"method":"total_points"}','assignment','assignment') IS NOT NULL THEN RAISE EXCEPTION 'category choice'; END IF;
 -- Homework 9/10 with 2/10 dropped, tests 40/50: 40 * 90% + 60 * 80% = 84%.
 w:='[{"n":1,"category":"homework","title":"One","earned":9,"possible":10},{"n":2,"category":"homework","title":"Two","earned":2,"possible":10},
  {"n":3,"category":"tests","title":"Midterm","earned":40,"possible":50}]';
 SELECT * INTO g FROM becomuna_auth.grade_totals(weighted,w);
 IF round(g.percentage,6)<>84 OR g.dropped<>ARRAY[2] OR g.earned<>49 OR g.possible<>60 OR g.categories->0->'dropped'<>'["Two"]'::jsonb THEN RAISE EXCEPTION 'weighted total %',g; END IF;
 -- With no test yet, homework carries the grade. One score is never dropped.
 SELECT * INTO g FROM becomuna_auth.grade_totals(weighted,'[{"n":1,"category":"homework","title":"One","earned":7,"possible":10}]');
 IF round(g.percentage,6)<>70 OR g.dropped<>'{}' OR g.categories->1->'percentage'<>'null'::jsonb THEN RAISE EXCEPTION 'empty category %',g; END IF;
 SELECT * INTO g FROM becomuna_auth.grade_totals(weighted,'[]');
 IF g.percentage IS NOT NULL OR g.possible<>0 THEN RAISE EXCEPTION 'grade from no work %',g; END IF;
 -- Total points with a dropped score, beside work in no category.
 SELECT * INTO g FROM becomuna_auth.grade_totals(becomuna_auth.complete_grading_settings('{"categories":[{"key":"homework","name":"Homework","dropLowest":1}]}'),
  w||'[{"n":4,"title":"Loose","earned":5,"possible":10}]');
 IF g.earned<>54 OR g.possible<>70 OR g.dropped<>ARRAY[2] THEN RAISE EXCEPTION 'total points with a drop %',g; END IF;
 -- Extra credit adds points and nothing possible, in its category or overall,
 -- may pass 100, is not dropped, and waits for other work in its category.
 SELECT * INTO g FROM becomuna_auth.grade_totals(weighted,w||'[{"n":4,"category":"tests","title":"Bonus","earned":5,"possible":0,"extra":true}]');
 IF round(g.percentage,6)<>90 OR g.possible<>60 OR g.earned<>54 OR g.dropped<>ARRAY[2] THEN RAISE EXCEPTION 'extra credit in a category %',g; END IF;
 SELECT * INTO g FROM becomuna_auth.grade_totals('{"method":"total_points"}','[{"n":1,"earned":10,"possible":10},{"n":2,"earned":2,"possible":0,"extra":true}]');
 IF g.percentage<>120 THEN RAISE EXCEPTION 'extra credit over 100 %',g; END IF;
 SELECT * INTO g FROM becomuna_auth.grade_totals(weighted,'[{"n":1,"category":"homework","title":"One","earned":7,"possible":10},{"n":2,"category":"tests","title":"Bonus","earned":5,"possible":0,"extra":true}]');
 IF round(g.percentage,6)<>70 OR g.categories->1->'percentage'<>'null'::jsonb THEN RAISE EXCEPTION 'extra credit alone in a category %',g; END IF;
 -- The scores kept are the best possible choice, found here by trying them all.
 PERFORM setseed(0.42);
 FOR trial IN 1..60 LOOP
  n:=3+trial%5;
  SELECT jsonb_agg(jsonb_build_object('n',i,'category','quiz','title','Q'||i,'earned',floor(random()*(p+1)),'possible',p)) INTO w
  FROM (SELECT i,(ARRAY[5,10,20,50,100])[1+floor(random()*5)::integer] AS p FROM generate_series(1,n) i) s;
  extra:=(trial%3)*4;
  FOR k IN 1..2 LOOP
   SELECT * INTO g FROM becomuna_auth.grade_totals(jsonb_build_object('method','total_points','categories',jsonb_build_array(jsonb_build_object('key','quiz','name','Quiz','dropLowest',k))),
    w||jsonb_build_array(jsonb_build_object('n',99,'category','quiz','title','Bonus','earned',extra,'possible',0,'extra',true)));
   SELECT max(ratio) INTO best FROM (SELECT (extra+sum((e->>'earned')::numeric))/sum((e->>'possible')::numeric) AS ratio
    FROM generate_series(0,(1<<n)-1) mask JOIN jsonb_array_elements(w) e ON mask & (1<<((e->>'n')::integer-1))<>0 GROUP BY mask HAVING count(*)=n-k) all_choices;
   IF abs(g.percentage-100*best)>0.000001 OR cardinality(g.dropped)<>k THEN RAISE EXCEPTION 'dropping % of % gave %, best %',k,w,g,100*best; END IF;
  END LOOP;
 END LOOP;
END $rules$;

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
GRANT SELECT ON gradebook_fixture TO becomuna_app;


SET LOCAL TRANSACTION ISOLATION LEVEL READ COMMITTED;
SET LOCAL ROLE becomuna_app;
DO $scenario$
DECLARE
 cls uuid:='00000000-0000-4000-8000-000000000010'; ce uuid:='00000000-0000-4000-8000-000000000012'; learner uuid:='00000000-0000-4000-8000-00000000000b';
 essay uuid:='6b000000-0000-4000-8000-000000000004'; paper uuid:='6c000000-0000-4000-8000-000000000010'; talk uuid:='6c000000-0000-4000-8000-000000000011';
 pop uuid:='6c000000-0000-4000-8000-000000000012'; project uuid:='6c000000-0000-4000-8000-000000000013'; bands jsonb:='[{"label":"Pass","minPercent":70},{"label":"Not yet","minPercent":0}]';
 starts timestamptz:=now()-interval '30 days'; ends timestamptz:=now()-interval '1 hour'; held timestamptz:=now()-interval '2 days';
 settings jsonb:='{"missing":"zero","undated":"exclude","method":"weighted_categories","categories":[
  {"key":"written","name":"Written work","weight":40,"dropLowest":1,"kinds":["assignment"]},{"key":"tests","name":"Tests","weight":60,"kinds":["assessment","offline_work"]}]}';
 fewer jsonb; tea uuid; tea_p uuid; out_s uuid; out_p uuid; cp uuid; ids uuid[]; r record; g record;
BEGIN
 SELECT session_id,person_id INTO STRICT tea,tea_p FROM gradebook_fixture WHERE kind='teacher';
 SELECT session_id,person_id INTO STRICT out_s,out_p FROM gradebook_fixture WHERE kind='outsider';
 PERFORM set_config('becomuna.workspace_organization_id','00000000-0000-4000-8000-000000000001',true);
 PERFORM set_config('becomuna.workspace_operation_ids','00000000-0000-4000-8000-000000000004',true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 PERFORM becomuna_auth.create_gradebook_item(tea,'gb-teacher',cls,paper,'Paper test','offline_work',50,held);
 PERFORM becomuna_auth.create_gradebook_item(tea,'gb-teacher',cls,talk,'Talk','presentation',20,held);
 PERFORM becomuna_auth.create_gradebook_item(tea,'gb-teacher',cls,pop,'Pop quiz','participation',10,held);
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,pop,ce,NULL,gen_random_uuid(),gen_random_uuid(),0,'scored',8,NULL,NULL,true);
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,paper,ce,NULL,gen_random_uuid(),gen_random_uuid(),0,'scored',40,NULL,NULL,true);
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,talk,ce,NULL,gen_random_uuid(),gen_random_uuid(),0,'scored',18,NULL,NULL,false);
 BEGIN PERFORM becomuna_auth.set_gradebook_item_category(tea,'gb-teacher',cls,talk,NULL,'written');
  RAISE EXCEPTION 'category accepted before the class has any'; EXCEPTION WHEN check_violation THEN NULL; END;

 ids:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,6));
 cp:=becomuna_auth.configure_class_result(tea,'gb-teacher',cls,ids[1],ids[2],ids[3],ids[4],ids[5],ids[6],'Course result',bands,starts,ends,settings);
 IF cp IS DISTINCT FROM becomuna_auth.configure_class_result(tea,'gb-teacher',cls,ids[1],ids[2],ids[3],ids[4],ids[5],ids[6],'Course result',bands,starts,ends,settings)
  THEN RAISE EXCEPTION 'exact retry'; END IF;
 -- A retry whose categories are only part of the recorded ones is a conflict.
 fewer:=settings||'{"method":"total_points","categories":[{"key":"written","name":"Written work"}]}';
 BEGIN PERFORM becomuna_auth.configure_class_result(tea,'gb-teacher',cls,ids[1],ids[2],ids[3],ids[4],ids[5],ids[6],'Course result',bands,starts,ends,fewer);
  RAISE EXCEPTION 'changed categories replayed'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM becomuna_auth.configure_class_result(tea,'gb-teacher',cls,ids[1],ids[2],ids[3],ids[4],ids[5],ids[6],'Course result',bands,starts,ends,settings-'method'-'categories'||'{"method":"total_points"}');
  RAISE EXCEPTION 'dropped categories replayed'; EXCEPTION WHEN unique_violation THEN NULL; END;

 -- No category takes participation, so the released quiz stops the final grade.
 SELECT * INTO STRICT r FROM becomuna_auth.preview_teacher_period_grades(tea,'gb-teacher',cls,cp,50,NULL);
 IF r.state<>'blocked' OR NOT r.blockers @> '[{"title":"Pop quiz","reason":"category_required"},{"title":"Talk","reason":"not_released"}]' OR jsonb_array_length(r.blockers)<>2 THEN RAISE EXCEPTION 'uncategorized work %',r; END IF;
 SELECT * INTO g FROM becomuna_auth.staff_class_current_grades(cls,50,NULL) x WHERE x.class_enrollment_id=ce;
 IF g.breakdown->'uncategorized' IS NULL OR NOT g.breakdown->'uncategorized' @> '["Talk","Pop quiz"]' THEN RAISE EXCEPTION 'uncategorized work is not named %',g; END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL) i WHERE i.item_id=talk AND i.grade_category IS NULL)
  OR NOT EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL) i WHERE i.item_id=paper AND i.grade_category='tests')
  OR NOT EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL) i WHERE i.item_id=essay AND i.grade_category='written') THEN RAISE EXCEPTION 'item categories'; END IF;

 -- Only the class's teacher moves work, and only to a category it has.
 BEGIN PERFORM becomuna_auth.set_gradebook_item_category(tea,'gb-teacher',cls,talk,NULL,'homework');
  RAISE EXCEPTION 'unknown category accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM becomuna_auth.set_gradebook_item_category(tea,'gb-teacher',cls,gen_random_uuid(),NULL,'written');
  RAISE EXCEPTION 'unknown work accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id',out_p::text,true);
 BEGIN PERFORM becomuna_auth.set_gradebook_item_category(out_s,'gb-outsider',cls,talk,NULL,'written');
  RAISE EXCEPTION 'outsider moved work'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 PERFORM becomuna_auth.set_gradebook_item_category(tea,'gb-teacher',cls,talk,NULL,'written');
 PERFORM becomuna_auth.set_gradebook_item_category(tea,'gb-teacher',cls,talk,NULL,'written');
 PERFORM becomuna_auth.set_gradebook_item_category(tea,'gb-teacher',cls,pop,NULL,'tests');

 -- The learner's grade does not use the unreleased talk: the essay's
 -- automatic zero is dropped and the core fixture's undated 90 of 100, which
 -- the final grade leaves out, remains.
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 SELECT * INTO g FROM becomuna_auth.learner_class_current_grade(learner,cls);
 IF g.percentage IS DISTINCT FROM 84.00 OR g.breakdown->'categories'->0->'dropped' IS DISTINCT FROM '["Essay"]' OR g.breakdown::text LIKE '%Talk%' THEN RAISE EXCEPTION 'learner weighted grade %',g; END IF;
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,talk,ce,NULL,gen_random_uuid(),gen_random_uuid(),1,'scored',18,NULL,'Shown',true);
 -- Written: talk 18/20 with the missing essay dropped. Tests: 48/60.
 SELECT * INTO STRICT r FROM becomuna_auth.preview_teacher_period_grades(tea,'gb-teacher',cls,cp,50,NULL);
 IF r.state<>'ready' OR (r.result->>'percentage')::numeric<>84 OR r.result->>'method'<>'weighted_categories' OR r.result->>'grade'<>'Pass'
  OR jsonb_array_length(r.result->'categories')<>2
  OR NOT r.result->'adjustments' @> '[{"title":"Essay","treatment":"missing_zero"},{"title":"Essay","treatment":"dropped_lowest"}]' THEN RAISE EXCEPTION 'weighted final %',r; END IF;

 -- As extra credit the talk adds 18 points to no work of its own: written has
 -- only the essay's zero left, so 40 * 18/100 + 60 * 80% = 55.2%.
 PERFORM becomuna_auth.set_gradebook_item_extra_credit(tea,'gb-teacher',cls,talk,NULL,true);
 PERFORM becomuna_auth.set_gradebook_item_extra_credit(tea,'gb-teacher',cls,talk,NULL,true);
 SELECT * INTO STRICT r FROM becomuna_auth.preview_teacher_period_grades(tea,'gb-teacher',cls,cp,50,NULL);
 IF r.state<>'ready' OR (r.result->>'percentage')::numeric<>55.2 OR NOT r.result->'adjustments' @> '[{"title":"Talk","treatment":"extra_credit"}]' THEN RAISE EXCEPTION 'extra credit final %',r; END IF;
 -- The essay as extra credit is no longer missing, and holds nothing up.
 PERFORM becomuna_auth.set_gradebook_item_extra_credit(tea,'gb-teacher',cls,talk,NULL,false);
 PERFORM becomuna_auth.set_gradebook_item_extra_credit(tea,'gb-teacher',cls,essay,NULL,true);
 SELECT * INTO STRICT r FROM becomuna_auth.preview_teacher_period_grades(tea,'gb-teacher',cls,cp,50,NULL);
 IF r.state<>'ready' OR (r.result->>'percentage')::numeric<>84 OR r.result->'adjustments' @> '[{"title":"Essay"}]' THEN RAISE EXCEPTION 'extra credit not done %',r; END IF;
 SELECT * INTO g FROM becomuna_auth.staff_class_current_grades(cls,50,NULL) x WHERE x.class_enrollment_id=ce;
 IF g.missing_count<>0 OR g.waiting_count<>0 THEN RAISE EXCEPTION 'extra credit counted as missing %',g; END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL) i WHERE i.item_id=essay AND i.extra_credit)
  OR EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL) i WHERE i.item_id=talk AND i.extra_credit) THEN RAISE EXCEPTION 'extra credit readback'; END IF;
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.learner_unrecorded_missing_work(learner,cls,50,NULL)) THEN RAISE EXCEPTION 'extra credit listed as missing'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.released_gradebook(learner,cls,50,NULL) x WHERE x.extra_credit) THEN RAISE EXCEPTION 'released extra credit flag'; END IF;
 PERFORM set_config('becomuna.actor_person_id',out_p::text,true);
 BEGIN PERFORM becomuna_auth.set_gradebook_item_extra_credit(out_s,'gb-outsider',cls,talk,NULL,true);
  RAISE EXCEPTION 'outsider set extra credit'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 -- The teacher's own mark of missing does not count against them either.
 PERFORM becomuna_auth.record_gradebook_result(tea,'gb-teacher',cls,essay,ce,NULL,gen_random_uuid(),gen_random_uuid(),0,'missing',NULL,NULL,NULL,true);
 SELECT * INTO STRICT r FROM becomuna_auth.preview_teacher_period_grades(tea,'gb-teacher',cls,cp,50,NULL);
 IF (r.result->>'percentage')::numeric<>84 THEN RAISE EXCEPTION 'missing extra credit counted %',r; END IF;

 -- New work may start in a category; an unknown one is refused.
 PERFORM becomuna_auth.create_gradebook_item(tea,'gb-teacher',cls,project,'Project','tests',10,held);
 BEGIN PERFORM becomuna_auth.create_gradebook_item(tea,'gb-teacher',cls,gen_random_uuid(),'Lab','labs',10,held);
  RAISE EXCEPTION 'work added to an unknown category'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL) i WHERE i.item_id=project AND i.grade_category='tests') THEN RAISE EXCEPTION 'new work category'; END IF;
 PERFORM set_config('becomuna.actor_person_id',out_p::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL)) OR EXISTS(SELECT 1 FROM becomuna_auth.staff_class_current_grades(cls,50,NULL))
  OR EXISTS(SELECT 1 FROM becomuna_auth.learner_class_current_grade(learner,cls)) THEN RAISE EXCEPTION 'outsider read the gradebook'; END IF;
END $scenario$;
RESET ROLE;

-- An assessment nobody has taken can be moved before its first result.
INSERT INTO assessments(id,owner_id,title) VALUES('6c000000-0000-4000-8000-000000000200','00000000-0000-4000-8000-000000000001','Quiz');
INSERT INTO assessment_versions(id,assessment_id,revision,configuration,state,published_at)
VALUES('6c000000-0000-4000-8000-000000000201','6c000000-0000-4000-8000-000000000200',1,'{"title":"Quiz"}','published',now());
INSERT INTO assessment_administrations(id,assessment_version_id,class_id,opens_at,closes_at,state,purpose)
VALUES('6c000000-0000-4000-8000-000000000206','6c000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000010',now()-interval '9 days',now()-interval '2 days','closed','assessed');
SET LOCAL ROLE becomuna_app;
DO $assessment$
DECLARE cls uuid:='00000000-0000-4000-8000-000000000010'; quiz uuid:='6c000000-0000-4000-8000-000000000206'; item uuid:='6c000000-0000-4000-8000-000000000207'; tea uuid; tea_p uuid;
BEGIN
 SELECT session_id,person_id INTO tea,tea_p FROM gradebook_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL) i WHERE i.item_id=quiz AND i.grade_category='tests') THEN RAISE EXCEPTION 'assessment category by kind'; END IF;
 PERFORM becomuna_auth.set_gradebook_item_category(tea,'gb-teacher',cls,quiz,item,'written');
 PERFORM becomuna_auth.set_gradebook_item_category(tea,'gb-teacher',cls,quiz,item,'tests');
 PERFORM becomuna_auth.set_gradebook_item_category(tea,'gb-teacher',cls,quiz,item,'written');
 PERFORM becomuna_auth.set_gradebook_item_extra_credit(tea,'gb-teacher',cls,quiz,item,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.staff_gradebook_items(cls,50,NULL) i WHERE i.item_id=quiz AND i.source='assessment' AND i.grade_category='written' AND i.extra_credit) THEN RAISE EXCEPTION 'assessment category'; END IF;
END $assessment$;
RESET ROLE;
DO $$
BEGIN
 IF (SELECT count(*) FROM audit_events WHERE action='gradebook.item_category_changed')<>5 THEN RAISE EXCEPTION 'category changes are not audited once each'; END IF;
 IF has_function_privilege('becomuna_app','becomuna_auth.class_current_grade(uuid,boolean)','EXECUTE')
  OR has_function_privilege('becomuna_app','becomuna_auth.grade_totals(jsonb,jsonb)','EXECUTE')
  OR has_function_privilege('becomuna_app','becomuna_auth.class_grading_rules(uuid)','EXECUTE')
  OR has_function_privilege('public','becomuna_auth.set_gradebook_item_category(uuid,text,uuid,uuid,uuid,text)','EXECUTE')
  OR has_function_privilege('public','becomuna_auth.staff_gradebook_items(uuid,integer,uuid)','EXECUTE') THEN RAISE EXCEPTION 'grade category privileges too wide'; END IF;
END $$;
ROLLBACK;
