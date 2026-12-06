-- Disposable candidate-only acceptance. All schema changes and facts roll back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'attendance acceptance requires a disposable test database';
  END IF;
END $guard$;
\ir attendance-registrar-read.sql
\ir attendance-excuse-workflow.sql

DO $attendance$
DECLARE
  op uuid:='00000000-0000-4000-8000-000000000004';
  org uuid:='00000000-0000-4000-8000-000000000001';
  dep uuid:=gen_random_uuid();
  learner uuid:=gen_random_uuid();
  sibling uuid:=gen_random_uuid();
  guardian uuid:=gen_random_uuid();
  denied_guardian uuid:=gen_random_uuid();
  registrar uuid:=gen_random_uuid();
  outsider uuid:=gen_random_uuid();
  en uuid:=gen_random_uuid();
  other_en uuid:=gen_random_uuid();
  assignment_id uuid:=gen_random_uuid();
  authority_id uuid:=gen_random_uuid();
  rid uuid:=gen_random_uuid();
  scope_ref uuid;
  permission_id uuid;
  permission_code text;
  acct uuid:=gen_random_uuid();
  grant_id uuid:=gen_random_uuid();
  sess uuid:=gen_random_uuid();
  first_id uuid:=gen_random_uuid();
  correction_id uuid:=gen_random_uuid();
  other_id uuid:=gen_random_uuid();
  candidate_id uuid:=gen_random_uuid();
  day date:=current_date;
  occurrence uuid;
  session_revision uuid;
  session_learner uuid;
  session_operation uuid;
  session_org uuid;
  person_key uuid;
  account_key uuid;
  self_key uuid;
  session_key uuid;
  personal_sessions jsonb:='{}';
  excuse_absence uuid:=gen_random_uuid();
  excuse_request uuid:=gen_random_uuid();
  excuse_review uuid:=gen_random_uuid();
  excuse_correction uuid:=gen_random_uuid();
  denied_request uuid:=gen_random_uuid();
  denied_review uuid:=gen_random_uuid();
BEGIN
  SELECT id INTO STRICT scope_ref FROM entity_refs
  WHERE kind='operation' AND operation_id=op ORDER BY id LIMIT 1;
  INSERT INTO persons(id,given_name,family_name,status) VALUES
    (learner,'Synthetic','Attendance learner','active'),
    (sibling,'Synthetic','Attendance sibling','active'),
    (guardian,'Synthetic','Attendance guardian','active'),
    (denied_guardian,'Synthetic','Other guardian','active'),
    (registrar,'Synthetic','Attendance registrar','active'),
    (outsider,'Synthetic','Attendance outsider','active');
  INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at)
    VALUES(dep,op,'00000000-0000-4000-8000-000000000008',
      'Attendance acceptance deployment','active',now()-interval '2 days');
  INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
    VALUES(gen_random_uuid(),op,org,'program',now()-interval '2 days','approved',dep);
  INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES
    (en,learner,dep,'active',now()-interval '1 day'),
    (other_en,sibling,dep,'active',now()-interval '1 day');
  INSERT INTO roles(id,code,name) VALUES(rid,'attendance_acceptance_'||rid,'Attendance acceptance');
  FOREACH permission_code IN ARRAY ARRAY['read_attendance','write_attendance'] LOOP
    INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),permission_code) ON CONFLICT(code) DO NOTHING;
    SELECT id INTO STRICT permission_id FROM permissions WHERE code=permission_code;
    INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),rid,permission_id);
  END LOOP;
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
    VALUES(assignment_id,registrar,rid,scope_ref,now()-interval '1 hour');
  INSERT INTO accounts(id,status) VALUES(acct,'active');
  INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
    VALUES(grant_id,acct,registrar,'self',now()-interval '1 hour');
  INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
    VALUES(sess,acct,('synthetic-attendance-regression-'||registrar::text),now()+interval '1 hour',registrar,grant_id,now()-interval '1 minute',now(),'password');
  INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
    VALUES(gen_random_uuid(),sess,acct,registrar,grant_id,'self','self',now()-interval '1 minute');
  INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
    (authority_id,guardian,learner,'{"attendance":true}',registrar,now()-interval '1 hour'),
    (gen_random_uuid(),denied_guardian,learner,'{"conference":true}',registrar,now()-interval '1 hour');

  PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
  PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  PERFORM set_config('becomuna.actor_person_id',registrar::text,true);
  SET LOCAL ROLE becomuna_app;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.daily_attendance_recording_roster(op,day,100,NULL) r
      WHERE r.enrollment_id=en AND r.attendance_id IS NULL AND cardinality(r.presence_ids)=0)
  THEN RAISE EXCEPTION 'unmarked roster row missing or inferred absent'; END IF;
  PERFORM becomuna_auth.record_daily_attendance_decision(sess,('synthetic-attendance-regression-'||registrar::text),
    first_id,en,day,'absent',NULL,ARRAY[]::uuid[]);
  PERFORM becomuna_auth.record_daily_attendance_decision(sess,('synthetic-attendance-regression-'||registrar::text),
    correction_id,en,day,'excused',first_id,ARRAY[]::uuid[]);
  PERFORM becomuna_auth.record_daily_attendance_decision(sess,('synthetic-attendance-regression-'||registrar::text),
    correction_id,en,day,'excused',first_id,ARRAY[]::uuid[]);
  PERFORM becomuna_auth.record_daily_attendance_decision(sess,('synthetic-attendance-regression-'||registrar::text),
    other_id,other_en,day,'absent',NULL,ARRAY[]::uuid[]);
  BEGIN
    PERFORM becomuna_auth.record_daily_attendance_decision(sess,('synthetic-attendance-regression-'||registrar::text),
      candidate_id,en,day,'absent',first_id,ARRAY[]::uuid[]);
    RAISE EXCEPTION 'stale correction accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_daily_attendance(op,100,NULL) r
      WHERE r.attendance_id=correction_id AND r.is_current AND r.supersedes_id=first_id)
  OR NOT EXISTS(SELECT 1 FROM becomuna_auth.my_daily_attendance(op,100,NULL) r
      WHERE r.attendance_id=first_id AND NOT r.is_current)
  THEN RAISE EXCEPTION 'registrar correction lineage missing'; END IF;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.daily_attendance_recording_roster(op,day,100,NULL) r
      WHERE r.enrollment_id=en AND r.attendance_id=correction_id AND r.attendance_state='excused')
  THEN RAISE EXCEPTION 'roster does not reflect current corrected decision'; END IF;
  -- Replaying a superseded original command returns its exact old revision.
  PERFORM becomuna_auth.record_daily_attendance_decision(sess,('synthetic-attendance-regression-'||registrar::text),
    first_id,en,day,'absent',NULL,ARRAY[]::uuid[]);
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.daily_attendance_receipt(sess,
      ('synthetic-attendance-regression-'||registrar::text),first_id) r
      WHERE r.attendance_id=first_id AND r.state='absent' AND NOT r.is_current)
    OR NOT EXISTS(SELECT 1 FROM becomuna_auth.daily_attendance_receipt(sess,
      ('synthetic-attendance-regression-'||registrar::text),correction_id) r
      WHERE r.attendance_id=correction_id AND r.state='excused' AND r.is_current)
  THEN RAISE EXCEPTION 'persisted replay receipt status failed'; END IF;
  -- A caller cannot substitute an operation outside the selected workspace.
  PERFORM set_config('becomuna.workspace_operation_ids',gen_random_uuid()::text,true);
  BEGIN
    PERFORM * FROM becomuna_auth.daily_attendance_recording_roster(op,day,100,NULL);
    RAISE EXCEPTION 'foreign operation roster accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
  PERFORM set_config('becomuna.actor_person_id',learner::text,true);
  IF (SELECT count(*) FROM becomuna_auth.my_daily_attendance(op,100,NULL))<>2
  THEN RAISE EXCEPTION 'learner attendance self read is missing or leaks'; END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.daily_attendance_recording_roster(op,day,100,NULL))
  THEN RAISE EXCEPTION 'learner received staff recording roster'; END IF;
  PERFORM set_config('becomuna.actor_person_id',guardian::text,true);
  IF (SELECT count(*) FROM becomuna_auth.my_daily_attendance(op,100,NULL))<>2
    OR EXISTS(SELECT 1 FROM becomuna_auth.my_daily_attendance(op,100,NULL) r WHERE r.learner_id<>learner)
  THEN RAISE EXCEPTION 'guardian attendance purpose or sibling isolation failed'; END IF;
  PERFORM set_config('becomuna.actor_person_id',denied_guardian::text,true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.my_daily_attendance(op,100,NULL))
  THEN RAISE EXCEPTION 'conference-only guardian received attendance'; END IF;
  PERFORM set_config('becomuna.actor_person_id',outsider::text,true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.my_daily_attendance(op,100,NULL))
    OR EXISTS(SELECT 1 FROM becomuna_auth.daily_attendance_recording_roster(op,day,100,NULL))
  THEN RAISE EXCEPTION 'outsider received attendance'; END IF;
  -- Personal history must not depend on a resolved staff workspace.
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  PERFORM set_config('becomuna.workspace_operation_ids','',true);
  PERFORM set_config('becomuna.actor_person_id',learner::text,true);
  IF (SELECT count(*) FROM becomuna_auth.personal_daily_attendance(learner,NULL,100,NULL))<>2
    OR EXISTS(SELECT 1 FROM becomuna_auth.personal_daily_attendance(sibling,NULL,100,NULL))
    OR EXISTS(SELECT 1 FROM becomuna_auth.personal_daily_attendance(learner,gen_random_uuid(),100,NULL))
  THEN RAISE EXCEPTION 'personal self scope or operation filtering failed'; END IF;
  IF (SELECT count(*) FROM becomuna_auth.personal_daily_attendance(learner,NULL,1,NULL))<>1
    OR (SELECT count(*) FROM becomuna_auth.personal_daily_attendance(
      learner,NULL,100,(SELECT attendance_id FROM becomuna_auth.personal_daily_attendance(learner,NULL,1,NULL))))<>1
  THEN RAISE EXCEPTION 'personal attendance pagination failed'; END IF;
  PERFORM set_config('becomuna.actor_person_id',guardian::text,true);
  IF (SELECT count(*) FROM becomuna_auth.personal_daily_attendance(learner,NULL,100,NULL))<>2
    OR EXISTS(SELECT 1 FROM becomuna_auth.personal_daily_attendance(sibling,NULL,100,NULL))
  THEN RAISE EXCEPTION 'personal guardian scope failed'; END IF;
  PERFORM set_config('becomuna.actor_person_id',denied_guardian::text,true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.personal_daily_attendance(learner,NULL,100,NULL))
  THEN RAISE EXCEPTION 'personal conference-only guardian leaked attendance'; END IF;
  PERFORM set_config('becomuna.actor_person_id',registrar::text,true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.personal_daily_attendance(learner,NULL,100,NULL))
  THEN RAISE EXCEPTION 'personal attendance improperly inherited staff authority'; END IF;
  RESET ROLE;

  IF (SELECT count(*) FROM daily_attendance WHERE enrollment_id=en AND attendance_date=day)<>2
    OR NOT EXISTS(SELECT 1 FROM daily_attendance WHERE id=correction_id AND is_current AND supersedes_id=first_id)
    OR EXISTS(SELECT 1 FROM daily_attendance WHERE id IN (first_id,candidate_id) AND is_current)
  THEN RAISE EXCEPTION 'independent correction persistence failed'; END IF;
  -- Exercise the same authenticated commands used by guardian and staff APIs.
  FOREACH person_key IN ARRAY ARRAY[guardian,sibling,denied_guardian] LOOP
    account_key:=gen_random_uuid(); self_key:=gen_random_uuid(); session_key:=gen_random_uuid();
    INSERT INTO accounts(id,status) VALUES(account_key,'active');
    INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
      VALUES(self_key,account_key,person_key,'self',now()-interval '1 hour');
    INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
      VALUES(session_key,account_key,'synthetic-attendance-'||person_key::text,now()+interval '1 hour',person_key,self_key,now()-interval '1 minute',now(),'password');
    INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
      VALUES(gen_random_uuid(),session_key,account_key,person_key,self_key,'self','self',now()-interval '1 minute');
    personal_sessions:=personal_sessions||jsonb_build_object(person_key::text,session_key);
  END LOOP;
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',registrar::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
  PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
  PERFORM becomuna_auth.record_daily_attendance_decision(sess,('synthetic-attendance-regression-'||registrar::text),
    excuse_absence,en,day-1,'absent',NULL,ARRAY[]::uuid[]);
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  PERFORM set_config('becomuna.workspace_operation_ids','',true);
  PERFORM set_config('becomuna.actor_person_id',denied_guardian::text,true);
  BEGIN
    PERFORM becomuna_auth.submit_attendance_excuse((personal_sessions->>denied_guardian::text)::uuid,
      'synthetic-attendance-'||denied_guardian::text,gen_random_uuid(),excuse_absence,'Not authorized');
    RAISE EXCEPTION 'conference-only guardian submitted excuse';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',guardian::text,true);
  PERFORM becomuna_auth.submit_attendance_excuse((personal_sessions->>guardian::text)::uuid,
    'synthetic-attendance-'||guardian::text,excuse_request,excuse_absence,'Family absence');
  PERFORM becomuna_auth.submit_attendance_excuse((personal_sessions->>guardian::text)::uuid,
    'synthetic-attendance-'||guardian::text,excuse_request,excuse_absence,'Family absence');
  BEGIN
    PERFORM becomuna_auth.submit_attendance_excuse((personal_sessions->>guardian::text)::uuid,
      'synthetic-attendance-'||guardian::text,excuse_request,excuse_absence,'Changed reason');
    RAISE EXCEPTION 'changed excuse replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_attendance_excuse_requests(learner,NULL,100,NULL) x
      WHERE x.request_id=excuse_request AND x.reviewable AND x.review_decision='pending')
  THEN RAISE EXCEPTION 'guardian request readback failed'; END IF;
  PERFORM set_config('becomuna.actor_person_id',sibling::text,true);
  PERFORM becomuna_auth.submit_attendance_excuse((personal_sessions->>sibling::text)::uuid,
    'synthetic-attendance-'||sibling::text,denied_request,other_id,'Learner request');
  IF EXISTS(SELECT 1 FROM becomuna_auth.list_attendance_excuse_requests(learner,NULL,100,NULL))
  THEN RAISE EXCEPTION 'unrelated learner received excuse narrative'; END IF;
  PERFORM set_config('becomuna.actor_person_id',registrar::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
  PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
  BEGIN
    PERFORM becomuna_auth.review_attendance_excuse(sess,('synthetic-attendance-regression-'||registrar::text),
      excuse_request,excuse_review,gen_random_uuid(),'approved','Verified',excuse_correction);
    RAISE EXCEPTION 'wrong operation excuse review accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM becomuna_auth.review_attendance_excuse(sess,('synthetic-attendance-regression-'||registrar::text),
    excuse_request,excuse_review,op,'approved','Verified',excuse_correction);
  PERFORM becomuna_auth.review_attendance_excuse(sess,('synthetic-attendance-regression-'||registrar::text),
    excuse_request,excuse_review,op,'approved','Verified',excuse_correction);
  PERFORM becomuna_auth.review_attendance_excuse(sess,('synthetic-attendance-regression-'||registrar::text),
    denied_request,denied_review,op,'denied','Insufficient documentation',NULL);
  BEGIN
    PERFORM becomuna_auth.review_attendance_excuse(sess,('synthetic-attendance-regression-'||registrar::text),
      excuse_request,gen_random_uuid(),op,'denied','Conflicting review',NULL);
    RAISE EXCEPTION 'second excuse review accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_attendance_excuse_requests(NULL,op,100,NULL) x
      WHERE x.request_id=excuse_request AND x.review_decision='approved' AND NOT x.reviewable)
  THEN RAISE EXCEPTION 'staff approved review missing'; END IF;
  RESET ROLE;
  IF (SELECT count(*) FROM attendance_excuses WHERE attendance_id=excuse_absence)<>2
    OR NOT EXISTS(SELECT 1 FROM daily_attendance WHERE id=excuse_correction AND state='excused' AND supersedes_id=excuse_absence AND is_current)
    OR NOT EXISTS(SELECT 1 FROM daily_attendance WHERE id=other_id AND is_current AND state='absent')
    OR (SELECT count(*) FROM notifications WHERE id=md5('excuse-notification:'||excuse_review::text)::uuid
      AND person_id=guardian AND NOT payload ? 'reason')<>1
  THEN RAISE EXCEPTION 'excuse review persistence, correction, denial or notification failed'; END IF;
  UPDATE role_assignments SET revoked_at=now() WHERE id=assignment_id;
  UPDATE guardian_authorities SET revoked_at=now() WHERE id=authority_id;
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',registrar::text,true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.my_daily_attendance(op,100,NULL))
    OR EXISTS(SELECT 1 FROM becomuna_auth.daily_attendance_recording_roster(op,day,100,NULL))
  THEN RAISE EXCEPTION 'revoked registrar received attendance'; END IF;
  PERFORM set_config('becomuna.actor_person_id',guardian::text,true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.my_daily_attendance(op,100,NULL))
    OR EXISTS(SELECT 1 FROM becomuna_auth.personal_daily_attendance(learner,NULL,100,NULL))
    OR EXISTS(SELECT 1 FROM becomuna_auth.list_attendance_excuse_requests(learner,NULL,100,NULL))
  THEN RAISE EXCEPTION 'revoked guardian received attendance'; END IF;
  RESET ROLE;

  SELECT sp.session_id,a.id,ce.person_id,ce.operation_id,o.operator_id
  INTO STRICT occurrence,session_revision,session_learner,session_operation,session_org
  FROM session_attendance a JOIN session_participants sp ON sp.id=a.participant_id
  JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
  JOIN operations o ON o.id=ce.operation_id
  WHERE a.is_current ORDER BY a.id LIMIT 1;
  PERFORM set_config('becomuna.workspace_organization_id',session_org::text,true);
  PERFORM set_config('becomuna.workspace_operation_ids',session_operation::text,true);
  PERFORM set_config('becomuna.actor_person_id',session_learner::text,true);
  SET LOCAL ROLE becomuna_app;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.session_attendance_history(occurrence,100,NULL) h WHERE h.revision_id=session_revision)
    OR EXISTS(SELECT 1 FROM becomuna_auth.session_attendance_history(occurrence,100,NULL) h WHERE h.learner_id<>session_learner)
  THEN RAISE EXCEPTION 'session attendance learner scope failed'; END IF;
  PERFORM set_config('becomuna.actor_person_id',outsider::text,true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.session_attendance_history(occurrence,100,NULL))
  THEN RAISE EXCEPTION 'outsider received session attendance'; END IF;
  RESET ROLE;
END $attendance$;
ROLLBACK;
