-- Attendance letters at a school's own levels, what was sent and to whom, and
-- why a student left in standard reasons and state codes, under the application
-- role. Replays and denied callers over HTTP are in
-- attendance-letters.test.ts. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN
  RAISE EXCEPTION 'the attendance letters scenario requires a disposable test database';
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
 site uuid:='00000000-0000-4000-8000-000000000003';
 dep uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); mum uuid:=gen_random_uuid(); dad uuid:=gen_random_uuid();
 ada uuid:=gen_random_uuid(); ben uuid:=gen_random_uuid(); cara uuid:=gen_random_uuid();
 en_ada uuid:=gen_random_uuid(); en_ben uuid:=gen_random_uuid(); en_cara uuid:=gen_random_uuid();
 scope_ref uuid; role_key uuid:=gen_random_uuid(); perm text; perm_key uuid;
 s_staff uuid; s_mum uuid; s_dad uuid; d_staff text:='records-'||staff; d_mum text:='records-'||mum; d_dad text:='records-'||dad;
 zone text:=becomuna_auth.school_office_timezone('00000000-0000-4000-8000-000000000004');
 day date:=(now() AT TIME ZONE zone)::date-1;
 nine timestamptz:=(day::timestamp+interval '9 hours') AT TIME ZONE zone;
 three uuid:=gen_random_uuid(); five uuid:=gen_random_uuid(); truancy uuid:=gen_random_uuid();
 letter_ada uuid:=gen_random_uuid(); letter_ben uuid:=gen_random_uuid(); early uuid:=gen_random_uuid();
 w1 uuid:=gen_random_uuid(); w9 uuid:=gen_random_uuid(); left_ada uuid:=gen_random_uuid(); left_ben uuid:=gen_random_uuid();
 told record; r jsonb; n integer; d integer; t text;
BEGIN
 INSERT INTO entity_refs(id,kind,operation_id) SELECT gen_random_uuid(),'operation',op
  WHERE NOT EXISTS(SELECT 1 FROM entity_refs WHERE kind='operation' AND operation_id=op);
 SELECT id INTO STRICT scope_ref FROM entity_refs WHERE kind='operation' AND operation_id=op ORDER BY id LIMIT 1;
 INSERT INTO persons(id,given_name,family_name,status) VALUES (staff,'Synthetic','Office','active'),(mum,'Synthetic','Mum','active'),
  (dad,'Synthetic','Dad','active'),(ada,'Ada','Synthetic','active'),(ben,'Ben','Synthetic','active'),(cara,'Cara','Synthetic','active');
 INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at)
 VALUES(dep,op,'00000000-0000-4000-8000-000000000008','School records fixture','active',nine-interval '60 days');
 INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
 VALUES(gen_random_uuid(),op,org,'program',nine-interval '60 days','approved',dep);
 INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES(gen_random_uuid(),dep,site);
 INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES (en_ada,ada,dep,'active',nine-interval '50 days'),
  (en_ben,ben,dep,'active',nine-interval '50 days'),(en_cara,cara,dep,'active',nine-interval '50 days');
 -- Mum's authority covers Ada's attendance; Dad's covers enrollment only.
 INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
  (gen_random_uuid(),mum,ada,'{"attendance":true,"custody":true}',staff,nine-interval '50 days'),
  (gen_random_uuid(),dad,ada,'{"enrollment":true}',staff,nine-interval '50 days');
 INSERT INTO roles(id,code,name) VALUES(role_key,'school_records_'||role_key,'School records');
 FOREACH perm IN ARRAY ARRAY['read_attendance','write_attendance','write_enrollment','write_catalog'] LOOP
  INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),perm) ON CONFLICT(code) DO NOTHING;
  SELECT id INTO STRICT perm_key FROM permissions WHERE code=perm;
  INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_key,perm_key);
 END LOOP;
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES(gen_random_uuid(),staff,role_key,scope_ref,now()-interval '1 hour');
 s_staff:=pg_temp.sign_in(staff,org,op); s_mum:=pg_temp.sign_in(mum,org,op); s_dad:=pg_temp.sign_in(dad,org,op);

 INSERT INTO roles(id,code,name) VALUES(gen_random_uuid(),'guardian','Guardian') ON CONFLICT(code) DO NOTHING;
 INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),'guardian_relationship') ON CONFLICT(code) DO NOTHING;
 INSERT INTO role_permissions(id,role_id,permission_id) SELECT gen_random_uuid(),x.id,q.id FROM roles x,permissions q
  WHERE x.code='guardian' AND q.code='guardian_relationship' ON CONFLICT DO NOTHING;
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(),g.id,x.id,scope_ref,now()-interval '1 hour'
  FROM roles x,(VALUES(mum),(dad)) g(id) WHERE x.code='guardian';
 -- Ada misses five days, two of them excused. Ben misses three, all unexcused.
 FOR d IN 1..20 LOOP
  INSERT INTO daily_attendance(id,enrollment_id,attendance_date,state,recorded_by,is_current) VALUES
   (gen_random_uuid(),en_ada,day-d,CASE WHEN d<=2 THEN 'excused' WHEN d<=5 THEN 'absent' ELSE 'present' END,staff,true),
   (gen_random_uuid(),en_ben,day-d,CASE WHEN d<=3 THEN 'absent' ELSE 'present' END,staff,true),
   (gen_random_uuid(),en_cara,day-d,CASE WHEN d<=2 THEN 'absent' ELSE 'present' END,staff,true);
 END LOOP;

 PERFORM pg_temp.act_as(staff,org,op); SET LOCAL ROLE becomuna_app;
 FOREACH t IN ARRAY ARRAY['attendance_letter_levels','attendance_letters','attendance_letter_deliveries','exit_codes'] LOOP
  BEGIN
   EXECUTE 'SELECT 1 FROM public.'||t;
   RAISE EXCEPTION '% is readable directly',t;
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 PERFORM becomuna_auth.create_attendance_letter_level(s_staff,d_staff,three,op,'First letter','missed',3,'{student} has missed {days} days at {school}. {date}');
 PERFORM becomuna_auth.create_attendance_letter_level(s_staff,d_staff,five,op,'Second letter','missed',5,'{student} has now missed {days} days.');
 BEGIN
  PERFORM becomuna_auth.create_attendance_letter_level(s_staff,d_staff,gen_random_uuid(),op,'Again','missed',5,'x');
  RAISE EXCEPTION 'two letters answer the same level';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'attendance letter level is already in use' THEN RAISE; END IF; END;
 -- Each student is due only the highest level reached.
 r:=becomuna_auth.attendance_letters_due(op,50,0);
 IF r->>'total'<>'2' OR r->'items'->0->>'enrollmentId'<>en_ada::text OR r->'items'->0->>'levelId'<>five::text
  OR r->'items'->0->>'missedDays'<>'5' OR r->'items'->0->>'excusedDays'<>'2' OR r->'items'->1->>'levelId'<>three::text
 THEN RAISE EXCEPTION 'due %',r; END IF;
 -- Ada's lower level and Cara, who reached none, are passed over.
 SELECT count(*),max(l.guardians_told) INTO n,d FROM becomuna_auth.send_attendance_letters(s_staff,d_staff,op,
  ARRAY[letter_ada,letter_ben,early,gen_random_uuid()],ARRAY[en_ada,en_ben,en_cara,en_ada],ARRAY[five,three,three,three]) l;
 IF n<>2 OR d<>1 THEN RAISE EXCEPTION '% letters, % told',n,d; END IF;
 IF becomuna_auth.attendance_letters_due(op,50,0)->>'total'<>'0' THEN RAISE EXCEPTION 'a sent letter is still due'; END IF;
 r:=becomuna_auth.attendance_letters(op,'all','',50,0);
 IF r->>'total'<>'2' OR r->>'notSent'<>'1' THEN RAISE EXCEPTION 'letters %',r; END IF;
 r:=becomuna_auth.attendance_letters(op,'not_sent','',50,0)->'items'->0;
 IF r->>'letterId'<>letter_ben::text OR r->>'body' NOT LIKE 'Ben Synthetic has missed 3 days at %' OR r->>'body' ~ '[{}]' THEN RAISE EXCEPTION 'Ben''s letter %',r; END IF;
 PERFORM becomuna_auth.record_attendance_letter_delivery(s_staff,d_staff,early,letter_ben,'mail','Ben''s family',day+1);
 IF becomuna_auth.attendance_letters(op,'not_sent','',50,0)->>'total'<>'0' THEN RAISE EXCEPTION 'a mailed letter still waits'; END IF;
 BEGIN
  PERFORM becomuna_auth.record_attendance_letter_delivery(s_staff,d_staff,gen_random_uuid(),letter_ben,'mail','Ben''s family',day+2);
  RAISE EXCEPTION 'a letter was mailed tomorrow';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'attendance letter delivery is not valid' THEN RAISE; END IF; END;
 -- Unexcused days are counted apart from days missed, and rewording a level
 -- sends nothing twice.
 PERFORM becomuna_auth.create_attendance_letter_level(s_staff,d_staff,truancy,op,'Truancy','unexcused',3,'{days} unexcused');
 r:=becomuna_auth.attendance_letters_due(op,50,0);
 IF r->>'total'<>'2' OR EXISTS(SELECT 1 FROM jsonb_array_elements(r->'items') i WHERE i->>'levelId'<>truancy::text) THEN RAISE EXCEPTION 'truancy due %',r; END IF;
 PERFORM becomuna_auth.retire_attendance_letter_level(s_staff,d_staff,truancy);
 PERFORM becomuna_auth.retire_attendance_letter_level(s_staff,d_staff,five);
 PERFORM becomuna_auth.create_attendance_letter_level(s_staff,d_staff,gen_random_uuid(),op,'Second letter','missed',5,'New words');
 IF becomuna_auth.attendance_letters_due(op,50,0)->>'total'<>'0' THEN RAISE EXCEPTION 'new words made a letter due again'; END IF;

 -- Mum was told and reads it. Dad's authority does not cover attendance.
 RESET ROLE;
 SELECT count(*),max(becomuna_auth.notification_email_title(kind,payload)),max(becomuna_auth.notification_class(kind,payload)) INTO n,t,perm
  FROM notifications WHERE payload->>'event'='attendance.letter.sent' AND payload->>'letterId'=letter_ada::text AND person_id=mum;
 IF n<>1 OR t<>'Attendance letter' OR perm<>'transactional' THEN RAISE EXCEPTION 'Mum was told % % %',n,t,perm; END IF;
 IF EXISTS(SELECT 1 FROM notifications WHERE payload->>'event'='attendance.letter.sent' AND person_id<>mum AND payload->>'letterId' IN (letter_ada::text,letter_ben::text))
 THEN RAISE EXCEPTION 'someone else was told'; END IF;
 PERFORM pg_temp.act_as(mum,org,op); SET LOCAL ROLE becomuna_app;
 r:=becomuna_auth.my_attendance_letters(s_mum,d_mum,ada);
 IF jsonb_array_length(r)<>1 OR r->0->>'body'<>'Ada Synthetic has now missed 5 days.' THEN RAISE EXCEPTION 'Mum reads %',r; END IF;
 BEGIN
  PERFORM becomuna_auth.my_attendance_letters(s_mum,d_mum,ben);
  RAISE EXCEPTION 'Mum read about another child';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE; PERFORM pg_temp.act_as(dad,org,op); SET LOCAL ROLE becomuna_app;
 BEGIN
  PERFORM becomuna_auth.my_attendance_letters(s_dad,d_dad,ada);
  RAISE EXCEPTION 'Dad read about attendance';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- One sent by mistake goes, for the family too, and is due again.
 RESET ROLE; PERFORM pg_temp.act_as(staff,org,op); SET LOCAL ROLE becomuna_app;
 PERFORM becomuna_auth.remove_attendance_letter(s_staff,d_staff,letter_ada,'Marked wrongly');
 IF becomuna_auth.attendance_letters_due(op,50,0)->'items'->0->>'enrollmentId'<>en_ada::text THEN RAISE EXCEPTION 'a removed letter is not due'; END IF;
 RESET ROLE;
 IF EXISTS(SELECT 1 FROM notifications WHERE payload->>'letterId'=letter_ada::text AND state<>'archived') THEN RAISE EXCEPTION 'the notice stayed'; END IF;

 -- Leaving. A code brings its standard reason, and the reason says whether
 -- they transferred.
 PERFORM pg_temp.act_as(staff,org,op); SET LOCAL ROLE becomuna_app;
 PERFORM becomuna_auth.create_exit_code(s_staff,d_staff,w1,op,'w1','Moved in state','transfer_state');
 PERFORM becomuna_auth.create_exit_code(s_staff,d_staff,w9,op,'W9','Home school','home_school');
 BEGIN
  PERFORM becomuna_auth.end_program_enrollment_with_reason(s_staff,d_staff,en_ada,left_ada,NULL,w1,'Moved',NULL);
  RAISE EXCEPTION 'a transfer names no school';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'enrollment exit is not valid' THEN RAISE; END IF; END;
 SELECT * INTO told FROM becomuna_auth.end_program_enrollment_with_reason(s_staff,d_staff,en_ada,left_ada,NULL,w1,'Moved','Oak School');
 IF told.state<>'transferred' THEN RAISE EXCEPTION 'Ada is %',told.state; END IF;
 PERFORM becomuna_auth.end_program_enrollment_with_reason(s_staff,d_staff,en_ben,left_ben,'illness',NULL,'Unwell',NULL);
 BEGIN
  PERFORM becomuna_auth.end_program_enrollment_with_reason(s_staff,d_staff,en_cara,gen_random_uuid(),'moved',NULL,'x',NULL);
  RAISE EXCEPTION 'a made-up reason was kept';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'exit reason is not valid' THEN RAISE; END IF; END;
 r:=becomuna_auth.school_exits(op,day,day+1,'needs_reason',50,0);
 IF r->>'total'<>'1' OR r->>'needsReason'<>'1' OR r->'items'->0->>'enrollmentId'<>en_ben::text THEN RAISE EXCEPTION 'without a code %',r; END IF;
 BEGIN
  PERFORM becomuna_auth.set_enrollment_exit_reason(s_staff,d_staff,en_ben,NULL,w1);
  RAISE EXCEPTION 'a withdrawal was coded as a transfer';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'exit reason is not valid' THEN RAISE; END IF; END;
 PERFORM becomuna_auth.set_enrollment_exit_reason(s_staff,d_staff,en_ben,NULL,w9);
 -- The retry of the first request keeps the correction, and a retired code
 -- stays on who it was used for.
 PERFORM becomuna_auth.end_program_enrollment_with_reason(s_staff,d_staff,en_ben,left_ben,'illness',NULL,'Unwell',NULL);
 PERFORM becomuna_auth.retire_exit_code(s_staff,d_staff,w9);
 SELECT * INTO told FROM becomuna_auth.enrollment_exit_reason(en_ben);
 IF (told.standard_reason,told.code) IS DISTINCT FROM ('home_school','W9') THEN RAISE EXCEPTION 'Ben left for %',told; END IF;
 IF becomuna_auth.school_exits(op,day,day+1,'all',50,0)->>'total'<>'2' THEN RAISE EXCEPTION 'who left'; END IF;
 RESET ROLE; PERFORM pg_temp.act_as(mum,org,op); SET LOCAL ROLE becomuna_app;
 BEGIN
  PERFORM becomuna_auth.school_exits(op,day,day+1,'all',50,0);
  RAISE EXCEPTION 'a guardian read who left';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $scenario$;
ROLLBACK;
