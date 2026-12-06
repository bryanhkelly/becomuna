-- Canonical disposable acceptance: native onsite schedule, learner-day
-- deduplication, canceled occurrence exclusion, atomic explicit batch.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN
  RAISE EXCEPTION 'attendance operations require a disposable test database';
 END IF;
END $guard$;
\ir attendance-registrar-read.sql
\ir attendance-operations.sql
DO $scenario$
DECLARE
 op uuid:='00000000-0000-4000-8000-000000000004';
 org uuid:='00000000-0000-4000-8000-000000000001';
 site uuid:='00000000-0000-4000-8000-000000000003';
 dep uuid:=gen_random_uuid(); cl uuid:=gen_random_uuid();
 staff uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
 en_a uuid:=gen_random_uuid(); en_b uuid:=gen_random_uuid();
 ce_a uuid:=gen_random_uuid(); ce_b uuid:=gen_random_uuid();
 cal uuid:=gen_random_uuid(); room uuid:=gen_random_uuid();
 event_a uuid:=gen_random_uuid(); event_b uuid:=gen_random_uuid(); event_cancel uuid:=gen_random_uuid();
 occ_a uuid:=gen_random_uuid(); occ_b uuid:=gen_random_uuid(); occ_cancel uuid:=gen_random_uuid();
 participant_a uuid:=gen_random_uuid(); participant_b uuid:=gen_random_uuid();
 revision_a uuid:=gen_random_uuid(); revision_b uuid:=gen_random_uuid();
 scope_ref uuid; role_key uuid:=gen_random_uuid(); perm text; perm_key uuid;
 acct uuid:=gen_random_uuid(); self_grant uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
 digest text:='attendance-operations-'||staff::text;
 day date:=(now() AT TIME ZONE 'America/Los_Angeles')::date-1;
 local_start timestamptz;
 batch uuid:=gen_random_uuid(); failed_batch uuid:=gen_random_uuid();
 id_a uuid:=gen_random_uuid(); id_b uuid:=gen_random_uuid(); fail_a uuid:=gen_random_uuid(); fail_b uuid:=gen_random_uuid();
 entries jsonb; invalid_entries jsonb; result_ids uuid[];
BEGIN
 local_start:=(day::timestamp+interval '23 hours') AT TIME ZONE 'America/Los_Angeles';
 SELECT id INTO STRICT scope_ref FROM entity_refs WHERE kind='operation' AND operation_id=op ORDER BY id LIMIT 1;
 INSERT INTO persons(id,given_name,family_name,status) VALUES
  (staff,'Synthetic','Attendance operator','active'),(a,'Synthetic','Learner A','active'),
  (b,'Synthetic','Learner B','active'),(outsider,'Synthetic','Outsider','active');
 INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at)
 VALUES(dep,op,'00000000-0000-4000-8000-000000000008','Attendance schedule fixture','active',local_start-interval '2 days');
 INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
 VALUES(gen_random_uuid(),op,org,'program',local_start-interval '2 days','approved',dep);
 INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES(gen_random_uuid(),dep,site);
 INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at)
 VALUES(cl,dep,'Onsite workshop','active','onsite',local_start-interval '1 day');
 INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES
 (en_a,a,dep,'active',local_start-interval '1 day'),(en_b,b,dep,'active',local_start-interval '1 day');
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES
 (ce_a,cl,en_a,a,'active','noncredit',local_start-interval '1 day',dep,op),
 (ce_b,cl,en_b,b,'active','noncredit',local_start-interval '1 day',dep,op);
 INSERT INTO calendars(id,operation_id,name,timezone) VALUES(cal,op,'Attendance schedule','America/Los_Angeles');
 INSERT INTO spaces(id,site_id,name,kind,status,capacity) VALUES(room,site,'Attendance room','classroom','active',20);
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
 (event_a,cal,'Evening workshop','instruction',local_start,local_start+interval '30 minutes','completed'),
 (event_b,cal,'Earlier workshop','instruction',local_start-interval '2 hours',local_start-interval '1 hour','completed'),
 (event_cancel,cal,'Canceled workshop','instruction',local_start-interval '4 hours',local_start-interval '3 hours','cancelled');
 INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state,actual_start,actual_end) VALUES
 (occ_a,cl,'onsite',event_a,'completed',local_start,local_start+interval '30 minutes'),
 (occ_b,cl,'onsite',event_b,'completed',local_start-interval '2 hours',local_start-interval '1 hour'),
 (occ_cancel,cl,'onsite',event_cancel,'cancelled',NULL,NULL);
 INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state) VALUES
 (gen_random_uuid(),event_a,room,local_start,local_start+interval '30 minutes','released'),
 (gen_random_uuid(),event_b,room,local_start-interval '2 hours',local_start-interval '1 hour','released'),
 (gen_random_uuid(),event_cancel,room,local_start-interval '4 hours',local_start-interval '3 hours','released');
 INSERT INTO session_staff(id,session_id,person_id,role) VALUES(gen_random_uuid(),occ_a,staff,'facilitator');
 INSERT INTO session_participants(id,session_id,class_enrollment_id) VALUES
 (participant_a,occ_a,ce_a),(participant_b,occ_a,ce_b);
 INSERT INTO session_attendance(id,participant_id,recorded_by,state,observed_at) VALUES
 (revision_a,participant_a,staff,'present',local_start),
 (revision_b,participant_b,staff,'absent',local_start);
 INSERT INTO roles(id,code,name) VALUES(role_key,'attendance_operations_'||role_key,'Attendance operator');
 FOREACH perm IN ARRAY ARRAY['read_attendance','write_attendance','manage_delivery'] LOOP
  INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),perm) ON CONFLICT(code) DO NOTHING;
  SELECT id INTO STRICT perm_key FROM permissions WHERE code=perm;
  INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_key,perm_key);
 END LOOP;
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
 (gen_random_uuid(),staff,role_key,scope_ref,now()-interval '1 hour');
 INSERT INTO accounts(id,status) VALUES(acct,'active');
 INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES(self_grant,acct,staff,'self',now()-interval '1 hour');
 INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
 VALUES(sid,acct,digest,now()+interval '1 hour',staff,self_grant,now()-interval '1 minute',now(),'password');
 INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES(gen_random_uuid(),sid,acct,staff,self_grant,'self','self',now()-interval '1 minute');
 PERFORM set_config('becomuna.actor_person_id',staff::text,true);
 PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
 PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);
 SET LOCAL ROLE becomuna_app;
 IF (SELECT count(*) FROM becomuna_auth.expected_daily_attendance(op,day,100,NULL) r WHERE r.enrollment_id IN (en_a,en_b)
   AND r.attendance_id IS NULL AND r.attendance_state IS NULL AND cardinality(r.occurrence_ids)=2
   AND NOT occ_cancel=ANY(r.occurrence_ids) AND r.site_ids=ARRAY[site])<>2
 THEN RAISE EXCEPTION 'expected local days or unmarked state failed'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.expected_daily_attendance(op,day+1,100,NULL) r WHERE r.enrollment_id IN(en_a,en_b))
 THEN RAISE EXCEPTION 'UTC rollover produced wrong attendance day'; END IF;
 IF (SELECT count(*) FROM becomuna_auth.session_attendance_history(occ_a,100,NULL))<>2
 THEN RAISE EXCEPTION 'staff session history missing'; END IF;
 PERFORM set_config('becomuna.actor_person_id',a::text,true);
 IF (SELECT count(*) FROM becomuna_auth.session_attendance_history(occ_a,100,NULL))<>1
    OR NOT EXISTS(SELECT 1 FROM becomuna_auth.session_attendance_history(occ_a,100,NULL) r WHERE r.revision_id=revision_a)
 THEN RAISE EXCEPTION 'learner session history scope failed'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.expected_daily_attendance(op,day,100,NULL))
 THEN RAISE EXCEPTION 'learner received staff expectations'; END IF;
 PERFORM set_config('becomuna.actor_person_id',outsider::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.session_attendance_history(occ_a,100,NULL))
 THEN RAISE EXCEPTION 'outsider received session history'; END IF;
 PERFORM set_config('becomuna.actor_person_id',staff::text,true);
 invalid_entries:=jsonb_build_array(
  jsonb_build_object('enrollmentId',en_a,'attendanceId',fail_a,'state','absent','presenceIds','[]'::jsonb),
  jsonb_build_object('enrollmentId',en_b,'attendanceId',fail_b,'state','present','presenceIds','[]'::jsonb));
 BEGIN
  PERFORM becomuna_auth.record_daily_attendance_batch(sid,digest,op,day,failed_batch,invalid_entries);
  RAISE EXCEPTION 'invalid batch accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 RESET ROLE;
 IF EXISTS(SELECT 1 FROM daily_attendance WHERE id IN(fail_a,fail_b))
    OR EXISTS(SELECT 1 FROM domain_events WHERE id=failed_batch)
 THEN RAISE EXCEPTION 'failed batch partially committed'; END IF;
 SET LOCAL ROLE becomuna_app;
 entries:=jsonb_build_array(
  jsonb_build_object('enrollmentId',en_a,'attendanceId',id_a,'state','absent','presenceIds','[]'::jsonb),
  jsonb_build_object('enrollmentId',en_b,'attendanceId',id_b,'state','absent','presenceIds','[]'::jsonb));
 result_ids:=becomuna_auth.record_daily_attendance_batch(sid,digest,op,day,batch,entries);
 -- The command returns receipts in normalized enrollment-id order.
IF result_ids<>(CASE WHEN en_a<en_b THEN ARRAY[id_a,id_b] ELSE ARRAY[id_b,id_a] END) OR becomuna_auth.record_daily_attendance_batch(
   sid,digest,op,day,batch,jsonb_build_array(entries->1,entries->0))<>result_ids
 THEN RAISE EXCEPTION 'batch receipt or normalized replay failed'; END IF;
 BEGIN
  PERFORM becomuna_auth.record_daily_attendance_batch(sid,digest,op,day,batch,
    jsonb_set(entries,'{0,state}','"excused"'::jsonb));
  RAISE EXCEPTION 'changed batch replay accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF (SELECT count(*) FROM becomuna_auth.expected_daily_attendance(op,day,100,NULL) r
     WHERE r.enrollment_id IN(en_a,en_b) AND r.attendance_id IN(id_a,id_b) AND r.attendance_state='absent')<>2
 THEN RAISE EXCEPTION 'expected roster did not reflect explicit attendance'; END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.attendance_period_summary(op,day,day) r
     WHERE r.attendance_date=day AND r.expected=r.marked+r.unmarked
       AND r.marked=r.present+r.late+r.partial+r.absent+r.excused AND r.absent>=2)
 THEN RAISE EXCEPTION 'attendance period summary did not reconcile'; END IF;
 PERFORM set_config('becomuna.actor_person_id',outsider::text,true);
 BEGIN
   PERFORM becomuna_auth.attendance_period_summary(op,day,day);
   RAISE EXCEPTION 'unauthorized attendance summary accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id',staff::text,true);
 RESET ROLE;
 IF (SELECT count(*) FROM daily_attendance WHERE id IN(id_a,id_b) AND is_current AND state='absent')<>2
    OR (SELECT count(*) FROM domain_events WHERE id=batch AND event_kind='attendance.batch_recorded')<>1
 THEN RAISE EXCEPTION 'batch independent persistence failed'; END IF;
END $scenario$;
ROLLBACK;
