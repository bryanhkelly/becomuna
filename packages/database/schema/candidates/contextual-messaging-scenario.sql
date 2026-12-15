-- Disposable private Class correspondence candidate acceptance.
-- Uses the existing canonical Study Groups synthetic fixture shape.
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
 registrar uuid:='d3000000-0000-4000-8000-000000000060';
 cal uuid:='d3000000-0000-4000-8000-000000000007';
 policy uuid:='d3000000-0000-4000-8000-000000000008';
 clref uuid:=gen_random_uuid(); orgref uuid; rid uuid:=gen_random_uuid();
 perm text; pid uuid; k text; p uuid; a uuid; g uuid; sess uuid;
BEGIN
 INSERT INTO persons(id,given_name,family_name,status) VALUES
 (teacher,'Test','Teacher','active'),(learner,'Test','Learner','active'),
 (guardian,'Test','Guardian','active'),(adult,'Test','Adult','active'),(registrar,'Test','Registrar','active');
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
 VALUES('d3000000-0000-4000-8000-00000000000d',guardian,learner,'{"instruction":true,"enrollment":true}',teacher,now()-interval '1 hour');
 INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
 VALUES('d3000000-0000-4000-8000-000000000061',guardian,adult,'{"instruction":true}',teacher,now()-interval '1 hour');
 INSERT INTO entity_refs(id,class_id,kind) VALUES(clref,cls,'class');
 SELECT id INTO orgref FROM entity_refs WHERE kind='organization' AND organization_id=org LIMIT 1;
 IF orgref IS NULL THEN
  orgref:=gen_random_uuid(); INSERT INTO entity_refs(id,organization_id,kind) VALUES(orgref,org,'organization');
 END IF;
 -- Curriculum withdrawal resolves the operation through its canonical scope reference.
 IF NOT EXISTS(SELECT 1 FROM entity_refs WHERE kind='operation' AND operation_id=op) THEN
  INSERT INTO entity_refs(id,operation_id,kind) VALUES(gen_random_uuid(),op,'operation');
 END IF;
 INSERT INTO roles(id,code,name) VALUES(rid,'sg_collaboration_'||rid,'Study group acceptance fixture');
 FOREACH perm IN ARRAY ARRAY['manage_delivery','manage_organization','write_catalog'] LOOP
  INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),perm) ON CONFLICT(code) DO NOTHING;
  SELECT id INTO pid FROM permissions WHERE code=perm;
  INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),rid,pid);
 END LOOP;
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
 VALUES(gen_random_uuid(),teacher,rid,orgref,now()-interval '1 hour');
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
 SELECT gen_random_uuid(),registrar,r.id,orgref,now()-interval '1 hour' FROM roles r WHERE r.code='registrar';
 IF NOT FOUND THEN RAISE EXCEPTION 'canonical registrar role absent'; END IF;
 INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from)
 VALUES(gen_random_uuid(),cls,teacher,'teacher',now()-interval '1 hour');
 -- Synthetic published curriculum and current native Class pin.
 INSERT INTO courses(id,publisher_id,title)
 VALUES('d3000000-0000-4000-8000-000000000070',org,'Discussion curriculum');
 INSERT INTO course_versions(id,course_id,revision,title,state,published_at)
 VALUES('d3000000-0000-4000-8000-000000000071','d3000000-0000-4000-8000-000000000070',1,'Discussion curriculum','published',now()-interval '1 day');
 INSERT INTO course_units(id,course_version_id,title,position)
 VALUES('d3000000-0000-4000-8000-000000000072','d3000000-0000-4000-8000-000000000071','Practice unit',1);
 INSERT INTO lessons(id,unit_id,title,position)
 VALUES('d3000000-0000-4000-8000-000000000073','d3000000-0000-4000-8000-000000000072','Discussion lesson',1);
 INSERT INTO activities(id,lesson_id,title,kind,position,configuration)
 VALUES('d3000000-0000-4000-8000-000000000077','d3000000-0000-4000-8000-000000000073','Discussion prompt','reading',1,'{}');
 INSERT INTO content_manifests(id,course_version_id,digest,approved_by,published_at)
 VALUES('d3000000-0000-4000-8000-000000000074','d3000000-0000-4000-8000-000000000071','e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',teacher,now()-interval '1 day');
 INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from)
 VALUES('d3000000-0000-4000-8000-000000000075',op,'d3000000-0000-4000-8000-000000000071',teacher,now()-interval '1 hour');
 INSERT INTO class_curriculum_adoptions(id,class_id,adoption_id,valid_from)
 VALUES('d3000000-0000-4000-8000-000000000076',cls,'d3000000-0000-4000-8000-000000000075',now()-interval '1 hour');
 INSERT INTO calendars(id,operation_id,name,timezone) VALUES(cal,op,'Study Groups fixture calendar','UTC');
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
 VALUES('d3000000-0000-4000-8000-000000000080',cal,'Live chat session','instruction',now()-interval '10 minutes',now()+interval '1 hour','scheduled');
 INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state)
 VALUES('d3000000-0000-4000-8000-000000000081',cls,'online_live','d3000000-0000-4000-8000-000000000080','scheduled');
 INSERT INTO session_staff(id,session_id,person_id,role)
 VALUES(gen_random_uuid(),'d3000000-0000-4000-8000-000000000081',teacher,'teacher');

 INSERT INTO consent_scopes(id,controller_id,scope_id,purpose,policy_version)
 VALUES(policy,org,clref,'study_group_participation','fixture-policy-v1');
 FOR k,p IN SELECT * FROM (VALUES ('teacher',teacher),('learner',learner),('guardian',guardian),('adult',adult),('registrar',registrar)) f LOOP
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

-- Seed the old storage before applying the migration candidate, proving
-- that retained history is copied rather than replaced or dual-written.
INSERT INTO study_groups(id,class_id,title,state)
VALUES('d3000000-0000-4000-8000-000000000040','d3000000-0000-4000-8000-000000000002','Retained group','active');
INSERT INTO study_group_posts(id,group_id,author_id,body,created_at,hidden_at,hidden_by,hidden_reason)
VALUES('d3000000-0000-4000-8000-000000000041','d3000000-0000-4000-8000-000000000040',
 'd3000000-0000-4000-8000-000000000003','Historical hidden post',now()-interval '2 days',now()-interval '1 day',
 'd3000000-0000-4000-8000-000000000003','Retained moderation');

-- Messaging is canonical (0056); rerun its owner-only legacy backfill.
SELECT becomuna_auth.backfill_study_group_messages();


DO $check$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM study_group_posts p JOIN communication_messages m ON m.id=p.id
 JOIN communication_threads t ON t.id=m.thread_id AND t.study_group_id=p.group_id
 WHERE p.id='d3000000-0000-4000-8000-000000000041' AND m.sender_id=p.author_id
 AND m.body=p.body AND m.sent_at=p.created_at AND m.hidden_at=p.hidden_at
 AND m.hidden_by=p.hidden_by AND m.hidden_reason=p.hidden_reason)
 THEN RAISE EXCEPTION 'legacy group history backfill mismatch'; END IF;
END
$check$;

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.workspace_organization_id','00000000-0000-4000-8000-000000000001',true);
SELECT set_config('becomuna.workspace_operation_ids','00000000-0000-4000-8000-000000000004',true);
SELECT set_config('becomuna.workspace_organization_wide','false',true);

DO $$
DECLARE f record;
 cls uuid:='d3000000-0000-4000-8000-000000000002';
 teacher uuid:='d3000000-0000-4000-8000-000000000003';
 learner uuid:='d3000000-0000-4000-8000-000000000004';
 adult uuid:='d3000000-0000-4000-8000-000000000006';
 thread uuid:=gen_random_uuid(); first_message uuid:=gen_random_uuid();
 reply uuid:=gen_random_uuid(); event uuid:=gen_random_uuid(); reply_event uuid:=gen_random_uuid();
 author_member uuid:=gen_random_uuid(); peer_member uuid:=gen_random_uuid();
 discussion uuid:=gen_random_uuid(); prompt uuid:=gen_random_uuid(); discussion_event uuid:=gen_random_uuid();
 discussion_reply uuid:=gen_random_uuid(); discussion_reply_event uuid:=gen_random_uuid();
 lesson uuid:='d3000000-0000-4000-8000-000000000073';
 lesson_thread uuid:=gen_random_uuid(); lesson_prompt uuid:=gen_random_uuid(); lesson_event uuid:=gen_random_uuid();
 lesson_reply uuid:=gen_random_uuid(); lesson_reply_event uuid:=gen_random_uuid();
 live_occurrence uuid:='d3000000-0000-4000-8000-000000000081';
 live_run uuid:='d3000000-0000-4000-8000-000000000082';
 live_connection uuid:=gen_random_uuid(); chat_thread uuid; chat_prompt uuid:=gen_random_uuid();
 chat_reply uuid:=gen_random_uuid(); chat_event uuid:=gen_random_uuid(); chat_reply_event uuid:=gen_random_uuid();
 chat_hide_event uuid:=gen_random_uuid(); close_event uuid:=gen_random_uuid(); close_request uuid:=gen_random_uuid();

 lock_event uuid:=gen_random_uuid(); moderation_event uuid:=gen_random_uuid();
 grp uuid:='d3000000-0000-4000-8000-000000000040';
 group_post uuid:=gen_random_uuid(); group_event uuid:=gen_random_uuid(); group_member uuid:=gen_random_uuid();
 common_group_thread uuid; nested_reply uuid:=gen_random_uuid(); nested_event uuid:=gen_random_uuid();
 guardian uuid:='d3000000-0000-4000-8000-000000000005';
 registrar uuid:='d3000000-0000-4000-8000-000000000060';
 authority_id uuid:='d3000000-0000-4000-8000-00000000000d';
 second_authority uuid:='d3000000-0000-4000-8000-000000000061';
 family_thread uuid:=gen_random_uuid(); family_message uuid:=gen_random_uuid();
 family_reply uuid:=gen_random_uuid(); family_event uuid:=gen_random_uuid();
 office_thread uuid:=gen_random_uuid(); office_message uuid:=gen_random_uuid();
 learner_office_thread uuid:=gen_random_uuid(); learner_office_message uuid:=gen_random_uuid();

BEGIN
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 -- 0089: the live session's plan is synced from the adopted curriculum.
 PERFORM becomuna_auth.instruction_sync_session_activity_plan(f.session_id,f.digest,'d3000000-0000-4000-8000-000000000081');
 IF (SELECT count(*) FROM becomuna_auth.instruction_read_session_activity_plan('d3000000-0000-4000-8000-000000000081'))<>1
 THEN RAISE EXCEPTION 'live session plan not synced from adopted curriculum'; END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.class_message_contacts(f.session_id,f.digest,cls) WHERE person_id=learner)
 THEN RAISE EXCEPTION 'teacher contact absent'; END IF;
 PERFORM becomuna_auth.start_private_class_thread(f.session_id,f.digest,cls,learner,thread,first_message,author_member,peer_member,event,'Practice','Instructor prompt');
 PERFORM becomuna_auth.start_private_class_thread(f.session_id,f.digest,cls,learner,thread,first_message,author_member,peer_member,event,'Practice','Instructor prompt');
 BEGIN
  PERFORM becomuna_auth.start_private_class_thread(f.session_id,f.digest,cls,learner,thread,first_message,author_member,peer_member,event,'Practice','Changed prompt');
  RAISE EXCEPTION 'changed replay accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_private_class_threads(f.session_id,f.digest,cls) WHERE thread_id=thread AND peer_id=teacher AND unread_count=1)
 THEN RAISE EXCEPTION 'learner thread absent'; END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_private_class_messages(f.session_id,f.digest,cls,thread) WHERE message_id=first_message AND body='Instructor prompt' AND NOT is_own)
 THEN RAISE EXCEPTION 'teacher message absent'; END IF;
 PERFORM becomuna_auth.mark_my_notification_read(first_message);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_private_class_threads(f.session_id,f.digest,cls) WHERE thread_id=thread AND unread_count=1)
 THEN RAISE EXCEPTION 'notification dismissal acknowledged the message'; END IF;
 PERFORM becomuna_auth.mark_private_class_message_read(f.session_id,f.digest,cls,thread,first_message);
 PERFORM becomuna_auth.mark_private_class_message_read(f.session_id,f.digest,cls,thread,first_message);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_private_class_threads(f.session_id,f.digest,cls) WHERE thread_id=thread AND unread_count=0)
 THEN RAISE EXCEPTION 'read state not reflected'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.class_message_contacts(f.session_id,f.digest,cls) WHERE person_id=adult)
 THEN RAISE EXCEPTION 'peer learner contact exposed'; END IF;
 PERFORM becomuna_auth.reply_private_class_thread(f.session_id,f.digest,cls,thread,reply,reply_event,'Learner response');
 PERFORM becomuna_auth.reply_private_class_thread(f.session_id,f.digest,cls,thread,reply,reply_event,'Learner response');
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='adult';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_private_class_threads(f.session_id,f.digest,cls) WHERE thread_id=thread)
 THEN RAISE EXCEPTION 'unrelated class learner sees private thread'; END IF;
 BEGIN
  PERFORM becomuna_auth.list_private_class_messages(f.session_id,f.digest,cls,thread);
  RAISE EXCEPTION 'private message exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='guardian';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 BEGIN
  PERFORM becomuna_auth.reply_private_class_thread(f.session_id,f.digest,cls,thread,gen_random_uuid(),gen_random_uuid(),'Unauthorized reply');
  RAISE EXCEPTION 'guardian impersonation accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 -- An authenticated guardian receives their own correspondence, not their
 -- learner's private conversation or Class discussion privileges.
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.class_message_contacts(f.session_id,f.digest,cls) c
   WHERE c.person_id=guardian AND NOT c.direct_allowed
   AND c.guardian_contexts @> jsonb_build_array(jsonb_build_object('guardianAuthorityId',authority_id)))
 THEN RAISE EXCEPTION 'teacher guardian relationship missing'; END IF;
 PERFORM becomuna_auth.start_private_class_thread(f.session_id,f.digest,cls,guardian,family_thread,family_message,gen_random_uuid(),gen_random_uuid(),family_event,'Family correspondence','Teacher family note',authority_id);
 BEGIN
  PERFORM becomuna_auth.start_private_class_thread(f.session_id,f.digest,cls,guardian,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Unpinned','Not permitted');
  RAISE EXCEPTION 'guardian correspondence without authority accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='guardian';
 PERFORM set_config('becomuna.actor_person_id',guardian::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_internal_thread_messages(f.session_id,f.digest,family_thread) WHERE message_id=family_message AND body='Teacher family note')
 OR EXISTS(SELECT 1 FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest) WHERE thread_id=thread)
 THEN RAISE EXCEPTION 'guardian correspondence visibility incorrect'; END IF;
 PERFORM becomuna_auth.post_internal_thread_message(f.session_id,f.digest,family_thread,family_reply,gen_random_uuid(),'Guardian response',family_message);
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='registrar';
 PERFORM set_config('becomuna.actor_person_id',registrar::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.class_message_contacts(f.session_id,f.digest,cls) c WHERE c.person_id=learner AND c.direct_allowed)
 OR NOT EXISTS(SELECT 1 FROM becomuna_auth.class_message_contacts(f.session_id,f.digest,cls) c WHERE c.person_id=guardian
 AND c.guardian_contexts @> jsonb_build_array(jsonb_build_object('guardianAuthorityId',authority_id))
 AND NOT c.guardian_contexts @> jsonb_build_array(jsonb_build_object('guardianAuthorityId',second_authority)))
 THEN RAISE EXCEPTION 'registrar contacts do not respect enrollment purpose'; END IF;
 PERFORM becomuna_auth.start_private_class_thread(f.session_id,f.digest,cls,guardian,office_thread,office_message,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Office correspondence','Enrollment office note',authority_id);
 PERFORM becomuna_auth.start_private_class_thread(f.session_id,f.digest,cls,learner,learner_office_thread,learner_office_message,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Learner correspondence','Registration office note');
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest) WHERE thread_id IN(thread,family_thread))
 THEN RAISE EXCEPTION 'registrar sees unrelated private correspondence'; END IF;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',teacher::text,true);
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,'d3000000-0000-4000-8000-00000000000c',group_member,gen_random_uuid(),'invite');
 PERFORM becomuna_auth.create_study_group_post(f.session_id,f.digest,cls,grp,group_post,group_event,'Unified group message');
 PERFORM becomuna_auth.create_study_group_post(f.session_id,f.digest,cls,grp,group_post,group_event,'Unified group message');
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='adult';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 BEGIN
  PERFORM becomuna_auth.list_study_group_posts(f.session_id,f.digest,cls,grp);
  RAISE EXCEPTION 'invited member sees content before acceptance';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,cls,grp,'d3000000-0000-4000-8000-00000000000c',group_member,gen_random_uuid(),'accept');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_study_group_posts(f.session_id,f.digest,cls,grp) WHERE post_id=group_post AND body='Unified group message')
 OR EXISTS(SELECT 1 FROM becomuna_auth.list_study_group_posts(f.session_id,f.digest,cls,grp) WHERE post_id='d3000000-0000-4000-8000-000000000041')
 THEN RAISE EXCEPTION 'shared group readback or moderation failed'; END IF;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 SELECT thread_id INTO common_group_thread FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest) WHERE study_group_id=grp;
 IF common_group_thread IS NULL THEN RAISE EXCEPTION 'shared group thread absent from unified inbox'; END IF;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='adult';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest) WHERE thread_id=common_group_thread AND unread_count=1)
 OR EXISTS(SELECT 1 FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest) WHERE thread_id=thread)
 THEN RAISE EXCEPTION 'common inbox scope or unread projection mismatch'; END IF;
 PERFORM becomuna_auth.mark_internal_message_read(f.session_id,f.digest,common_group_thread,group_post);
 PERFORM becomuna_auth.mark_internal_message_read(f.session_id,f.digest,common_group_thread,group_post);
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_internal_thread_messages(f.session_id,f.digest,common_group_thread) WHERE message_id=group_post AND unread)
 THEN RAISE EXCEPTION 'common read state mismatch'; END IF;
 PERFORM becomuna_auth.post_internal_thread_message(f.session_id,f.digest,common_group_thread,nested_reply,nested_event,'Threaded group response',group_post);
 PERFORM becomuna_auth.post_internal_thread_message(f.session_id,f.digest,common_group_thread,nested_reply,nested_event,'Threaded group response',group_post);
 BEGIN
  PERFORM becomuna_auth.post_internal_thread_message(f.session_id,f.digest,common_group_thread,nested_reply,nested_event,'Threaded group response',NULL);
  RAISE EXCEPTION 'changed reply replay accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.post_internal_thread_message(f.session_id,f.digest,common_group_thread,gen_random_uuid(),gen_random_uuid(),'Cross-thread response',first_message);
  RAISE EXCEPTION 'cross-thread reply exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.hide_internal_thread_message(f.session_id,f.digest,common_group_thread,nested_reply,gen_random_uuid(),'Threaded response moderation');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_internal_thread_messages(f.session_id,f.digest,common_group_thread) WHERE message_id=nested_reply AND hidden AND reply_to_id=group_post)
 THEN RAISE EXCEPTION 'shared moderation or reply projection mismatch'; END IF;
 PERFORM becomuna_auth.hide_study_group_post(f.session_id,f.digest,cls,grp,group_post,gen_random_uuid(),'Unified moderation');
 PERFORM becomuna_auth.create_class_discussion(f.session_id,f.digest,cls,NULL,discussion,prompt,discussion_event,'Shared prompt','Explain your reasoning.');
 PERFORM becomuna_auth.create_class_discussion(f.session_id,f.digest,cls,lesson,lesson_thread,lesson_prompt,lesson_event,'Pinned lesson','Explain this lesson.');
 PERFORM becomuna_auth.create_class_discussion(f.session_id,f.digest,cls,lesson,lesson_thread,lesson_prompt,lesson_event,'Pinned lesson','Explain this lesson.');
 BEGIN
  PERFORM becomuna_auth.create_class_discussion(f.session_id,f.digest,cls,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Invalid lesson','Unrelated lesson prompt');
  RAISE EXCEPTION 'unrelated lesson accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='adult';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_class_discussions(f.session_id,f.digest,cls) WHERE thread_id=discussion)
 OR EXISTS(SELECT 1 FROM becomuna_auth.list_class_discussions(f.session_id,f.digest,cls) WHERE thread_id=thread)
 THEN RAISE EXCEPTION 'public/private discussion isolation failed'; END IF;
 PERFORM becomuna_auth.post_class_discussion(f.session_id,f.digest,cls,discussion,discussion_reply,discussion_reply_event,'Noncredit learner response');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest) t
  WHERE t.thread_id=lesson_thread AND t.lesson_id=lesson AND t.thread_kind='lesson_discussion')
 THEN RAISE EXCEPTION 'pinned lesson discussion absent'; END IF;
 PERFORM becomuna_auth.post_internal_thread_message(f.session_id,f.digest,lesson_thread,lesson_reply,lesson_reply_event,'Lesson response',lesson_prompt);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_internal_thread_messages(f.session_id,f.digest,lesson_thread)
  WHERE message_id=lesson_reply AND reply_to_id=lesson_prompt)
 THEN RAISE EXCEPTION 'lesson reply missing'; END IF;
 BEGIN
  PERFORM becomuna_auth.set_class_discussion_lock(f.session_id,f.digest,cls,discussion,gen_random_uuid(),discussion_event,true);
  RAISE EXCEPTION 'learner moderation accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.set_class_discussion_lock(f.session_id,f.digest,cls,discussion,lock_event,discussion_event,true);
 PERFORM becomuna_auth.hide_class_discussion_message(f.session_id,f.digest,cls,discussion,discussion_reply,moderation_event,'Synthetic moderation');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_class_discussion_messages(f.session_id,f.digest,cls,discussion) WHERE message_id=discussion_reply AND hidden)
 THEN RAISE EXCEPTION 'moderation evidence unavailable'; END IF;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_class_discussion_messages(f.session_id,f.digest,cls,discussion) WHERE message_id=discussion_reply)
 THEN RAISE EXCEPTION 'hidden discussion content exposed'; END IF;
 BEGIN
  PERFORM becomuna_auth.post_class_discussion(f.session_id,f.digest,cls,discussion,gen_random_uuid(),gen_random_uuid(),'Locked reply');
  RAISE EXCEPTION 'locked discussion accepted reply';
 EXCEPTION WHEN check_violation THEN NULL; END;
 RESET ROLE;
 IF (SELECT count(*) FROM communication_messages m JOIN communication_threads t ON t.id=m.thread_id
 WHERE t.study_group_id=grp AND m.id=group_post AND m.hidden_at IS NOT NULL)<>1
 OR EXISTS(SELECT 1 FROM study_group_posts p WHERE p.id=group_post)
 THEN RAISE EXCEPTION 'group writes did not use sole canonical storage'; END IF;
 IF (SELECT count(*) FROM communication_messages m WHERE m.id=nested_reply AND m.thread_id=common_group_thread AND m.reply_to_id=group_post AND m.hidden_at IS NOT NULL)<>1
 OR EXISTS(SELECT 1 FROM study_group_posts p WHERE p.id=nested_reply)
 THEN RAISE EXCEPTION 'shared reply persistence mismatch'; END IF;
 UPDATE study_groups SET title='Renamed group',state='closed' WHERE id=grp;
 IF NOT EXISTS(SELECT 1 FROM communication_threads t WHERE t.study_group_id=grp
 AND t.subject='Renamed group' AND t.state='closed')
 THEN RAISE EXCEPTION 'group thread lifecycle did not follow source'; END IF;
 BEGIN
  INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at,reply_to_id)
  VALUES(gen_random_uuid(),discussion,teacher,'Invalid cross-thread reply',now(),first_message);
  RAISE EXCEPTION 'cross-thread reply accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  INSERT INTO communication_threads(id,scope_id,subject,thread_kind,study_group_id)
  SELECT gen_random_uuid(),er.id,'Invalid group scope','study_group',grp
  FROM entity_refs er WHERE er.kind='organization' LIMIT 1;
  RAISE EXCEPTION 'unrelated group scope accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;

 IF (SELECT count(*) FROM communication_messages m WHERE m.thread_id=discussion)<>2
 OR NOT EXISTS(SELECT 1 FROM domain_events de WHERE de.id=moderation_event AND de.aggregate_id=discussion_reply)
 THEN RAISE EXCEPTION 'discussion persistence mismatch'; END IF;
 IF (SELECT count(*) FROM communication_messages m WHERE m.thread_id=thread)<>2
 OR (SELECT count(*) FROM communication_participants p WHERE p.thread_id=thread)<>2
 THEN RAISE EXCEPTION 'persisted replay or membership mismatch'; END IF;
 IF (SELECT count(*) FROM notifications n WHERE n.id IN (first_message,reply))<>2
 OR NOT EXISTS(SELECT 1 FROM notifications n WHERE n.id=first_message AND n.person_id=learner AND n.state='read')
 OR NOT EXISTS(SELECT 1 FROM notifications n WHERE n.id=reply AND n.person_id=teacher AND n.state='unread')
 THEN RAISE EXCEPTION 'notification receipt persistence mismatch'; END IF;
 IF (SELECT count(*) FROM communication_read_states rs WHERE rs.message_id IN (first_message,reply))<>1
 OR NOT EXISTS(SELECT 1 FROM communication_read_states rs WHERE rs.message_id=first_message AND rs.person_id=learner)
 THEN RAISE EXCEPTION 'independent read receipt mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM communication_threads t WHERE t.id=family_thread AND t.guardian_authority_id=authority_id)
 OR NOT EXISTS(SELECT 1 FROM communication_messages m WHERE m.id=family_reply AND m.sender_id=guardian AND m.reply_to_id=family_message)
 OR NOT EXISTS(SELECT 1 FROM communication_threads t WHERE t.id=office_thread AND t.guardian_authority_id=authority_id)
 THEN RAISE EXCEPTION 'guardian authority or actor evidence mismatch'; END IF;
 SET LOCAL ROLE becomuna_app;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',teacher::text,true);
 PERFORM becomuna_auth.revoke_guardian_authority(f.session_id,f.digest,authority_id);
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='guardian';
 PERFORM set_config('becomuna.actor_person_id',guardian::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest) WHERE thread_id IN(family_thread,office_thread))
 OR NOT EXISTS(SELECT 1 FROM becomuna_auth.class_message_contacts(f.session_id,f.digest,cls) c WHERE c.person_id=teacher
 AND c.guardian_contexts @> jsonb_build_array(jsonb_build_object('guardianAuthorityId',second_authority)))
 THEN RAISE EXCEPTION 'revoked family authority survived via different dependent'; END IF;
 BEGIN
  PERFORM becomuna_auth.list_internal_thread_messages(f.session_id,f.digest,family_thread);
  RAISE EXCEPTION 'revoked guardian thread remained readable';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 UPDATE role_assignments SET revoked_at=now() WHERE person_id=registrar AND revoked_at IS NULL;
 SET LOCAL ROLE becomuna_app;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest) WHERE thread_id=learner_office_thread)
 THEN RAISE EXCEPTION 'revoked registrar assignment retained correspondence'; END IF;
 RESET ROLE;

 IF (SELECT count(*) FROM communication_messages m WHERE m.thread_id=lesson_thread)<>2
 THEN RAISE EXCEPTION 'lesson message replay/persistence mismatch'; END IF;
 SET LOCAL ROLE becomuna_app;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',teacher::text,true);
 PERFORM becomuna_auth.withdraw_curriculum(f.session_id,f.digest,'d3000000-0000-4000-8000-000000000071',gen_random_uuid(),'Synthetic curriculum withdrawal');
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='adult';
 PERFORM set_config('becomuna.actor_person_id',adult::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest) WHERE thread_id=lesson_thread)
 THEN RAISE EXCEPTION 'withdrawn lesson visible in inbox'; END IF;
 BEGIN
  PERFORM becomuna_auth.list_internal_thread_messages(f.session_id,f.digest,lesson_thread);
  RAISE EXCEPTION 'withdrawn lesson history exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.post_internal_thread_message(f.session_id,f.digest,lesson_thread,gen_random_uuid(),gen_random_uuid(),'Withdrawn lesson reply');
  RAISE EXCEPTION 'withdrawn lesson accepted message';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 IF (SELECT count(*) FROM communication_messages m WHERE m.thread_id=lesson_thread)<>2
 THEN RAISE EXCEPTION 'withdrawal discarded retained discussion evidence'; END IF;

 SET LOCAL ROLE becomuna_app;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',teacher::text,true);
 PERFORM becomuna_auth.open_instructional_session(f.session_id,f.digest,live_occurrence,live_run);
 PERFORM becomuna_auth.open_instructional_session(f.session_id,f.digest,live_occurrence,live_run);
 SELECT thread_id INTO chat_thread FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest,50,NULL,live_run)
 WHERE thread_kind='session_chat' AND can_post AND can_moderate;
 IF chat_thread IS NULL THEN RAISE EXCEPTION 'running classroom chat missing'; END IF;
 PERFORM becomuna_auth.post_internal_thread_message(f.session_id,f.digest,chat_thread,chat_prompt,chat_event,'Live session prompt');
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 BEGIN
  PERFORM becomuna_auth.list_internal_thread_messages(f.session_id,f.digest,chat_thread);
  RAISE EXCEPTION 'unjoined roster member read chat';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 -- Synthetic connection evidence; the classroom domain tests authorized device pairing separately.
 INSERT INTO session_device_connections(id,run_id,participant_id,client_id,connected_at)
 SELECT live_connection,live_run,sp.id,gen_random_uuid(),clock_timestamp()
 FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
 WHERE sp.session_id=live_occurrence AND ce.person_id=learner;
 SET LOCAL ROLE becomuna_app;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest,50,NULL,live_run)
 WHERE thread_id=chat_thread AND unread_count=1 AND can_post AND NOT can_moderate)
 THEN RAISE EXCEPTION 'joined learner live chat projection mismatch'; END IF;
 PERFORM becomuna_auth.mark_internal_message_read(f.session_id,f.digest,chat_thread,chat_prompt);
 PERFORM becomuna_auth.post_internal_thread_message(f.session_id,f.digest,chat_thread,chat_reply,chat_reply_event,'Live session reply',chat_prompt);
 PERFORM becomuna_auth.post_internal_thread_message(f.session_id,f.digest,chat_thread,chat_reply,chat_reply_event,'Live session reply',chat_prompt);
 BEGIN
  PERFORM becomuna_auth.hide_internal_thread_message(f.session_id,f.digest,chat_thread,chat_prompt,gen_random_uuid(),'Not a moderator');
  RAISE EXCEPTION 'learner moderated live chat';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='adult';
 PERFORM set_config('becomuna.actor_person_id',adult::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest,50,NULL,live_run))
 THEN RAISE EXCEPTION 'unjoined class member received live chat'; END IF;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='guardian';
 PERFORM set_config('becomuna.actor_person_id',guardian::text,true);
 BEGIN
  PERFORM becomuna_auth.list_internal_thread_messages(f.session_id,f.digest,chat_thread);
  RAISE EXCEPTION 'guardian inherited live chat';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 UPDATE session_device_connections SET disconnected_at=clock_timestamp() WHERE id=live_connection;
 SET LOCAL ROLE becomuna_app;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest,50,NULL,live_run)
 WHERE thread_id=chat_thread AND NOT can_post)
 THEN RAISE EXCEPTION 'disconnect did not remove live posting'; END IF;
 BEGIN
  PERFORM becomuna_auth.post_internal_thread_message(f.session_id,f.digest,chat_thread,gen_random_uuid(),gen_random_uuid(),'Disconnected reply');
  RAISE EXCEPTION 'disconnected device accepted live message';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',teacher::text,true);
 PERFORM becomuna_auth.hide_internal_thread_message(f.session_id,f.digest,chat_thread,chat_reply,chat_hide_event,'Synthetic moderation');
 PERFORM becomuna_auth.finish_instructional_session(f.session_id,f.digest,live_run,close_event,close_request);
 PERFORM becomuna_auth.finish_instructional_session(f.session_id,f.digest,live_run,close_event,close_request);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_my_internal_threads(f.session_id,f.digest,50,NULL,live_run)
 WHERE thread_id=chat_thread AND state='closed' AND NOT can_post AND can_moderate)
 THEN RAISE EXCEPTION 'finished run did not close live conversation'; END IF;
 BEGIN
  PERFORM becomuna_auth.post_internal_thread_message(f.session_id,f.digest,chat_thread,gen_random_uuid(),gen_random_uuid(),'Closed run reply');
  RAISE EXCEPTION 'finished run accepted new chat message';
 EXCEPTION WHEN check_violation THEN NULL; END;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_internal_thread_messages(f.session_id,f.digest,chat_thread) WHERE message_id=chat_prompt AND NOT unread)
 OR EXISTS(SELECT 1 FROM becomuna_auth.list_internal_thread_messages(f.session_id,f.digest,chat_thread) WHERE message_id=chat_reply)
 THEN RAISE EXCEPTION 'closed session history or moderation mismatch'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM communication_threads t WHERE t.session_run_id=live_run)<>1
 OR (SELECT count(*) FROM communication_messages m WHERE m.thread_id=chat_thread)<>2
 OR NOT EXISTS(SELECT 1 FROM communication_messages m WHERE m.id=chat_reply AND m.reply_to_id=chat_prompt AND m.hidden_by=teacher)
 OR NOT EXISTS(SELECT 1 FROM communication_read_states rs WHERE rs.message_id=chat_prompt AND rs.person_id=learner)
 THEN RAISE EXCEPTION 'session chat independent persistence mismatch'; END IF;
 UPDATE class_staff_assignments SET valid_to=now() WHERE class_id=cls AND person_id=teacher;
 SET LOCAL ROLE becomuna_app;
 SELECT * INTO f FROM sg_collaboration_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 BEGIN
  PERFORM becomuna_auth.list_private_class_messages(f.session_id,f.digest,cls,thread);
  RAISE EXCEPTION 'revoked relationship retained access';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
