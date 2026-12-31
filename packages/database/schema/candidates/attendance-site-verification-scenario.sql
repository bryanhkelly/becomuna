-- Canonical rollback-only scenario for site scope and independent facilitator verification.
-- A session's staff record by their place on it for 96 hours; the office by its role at any time (0292).
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN RAISE EXCEPTION 'requires disposable database'; END IF;
END $guard$;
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
 scope_ref uuid; site_ref uuid; assignment_id uuid:=gen_random_uuid(); site_assignment uuid:=gen_random_uuid();
 other_site uuid:=gen_random_uuid(); other_room uuid:=gen_random_uuid(); other_ref uuid;
 office uuid:=gen_random_uuid(); office_role uuid:=gen_random_uuid(); class_place uuid:=gen_random_uuid();
 run_a uuid:=gen_random_uuid(); run_b uuid:=gen_random_uuid(); old_participant uuid:=gen_random_uuid(); correction uuid:=gen_random_uuid();
 role_key uuid:=gen_random_uuid(); perm text; perm_key uuid;
 acct uuid:=gen_random_uuid(); self_grant uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
 digest text:='attendance-operations-'||staff::text;
 day date:=((now()-interval '1 hour') AT TIME ZONE 'America/Los_Angeles')::date;
 local_start timestamptz;
 batch uuid:=gen_random_uuid(); failed_batch uuid:=gen_random_uuid();
 id_a uuid:=gen_random_uuid(); id_b uuid:=gen_random_uuid(); fail_a uuid:=gen_random_uuid(); fail_b uuid:=gen_random_uuid();
 entries jsonb; invalid_entries jsonb; result_ids uuid[];
BEGIN
 local_start:=now()-interval '1 hour';
 SELECT id INTO STRICT scope_ref FROM entity_refs WHERE kind='operation' AND operation_id=op ORDER BY id LIMIT 1;
 INSERT INTO persons(id,given_name,family_name,status) VALUES
  (staff,'Synthetic','Attendance operator','active'),(a,'Synthetic','Learner A','active'),
  (b,'Synthetic','Learner B','active'),(outsider,'Synthetic','Outsider','active'),
  (office,'Synthetic','Office','active');
 INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at)
 VALUES(dep,op,'00000000-0000-4000-8000-000000000008','Attendance schedule fixture','active',local_start-interval '10 days');
 INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
 VALUES(gen_random_uuid(),op,org,'program',local_start-interval '10 days','approved',dep);
 INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES(gen_random_uuid(),dep,site);
 INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at)
 VALUES(cl,dep,'Facilitated workshop','active','facilitated',local_start-interval '10 days');
 INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES
 (en_a,a,dep,'active',local_start-interval '10 days'),(en_b,b,dep,'active',local_start-interval '10 days');
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES
 (ce_a,cl,en_a,a,'active','noncredit',local_start-interval '10 days',dep,op),
 (ce_b,cl,en_b,b,'active','noncredit',local_start-interval '10 days',dep,op);
 INSERT INTO calendars(id,operation_id,name,timezone) VALUES(cal,op,'Attendance schedule','America/Los_Angeles');
 INSERT INTO spaces(id,site_id,name,kind,status,capacity) VALUES(room,site,'Attendance room','classroom','active',20);
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
 (event_a,cal,'Evening workshop','instruction',local_start,local_start+interval '30 minutes','completed'),
 (event_b,cal,'Earlier workshop','instruction',local_start-interval '4 days',local_start-interval '4 days'+interval '30 minutes','completed'),
 (event_cancel,cal,'Canceled workshop','instruction',local_start-interval '4 hours',local_start-interval '3 hours','cancelled');
 INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state,actual_start,actual_end) VALUES
 (occ_a,cl,'facilitated',event_a,'completed',local_start,local_start+interval '30 minutes'),
 (occ_b,cl,'facilitated',event_b,'completed',local_start-interval '4 days',local_start-interval '4 days'+interval '30 minutes'),
 (occ_cancel,cl,'facilitated',event_cancel,'cancelled',NULL,NULL);
 INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state) VALUES
 (gen_random_uuid(),event_a,room,local_start,local_start+interval '30 minutes','released'),
 (gen_random_uuid(),event_b,room,local_start-interval '4 days',local_start-interval '4 days'+interval '30 minutes','released'),
 (gen_random_uuid(),event_cancel,room,local_start-interval '4 hours',local_start-interval '3 hours','released');
 INSERT INTO session_staff(id,session_id,person_id,role) VALUES(gen_random_uuid(),occ_a,staff,'facilitator');
 INSERT INTO session_participants(id,session_id,class_enrollment_id) VALUES
 (participant_a,occ_a,ce_a),(participant_b,occ_a,ce_b);
 INSERT INTO session_attendance(id,participant_id,recorded_by,state,observed_at) VALUES
 (revision_a,participant_a,staff,'present',local_start),
 (revision_b,participant_b,staff,'absent',local_start);
 INSERT INTO roles(id,code,name) VALUES(role_key,'attendance_operations_'||role_key,'Attendance operator');
 FOREACH perm IN ARRAY ARRAY['read_attendance','manage_delivery'] LOOP
  INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),perm) ON CONFLICT(code) DO NOTHING;
  SELECT id INTO STRICT perm_key FROM permissions WHERE code=perm;
  INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_key,perm_key);
 END LOOP;
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
 (assignment_id,staff,role_key,scope_ref,now()-interval '1 hour');
 -- The office reads and corrects by its own role, on no session's staff.
 INSERT INTO roles(id,code,name) VALUES(office_role,'attendance_office_'||office_role,'Attendance office');
 INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),'write_attendance') ON CONFLICT(code) DO NOTHING;
 INSERT INTO role_permissions(id,role_id,permission_id)
 SELECT gen_random_uuid(),office_role,id FROM permissions WHERE code IN('read_attendance','write_attendance');
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
 (gen_random_uuid(),office,office_role,scope_ref,now()-interval '1 hour');
 INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES
 (class_place,cl,staff,'facilitator',local_start-interval '10 days');
 INSERT INTO accounts(id,status) VALUES(acct,'active');
 INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES(self_grant,acct,staff,'self',now()-interval '1 hour');
 INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
 VALUES(sid,acct,digest,now()+interval '1 hour',staff,self_grant,now()-interval '1 minute',now(),'password');
 INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES(gen_random_uuid(),sid,acct,staff,self_grant,'self','self',now()-interval '1 minute');

 INSERT INTO sites(id,name,kind,timezone,status,owner_id)
 VALUES(other_site,'Other site','physical','America/Los_Angeles','active',org);
 INSERT INTO operation_sites(id,operation_id,site_id,valid_from)
 VALUES(gen_random_uuid(),op,other_site,now()-interval '10 days');
 INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES(gen_random_uuid(),dep,other_site);
 INSERT INTO spaces(id,site_id,name,kind,status,capacity) VALUES(other_room,other_site,'Other room','classroom','active',20);
 INSERT INTO entity_refs(id,kind,site_id) VALUES(gen_random_uuid(),'site',site),(gen_random_uuid(),'site',other_site)
 ON CONFLICT DO NOTHING;
 SELECT id INTO STRICT site_ref FROM entity_refs WHERE kind='site' AND site_id=site;
 SELECT id INTO STRICT other_ref FROM entity_refs WHERE kind='site' AND site_id=other_site;
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
 VALUES(site_assignment,staff,role_key,site_ref,now()-interval '1 hour'),
 (gen_random_uuid(),office,office_role,site_ref,now()-interval '1 hour');
 INSERT INTO session_staff(id,session_id,person_id,role)
 VALUES(gen_random_uuid(),occ_b,staff,'facilitator');
 INSERT INTO session_participants(id,session_id,class_enrollment_id)
 VALUES(old_participant,occ_b,ce_a);
 INSERT INTO session_delivery_runs(id,session_id,delivery_mode,facilitator_id,state,started_at,ended_at)
 VALUES(run_a,occ_a,'facilitated',staff,'ended',local_start,local_start+interval '30 minutes'),
 (run_b,occ_b,'facilitated',staff,'ended',local_start-interval '4 days',local_start-interval '4 days'+interval '30 minutes');
 PERFORM set_config('becomuna.actor_person_id',staff::text,true);
 PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
 PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);
 SET LOCAL ROLE becomuna_app;
 IF (SELECT count(*) FROM becomuna_auth.site_session_attendance_roster(op,site,day,100,NULL) r
   WHERE r.participant_id IN(participant_a,participant_b))<>2
 OR NOT EXISTS(SELECT 1 FROM becomuna_auth.site_session_attendance_roster(op,site,day,100,NULL) r
   WHERE r.participant_id=participant_a AND r.can_record AND r.revision_id=revision_a AND r.run_id=run_a AND r.verification_closes_at>now())
 OR NOT EXISTS(SELECT 1 FROM becomuna_auth.site_session_attendance_roster(op,site,day,100,NULL) r
   WHERE r.participant_id=participant_b AND r.can_record AND r.run_id=run_a)
 THEN RAISE EXCEPTION 'site roster failed session staff authority'; END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.session_attendance_verification_context(occ_a) r
   WHERE r.requires_verification AND r.verification_open AND r.run_id=run_a AND r.closes_at>now())
 OR NOT EXISTS(SELECT 1 FROM becomuna_auth.session_attendance_verification_context(occ_b) r
   WHERE r.requires_verification AND NOT r.verification_open AND r.run_id=run_b AND r.closes_at<now())
 THEN RAISE EXCEPTION 'verification context did not reflect exact open and expired windows'; END IF;
 PERFORM set_config('becomuna.actor_person_id',office::text,true);
 IF (SELECT count(*) FROM becomuna_auth.site_session_attendance_roster(op,site,day,100,NULL) r
   WHERE r.participant_id IN(participant_a,participant_b) AND r.can_record AND r.run_id=run_a
     AND r.verification_closes_at IS NULL)<>2
 OR NOT EXISTS(SELECT 1 FROM becomuna_auth.session_attendance_verification_context(occ_b) r
   WHERE r.requires_verification AND r.verification_open AND r.run_id=run_b AND r.closes_at IS NULL)
 THEN RAISE EXCEPTION 'the office cannot correct attendance after the deadline'; END IF;
 PERFORM set_config('becomuna.actor_person_id',outsider::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.session_attendance_verification_context(occ_a))
 THEN RAISE EXCEPTION 'outsider received verification context'; END IF;
 PERFORM set_config('becomuna.actor_person_id',staff::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.site_session_attendance_roster(op,other_site,day,100,NULL))
 THEN RAISE EXCEPTION 'different site roster exposed'; END IF;
 BEGIN
   PERFORM becomuna_auth.record_attendance(sid,digest,participant_a,correction,revision_a,'late');
   RAISE EXCEPTION 'facilitated verification bypassed via old signature';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM becomuna_auth.record_attendance(sid,digest,participant_a,correction,revision_a,'absent',run_a,'',site);
   RAISE EXCEPTION 'an absence without a reason was accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
   PERFORM becomuna_auth.record_attendance(sid,digest,participant_a,correction,revision_a,'late',run_b,'Wrong run',site);
   RAISE EXCEPTION 'cross-run attendance accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM becomuna_auth.record_attendance(sid,digest,old_participant,gen_random_uuid(),NULL,'present',run_b,'Expired verification',site);
   RAISE EXCEPTION 'expired window accepted';
 EXCEPTION WHEN check_violation THEN
   IF SQLERRM NOT LIKE '%attendance window closed%' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM becomuna_auth.record_attendance(sid,digest,participant_a,correction,revision_a,'late',run_a,'Wrong site',other_site);
   RAISE EXCEPTION 'different-site attendance write accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- No paired device exists for this learner. The host makes an independent observation.
 IF becomuna_auth.record_attendance(sid,digest,participant_a,correction,revision_a,'late',run_a,'Observed arrival after start',site)<>correction
 OR becomuna_auth.record_attendance(sid,digest,participant_a,correction,revision_a,'late',run_a,'Observed arrival after start',site)<>correction
 THEN RAISE EXCEPTION 'facilitated correction replay failed'; END IF;
 BEGIN
   PERFORM becomuna_auth.record_attendance(sid,digest,participant_a,correction,revision_a,'late',run_a,'Changed explanation',site);
   RAISE EXCEPTION 'modified verification replay accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
   PERFORM becomuna_auth.record_attendance(sid,digest,participant_a,gen_random_uuid(),revision_a,'absent',run_a,'Stale revision',site);
   RAISE EXCEPTION 'stale correction accepted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 RESET ROLE;
 IF NOT EXISTS(SELECT 1 FROM session_attendance WHERE id=correction AND is_current AND state='late' AND supersedes_id=revision_a)
 OR (SELECT count(*) FROM audit_events WHERE object_id=correction AND action='session.attendance.independently_verified'
  AND details->>'runId'=run_a::text AND details->>'explanation'='Observed arrival after start')<>1
 OR EXISTS(SELECT 1 FROM session_device_connections WHERE run_id=run_a)
 OR EXISTS(SELECT 1 FROM daily_attendance WHERE enrollment_id=en_a)
 THEN RAISE EXCEPTION 'independent verification persistence or separation failed'; END IF;
 -- The grant and the site role add nothing for whoever leads the session.
 UPDATE role_assignments SET revoked_at=now() WHERE id=site_assignment;
 UPDATE individual_access_grants SET revoked_at=now(),revoked_by=a WHERE id=grant_a;
 SET LOCAL ROLE becomuna_app;
 IF (SELECT count(*) FROM becomuna_auth.site_session_attendance_roster(op,site,day,100,NULL) r
   WHERE r.participant_id IN(participant_a,participant_b) AND r.can_record)<>2
 THEN RAISE EXCEPTION 'whoever leads the session lost its roster'; END IF;
 RESET ROLE;
 -- With the role they teach by, all of it ends, and an old request too.
 UPDATE role_assignments SET revoked_at=now() WHERE id=assignment_id;
 SET LOCAL ROLE becomuna_app;
 IF EXISTS(SELECT 1 FROM becomuna_auth.site_session_attendance_roster(op,site,day,100,NULL) r
   WHERE r.participant_id IN(participant_a,participant_b))
 THEN RAISE EXCEPTION 'revoked site authority retained access'; END IF;
 RESET ROLE;
 UPDATE class_staff_assignments SET valid_to=now()-interval '1 second' WHERE id=class_place;
 SET LOCAL ROLE becomuna_app;
 BEGIN
   PERFORM becomuna_auth.record_attendance(sid,digest,participant_a,correction,revision_a,'late',run_a,'Observed arrival after start',site);
   RAISE EXCEPTION 'ended class assignment replay accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
END $scenario$;
ROLLBACK;
