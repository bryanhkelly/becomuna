-- Disposable SQL-level acceptance for canonical 0057 Class and deployment awards
-- and private award artifacts, using the synthetic core fixture. It provisions
-- synthetic actor grants and a completion outcome as owner; not HTTP login.
BEGIN;
DO $$ BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'disposable database required';
  END IF;
END $$;
-- These awards were published before 0313, so staff issue them by hand to
-- somebody who had already finished. after_the_last_day.sql covers publication
-- since 0313, which issues them.
ALTER TABLE public.credential_versions DISABLE TRIGGER award_publication_issues_earned;
INSERT INTO public.role_permissions(id,role_id,permission_id)
SELECT gen_random_uuid(),r.id,p.id FROM public.roles r CROSS JOIN public.permissions p
WHERE (r.code='teacher' AND p.code IN ('author_learning_credential','approve_learning_credential'))
   OR (r.code='registrar' AND p.code IN ('approve_learning_credential','issue_learning_credential','revoke_learning_credential'))
ON CONFLICT DO NOTHING;
INSERT INTO public.individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,
  granted_by,purpose,basis,consent_id,valid_from,valid_to)
SELECT gen_random_uuid(),'00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000001800',
  '00000000-0000-4000-8000-0000000000a4','00000000-0000-4000-8000-00000000180b',p.id,
  '00000000-0000-4000-8000-00000000000b','instruction','consent','00000000-0000-4000-8000-0000000000a9',
  now()-interval '1 hour',now()+interval '1 day'
FROM public.permissions p WHERE p.code IN ('issue_learning_credential','revoke_learning_credential');
INSERT INTO public.auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,
  authenticated_at,last_activity_at,authentication_method)
VALUES
 ('ad000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000001704','synthetic-award-author',now()+interval '1 hour',
  '00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-000000001705',now(),now(),'password'),
 ('ad000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000001801','synthetic-award-issuer',now()+interval '1 hour',
  '00000000-0000-4000-8000-000000001800','00000000-0000-4000-8000-000000001802',now(),now(),'password');
INSERT INTO public.auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,grant_kind,mode,valid_from)
SELECT gen_random_uuid(),id,account_id,actor_person_id,self_grant_id,'self','self',now()
FROM public.auth_sessions WHERE id IN ('ad000000-0000-4000-8000-000000000001','ad000000-0000-4000-8000-000000000002');
INSERT INTO public.completion_policy_versions(id,owner_id,code,revision,requires_course_completion,requires_verified_time,rules,state)
VALUES('ad000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','synthetic-award-source',1,false,false,'{}','published');
UPDATE public.class_outcomes SET is_current=false WHERE id='00000000-0000-4000-8000-00000000001d';
INSERT INTO public.class_outcomes(id,class_enrollment_id,class_id,kind,result,actor_id,decided_at,completion_policy_version_id,supersedes_id)
VALUES('ad000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000010',
 'completion','{"result":"complete"}','00000000-0000-4000-8000-00000000000c',now(),
 'ad000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-00000000001d');
UPDATE public.class_enrollments SET state='completed',ends_at=now()
WHERE id='00000000-0000-4000-8000-000000000012';
-- The learner's own session materializes private award artifacts (0057).
INSERT INTO public.accounts(id,status) VALUES('ad000000-0000-4000-8000-000000000030','active');
INSERT INTO public.account_person_grants(id,account_id,person_id,grant_kind,valid_from)
VALUES('ad000000-0000-4000-8000-000000000031','ad000000-0000-4000-8000-000000000030',
 '00000000-0000-4000-8000-00000000000b','self',now()-interval '1 hour');
INSERT INTO public.auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,
  authenticated_at,last_activity_at,authentication_method)
VALUES('ad000000-0000-4000-8000-000000000032','ad000000-0000-4000-8000-000000000030','synthetic-award-learner',
 now()+interval '1 hour','00000000-0000-4000-8000-00000000000b','ad000000-0000-4000-8000-000000000031',now(),now(),'password');
INSERT INTO public.auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,grant_kind,mode,valid_from)
VALUES(gen_random_uuid(),'ad000000-0000-4000-8000-000000000032','ad000000-0000-4000-8000-000000000030',
 '00000000-0000-4000-8000-00000000000b','ad000000-0000-4000-8000-000000000031','self','self',now());
SET LOCAL ROLE becomuna_app;
DO $test$
DECLARE a uuid:='ad000000-0000-4000-8000-000000000001'; b uuid:='ad000000-0000-4000-8000-000000000002';
 cls uuid:='00000000-0000-4000-8000-000000000010'; source uuid:='ad000000-0000-4000-8000-000000000004';
 dc uuid:='ad000000-0000-4000-8000-000000000010'; vc uuid:='ad000000-0000-4000-8000-000000000011';
 db uuid:='ad000000-0000-4000-8000-000000000012'; vb uuid:='ad000000-0000-4000-8000-000000000013';
 ic uuid:='ad000000-0000-4000-8000-000000000014'; ib uuid:='ad000000-0000-4000-8000-000000000015';
 replacement uuid:='ad000000-0000-4000-8000-000000000016';
 issuer uuid:='00000000-0000-4000-8000-000000000001';
BEGIN
 PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
 IF becomuna_auth.create_class_award_draft(a,'synthetic-award-author',cls,dc,vc,1,'Synthetic certificate','completion_certificate')<>vc THEN RAISE EXCEPTION 'draft receipt mismatch'; END IF;
 PERFORM becomuna_auth.create_class_award_draft(a,'synthetic-award-author',cls,dc,vc,1,'Synthetic certificate','completion_certificate');
 PERFORM becomuna_auth.create_class_award_draft(a,'synthetic-award-author',cls,db,vb,1,'Synthetic badge','digital_badge');
 BEGIN
  PERFORM becomuna_auth.transition_class_award_version(a,'synthetic-award-author',vc,'published');
  RAISE EXCEPTION 'self approval accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001800',true);
 BEGIN
  PERFORM becomuna_auth.issue_class_completion_award(b,'synthetic-award-issuer',vc,source,ic,NULL);
  RAISE EXCEPTION 'draft issuance accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM becomuna_auth.transition_class_award_version(b,'synthetic-award-issuer',vc,'published');
 PERFORM becomuna_auth.transition_class_award_version(b,'synthetic-award-issuer',vb,'published');
 BEGIN
  PERFORM becomuna_auth.issue_class_completion_award(b,'synthetic-award-issuer',vc,'00000000-0000-4000-8000-00000000001d',ic,NULL);
  RAISE EXCEPTION 'superseded completion accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM becomuna_auth.issue_class_completion_award(b,'synthetic-award-issuer',vc,source,ic,NULL);
 PERFORM becomuna_auth.issue_class_completion_award(b,'synthetic-award-issuer',vc,source,ic,NULL);
 PERFORM becomuna_auth.issue_class_completion_award(b,'synthetic-award-issuer',vb,source,ib,NULL);
 BEGIN
  PERFORM becomuna_auth.issue_class_completion_award(b,'synthetic-award-issuer',vc,source,replacement,NULL);
  RAISE EXCEPTION 'duplicate award head accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
 IF (SELECT count(*) FROM becomuna_auth.my_source_backed_credentials(issuer,100,NULL)
     WHERE issuance_id IN (ic,ib) AND status='current')<>2 THEN RAISE EXCEPTION 'learner current award status failed'; END IF;
 PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001800',true);
 PERFORM becomuna_auth.revoke_class_completion_award(b,'synthetic-award-issuer',ic,'Synthetic withdrawal');
 PERFORM becomuna_auth.revoke_class_completion_award(b,'synthetic-award-issuer',ic,'Synthetic withdrawal');
 PERFORM becomuna_auth.issue_class_completion_award(b,'synthetic-award-issuer',vc,source,replacement,ic);
 PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_source_backed_credentials(issuer,100,NULL)
     WHERE issuance_id=ic AND status='revoked') THEN RAISE EXCEPTION 'revoked award status failed'; END IF;
 IF (SELECT count(*) FROM becomuna_auth.my_source_backed_credentials(issuer,100,NULL)
     WHERE issuance_id IN (ib,replacement) AND status='current')<>2 THEN RAISE EXCEPTION 'replacement status failed'; END IF;
END $test$;
-- Deployment awards (0057): Class-pinned completion across the deployment.
DO $deployment$
DECLARE a uuid:='ad000000-0000-4000-8000-000000000001'; b uuid:='ad000000-0000-4000-8000-000000000002';
 dep uuid:='00000000-0000-4000-8000-000000000009'; cls uuid:='00000000-0000-4000-8000-000000000010';
 def uuid:='ad000000-0000-4000-8000-000000000020'; ver uuid:='ad000000-0000-4000-8000-000000000021';
 award uuid:='ad000000-0000-4000-8000-000000000022'; duplicate uuid:='ad000000-0000-4000-8000-000000000023';
 issuer uuid:='00000000-0000-4000-8000-000000000001'; eligible uuid;
BEGIN
 PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
 IF becomuna_auth.create_deployment_award_draft(a,'synthetic-award-author',dep,def,ver,1,
   'Synthetic program certificate','completion_certificate',ARRAY[cls],NULL)<>ver THEN RAISE EXCEPTION 'deployment draft receipt mismatch'; END IF;
 PERFORM becomuna_auth.create_deployment_award_draft(a,'synthetic-award-author',dep,def,ver,1,
   'Synthetic program certificate','completion_certificate',ARRAY[cls],NULL);
 BEGIN
  PERFORM becomuna_auth.transition_deployment_award_version(a,'synthetic-award-author',dep,ver,'published');
  RAISE EXCEPTION 'deployment award self approval accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001800',true);
 PERFORM becomuna_auth.transition_deployment_award_version(b,'synthetic-award-issuer',dep,ver,'published');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.deployment_award_versions(b,'synthetic-award-issuer',dep,'issue_learning_credential',50,NULL)
   WHERE version_id=ver AND state='published' AND required_class_ids=ARRAY[cls]) THEN RAISE EXCEPTION 'deployment version not listed'; END IF;
 SELECT enrollment_id INTO eligible FROM becomuna_auth.deployment_award_eligible_enrollments(b,'synthetic-award-issuer',dep,ver,50,NULL)
 WHERE learner_id='00000000-0000-4000-8000-00000000000b';
 IF eligible IS NULL THEN RAISE EXCEPTION 'completed learner not eligible for deployment award'; END IF;
 IF becomuna_auth.issue_deployment_award(b,'synthetic-award-issuer',dep,ver,eligible,award)<>award
 OR becomuna_auth.issue_deployment_award(b,'synthetic-award-issuer',dep,ver,eligible,award)<>award
 THEN RAISE EXCEPTION 'deployment award receipt mismatch'; END IF;
 BEGIN
  PERFORM becomuna_auth.issue_deployment_award(b,'synthetic-award-issuer',dep,ver,eligible,duplicate);
  RAISE EXCEPTION 'duplicate deployment award head accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
 BEGIN
  PERFORM becomuna_auth.revoke_deployment_award(a,'synthetic-award-author',dep,award,'Synthetic author revocation');
  RAISE EXCEPTION 'author without revoke permission revoked a deployment award';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_source_backed_credentials(issuer,100,NULL)
   WHERE issuance_id=award AND status='current') THEN RAISE EXCEPTION 'learner deployment award missing'; END IF;
 PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001800',true);
 PERFORM becomuna_auth.revoke_deployment_award(b,'synthetic-award-issuer',dep,award,'Synthetic deployment withdrawal');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.deployment_award_issuances(b,'synthetic-award-issuer',dep,'revoke_learning_credential',50,NULL)
   WHERE issuance_id=award AND revoked_at IS NOT NULL) THEN RAISE EXCEPTION 'revoked deployment award not listed'; END IF;
 PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_source_backed_credentials(issuer,100,NULL)
   WHERE issuance_id=award AND status='revoked') THEN RAISE EXCEPTION 'learner deployment revocation not visible'; END IF;
END $deployment$;
-- Private award artifacts (0057): only the current recipient materializes
-- one verified, typed artifact per issuance.
DO $artifact$
DECLARE learner uuid:='ad000000-0000-4000-8000-000000000032'; b uuid:='ad000000-0000-4000-8000-000000000002';
 badge uuid:='ad000000-0000-4000-8000-000000000015'; issuer uuid:='00000000-0000-4000-8000-000000000001';
 op uuid:='00000000-0000-4000-8000-000000000004'; recipient uuid:='00000000-0000-4000-8000-00000000000b';
 upload uuid:='ad000000-0000-4000-8000-000000000040'; doc uuid:='ad000000-0000-4000-8000-000000000041';
 version uuid:='ad000000-0000-4000-8000-000000000042'; sha text:=repeat('b',64); artifact uuid;
BEGIN
 PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001800',true);
 BEGIN
  PERFORM becomuna_auth.reserve_credential_artifact(b,'synthetic-award-issuer',issuer,badge,recipient,op,
   upload,doc,version,'image/svg+xml',512,sha);
  RAISE EXCEPTION 'non-recipient reserved a private award artifact';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id',recipient::text,true);
 BEGIN
  PERFORM becomuna_auth.reserve_credential_artifact(learner,'synthetic-award-learner',issuer,badge,recipient,op,
   upload,doc,version,'application/pdf',512,sha);
  RAISE EXCEPTION 'badge artifact declared as a PDF';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF NOT becomuna_auth.reserve_credential_artifact(learner,'synthetic-award-learner',issuer,badge,recipient,op,
   upload,doc,version,'image/svg+xml',512,sha) THEN RAISE EXCEPTION 'badge artifact reservation refused'; END IF;
 BEGIN
  PERFORM becomuna_auth.finish_credential_artifact(learner,'synthetic-award-learner',issuer,badge,recipient,op,
   upload,'synthetic-scan','synthetic-clean',repeat('c',64));
  RAISE EXCEPTION 'artifact digest mismatch accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 artifact:=becomuna_auth.finish_credential_artifact(learner,'synthetic-award-learner',issuer,badge,recipient,op,
   upload,'synthetic-scan','synthetic-clean',sha);
 IF artifact IS NULL OR becomuna_auth.finish_credential_artifact(learner,'synthetic-award-learner',issuer,badge,recipient,op,
   upload,'synthetic-scan','synthetic-clean',sha)<>artifact THEN RAISE EXCEPTION 'artifact receipt mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.read_current_credential_artifact(learner,'synthetic-award-learner',issuer,badge,recipient,op) r
   WHERE r.asset_id=upload AND r.content_type='image/svg+xml' AND r.sha256=sha AND r.organization_id=issuer)
 THEN RAISE EXCEPTION 'current artifact not readable by its recipient'; END IF;
END $artifact$;
RESET ROLE;
-- 0243: a guardian signed in as themself opens a child's award only while the
-- school's authority names credentials.
INSERT INTO persons(id,given_name,family_name,status) VALUES('ad000000-0000-4000-8000-000000000050','Synthetic','Award guardian','active');
INSERT INTO accounts(id,status) VALUES('ad000000-0000-4000-8000-000000000051','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
VALUES('ad000000-0000-4000-8000-000000000052','ad000000-0000-4000-8000-000000000051','ad000000-0000-4000-8000-000000000050','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
VALUES('ad000000-0000-4000-8000-000000000053','ad000000-0000-4000-8000-000000000051','synthetic-award-guardian',now()+interval '1 hour',
 'ad000000-0000-4000-8000-000000000050','ad000000-0000-4000-8000-000000000052',now(),now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,grant_kind,mode,valid_from)
VALUES(gen_random_uuid(),'ad000000-0000-4000-8000-000000000053','ad000000-0000-4000-8000-000000000051',
 'ad000000-0000-4000-8000-000000000050','ad000000-0000-4000-8000-000000000052','self','self',now());
SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('guardian','Guardian'),'guardian_relationship');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT gen_random_uuid(),'ad000000-0000-4000-8000-000000000050',becomuna_auth.ensure_role('guardian','Guardian'),
 '00000000-0000-4000-8000-0000000000a4',now()-interval '1 hour';
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
 ('ad000000-0000-4000-8000-000000000054','ad000000-0000-4000-8000-000000000050','00000000-0000-4000-8000-00000000000b',
  '{"academic_records":true}','00000000-0000-4000-8000-00000000000c',now()-interval '1 hour');
CREATE FUNCTION pg_temp.guardian_opens_award() RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
 PERFORM set_config('becomuna.actor_person_id','ad000000-0000-4000-8000-000000000050',true);
 RETURN EXISTS(SELECT 1 FROM becomuna_auth.read_current_credential_artifact('ad000000-0000-4000-8000-000000000053','synthetic-award-guardian',
  '00000000-0000-4000-8000-000000000001','ad000000-0000-4000-8000-000000000015','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000000004'));
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $$;
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
 IF pg_temp.guardian_opens_award() THEN RAISE EXCEPTION 'award opened without a credentials authority'; END IF;
END $$;
RESET ROLE;
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
 ('ad000000-0000-4000-8000-000000000055','ad000000-0000-4000-8000-000000000050','00000000-0000-4000-8000-00000000000b',
  '{"credentials":true}','00000000-0000-4000-8000-00000000000c',now()-interval '1 hour');
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
 IF NOT pg_temp.guardian_opens_award() THEN RAISE EXCEPTION 'verified guardian cannot open the award'; END IF;
END $$;
RESET ROLE;
DO $verify$ BEGIN
 IF (SELECT count(*) FROM public.credential_issuances WHERE id IN (
     'ad000000-0000-4000-8000-000000000014','ad000000-0000-4000-8000-000000000015','ad000000-0000-4000-8000-000000000016'))<>3
 THEN RAISE EXCEPTION 'issuance readback failed'; END IF;
 IF (SELECT count(*) FROM public.credential_outcome_evidence WHERE issuance_id IN (
     'ad000000-0000-4000-8000-000000000014','ad000000-0000-4000-8000-000000000015','ad000000-0000-4000-8000-000000000016')
     AND outcome_id='ad000000-0000-4000-8000-000000000004')<>3 THEN RAISE EXCEPTION 'source pins missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.credential_issuances
   WHERE id='ad000000-0000-4000-8000-000000000016' AND supersedes_id='ad000000-0000-4000-8000-000000000014')
 THEN RAISE EXCEPTION 'replacement lineage missing'; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE action IN ('credential.issue','credential.revoke') AND object_id IN (
     'ad000000-0000-4000-8000-000000000014','ad000000-0000-4000-8000-000000000015','ad000000-0000-4000-8000-000000000016'))<>4
 THEN RAISE EXCEPTION 'audit or replay readback failed'; END IF;
END $verify$;
ROLLBACK;
