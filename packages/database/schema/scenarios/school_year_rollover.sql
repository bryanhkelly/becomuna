-- A year-end rollover on real placements: promote, retain and graduate, what is
-- refused, and undoing it. Callers and replays are proven over HTTP in
-- school-year-rollover.test.ts. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN
  RAISE EXCEPTION 'the school year rollover scenario requires a disposable test database';
 END IF;
END $guard$;
CREATE FUNCTION pg_temp.sign_in(p_person uuid,p_org uuid,p_op uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE acct uuid:=gen_random_uuid(); grant_id uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
BEGIN
 INSERT INTO accounts(id,status) VALUES(acct,'active');
 INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
 VALUES(grant_id,acct,p_person,'self',now()-interval '1 hour');
 INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
 VALUES(sid,acct,'records-'||p_person,now()+interval '1 hour',p_person,grant_id,now()-interval '1 minute',now(),'password');
 INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES(gen_random_uuid(),sid,acct,p_person,grant_id,'self','self',now()-interval '1 minute');
 RETURN sid;
END $$;
CREATE FUNCTION pg_temp.act_as(p_person uuid,p_org uuid,p_op uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM set_config('becomuna.actor_person_id',p_person::text,true);
 PERFORM set_config('becomuna.workspace_organization_id',p_org::text,true);
 PERFORM set_config('becomuna.workspace_operation_ids',p_op::text,true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);
END $$;
DO $scenario$
DECLARE
 op uuid:='00000000-0000-4000-8000-000000000004';
 org uuid:='00000000-0000-4000-8000-000000000001';
 dep uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); lesson uuid:=gen_random_uuid(); seat uuid:=gen_random_uuid();
 kids uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()]; ens uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 grades text[]:=ARRAY['5','5','12']; rec uuid; scope_ref uuid; role_key uuid:=gen_random_uuid(); perm_key uuid;
 sid uuid; digest text:='records-'||staff; zone text:=becomuna_auth.school_office_timezone('00000000-0000-4000-8000-000000000004');
 today date:=(now() AT TIME ZONE zone)::date; y1 uuid:=gen_random_uuid(); y2 uuid:=gen_random_uuid(); y3 uuid:=gen_random_uuid();
 run uuid:=gen_random_uuid(); again uuid:=gen_random_uuid(); entries jsonb; before jsonb; n integer; bad record;
BEGIN
 INSERT INTO entity_refs(id,kind,operation_id) SELECT gen_random_uuid(),'operation',op
  WHERE NOT EXISTS(SELECT 1 FROM entity_refs WHERE kind='operation' AND operation_id=op);
 SELECT id INTO STRICT scope_ref FROM entity_refs WHERE kind='operation' AND operation_id=op ORDER BY id LIMIT 1;
 INSERT INTO persons(id,given_name,family_name,status) VALUES(staff,'Synthetic','Registrar','active');
 INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at)
 VALUES(dep,op,'00000000-0000-4000-8000-000000000008','Rollover fixture','active',now()-interval '300 days');
 INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
 VALUES(gen_random_uuid(),op,org,'program',now()-interval '300 days','approved',dep);
 -- This year ends today, so graduating is open; y3 ended years ago.
 INSERT INTO academic_years(id,operation_id,name,starts_on,ends_on,state) VALUES (y1,op,'Rollover this year',today-250,today,'active'),
  (y2,op,'Rollover next year',today+60,today+300,'draft'),(y3,op,'Rollover old year',today-900,today-600,'closed');
 FOR n IN 1..3 LOOP
  rec:=gen_random_uuid();
  INSERT INTO persons(id,given_name,family_name,status) VALUES(kids[n],'Kid'||n,'Rollover','active');
  INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES(ens[n],kids[n],dep,'active',now()-interval '250 days');
  INSERT INTO academic_student_records(id,person_id,institution_id,student_number,status)
  SELECT rec,kids[n],o.operator_id,'ROLL-'||n,'active' FROM operations o WHERE o.id=op;
  INSERT INTO academic_placements(id,student_record_id,enrollment_id,year_id,grade_level,valid_from,valid_to)
  VALUES(gen_random_uuid(),rec,ens[n],y1,grades[n],now()-interval '250 days',CASE n WHEN 2 THEN now()+interval '90 days' END);
 END LOOP;
 INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES(lesson,dep,'Rollover class','active','onsite',20);
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
 VALUES(seat,lesson,ens[3],kids[3],'active','noncredit',now()-interval '200 days',dep,op);
 INSERT INTO roles(id,code,name) VALUES(role_key,'rollover_'||role_key,'Rollover');
 INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),'write_enrollment') ON CONFLICT(code) DO NOTHING;
 SELECT id INTO STRICT perm_key FROM permissions WHERE code='write_enrollment';
 INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_key,perm_key);
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES(gen_random_uuid(),staff,role_key,scope_ref,now()-interval '1 hour');
 sid:=pg_temp.sign_in(staff,org,op); PERFORM pg_temp.act_as(staff,org,op);
 SELECT jsonb_agg(to_jsonb(p) ORDER BY p.enrollment_id) INTO before FROM academic_placements p WHERE p.enrollment_id=ANY(ens);
 entries:=jsonb_build_array(jsonb_build_object('enrollmentId',ens[1],'gradeLevel','5','action','promote','toGradeLevel','6'),
  jsonb_build_object('enrollmentId',ens[2],'gradeLevel','5','action','retain'),
  jsonb_build_object('enrollmentId',ens[3],'gradeLevel','12','action','graduate'));

 SET LOCAL ROLE becomuna_app;
 IF (SELECT array_agg((p.grade_level,p.open_classes,p.already_placed)::text ORDER BY p.given_name) FROM becomuna_auth.school_rollover_preview(op,y1,y2) p WHERE p.enrollment_id=ANY(ens))
   <>ARRAY['(5,0,f)','(5,0,f)','(12,1,f)'] THEN RAISE EXCEPTION 'the preview is wrong'; END IF;
 BEGIN
  PERFORM 1 FROM public.school_year_rollovers;
  RAISE EXCEPTION 'rollovers are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 FOR bad IN SELECT * FROM (VALUES
  ('graduates still have open classes',y1,y2,entries),
  ('rollover years are not valid',y1,y3,entries),
  ('rollover years are not valid',y2,y1,entries),
  ('the school year has not ended',y2,NULL::uuid,NULL::jsonb),
  ('rollover is not valid',y1,y2,entries||(entries->0)),
  ('rollover is not valid',y1,y2,jsonb_build_array((entries->0)-'toGradeLevel')),
  ('rollover students have changed',y1,y2,jsonb_build_array(jsonb_set(entries->0,'{toGradeLevel}','"5"'))),
  ('rollover students have changed',y1,y2,jsonb_build_array(jsonb_set(entries->0,'{gradeLevel}','"4"'))),
  ('rollover students have changed',y1,y2,jsonb_build_array(jsonb_set(entries->0,'{enrollmentId}',to_jsonb(gen_random_uuid()))))
 ) v(message,from_year,to_year,body) WHERE body IS NOT NULL LOOP
  BEGIN
   PERFORM becomuna_auth.record_school_rollover(sid,digest,gen_random_uuid(),op,bad.from_year,bad.to_year,bad.body);
   RAISE EXCEPTION 'accepted: %',bad.message;
  EXCEPTION WHEN check_violation THEN IF SQLERRM<>bad.message THEN RAISE; END IF; END;
 END LOOP;
 RESET ROLE;
 UPDATE class_enrollments SET state='completed',ends_at=now() WHERE id=seat;
 UPDATE academic_years SET ends_on=today+1 WHERE id=y1;
 SET LOCAL ROLE becomuna_app;
 BEGIN
  PERFORM becomuna_auth.record_school_rollover(sid,digest,gen_random_uuid(),op,y1,y2,entries);
  RAISE EXCEPTION 'graduated before the last day';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'the school year has not ended' THEN RAISE; END IF; END;
 RESET ROLE; UPDATE academic_years SET ends_on=today WHERE id=y1; SET LOCAL ROLE becomuna_app;

 PERFORM becomuna_auth.record_school_rollover(sid,digest,run,op,y1,y2,entries);
 RESET ROLE;
 IF (SELECT array_agg(p.grade_level ORDER BY pe.given_name) FROM academic_placements p JOIN enrollments e ON e.id=p.enrollment_id JOIN persons pe ON pe.id=e.person_id
   WHERE p.year_id=y2 AND p.valid_to IS NULL AND (p.valid_from AT TIME ZONE zone)=(today+60)::timestamp)<>ARRAY['6','5']
 THEN RAISE EXCEPTION 'next year has the wrong grades'; END IF;
 IF (SELECT count(*) FROM academic_placements p WHERE p.year_id=y1 AND p.enrollment_id=ANY(ens[1:2]) AND (p.valid_to AT TIME ZONE zone)=(today+60)::timestamp)<>2
 THEN RAISE EXCEPTION 'this year runs into next year'; END IF;
 IF NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.id=ens[3] AND e.state='completed' AND e.ends_at IS NOT NULL) THEN RAISE EXCEPTION 'the graduate is still enrolled'; END IF;
 SET LOCAL ROLE becomuna_app;
 IF (SELECT array_agg(p.already_placed) FROM becomuna_auth.school_rollover_preview(op,y1,y2) p WHERE p.enrollment_id=ANY(ens))<>ARRAY[true,true]
 THEN RAISE EXCEPTION 'the same students could roll over twice'; END IF;
 IF (SELECT (r.promoted,r.retained,r.graduated,r.undo_problem)::text FROM becomuna_auth.school_rollovers(op) r WHERE r.id=run)<>'(1,1,1,)' THEN RAISE EXCEPTION 'the history is wrong'; END IF;

 -- Undo returns every placement and enrollment to exactly what it was.
 PERFORM becomuna_auth.undo_school_rollover(sid,digest,run);
 PERFORM becomuna_auth.undo_school_rollover(sid,digest,run);
 RESET ROLE;
 IF (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.enrollment_id) FROM academic_placements p WHERE p.enrollment_id=ANY(ens)) IS DISTINCT FROM before
   OR (SELECT count(*) FROM enrollments e WHERE e.id=ANY(ens) AND e.state='active' AND e.ends_at IS NULL)<>3
   OR (SELECT count(*) FROM academic_progression_decisions x WHERE x.rollover_id=run)<>3
 THEN RAISE EXCEPTION 'undo did not restore the students'; END IF;

 -- It can run again. Once a student changes, or next year has records, the
 -- whole rollover stays.
 SET LOCAL ROLE becomuna_app;
 PERFORM becomuna_auth.record_school_rollover(sid,digest,again,op,y1,y2,entries);
 RESET ROLE;
 UPDATE academic_placements SET grade_level='7' WHERE enrollment_id=ens[1] AND year_id=y2;
 SET LOCAL ROLE becomuna_app;
 BEGIN
  PERFORM becomuna_auth.undo_school_rollover(sid,digest,again);
  RAISE EXCEPTION 'undid a student who changed';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'rolled over students have changed' THEN RAISE; END IF; END;
 RESET ROLE;
 UPDATE academic_placements SET grade_level='6' WHERE enrollment_id=ens[1] AND year_id=y2;
 IF becomuna_auth.school_rollover_undo_problem(again) IS NOT NULL THEN RAISE EXCEPTION 'undo is still closed'; END IF;
 INSERT INTO daily_attendance(id,enrollment_id,attendance_date,state,recorded_by,is_current)
 VALUES(gen_random_uuid(),ens[2],today+60,'present',staff,true);
 IF becomuna_auth.school_rollover_undo_problem(again)<>'started' THEN RAISE EXCEPTION 'undo is open after school started'; END IF;
END $scenario$;
ROLLBACK;
