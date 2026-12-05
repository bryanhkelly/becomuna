-- Advance-notice scenario. No official daily attendance is created by a notice.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN RAISE EXCEPTION 'requires disposable database'; END IF;
END $guard$;
\ir attendance-advance-notices.sql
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
 day date:=(now() AT TIME ZONE 'America/Los_Angeles')::date+2;
 local_start timestamptz;
 batch uuid:=gen_random_uuid(); failed_batch uuid:=gen_random_uuid();
 id_a uuid:=gen_random_uuid(); id_b uuid:=gen_random_uuid(); fail_a uuid:=gen_random_uuid(); fail_b uuid:=gen_random_uuid();
 guardian uuid:=gen_random_uuid(); guardian_account uuid:=gen_random_uuid(); guardian_grant uuid:=gen_random_uuid(); guardian_session uuid:=gen_random_uuid();
 guardian_digest text:='attendance-notice-'||guardian::text; authority uuid:=gen_random_uuid();
 notice uuid:=gen_random_uuid(); resolution uuid:=gen_random_uuid(); withdrawn uuid:=gen_random_uuid(); withdrawal uuid:=gen_random_uuid();
BEGIN
 local_start:=(day::timestamp+interval '10 hours') AT TIME ZONE 'America/Los_Angeles';
 SELECT id INTO STRICT scope_ref FROM entity_refs WHERE kind='operation' AND operation_id=op ORDER BY id LIMIT 1;
 INSERT INTO persons(id,given_name,family_name,status) VALUES
  (staff,'Synthetic','Attendance operator','active'),(a,'Synthetic','Learner A','active'),
  (b,'Synthetic','Learner B','active'),(outsider,'Synthetic','Outsider','active');
 INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at)
 VALUES(dep,op,'00000000-0000-4000-8000-000000000008','Attendance schedule fixture','active',local_start-interval '5 days');
 INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
 VALUES(gen_random_uuid(),op,org,'program',local_start-interval '5 days','approved',dep);
 INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES(gen_random_uuid(),dep,site);
 INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at)
 VALUES(cl,dep,'Onsite workshop','active','onsite',local_start-interval '5 days');
 INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES
 (en_a,a,dep,'active',local_start-interval '5 days'),(en_b,b,dep,'active',local_start-interval '5 days');
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES
 (ce_a,cl,en_a,a,'active','noncredit',local_start-interval '5 days',dep,op),
 (ce_b,cl,en_b,b,'active','noncredit',local_start-interval '5 days',dep,op);
 INSERT INTO calendars(id,operation_id,name,timezone) VALUES(cal,op,'Attendance schedule','America/Los_Angeles');
 INSERT INTO spaces(id,site_id,name,kind,status,capacity) VALUES(room,site,'Attendance room','classroom','active',20);
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
 (event_a,cal,'Evening workshop','instruction',local_start,local_start+interval '30 minutes','scheduled'),
 (event_b,cal,'Earlier workshop','instruction',local_start-interval '2 hours',local_start-interval '1 hour','scheduled'),
 (event_cancel,cal,'Canceled workshop','instruction',local_start-interval '4 hours',local_start-interval '3 hours','cancelled');
 INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state,actual_start,actual_end) VALUES
 (occ_a,cl,'onsite',event_a,'scheduled',NULL,NULL),
 (occ_b,cl,'onsite',event_b,'scheduled',NULL,NULL),
 (occ_cancel,cl,'onsite',event_cancel,'cancelled',NULL,NULL);
 INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state) VALUES
 (gen_random_uuid(),event_a,room,local_start,local_start+interval '30 minutes','confirmed'),
 (gen_random_uuid(),event_b,room,local_start-interval '2 hours',local_start-interval '1 hour','confirmed'),
 (gen_random_uuid(),event_cancel,room,local_start-interval '4 hours',local_start-interval '3 hours','confirmed');
 INSERT INTO session_staff(id,session_id,person_id,role) VALUES(gen_random_uuid(),occ_a,staff,'facilitator');
 INSERT INTO session_participants(id,session_id,class_enrollment_id) VALUES
 (participant_a,occ_a,ce_a),(participant_b,occ_a,ce_b);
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

 INSERT INTO persons(id,given_name,family_name,status) VALUES(guardian,'Synthetic','Guardian','active');
 INSERT INTO accounts(id,status) VALUES(guardian_account,'active');
 INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
 VALUES(guardian_grant,guardian_account,guardian,'self',now()-interval '1 hour');
 INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
 VALUES(guardian_session,guardian_account,guardian_digest,now()+interval '1 hour',guardian,guardian_grant,now()-interval '1 minute',now(),'password');
 INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES(gen_random_uuid(),guardian_session,guardian_account,guardian,guardian_grant,'self','self',now()-interval '1 minute');
 INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
 VALUES(authority,guardian,a,'{"attendance":true}',staff,now()-interval '1 hour');
 PERFORM set_config('becomuna.actor_person_id',guardian::text,true);
 SET LOCAL ROLE becomuna_app;
 IF (SELECT count(*) FROM becomuna_auth.personal_attendance_notice_days(a,day,day) s
   WHERE s.enrollment_id=en_a AND cardinality(s.occurrence_ids)=2 AND NOT occ_cancel=ANY(s.occurrence_ids))<>1
 THEN RAISE EXCEPTION 'upcoming day schedule projection failed'; END IF;
 BEGIN
  PERFORM becomuna_auth.personal_attendance_notice_days(b,day,day);
  RAISE EXCEPTION 'unrelated learner schedule exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.submit_attendance_absence_notice(guardian_session,guardian_digest,notice,en_b,day,'Wrong learner');
  RAISE EXCEPTION 'unrelated learner notice accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.submit_attendance_absence_notice(guardian_session,guardian_digest,notice,en_a,day+1,'Unscheduled day');
  RAISE EXCEPTION 'unscheduled day accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM becomuna_auth.submit_attendance_absence_notice(guardian_session,guardian_digest,withdrawn,en_a,day,'Original plan');
 PERFORM becomuna_auth.resolve_attendance_absence_notice(guardian_session,guardian_digest,withdrawn,withdrawal,'withdrawn',NULL);
 PERFORM becomuna_auth.resolve_attendance_absence_notice(guardian_session,guardian_digest,withdrawn,withdrawal,'withdrawn',NULL);
 PERFORM becomuna_auth.submit_attendance_absence_notice(guardian_session,guardian_digest,notice,en_a,day,'Updated family plans');
 PERFORM becomuna_auth.submit_attendance_absence_notice(guardian_session,guardian_digest,notice,en_a,day,'Updated family plans');
 BEGIN
  PERFORM becomuna_auth.submit_attendance_absence_notice(guardian_session,guardian_digest,notice,en_a,day,'Changed payload');
  RAISE EXCEPTION 'changed replay accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF (SELECT count(*) FROM becomuna_auth.list_attendance_absence_notices(a,NULL,100,NULL) n WHERE n.notice_id IN(notice,withdrawn))<>2
 THEN RAISE EXCEPTION 'personal notice history missing'; END IF;
 BEGIN
  PERFORM becomuna_auth.resolve_attendance_absence_notice(guardian_session,guardian_digest,notice,resolution,'acknowledged',op);
  RAISE EXCEPTION 'guardian self acknowledgement accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id',staff::text,true);
 PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
 PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);
 BEGIN
  PERFORM becomuna_auth.resolve_attendance_absence_notice(sid,digest,notice,resolution,'acknowledged',gen_random_uuid());
  RAISE EXCEPTION 'wrong operation acknowledgement accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM becomuna_auth.resolve_attendance_absence_notice(sid,digest,notice,resolution,'acknowledged',op);
 PERFORM becomuna_auth.resolve_attendance_absence_notice(sid,digest,notice,resolution,'acknowledged',op);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_attendance_absence_notices(NULL,op,100,NULL) n
  WHERE n.notice_id=notice AND n.state='acknowledged' AND n.resolved_by=staff)
 THEN RAISE EXCEPTION 'staff notice acknowledgement missing'; END IF;
 RESET ROLE;
 IF EXISTS(SELECT 1 FROM daily_attendance WHERE enrollment_id=en_a)
 OR (SELECT count(*) FROM attendance_absence_notices WHERE id IN(notice,withdrawn))<>2
 OR (SELECT count(*) FROM notifications WHERE id=md5('absence-notice-notification:'||resolution::text)::uuid AND person_id=guardian AND NOT payload ? 'reason')<>1
 THEN RAISE EXCEPTION 'notice persistence, notification or attendance separation failed'; END IF;
 UPDATE guardian_authorities SET revoked_at=now() WHERE id=authority;
 PERFORM set_config('becomuna.actor_person_id',guardian::text,true);
 SET LOCAL ROLE becomuna_app;
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_attendance_absence_notices(a,NULL,100,NULL))
 THEN RAISE EXCEPTION 'revoked guardian notice access retained'; END IF;
 RESET ROLE;
END $scenario$;
ROLLBACK;
