-- 0178-review-recording-attendance: daily attendance dates a presence in its
-- site's time zone, and an internal helper is not executable by the
-- application role. Harbor Hall (site 3) is in America/Los_Angeles. The
-- recording attempt reset is proved by
-- review-recording-attendance-0178-recording-check.sql inside
-- native_meeting_recording.sql. Register this file in run_scenarios.py with 0178.
-- Everything rolls back.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL TIME ZONE 'UTC';

DO $$
BEGIN
  IF has_function_privilege('becomuna_app',
      'becomuna_auth.instruction_materialize_session_activities(uuid,uuid,uuid,timestamptz)','EXECUTE') THEN
    RAISE EXCEPTION 'the application role can materialize session activities directly';
  END IF;
END $$;

DO $attendance$
DECLARE
  op uuid:='00000000-0000-4000-8000-000000000004';
  org uuid:='00000000-0000-4000-8000-000000000001';
  dep uuid:='17800000-0000-4000-8000-000000000001';
  learner uuid:='17800000-0000-4000-8000-000000000002';
  registrar uuid:='17800000-0000-4000-8000-000000000003';
  en uuid:='17800000-0000-4000-8000-000000000004';
  room uuid:='17800000-0000-4000-8000-000000000005';
  ev uuid:='17800000-0000-4000-8000-000000000006';
  block uuid:='17800000-0000-4000-8000-000000000007';
  presence uuid:='17800000-0000-4000-8000-000000000008';
  rid uuid:='17800000-0000-4000-8000-000000000009';
  acct uuid:='17800000-0000-4000-8000-00000000000a';
  grant_id uuid:='17800000-0000-4000-8000-00000000000b';
  sess uuid:='17800000-0000-4000-8000-00000000000c';
  digest text:='synthetic-0178-attendance';
  scope_ref uuid;
  permission_id uuid;
  permission_code text;
  local_day date:='2026-06-06';
BEGIN
  SELECT id INTO STRICT scope_ref FROM entity_refs
   WHERE kind='operation' AND operation_id=op ORDER BY id LIMIT 1;
  INSERT INTO persons(id,given_name,family_name,status) VALUES
    (learner,'Synthetic','Evening learner','active'),
    (registrar,'Synthetic','Evening registrar','active');
  INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at)
    VALUES(dep,op,'00000000-0000-4000-8000-000000000008','Evening deployment','active','2026-06-01 00:00+00');
  INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
    VALUES(gen_random_uuid(),op,org,'program','2026-06-01 00:00+00','approved',dep);
  -- Enrolled from the evening of June 6 in Los Angeles (03:00 on June 7 UTC).
  INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at)
    VALUES(en,learner,dep,'active','2026-06-07 01:00+00');
  INSERT INTO spaces(id,site_id,name,capacity,kind,status)
    VALUES(room,'00000000-0000-4000-8000-000000000003','Evening room',12,'classroom','active');
  INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
    VALUES(ev,'00000000-0000-4000-8000-000000000090','Evening study','instruction',
      '2026-06-07 03:00+00','2026-06-07 05:00+00','scheduled');
  INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
    VALUES(gen_random_uuid(),ev,room,'2026-06-07 03:00+00','2026-06-07 05:00+00','confirmed');
  INSERT INTO supervision_blocks(id,operation_id,event_id,space_id) VALUES(block,op,ev,room);
  -- 20:30 on June 6 in Los Angeles; already June 7 in UTC.
  INSERT INTO physical_presence(id,block_id,enrollment_id,person_id,recorded_by,arrived_at)
    VALUES(presence,block,en,learner,registrar,'2026-06-07 03:30+00');

  INSERT INTO roles(id,code,name) VALUES(rid,'attendance_0178_'||rid,'Attendance 0178');
  FOREACH permission_code IN ARRAY ARRAY['read_attendance','write_attendance'] LOOP
    INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),permission_code) ON CONFLICT(code) DO NOTHING;
    SELECT id INTO STRICT permission_id FROM permissions WHERE code=permission_code;
    INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),rid,permission_id);
  END LOOP;
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
    VALUES(gen_random_uuid(),registrar,rid,scope_ref,now()-interval '1 hour');
  INSERT INTO accounts(id,status) VALUES(acct,'active');
  INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
    VALUES(grant_id,acct,registrar,'self',now()-interval '1 hour');
  INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,
    authenticated_at,last_activity_at,authentication_method)
    VALUES(sess,acct,digest,now()+interval '1 hour',registrar,grant_id,now()-interval '1 minute',now(),'password');
  INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
    VALUES(gen_random_uuid(),sess,acct,registrar,grant_id,'self','self',now()-interval '1 minute');

  PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
  PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  PERFORM set_config('becomuna.actor_person_id',registrar::text,true);
  SET LOCAL ROLE becomuna_app;

  -- The evening arrival is evidence for June 6, the day it happened there.
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.daily_attendance_recording_roster(op,local_day,100,NULL) r
      WHERE r.enrollment_id=en AND r.presence_ids=ARRAY[presence]) THEN
    RAISE EXCEPTION 'evening presence missing from its local day';
  END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.daily_attendance_recording_roster(op,local_day+1,100,NULL) r
      WHERE r.enrollment_id=en AND cardinality(r.presence_ids)>0) THEN
    RAISE EXCEPTION 'evening presence counted on the next UTC day';
  END IF;
  PERFORM becomuna_auth.record_daily_attendance_decision(sess,digest,
    '17800000-0000-4000-8000-00000000000d',en,local_day,'present',NULL,ARRAY[presence]);
  BEGIN
    PERFORM becomuna_auth.record_daily_attendance_decision(sess,digest,
      '17800000-0000-4000-8000-00000000000e',en,local_day+1,'present',NULL,ARRAY[presence]);
    RAISE EXCEPTION 'presence accepted as evidence for another local day';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.daily_attendance_recording_roster(op,local_day,100,NULL) r
      WHERE r.enrollment_id=en AND r.attendance_state='present') THEN
    RAISE EXCEPTION 'recorded evening attendance missing from the roster';
  END IF;
  -- A day that has not started anywhere is refused.
  IF EXISTS(SELECT 1 FROM becomuna_auth.daily_attendance_recording_roster(op,current_date+2,100,NULL)) THEN
    RAISE EXCEPTION 'future roster returned rows';
  END IF;
  RESET ROLE;
END $attendance$;
ROLLBACK;
