-- Integrated canonical Study Groups disposable scenario.
-- Uses core.sql organization/offering only; all other identities are synthetic.
\set ON_ERROR_STOP on
BEGIN;

CREATE TEMP TABLE sg_collaboration_fixture (
 kind text PRIMARY KEY, actor_id uuid, session_id uuid, digest text
);
GRANT SELECT ON sg_collaboration_fixture TO becomuna_app;

DO $$
DECLARE op uuid:='00000000-0000-4000-8000-000000000004';
 org uuid:='00000000-0000-4000-8000-000000000001';
 dep uuid:='d3000000-0000-4000-8000-000000000001';
 cls uuid:='d3000000-0000-4000-8000-000000000002';
 teacher uuid:='d3000000-0000-4000-8000-000000000003';
 learner uuid:='d3000000-0000-4000-8000-000000000004';
 guardian uuid:='d3000000-0000-4000-8000-000000000005';
 adult uuid:='d3000000-0000-4000-8000-000000000006';
 cal uuid:='d3000000-0000-4000-8000-000000000007';
 policy uuid:='d3000000-0000-4000-8000-000000000008';
 clref uuid:=gen_random_uuid(); orgref uuid; rid uuid:=gen_random_uuid();
 perm text; pid uuid; k text; p uuid; a uuid; g uuid; sess uuid;
BEGIN
 INSERT INTO persons(id,given_name,family_name,status) VALUES
 (teacher,'Test','Teacher','active'),(learner,'Test','Learner','active'),
 (guardian,'Test','Guardian','active'),(adult,'Test','Adult','active');
 INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at,ends_at)
 VALUES(dep,op,'00000000-0000-4000-8000-000000000008','Study group integration fixture','active',now()-interval '1 day',now()+interval '30 days');
 INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
 VALUES(gen_random_uuid(),op,org,'program',now()-interval '1 day','approved',dep);
 INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at)
 VALUES(cls,dep,'Group collaboration fixture','active','online_live',now()-interval '1 day',now()+interval '30 days');
 INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES
 ('d3000000-0000-4000-8000-000000000009',learner,dep,'active',now()-interval '1 day'),
 ('d3000000-0000-4000-8000-00000000000a',adult,dep,'active',now()-interval '1 day');
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES
 ('d3000000-0000-4000-8000-00000000000b',cls,'d3000000-0000-4000-8000-000000000009',learner,'active','credit',now()-interval '1 day',dep,op),
 ('d3000000-0000-4000-8000-00000000000c',cls,'d3000000-0000-4000-8000-00000000000a',adult,'active','noncredit',now()-interval '1 day',dep,op);
 INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date) VALUES
 (gen_random_uuid(),learner,op,'Test Learner',(current_date-interval '15 years')::date),
 (gen_random_uuid(),adult,op,'Test Adult',(current_date-interval '25 years')::date),
 (gen_random_uuid(),teacher,op,'Test Teacher',(current_date-interval '35 years')::date);
 INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
 VALUES('d3000000-0000-4000-8000-00000000000d',guardian,learner,'{"instruction":true}',teacher,now()-interval '1 hour');
 INSERT INTO entity_refs(id,class_id,kind) VALUES(clref,cls,'class');
 SELECT id INTO orgref FROM entity_refs WHERE kind='organization' AND organization_id=org LIMIT 1;
 IF orgref IS NULL THEN
  orgref:=gen_random_uuid(); INSERT INTO entity_refs(id,organization_id,kind) VALUES(orgref,org,'organization');
 END IF;
 INSERT INTO roles(id,code,name) VALUES(rid,'sg_collaboration_'||rid,'Study group acceptance fixture');
 FOREACH perm IN ARRAY ARRAY['manage_delivery','manage_organization'] LOOP
  INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),perm) ON CONFLICT(code) DO NOTHING;
  SELECT id INTO pid FROM permissions WHERE code=perm;
  INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),rid,pid);
 END LOOP;
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
 VALUES(gen_random_uuid(),teacher,rid,orgref,now()-interval '1 hour');
 INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from)
 VALUES(gen_random_uuid(),cls,teacher,'teacher',now()-interval '1 hour');
 INSERT INTO calendars(id,operation_id,name,timezone) VALUES(cal,op,'Study Groups fixture calendar','UTC');
 INSERT INTO consent_scopes(id,controller_id,scope_id,purpose,policy_version)
 VALUES(policy,org,clref,'study_group_participation','fixture-policy-v1');
 FOR k,p IN SELECT * FROM (VALUES ('teacher',teacher),('learner',learner),('guardian',guardian),('adult',adult)) f LOOP
  a:=gen_random_uuid();g:=gen_random_uuid();sess:=gen_random_uuid();
  INSERT INTO accounts(id,status) VALUES(a,'active');
  INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES(g,a,p,'self',now()-interval '1 hour');
  INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES(sess,a,'sg-fixture-'||sess,now()+interval '1 hour',p,g,now()-interval '1 minute',now(),'password');
  INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES(gen_random_uuid(),sess,a,p,g,'self','self',now()-interval '1 minute');
  INSERT INTO sg_collaboration_fixture VALUES(k,p,sess,'sg-fixture-'||sess);
 END LOOP;
END $$;

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.workspace_organization_id','00000000-0000-4000-8000-000000000001',true);
SELECT set_config('becomuna.workspace_operation_ids','00000000-0000-4000-8000-000000000004',true);
SELECT set_config('becomuna.workspace_organization_wide','false',true);

DO $$
DECLARE f record;
 cls uuid:='d3000000-0000-4000-8000-000000000002';
 grp uuid:='d3000000-0000-4000-8000-000000000010';
 learner_e uuid:='d3000000-0000-4000-8000-00000000000b';
 adult_e uuid:='d3000000-0000-4000-8000-00000000000c';
 learner_m uuid:='d3000000-0000-4000-8000-000000000011';
 adult_m uuid:='d3000000-0000-4000-8000-000000000012';
 consent uuid:='d3000000-0000-4000-8000-000000000013';
 post uuid:='d3000000-0000-4000-8000-000000000014';
 occ_id uuid:='d3000000-0000-4000-8000-000000000015';
 cal_event uuid:='d3000000-0000-4000-8000-000000000016';
 schedule_head uuid:='d3000000-0000-4000-8000-000000000017';
 reschedule_head uuid:='d3000000-0000-4000-8000-000000000018';
 t timestamptz:=now()+interval '2 hours';
BEGIN
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.create_class_study_group(f.session_id,f.digest,cls,grp,gen_random_uuid(),'Integrated study');
 PERFORM becomuna_auth.bind_study_group_consent_scope(f.session_id,f.digest,cls,grp,'d3000000-0000-4000-8000-000000000008',gen_random_uuid());
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,learner_e,learner_m,gen_random_uuid(),'invite');
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,adult_e,adult_m,gen_random_uuid(),'invite');
 PERFORM becomuna_auth.schedule_study_group_session(f.session_id,f.digest,cls,grp,'d3000000-0000-4000-8000-000000000007',occ_id,cal_event,schedule_head,'Practice session','Work through examples',t,t+interval '1 hour');
 PERFORM becomuna_auth.schedule_study_group_session(f.session_id,f.digest,cls,grp,'d3000000-0000-4000-8000-000000000007',occ_id,cal_event,schedule_head,'Practice session','Work through examples',t,t+interval '1 hour');
 PERFORM becomuna_auth.change_study_group_session(f.session_id,f.digest,cls,grp,occ_id,reschedule_head,schedule_head,'reschedule',t+interval '1 hour',t+interval '2 hours','Move later');
 BEGIN
  PERFORM becomuna_auth.change_study_group_session(f.session_id,f.digest,cls,grp,occ_id,gen_random_uuid(),schedule_head,'cancel',NULL,NULL,'Stale');
  RAISE EXCEPTION 'stale calendar head accepted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 BEGIN
  PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,learner_e,learner_m,gen_random_uuid(),'accept');
  RAISE EXCEPTION 'minor joined without guardian consent';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.record_study_group_guardian_consent(f.session_id,f.digest,cls,grp,learner_e,gen_random_uuid(),NULL,'fixture-policy-v1','granted');
  RAISE EXCEPTION 'minor granted own guardian consent';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='guardian';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.record_study_group_guardian_consent(f.session_id,f.digest,cls,grp,learner_e,consent,NULL,'fixture-policy-v1','granted');
 PERFORM becomuna_auth.record_study_group_guardian_consent(f.session_id,f.digest,cls,grp,learner_e,consent,NULL,'fixture-policy-v1','granted');
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,learner_e,learner_m,gen_random_uuid(),'accept');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_study_group_sessions(f.session_id,f.digest,cls,grp) s
  WHERE s.session_id=occ_id AND s.head_event_id=reschedule_head AND s.starts_at=t+interval '1 hour')
 THEN RAISE EXCEPTION 'member calendar projection missing'; END IF;
 PERFORM becomuna_auth.create_study_group_post(f.session_id,f.digest,cls,grp,post,'d3000000-0000-4000-8000-000000000019','Working through an example.');
 PERFORM becomuna_auth.create_study_group_post(f.session_id,f.digest,cls,grp,post,'d3000000-0000-4000-8000-000000000019','Working through an example.');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_study_group_posts(f.session_id,f.digest,cls,grp) WHERE post_id=post AND is_own)
 THEN RAISE EXCEPTION 'own post missing'; END IF;
 BEGIN
  PERFORM becomuna_auth.hide_study_group_post(f.session_id,f.digest,cls,grp,post,gen_random_uuid(),'Unauthorized');
  RAISE EXCEPTION 'learner moderated post';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='adult';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,adult_e,adult_m,gen_random_uuid(),'accept');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_study_group_posts(f.session_id,f.digest,cls,grp) WHERE post_id=post AND NOT is_own)
 THEN RAISE EXCEPTION 'authorized peer projection missing'; END IF;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.hide_study_group_post(f.session_id,f.digest,cls,grp,post,gen_random_uuid(),'Fixture moderation');
 PERFORM becomuna_auth.change_study_group_session(f.session_id,f.digest,cls,grp,occ_id,gen_random_uuid(),reschedule_head,'cancel',NULL,NULL,'Cancelled fixture');
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='adult';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_study_group_posts(f.session_id,f.digest,cls,grp) WHERE post_id=post)
 THEN RAISE EXCEPTION 'moderated content leaked'; END IF;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='guardian';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.record_study_group_guardian_consent(f.session_id,f.digest,cls,grp,learner_e,'d3000000-0000-4000-8000-00000000001a',consent,'fixture-policy-v1','revoked');
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_class_study_groups(f.session_id,f.digest,cls) WHERE group_id=grp)
 THEN RAISE EXCEPTION 'revoked consent still exposes group'; END IF;
 BEGIN
  PERFORM becomuna_auth.list_study_group_sessions(f.session_id,f.digest,cls,grp);
  RAISE EXCEPTION 'revoked consent still exposes sessions';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- Synthetic past occurrence only to exercise observed attendance; the real
-- schedule command deliberately rejects backdated occurrences.
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
VALUES('d3000000-0000-4000-8000-000000000020','d3000000-0000-4000-8000-000000000007','Observed fixture','tutoring',now()-interval '1 hour',now()-interval '5 minutes','completed');
INSERT INTO study_group_sessions(id,group_id,event_id)
VALUES('d3000000-0000-4000-8000-000000000021','d3000000-0000-4000-8000-000000000010','d3000000-0000-4000-8000-000000000020');

SET LOCAL ROLE becomuna_app;
DO $$
DECLARE f record;
 cls uuid:='d3000000-0000-4000-8000-000000000002'; grp uuid:='d3000000-0000-4000-8000-000000000010';
 occ uuid:='d3000000-0000-4000-8000-000000000021'; member uuid:='d3000000-0000-4000-8000-000000000012';
 att uuid:='d3000000-0000-4000-8000-000000000022'; ev uuid:='d3000000-0000-4000-8000-000000000023';
BEGIN
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.record_study_group_attendance(f.session_id,f.digest,cls,grp,occ,member,att,ev,0,'present',NULL);
 PERFORM becomuna_auth.record_study_group_attendance(f.session_id,f.digest,cls,grp,occ,member,att,ev,0,'present',NULL);
 PERFORM becomuna_auth.record_study_group_attendance(f.session_id,f.digest,cls,grp,occ,member,att,gen_random_uuid(),1,'excused','Corrected observed record');
 BEGIN
  PERFORM becomuna_auth.record_study_group_attendance(f.session_id,f.digest,cls,grp,occ,member,att,gen_random_uuid(),1,'absent','Stale');
  RAISE EXCEPTION 'stale attendance correction accepted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='adult';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_study_group_attendance(f.session_id,f.digest,cls,grp,occ)
  WHERE attendance_id=att AND state='excused' AND revision=2)
 THEN RAISE EXCEPTION 'attendance correction not visible'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM calendar_events WHERE id='d3000000-0000-4000-8000-000000000016' AND state='cancelled')
 -- 0056: posts persist as canonical messages on the group's thread only.
 OR NOT EXISTS(SELECT 1 FROM communication_messages m JOIN communication_threads t ON t.id=m.thread_id
  WHERE m.id='d3000000-0000-4000-8000-000000000014' AND m.hidden_at IS NOT NULL
  AND t.thread_kind='study_group' AND t.study_group_id IS NOT NULL)
 OR EXISTS(SELECT 1 FROM study_group_posts WHERE id='d3000000-0000-4000-8000-000000000014')
 OR NOT EXISTS(SELECT 1 FROM consents WHERE id='d3000000-0000-4000-8000-00000000001a' AND is_current AND decision='revoked')
 OR NOT EXISTS(SELECT 1 FROM study_group_attendance WHERE id='d3000000-0000-4000-8000-000000000022' AND state='excused' AND revision=2)
 OR (SELECT count(*) FROM domain_events WHERE aggregate_type='study_group_attendance' AND aggregate_id='d3000000-0000-4000-8000-000000000022')<>2
 THEN RAISE EXCEPTION 'collaboration persistence failed'; END IF;
END $$;
-- Learner-created proposals use the native group and invitation lifecycle.
SET LOCAL ROLE becomuna_app;
DO $$
DECLARE f record;
 cls uuid:='d3000000-0000-4000-8000-000000000002';
 adult_e uuid:='d3000000-0000-4000-8000-00000000000c';
 req uuid:='d3000000-0000-4000-8000-000000000030';
 req_event uuid:='d3000000-0000-4000-8000-000000000031';
 grp uuid:='d3000000-0000-4000-8000-000000000032';
 member uuid:='d3000000-0000-4000-8000-000000000033';
 decision_event uuid:='d3000000-0000-4000-8000-000000000034';
 create_event uuid:='d3000000-0000-4000-8000-000000000035';
 invite_event uuid:='d3000000-0000-4000-8000-000000000036';
 setting_event uuid:='d3000000-0000-4000-8000-000000000037';
BEGIN
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='adult';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.request_study_group_creation(f.session_id,f.digest,cls,adult_e,req,req_event,'Peer practice','Work on examples together','peer_learning',1);
 PERFORM becomuna_auth.request_study_group_creation(f.session_id,f.digest,cls,adult_e,req,req_event,'Peer practice','Work on examples together','peer_learning',1);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_study_group_creation_requests(f.session_id,f.digest,cls)
  WHERE request_id=req AND state='requested' AND group_id IS NULL) THEN RAISE EXCEPTION 'proposal missing'; END IF;
 BEGIN
  PERFORM becomuna_auth.decide_study_group_creation(f.session_id,f.digest,cls,req,decision_event,'approve','Unauthorized',grp,create_event,member,invite_event);
  RAISE EXCEPTION 'learner self-approved group';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_study_group_creation_requests(f.session_id,f.digest,cls) WHERE request_id=req)
 THEN RAISE EXCEPTION 'peer proposal leaked'; END IF;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.decide_study_group_creation(f.session_id,f.digest,cls,req,decision_event,'approve','Approved for practice',grp,create_event,member,invite_event);
 PERFORM becomuna_auth.decide_study_group_creation(f.session_id,f.digest,cls,req,decision_event,'approve','Approved for practice',grp,create_event,member,invite_event);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.get_study_group_detail(f.session_id,f.digest,cls,grp)
  WHERE group_kind='peer_learning' AND capacity=1 AND active_members=0)
 THEN RAISE EXCEPTION 'approved group settings not retained'; END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_study_group_calendars(f.session_id,f.digest,cls)
  WHERE calendar_id='d3000000-0000-4000-8000-000000000007') THEN RAISE EXCEPTION 'group calendar unavailable'; END IF;
 PERFORM becomuna_auth.update_study_group_settings(f.session_id,f.digest,cls,grp,setting_event,1,'Peer practice revised','Updated examples','peer_learning',2);
 PERFORM becomuna_auth.update_study_group_settings(f.session_id,f.digest,cls,grp,setting_event,1,'Peer practice revised','Updated examples','peer_learning',2);
 BEGIN
  PERFORM becomuna_auth.update_study_group_settings(f.session_id,f.digest,cls,grp,gen_random_uuid(),1,'Stale','Stale','study_circle',3);
  RAISE EXCEPTION 'stale group settings accepted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='adult';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_my_study_group_invitations(f.session_id,f.digest,cls)
  WHERE group_id=grp AND member_id=member) THEN RAISE EXCEPTION 'proposal invitation missing'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_class_study_groups(f.session_id,f.digest,cls) WHERE group_id=grp)
 THEN RAISE EXCEPTION 'approval auto-enrolled learner'; END IF;
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,adult_e,member,gen_random_uuid(),'accept');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.get_study_group_detail(f.session_id,f.digest,cls,grp)
  WHERE settings_revision=2 AND active_members=1 AND capacity=2 AND title='Peer practice revised')
 THEN RAISE EXCEPTION 'accepted learner group unavailable'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM study_group_creation_requests WHERE id='d3000000-0000-4000-8000-000000000030'
  AND state='approved' AND group_id='d3000000-0000-4000-8000-000000000032')
 OR (SELECT count(*) FROM domain_events WHERE id='d3000000-0000-4000-8000-000000000034')<>1
 OR NOT EXISTS(SELECT 1 FROM study_group_members WHERE id='d3000000-0000-4000-8000-000000000033' AND state='active')
 THEN RAISE EXCEPTION 'proposal persisted evidence missing'; END IF;
END $$;
-- Guardian queues, proposal detail and shared personal-calendar privacy.
SET LOCAL ROLE becomuna_app;
DO $$
DECLARE f record;
 cls uuid:='d3000000-0000-4000-8000-000000000002';
 grp uuid:='d3000000-0000-4000-8000-000000000010';
 req uuid:='d3000000-0000-4000-8000-000000000030';
 race uuid:='d3000000-0000-4000-8000-000000000040';
 learner_e uuid:='d3000000-0000-4000-8000-00000000000b';
 adult_e uuid:='d3000000-0000-4000-8000-00000000000c';
 cal_event uuid:='d3000000-0000-4000-8000-000000000051';
 learner_m uuid:='d3000000-0000-4000-8000-000000000044';
 adult_m uuid:='d3000000-0000-4000-8000-000000000046';
BEGIN
 SELECT * INTO STRICT f FROM sg_collaboration_fixture WHERE kind='guardian';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_study_group_guardian_consents(f.session_id,f.digest,cls) q
 WHERE q.group_id=grp AND q.enrollment_id=learner_e AND q.decision='revoked' AND NOT q.participation_allowed)
 OR EXISTS(SELECT 1 FROM becomuna_auth.list_study_group_guardian_consents(f.session_id,f.digest,cls) q WHERE q.enrollment_id=adult_e)
 THEN RAISE EXCEPTION 'guardian queue privacy or consent head failed'; END IF;
 SELECT * INTO STRICT f FROM sg_collaboration_fixture WHERE kind='adult';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.get_study_group_creation_request(f.session_id,f.digest,cls,req) WHERE request_id=req AND state='approved')
 OR EXISTS(SELECT 1 FROM becomuna_auth.list_study_group_guardian_consents(f.session_id,f.digest,cls))
 THEN RAISE EXCEPTION 'owner proposal or guardian queue boundary failed'; END IF;
 SELECT * INTO STRICT f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.get_study_group_creation_request(f.session_id,f.digest,cls,req))
 THEN RAISE EXCEPTION 'peer proposal leaked'; END IF;
 SELECT * INTO STRICT f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.get_study_group_creation_request(f.session_id,f.digest,cls,req) WHERE request_id=req)
 THEN RAISE EXCEPTION 'staff proposal detail unavailable'; END IF;
 PERFORM becomuna_auth.create_class_study_group(f.session_id,f.digest,cls,race,'d3000000-0000-4000-8000-000000000041','One-seat group');
 PERFORM becomuna_auth.update_study_group_settings(f.session_id,f.digest,cls,race,'d3000000-0000-4000-8000-000000000042',1,'One-seat group','Capacity fixture','peer_learning',1);
 PERFORM becomuna_auth.bind_study_group_consent_scope(f.session_id,f.digest,cls,race,'d3000000-0000-4000-8000-000000000008','d3000000-0000-4000-8000-000000000043');
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,race,learner_e,learner_m,'d3000000-0000-4000-8000-000000000045','invite');
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,race,adult_e,adult_m,'d3000000-0000-4000-8000-000000000047','invite');
 PERFORM becomuna_auth.schedule_study_group_session(f.session_id,f.digest,cls,race,'d3000000-0000-4000-8000-000000000007','d3000000-0000-4000-8000-000000000050',cal_event,'d3000000-0000-4000-8000-000000000052','One-seat group session',NULL,now()+interval '4 hours',now()+interval '5 hours');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_calendar_range(now(),now()+interval '1 day') WHERE event_id=cal_event AND source_kind='learning')
 THEN RAISE EXCEPTION 'assigned teacher calendar missing event'; END IF;
 SELECT * INTO STRICT f FROM sg_collaboration_fixture WHERE kind='guardian';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.record_study_group_guardian_consent(f.session_id,f.digest,cls,race,learner_e,'d3000000-0000-4000-8000-000000000048','d3000000-0000-4000-8000-00000000001a','fixture-policy-v1','granted');
 SELECT * INTO STRICT f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,race,learner_e,learner_m,'d3000000-0000-4000-8000-000000000049','accept');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_calendar_range(now(),now()+interval '1 day') WHERE event_id=cal_event AND source_kind='learning')
 THEN RAISE EXCEPTION 'accepted member calendar missing event'; END IF;
 SELECT * INTO STRICT f FROM sg_collaboration_fixture WHERE kind='adult';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 BEGIN
  PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,race,adult_e,adult_m,'d3000000-0000-4000-8000-00000000004a','accept');
  RAISE EXCEPTION 'single seat overbooked';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF EXISTS(SELECT 1 FROM becomuna_auth.my_calendar_range(now(),now()+interval '1 day') WHERE event_id=cal_event)
 THEN RAISE EXCEPTION 'nonmember calendar leaked group session'; END IF;
 SELECT * INTO STRICT f FROM sg_collaboration_fixture WHERE kind='guardian';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.my_calendar_range(now(),now()+interval '1 day') WHERE event_id=cal_event)
 THEN RAISE EXCEPTION 'guardian self-calendar exposed dependent-only group'; END IF;
 PERFORM becomuna_auth.record_study_group_guardian_consent(f.session_id,f.digest,cls,race,learner_e,'d3000000-0000-4000-8000-000000000053','d3000000-0000-4000-8000-000000000048','fixture-policy-v1','revoked');
 SELECT * INTO STRICT f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.my_calendar_range(now(),now()+interval '1 day') WHERE event_id=cal_event)
 THEN RAISE EXCEPTION 'revoked consent still exposes personal calendar'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM study_group_members WHERE group_id='d3000000-0000-4000-8000-000000000040' AND state='active')<>1
 OR (SELECT count(*) FROM study_group_members WHERE group_id='d3000000-0000-4000-8000-000000000040' AND state='invited')<>1
 THEN RAISE EXCEPTION 'single-seat group persisted roster mismatch'; END IF;
END $$;

-- Notices and hosted video (0243), on a third group.
CREATE FUNCTION pg_temp.sg_notices(p_kind text,p_event text,p_state text DEFAULT 'unread')
RETURNS integer LANGUAGE sql AS $$
 SELECT count(*)::integer FROM notifications n JOIN sg_collaboration_fixture f ON f.actor_id=n.person_id
 WHERE f.kind=p_kind AND n.state=p_state AND n.payload->>'groupId'='d3000000-0000-4000-8000-000000000060'
  AND n.payload->>'event'=p_event
$$;
CREATE FUNCTION pg_temp.sg_calendar(p_kind text,p_change text)
RETURNS integer LANGUAGE sql AS $$
 SELECT count(*)::integer FROM notifications n JOIN sg_collaboration_fixture f ON f.actor_id=n.person_id
 WHERE f.kind=p_kind AND n.state='unread' AND n.payload->>'eventId'='d3000000-0000-4000-8000-000000000062'
  AND n.payload->>'context'='study_group' AND coalesce(n.payload->>'change','reminder')=p_change
$$;
CREATE FUNCTION pg_temp.sg_as(p_kind text) RETURNS sg_collaboration_fixture LANGUAGE plpgsql AS $$
DECLARE f sg_collaboration_fixture;
BEGIN
 SELECT * INTO STRICT f FROM sg_collaboration_fixture WHERE kind=p_kind;
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 RETURN f;
END $$;
CREATE FUNCTION pg_temp.sg_refused(p_sql text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 EXECUTE p_sql;
 RAISE EXCEPTION 'was not refused: %',p_sql USING ERRCODE='P0009';
EXCEPTION WHEN insufficient_privilege OR check_violation OR unique_violation THEN NULL;
END $$;
DO $$
DECLARE rid uuid; pid uuid; er uuid; pc uuid:='d3000000-0000-4000-8000-000000000070';
BEGIN
 IF has_function_privilege('becomuna_app','becomuna_auth.study_group_session_meeting_access(uuid,text,uuid,uuid,uuid)','EXECUTE')
 OR has_function_privilege('becomuna_app','becomuna_auth.request_study_group_permission(uuid,uuid)','EXECUTE')
 OR has_function_privilege('public','becomuna_auth.study_group_session_meeting_state(uuid,text,uuid,uuid,uuid)','EXECUTE')
 OR NOT has_function_privilege('becomuna_app','becomuna_auth.authorize_study_group_session_meeting_join(uuid,text,uuid,uuid,uuid,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'study group video privileges mismatch'; END IF;
 -- The guardian holds the guardian role, which notices need.
 rid:=becomuna_auth.staff_role('guardian','operation');
 SELECT id INTO er FROM entity_refs WHERE kind='operation' AND operation_id='00000000-0000-4000-8000-000000000004';
 IF er IS NULL THEN er:=gen_random_uuid();
  INSERT INTO entity_refs(id,operation_id,kind) VALUES(er,'00000000-0000-4000-8000-000000000004','operation'); END IF;
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
 VALUES(gen_random_uuid(),'d3000000-0000-4000-8000-000000000005',rid,er,now()-interval '1 hour');
 IF NOT EXISTS(SELECT 1 FROM provider_connections WHERE owner_id='00000000-0000-4000-8000-000000000001' AND provider='native') THEN
  INSERT INTO provider_connections(id,owner_id,provider,account_key,credential_reference,state,scopes,authorized_by,authorized_at)
  VALUES(pc,'00000000-0000-4000-8000-000000000001','native','fixture-native','fixture-native','active','[]',
   'd3000000-0000-4000-8000-000000000003',now());
 END IF;
END $$;
DO $$
DECLARE f sg_collaboration_fixture; r record; n integer;
 cls uuid:='d3000000-0000-4000-8000-000000000002';
 grp uuid:='d3000000-0000-4000-8000-000000000060';
 occ uuid:='d3000000-0000-4000-8000-000000000061';
 ev uuid:='d3000000-0000-4000-8000-000000000062';
 learner_m uuid:='d3000000-0000-4000-8000-000000000063';
 adult_m uuid:='d3000000-0000-4000-8000-000000000064';
 learner_e uuid:='d3000000-0000-4000-8000-00000000000b';
 adult_e uuid:='d3000000-0000-4000-8000-00000000000c';
 agreed uuid:='d3000000-0000-4000-8000-000000000065';
 head uuid; meeting uuid; again uuid; live uuid;
BEGIN
 PERFORM set_config('becomuna.workspace_operation_ids','00000000-0000-4000-8000-000000000004',true);
 -- Invitations: the adult may answer at once; the child waits for a guardian.
 f:=pg_temp.sg_as('teacher');
 PERFORM becomuna_auth.create_class_study_group(f.session_id,f.digest,cls,grp,gen_random_uuid(),'Notices');
 UPDATE study_groups SET guardian_consent_scope_id=NULL WHERE id=grp;
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,learner_e,learner_m,'d3000000-0000-4000-8000-000000000066','invite');
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,learner_e,learner_m,'d3000000-0000-4000-8000-000000000066','invite');
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,adult_e,adult_m,gen_random_uuid(),'invite');
 IF pg_temp.sg_notices('learner','study_group.invited')<>1 OR pg_temp.sg_notices('adult','study_group.invited')<>1
 THEN RAISE EXCEPTION 'invitation notices mismatch'; END IF;
 IF (SELECT string_agg(payload->>'needsPermission',',' ORDER BY payload->>'memberId') FROM notifications
  WHERE payload->>'groupId'=grp::text AND payload->>'event'='study_group.invited')<>'true,false'
 THEN RAISE EXCEPTION 'invitation permission flag mismatch'; END IF;
 -- Without a policy there is nothing for the guardian to agree to yet.
 IF pg_temp.sg_notices('guardian','study_group.permission.requested')<>0
 THEN RAISE EXCEPTION 'guardian asked without a policy'; END IF;
 PERFORM becomuna_auth.bind_study_group_consent_scope(f.session_id,f.digest,cls,grp,'d3000000-0000-4000-8000-000000000008',gen_random_uuid());
 IF pg_temp.sg_notices('guardian','study_group.permission.requested')<>1
 THEN RAISE EXCEPTION 'guardian was not asked'; END IF;

 f:=pg_temp.sg_as('adult');
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,adult_e,adult_m,gen_random_uuid(),'accept');
 IF pg_temp.sg_notices('adult','study_group.invited')<>0 THEN RAISE EXCEPTION 'answered invitation still open'; END IF;

 f:=pg_temp.sg_as('guardian');
 SELECT id INTO head FROM consents WHERE subject_id='d3000000-0000-4000-8000-000000000004'
  AND consent_scope_id='d3000000-0000-4000-8000-000000000008' AND is_current;
 PERFORM becomuna_auth.record_study_group_guardian_consent(f.session_id,f.digest,cls,grp,learner_e,agreed,head,'fixture-policy-v1','granted');
 IF pg_temp.sg_notices('guardian','study_group.permission.requested')<>0
 OR pg_temp.sg_notices('learner','study_group.permission.granted')<>1
 THEN RAISE EXCEPTION 'permission notices mismatch'; END IF;
 f:=pg_temp.sg_as('learner');
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,learner_e,learner_m,gen_random_uuid(),'accept');
 IF pg_temp.sg_notices('learner','study_group.permission.granted')<>0 THEN RAISE EXCEPTION 'joined learner still prompted'; END IF;

 -- Sessions: both members and the child's guardian are told, never the
 -- teacher who changed it, and never a guardian about an adult.
 INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
 VALUES(gen_random_uuid(),'d3000000-0000-4000-8000-000000000005','d3000000-0000-4000-8000-000000000006','{"instruction":true}',
  'd3000000-0000-4000-8000-000000000003',now()-interval '1 hour');
 SELECT count(*) INTO n FROM study_group_sessions;
 f:=pg_temp.sg_as('teacher'); head:=gen_random_uuid();
 PERFORM becomuna_auth.schedule_study_group_session(f.session_id,f.digest,cls,grp,'d3000000-0000-4000-8000-000000000007',occ,ev,head,
  'Notices session',NULL,now()+interval '3 days',now()+interval '3 days 1 hour');
 IF pg_temp.sg_calendar('learner','scheduled')<>1 OR pg_temp.sg_calendar('adult','scheduled')<>1
 OR pg_temp.sg_calendar('guardian','scheduled')<>1 OR pg_temp.sg_calendar('teacher','scheduled')<>0
 THEN RAISE EXCEPTION 'scheduled notices mismatch'; END IF;
 IF (SELECT count(*) FROM becomuna_auth.calendar_notice_recipients(ev))<>3
 THEN RAISE EXCEPTION 'a guardian was told about an adult'; END IF;
 meeting:=gen_random_uuid();
 PERFORM becomuna_auth.change_study_group_session(f.session_id,f.digest,cls,grp,occ,meeting,head,'reschedule',
  now()+interval '10 minutes',now()+interval '70 minutes','Earlier'); head:=meeting;
 IF pg_temp.sg_calendar('learner','rescheduled')<>1 OR pg_temp.sg_calendar('learner','scheduled')<>0
 OR pg_temp.sg_calendar('guardian','rescheduled')<>1 THEN RAISE EXCEPTION 'moved notices mismatch'; END IF;

 -- Video: only the teacher adds it; members join; nobody else sees it.
 f:=pg_temp.sg_as('learner');
 PERFORM pg_temp.sg_refused(format('SELECT becomuna_auth.provision_study_group_session_native_meeting(%L,%L,%L,%L,%L)',f.session_id,f.digest,cls,grp,occ));
 PERFORM pg_temp.sg_refused(format('SELECT * FROM becomuna_auth.authorize_study_group_session_meeting_join(%L,%L,%L,%L,%L,%L)',f.session_id,f.digest,cls,grp,occ,gen_random_uuid()));
 f:=pg_temp.sg_as('teacher');
 meeting:=becomuna_auth.provision_study_group_session_native_meeting(f.session_id,f.digest,cls,grp,occ);
 again:=becomuna_auth.provision_study_group_session_native_meeting(f.session_id,f.digest,cls,grp,occ);
 IF meeting<>again THEN RAISE EXCEPTION 'video added twice'; END IF;
 SELECT * INTO STRICT r FROM becomuna_auth.study_group_session_meeting_state(f.session_id,f.digest,cls,grp,occ);
 IF r.meeting_kind<>'native' OR NOT r.can_join OR NOT r.can_manage OR NOT r.native_available
 THEN RAISE EXCEPTION 'teacher video state mismatch: %',row_to_json(r); END IF;
 SELECT * INTO STRICT r FROM becomuna_auth.authorize_study_group_session_meeting_join(f.session_id,f.digest,cls,grp,occ,gen_random_uuid());
 IF r.participation<>'presenter' THEN RAISE EXCEPTION 'teacher does not present'; END IF;
 -- Its reminder says it is online, once.
 PERFORM becomuna_auth.issue_calendar_reminders(1000); PERFORM becomuna_auth.issue_calendar_reminders(1000);
 IF pg_temp.sg_calendar('learner','reminder')<>1 OR NOT EXISTS(SELECT 1 FROM notifications
  WHERE kind='reminder' AND payload->>'eventId'=ev::text AND payload->'online'='true'::jsonb)
 THEN RAISE EXCEPTION 'reminder mismatch'; END IF;
 f:=pg_temp.sg_as('guardian');
 PERFORM pg_temp.sg_refused(format('SELECT * FROM becomuna_auth.study_group_session_meeting_state(%L,%L,%L,%L,%L)',f.session_id,f.digest,cls,grp,occ));
 IF EXISTS(SELECT 1 FROM becomuna_auth.my_calendar_online_meetings(f.session_id,f.digest,ARRAY[ev]))
 THEN RAISE EXCEPTION 'guardian sees group video'; END IF;
 f:=pg_temp.sg_as('learner');
 IF (SELECT kind FROM becomuna_auth.my_calendar_online_meetings(f.session_id,f.digest,ARRAY[ev])) IS DISTINCT FROM 'study_group'
 THEN RAISE EXCEPTION 'calendar does not mark group video'; END IF;
 live:=gen_random_uuid();
 SELECT * INTO STRICT r FROM becomuna_auth.authorize_study_group_session_meeting_join(f.session_id,f.digest,cls,grp,occ,live);
 IF r.participation<>'participant' OR r.connection_id<>(SELECT x.connection_id FROM
  becomuna_auth.authorize_study_group_session_meeting_join(f.session_id,f.digest,cls,grp,occ,live) x)
 THEN RAISE EXCEPTION 'member join mismatch'; END IF;
 live:=r.connection_id;
 -- Another group of the class does not lead to this session.
 f:=pg_temp.sg_as('teacher');
 PERFORM pg_temp.sg_refused(format('SELECT * FROM becomuna_auth.study_group_session_meeting_state(%L,%L,%L,%L,%L)',f.session_id,f.digest,cls,'d3000000-0000-4000-8000-000000000040',occ));

 -- Withdrawing permission ends the open connection and later joins.
 f:=pg_temp.sg_as('guardian');
 PERFORM becomuna_auth.record_study_group_guardian_consent(f.session_id,f.digest,cls,grp,learner_e,gen_random_uuid(),agreed,'fixture-policy-v1','revoked');
 IF (SELECT revoked_at FROM native_meeting_connections WHERE id=live) IS NULL THEN RAISE EXCEPTION 'withdrawn child stays connected'; END IF;
 f:=pg_temp.sg_as('learner');
 PERFORM pg_temp.sg_refused(format('SELECT * FROM becomuna_auth.authorize_study_group_session_meeting_join(%L,%L,%L,%L,%L,%L)',f.session_id,f.digest,cls,grp,occ,gen_random_uuid()));
 -- So does losing the membership.
 f:=pg_temp.sg_as('adult');
 SELECT * INTO STRICT r FROM becomuna_auth.authorize_study_group_session_meeting_join(f.session_id,f.digest,cls,grp,occ,gen_random_uuid());
 f:=pg_temp.sg_as('teacher');
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,adult_e,adult_m,gen_random_uuid(),'revoke');
 IF (SELECT revoked_at FROM native_meeting_connections WHERE id=r.connection_id) IS NULL THEN RAISE EXCEPTION 'removed member stays connected'; END IF;

 -- Removing the video closes the room; it can be added again until the end.
 PERFORM becomuna_auth.detach_study_group_session_native_meeting(f.session_id,f.digest,cls,grp,occ);
 IF EXISTS(SELECT 1 FROM native_meeting_room_instances WHERE association_id=meeting AND closed_at IS NULL)
 OR EXISTS(SELECT 1 FROM native_meeting_connections mc JOIN native_meeting_room_instances mr ON mr.id=mc.room_instance_id
  WHERE mr.association_id=meeting AND mc.revoked_at IS NULL) THEN RAISE EXCEPTION 'removed video stays open'; END IF;
 PERFORM becomuna_auth.provision_study_group_session_native_meeting(f.session_id,f.digest,cls,grp,occ);
 PERFORM becomuna_auth.change_study_group_session(f.session_id,f.digest,cls,grp,occ,gen_random_uuid(),head,'cancel',NULL,NULL,'Called off');
 PERFORM pg_temp.sg_refused(format('SELECT * FROM becomuna_auth.authorize_study_group_session_meeting_join(%L,%L,%L,%L,%L,%L)',f.session_id,f.digest,cls,grp,occ,gen_random_uuid()));
 PERFORM pg_temp.sg_refused(format('SELECT becomuna_auth.provision_study_group_session_native_meeting(%L,%L,%L,%L,%L)',f.session_id,f.digest,cls,grp,occ));
 -- Closing the group leaves no open question.
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,adult_e,adult_m,gen_random_uuid(),'invite');
 PERFORM becomuna_auth.close_class_study_group(f.session_id,f.digest,cls,grp,gen_random_uuid(),'Done');
 IF EXISTS(SELECT 1 FROM notifications WHERE state='unread' AND payload->>'groupId'=grp::text)
 THEN RAISE EXCEPTION 'a closed group still asks'; END IF;
END $$;
ROLLBACK;
