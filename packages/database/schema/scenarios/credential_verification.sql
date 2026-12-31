-- What a certificate or badge says, when it ends, who may show the learner's
-- name, and what anyone checking its code is told (0261). Rolled back.
BEGIN;
-- These awards were published before 0313, so publishing does not issue them.
-- after_the_last_day.sql covers publication since 0313.
ALTER TABLE credential_versions DISABLE TRIGGER award_publication_issues_earned;
DO $$ BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'disposable database required';
  END IF;
END $$;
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

-- The learner starts as an adult: nobody holds authority over them.
UPDATE guardian_authorities SET revoked_at=now()
WHERE dependent_id='00000000-0000-4000-8000-00000000000b' AND revoked_at IS NULL;
CREATE FUNCTION pg_temp.act_as(p uuid) RETURNS void LANGUAGE sql AS
$$ SELECT set_config('becomuna.actor_person_id',coalesce(p::text,''),true) $$;
CREATE FUNCTION pg_temp.checked(p_issuance uuid) RETURNS TABLE(title text,name text,status text,expires_at timestamptz,skills text[])
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE code text;
BEGIN
 SELECT verification_code INTO code FROM public.credential_issuances WHERE id=p_issuance;
 PERFORM set_config('becomuna.actor_person_id','',true);
 RETURN QUERY SELECT v.title,v.recipient_name,v.status,v.expires_at,v.skills FROM becomuna_auth.verify_credential(code) v;
END $$;

SET LOCAL ROLE becomuna_app;
DO $test$
DECLARE author uuid:='ad000000-0000-4000-8000-000000000001'; issuer uuid:='ad000000-0000-4000-8000-000000000002';
 cls uuid:='00000000-0000-4000-8000-000000000010'; outcome uuid:='ad000000-0000-4000-8000-000000000004';
 def uuid:='ce000000-0000-4000-8000-000000000010'; ver uuid:='ce000000-0000-4000-8000-000000000011';
 def2 uuid:='ce000000-0000-4000-8000-000000000012'; ver2 uuid:='ce000000-0000-4000-8000-000000000013';
 award uuid:='ce000000-0000-4000-8000-000000000014'; plain uuid:='ce000000-0000-4000-8000-000000000015';
 r record;
BEGIN
 PERFORM pg_temp.act_as('00000000-0000-4000-8000-00000000000c');
 FOR i IN 1..2 LOOP
  PERFORM becomuna_auth.create_class_award_draft(author,'synthetic-award-author',cls,def,ver,1,'Synthetic certificate','completion_certificate',
   'What it shows','How it was earned',ARRAY['Listening','Prayer'],12,NULL,'Synthetic Signer','Director');
 END LOOP;
 BEGIN
  PERFORM becomuna_auth.create_class_award_draft(author,'synthetic-award-author',cls,def,ver,1,'Synthetic certificate','completion_certificate',
   'Different words','How it was earned',ARRAY['Listening','Prayer'],12,NULL,'Synthetic Signer','Director');
  RAISE EXCEPTION 'a retry with different words was accepted';
 EXCEPTION WHEN unique_violation OR check_violation THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.create_class_award_draft(author,'synthetic-award-author',cls,gen_random_uuid(),gen_random_uuid(),1,'Two ends','completion_certificate',
   NULL,NULL,NULL,12,current_date+30,NULL,NULL);
  RAISE EXCEPTION 'two end rules accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 -- A fixed date that has already passed is refused when the award is issued.
 PERFORM becomuna_auth.create_class_award_draft(author,'synthetic-award-author',cls,def2,ver2,1,'Synthetic badge','digital_badge',
   NULL,NULL,NULL,NULL,current_date-2,NULL,NULL);
 PERFORM pg_temp.act_as('00000000-0000-4000-8000-000000001800');
 PERFORM becomuna_auth.transition_class_award_version(issuer,'synthetic-award-issuer',ver,'published');
 PERFORM becomuna_auth.transition_class_award_version(issuer,'synthetic-award-issuer',ver2,'published');
 PERFORM becomuna_auth.issue_class_completion_award(issuer,'synthetic-award-issuer',ver,outcome,award,NULL);
 BEGIN
  PERFORM becomuna_auth.issue_class_completion_award(issuer,'synthetic-award-issuer',ver2,outcome,plain,NULL);
  RAISE EXCEPTION 'an award that already ended was issued';
 EXCEPTION WHEN check_violation THEN NULL; END;
 SELECT * INTO r FROM becomuna_auth.class_award_versions(issuer,'synthetic-award-issuer',cls,'issue_learning_credential',50,NULL) v WHERE v.version_id=ver;
 IF (r.summary,r.valid_months,r.signatory_title) IS DISTINCT FROM ('What it shows',12,'Director') THEN RAISE EXCEPTION 'version list lacks what the award says'; END IF;

 SELECT * INTO r FROM pg_temp.checked(award);
 IF r.status IS DISTINCT FROM 'current' OR r.title<>'Synthetic certificate' OR r.skills<>ARRAY['Listening','Prayer']
    OR r.expires_at::date<>((now() AT TIME ZONE 'UTC')+interval '12 months')::date THEN RAISE EXCEPTION 'public check is wrong: %',r; END IF;
 IF r.name IS NOT NULL THEN RAISE EXCEPTION 'a name showed without being allowed'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.verify_credential('not a code')) OR EXISTS(SELECT 1 FROM becomuna_auth.verify_credential(gen_random_uuid()::text))
 THEN RAISE EXCEPTION 'an unknown code answered'; END IF;
END $test$;

-- An adult decides for themself; nobody else does.
DO $adult$
DECLARE learner uuid:='ad000000-0000-4000-8000-000000000032'; award uuid:='ce000000-0000-4000-8000-000000000014'; r record;
BEGIN
 PERFORM pg_temp.act_as('00000000-0000-4000-8000-000000001800');
 BEGIN
  PERFORM becomuna_auth.set_credential_name_choice('ad000000-0000-4000-8000-000000000002','synthetic-award-issuer',award,true);
  RAISE EXCEPTION 'the issuer showed the learner''s name';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM pg_temp.act_as('00000000-0000-4000-8000-00000000000b');
 PERFORM becomuna_auth.set_credential_name_choice(learner,'synthetic-award-learner',award,true);
 PERFORM becomuna_auth.set_credential_name_choice(learner,'synthetic-award-learner',award,true);
 SELECT * INTO r FROM becomuna_auth.my_source_backed_credentials(NULL,100) c WHERE c.issuance_id=award;
 IF NOT r.shows_name OR NOT r.may_choose_name OR r.verification_code IS NULL THEN RAISE EXCEPTION 'wallet lacks the name choice'; END IF;
 IF (SELECT name FROM pg_temp.checked(award)) IS NULL THEN RAISE EXCEPTION 'the allowed name does not show'; END IF;
END $adult$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM audit_events WHERE action='credential.name_choice')<>1 THEN RAISE EXCEPTION 'one decision should leave one audit event'; END IF;
END $$;

-- The school verifies a guardian and no birth date is known: the learner is
-- treated as a minor, and the choice they made for themself stops counting.
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
 ('ad000000-0000-4000-8000-000000000054','ad000000-0000-4000-8000-000000000050','00000000-0000-4000-8000-00000000000b',
  '{"academic_records":true}','00000000-0000-4000-8000-00000000000c',now()-interval '1 hour');
SET LOCAL ROLE becomuna_app;
DO $minor$
DECLARE learner uuid:='ad000000-0000-4000-8000-000000000032'; guardian uuid:='ad000000-0000-4000-8000-000000000053';
 award uuid:='ce000000-0000-4000-8000-000000000014';
BEGIN
 IF (SELECT name FROM pg_temp.checked(award)) IS NOT NULL THEN RAISE EXCEPTION 'a minor''s own choice still shows the name'; END IF;
 PERFORM pg_temp.act_as('00000000-0000-4000-8000-00000000000b');
 BEGIN
  PERFORM becomuna_auth.set_credential_name_choice(learner,'synthetic-award-learner',award,true);
  RAISE EXCEPTION 'a minor chose for themself';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM pg_temp.act_as('ad000000-0000-4000-8000-000000000050');
 BEGIN
  PERFORM becomuna_auth.set_credential_name_choice(guardian,'synthetic-award-guardian',award,true);
  RAISE EXCEPTION 'a guardian without credentials authority chose';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $minor$;
RESET ROLE;
UPDATE guardian_authorities SET revoked_at=now() WHERE id='ad000000-0000-4000-8000-000000000054';
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
 ('ad000000-0000-4000-8000-000000000055','ad000000-0000-4000-8000-000000000050','00000000-0000-4000-8000-00000000000b',
  '{"credentials":true}','00000000-0000-4000-8000-00000000000c',now()-interval '1 hour');
SET LOCAL ROLE becomuna_app;
DO $guardian$
DECLARE guardian uuid:='ad000000-0000-4000-8000-000000000053'; award uuid:='ce000000-0000-4000-8000-000000000014'; r record;
BEGIN
 PERFORM pg_temp.act_as('ad000000-0000-4000-8000-000000000050');
 IF EXISTS(SELECT 1 FROM becomuna_auth.my_source_backed_credentials(NULL,100,NULL,NULL,'00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000000004'))
 THEN RAISE EXCEPTION 'a guardian read a child''s awards without naming the issuer'; END IF;
 PERFORM becomuna_auth.set_credential_name_choice(guardian,'synthetic-award-guardian',award,true);
 IF (SELECT name FROM pg_temp.checked(award)) IS NULL THEN RAISE EXCEPTION 'the guardian''s choice does not show the name'; END IF;
 PERFORM pg_temp.act_as('ad000000-0000-4000-8000-000000000050');
 PERFORM becomuna_auth.set_credential_name_choice(guardian,'synthetic-award-guardian',award,false);
 IF (SELECT name FROM pg_temp.checked(award)) IS NOT NULL THEN RAISE EXCEPTION 'a hidden name still shows'; END IF;
 PERFORM pg_temp.act_as('ad000000-0000-4000-8000-000000000050');
 PERFORM becomuna_auth.set_credential_name_choice(guardian,'synthetic-award-guardian',award,true);
 PERFORM pg_temp.act_as('00000000-0000-4000-8000-000000001800');
 PERFORM becomuna_auth.revoke_class_completion_award('ad000000-0000-4000-8000-000000000002','synthetic-award-issuer',award,'Synthetic private reason');
 SELECT * INTO r FROM pg_temp.checked(award);
 IF r.status<>'revoked' OR r.name IS NOT NULL THEN RAISE EXCEPTION 'a withdrawn award still names the learner'; END IF;
END $guardian$;
RESET ROLE;

-- Recording a completion issues what it earns; a corrected completion replaces
-- it; a withdrawn award stays withdrawn.
UPDATE guardian_authorities SET revoked_at=now() WHERE dependent_id='00000000-0000-4000-8000-00000000000b' AND revoked_at IS NULL;
INSERT INTO credential_definitions(id,issuer_id,title) SELECT x::uuid,d.issuer_id,'Earned '||right(x,1)
FROM credential_definitions d,unnest(ARRAY['ce000000-0000-4000-8000-000000000030','ce000000-0000-4000-8000-000000000032','ce000000-0000-4000-8000-000000000034']) x
WHERE d.id='ce000000-0000-4000-8000-000000000010';
INSERT INTO credential_versions(id,definition_id,revision,requires_completion,requirements,state,award_kind,award_class_id,award_deployment_id,award_author_id,expires_on)
SELECT ('ce000000-0000-4000-8000-0000000000'||v)::uuid,('ce000000-0000-4000-8000-0000000000'||d)::uuid,1,true,'{}','draft','digital_badge',
 CASE WHEN program THEN NULL ELSE c.id END,CASE WHEN program THEN c.deployment_id END,'00000000-0000-4000-8000-00000000000c',ends
FROM classes c,(VALUES('31','30',false,NULL),('33','32',false,current_date-2),('35','34',true,NULL)) x(v,d,program,ends)
WHERE c.id='00000000-0000-4000-8000-000000000010';
INSERT INTO credential_version_class_requirements(credential_version_id,class_id)
VALUES('ce000000-0000-4000-8000-000000000035','00000000-0000-4000-8000-000000000010');
UPDATE credential_versions SET state='published',award_approver_id='00000000-0000-4000-8000-000000001800'
WHERE id IN ('ce000000-0000-4000-8000-000000000031','ce000000-0000-4000-8000-000000000033','ce000000-0000-4000-8000-000000000035');
CREATE FUNCTION pg_temp.complete(p uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE prior uuid;
BEGIN
 SELECT id INTO prior FROM class_outcomes WHERE class_enrollment_id='00000000-0000-4000-8000-000000000012' AND kind='completion' AND is_current;
 UPDATE class_outcomes SET is_current=false WHERE id=prior;
 INSERT INTO class_outcomes(id,class_enrollment_id,class_id,kind,result,actor_id,decided_at,completion_policy_version_id,supersedes_id)
 VALUES(p,'00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000010','completion','{"result":"complete"}',
  '00000000-0000-4000-8000-00000000000c',now(),'ad000000-0000-4000-8000-000000000003',prior);
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
END $$;
CREATE FUNCTION pg_temp.held(p_version uuid) RETURNS TABLE(id uuid,status text,total bigint) LANGUAGE sql AS $$
 SELECT i.id,becomuna_auth.credential_status(i.id),(SELECT count(*) FROM credential_issuances a WHERE a.credential_version_id=p_version)
 FROM credential_issuances i WHERE i.credential_version_id=p_version AND NOT EXISTS(SELECT 1 FROM credential_issuances n WHERE n.supersedes_id=i.id) $$;
DO $$
DECLARE r record; first uuid; v uuid;
BEGIN
 PERFORM pg_temp.complete('ad000000-0000-4000-8000-000000000070');
 FOREACH v IN ARRAY ARRAY['ce000000-0000-4000-8000-000000000031','ce000000-0000-4000-8000-000000000035']::uuid[] LOOP
  SELECT * INTO r FROM pg_temp.held(v);
  IF r.status IS DISTINCT FROM 'current' OR r.total<>1 THEN RAISE EXCEPTION 'completion did not issue %: %',v,r; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_temp.held('ce000000-0000-4000-8000-000000000033')) OR NOT EXISTS(SELECT 1 FROM audit_events
   WHERE action='credential.issue_skipped' AND object_id='ce000000-0000-4000-8000-000000000033') THEN RAISE EXCEPTION 'an award past its end was issued or not recorded'; END IF;
 IF (SELECT total FROM pg_temp.held('ce000000-0000-4000-8000-000000000011'))<>1 THEN RAISE EXCEPTION 'a withdrawn award came back'; END IF;
 SELECT id INTO first FROM pg_temp.held('ce000000-0000-4000-8000-000000000031');
 PERFORM pg_temp.complete('ad000000-0000-4000-8000-000000000071');
 SELECT * INTO r FROM pg_temp.held('ce000000-0000-4000-8000-000000000031');
 IF r.status<>'current' OR r.total<>2 OR (SELECT supersedes_id FROM credential_issuances WHERE id=r.id) IS DISTINCT FROM first
 THEN RAISE EXCEPTION 'a corrected completion did not replace the award: %',r; END IF;
 -- A name a guardian allowed goes when the school ends that guardian's authority.
 INSERT INTO credential_name_choices(id,issuance_id,shows_name,decided_by,decided_at)
 VALUES(gen_random_uuid(),r.id,true,'ad000000-0000-4000-8000-000000000050',now());
 IF becomuna_auth.credential_shows_name(r.id) THEN RAISE EXCEPTION 'a removed guardian''s choice still shows the name'; END IF;
 UPDATE credential_issuances SET revoked_at=clock_timestamp(),revoked_by='00000000-0000-4000-8000-000000001800',revocation_reason='Synthetic' WHERE id=r.id;
 PERFORM pg_temp.complete('ad000000-0000-4000-8000-000000000072');
 IF (SELECT total FROM pg_temp.held('ce000000-0000-4000-8000-000000000031'))<>2 THEN RAISE EXCEPTION 'a withdrawn award was issued again'; END IF;
END $$;
-- Verified time issues an award once enough of it comes from someone other than
-- the approver. A correction replaces the award or leaves it invalid.
INSERT INTO credential_definitions(id,issuer_id,title)
SELECT 'ce000000-0000-4000-8000-000000000036',issuer_id,'Earned hours' FROM credential_definitions WHERE id='ce000000-0000-4000-8000-000000000010';
INSERT INTO credential_versions(id,definition_id,revision,requires_completion,requirements,state,award_kind,award_deployment_id,award_author_id,minimum_verified_minutes)
SELECT 'ce000000-0000-4000-8000-000000000037','ce000000-0000-4000-8000-000000000036',1,false,'{}','draft','completion_certificate',
 deployment_id,'00000000-0000-4000-8000-00000000000c',500 FROM classes WHERE id='00000000-0000-4000-8000-000000000010';
INSERT INTO credential_version_class_requirements(credential_version_id,class_id)
VALUES('ce000000-0000-4000-8000-000000000037','00000000-0000-4000-8000-000000000010');
UPDATE credential_versions SET state='published',award_approver_id='00000000-0000-4000-8000-000000001800' WHERE id='ce000000-0000-4000-8000-000000000037';
INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state)
SELECT 'ad000000-0000-4000-8000-000000000087',issuer_id,'synthetic/hours','application/pdf',repeat('a',64),'restricted' FROM credential_definitions WHERE id='ce000000-0000-4000-8000-000000000036';
INSERT INTO documents(id,owner_id,title,classification)
SELECT 'ad000000-0000-4000-8000-000000000088',issuer_id,'Sign-in sheet','internal' FROM credential_definitions WHERE id='ce000000-0000-4000-8000-000000000036';
INSERT INTO document_versions(id,document_id,revision,asset_id,digest)
VALUES('ad000000-0000-4000-8000-000000000089','ad000000-0000-4000-8000-000000000088',1,'ad000000-0000-4000-8000-000000000087',repeat('a',64));
CREATE FUNCTION pg_temp.hours(p uuid,p_source text,p_minutes numeric,p_by uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE prior uuid;
BEGIN
 UPDATE verified_learning_time SET is_current=false WHERE enrollment_id='00000000-0000-4000-8000-000000000011' AND source_key=p_source AND is_current RETURNING id INTO prior;
 INSERT INTO verified_learning_time(id,enrollment_id,class_enrollment_id,source_key,occurred_on,minutes,methodology,evidence_id,verified_by,verified_at,decision,supersedes_id)
 VALUES(p,'00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012',p_source,current_date,p_minutes,'Synthetic review','ad000000-0000-4000-8000-000000000089',p_by,now(),
  CASE WHEN p_minutes>0 THEN 'verified' ELSE 'voided' END,prior);
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
END $$;
DO $$
DECLARE r record; first uuid; v uuid:='ce000000-0000-4000-8000-000000000037';
 teacher uuid:='00000000-0000-4000-8000-00000000000c'; approver uuid:='00000000-0000-4000-8000-000000001800';
BEGIN
 PERFORM pg_temp.hours('ad000000-0000-4000-8000-000000000080','hours-a',300,teacher);
 PERFORM pg_temp.hours('ad000000-0000-4000-8000-000000000081','hours-b',900,approver);
 IF EXISTS(SELECT 1 FROM pg_temp.held(v)) THEN RAISE EXCEPTION 'too few hours, or the approver''s own, issued an award'; END IF;
 PERFORM pg_temp.hours('ad000000-0000-4000-8000-000000000082','hours-c',300,teacher);
 SELECT * INTO r FROM pg_temp.held(v);
 IF r.status IS DISTINCT FROM 'current' OR r.total<>1 OR (SELECT (snapshot->>'verifiedMinutes')::numeric FROM credential_issuances WHERE id=r.id)
  IS DISTINCT FROM (SELECT sum(t.minutes) FROM credential_time_pins p JOIN verified_learning_time t ON t.id=p.verified_time_id WHERE p.issuance_id=r.id)
 THEN RAISE EXCEPTION 'enough hours did not issue the award: %',r; END IF;
 first:=r.id;
 PERFORM pg_temp.hours('ad000000-0000-4000-8000-000000000083','hours-d',60,teacher);
 IF (SELECT total FROM pg_temp.held(v))<>1 THEN RAISE EXCEPTION 'more hours issued a second award'; END IF;
 PERFORM pg_temp.hours('ad000000-0000-4000-8000-000000000084','hours-c',0,teacher);
 SELECT * INTO r FROM pg_temp.held(v);
 IF r.status<>'source_invalid' OR r.total<>1 THEN RAISE EXCEPTION 'voided hours left the award standing: %',r; END IF;
 PERFORM pg_temp.hours('ad000000-0000-4000-8000-000000000085','hours-c',240,teacher);
 SELECT * INTO r FROM pg_temp.held(v);
 IF r.status<>'current' OR r.total<>2 OR (SELECT supersedes_id FROM credential_issuances WHERE id=r.id) IS DISTINCT FROM first
 THEN RAISE EXCEPTION 'corrected hours did not replace the award: %',r; END IF;
 UPDATE credential_issuances SET revoked_at=clock_timestamp(),revoked_by=approver,revocation_reason='Synthetic' WHERE id=r.id;
 PERFORM pg_temp.hours('ad000000-0000-4000-8000-000000000086','hours-e',600,teacher);
 IF (SELECT total FROM pg_temp.held(v))<>2 THEN RAISE EXCEPTION 'a withdrawn award for hours was issued again'; END IF;
END $$;
-- A program award carries the related organization its program names, says who
-- delivered it, and is refused once that relationship ends.
INSERT INTO organizations(id,name,status) VALUES('ad000000-0000-4000-8000-000000000060','Synthetic national body','active');
INSERT INTO entity_refs(id,kind,organization_id)
SELECT gen_random_uuid(),'organization',o.id FROM organizations o
WHERE o.id IN ('ad000000-0000-4000-8000-000000000060',(SELECT op.operator_id FROM deployments d JOIN operations op ON op.id=d.operation_id WHERE d.id='00000000-0000-4000-8000-000000001500'))
  AND NOT EXISTS(SELECT 1 FROM entity_refs e WHERE e.kind='organization' AND e.organization_id=o.id);
INSERT INTO relationships(id,source_id,target_id,type_id,state,proposed_by,accepted_by,valid_from)
SELECT 'ad000000-0000-4000-8000-000000000061',mine.id,other.id,(SELECT id FROM relationship_types ORDER BY id LIMIT 1),'accepted',
 '00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-000000001800',now()-interval '1 day'
FROM entity_refs mine,entity_refs other
WHERE mine.kind='organization' AND other.kind='organization' AND other.organization_id='ad000000-0000-4000-8000-000000000060'
  AND mine.organization_id=(SELECT op.operator_id FROM deployments d JOIN operations op ON op.id=d.operation_id WHERE d.id='00000000-0000-4000-8000-000000001500');
INSERT INTO program_version_settings(program_version_id,organization_id,audience,minor_basis,minor_bands,min_age,created_by,updated_by)
SELECT ov.program_version_id,op.operator_id,'minors','age','{age_8_10}',0,
  '00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-00000000000c'
FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id JOIN operations op ON op.id=d.operation_id
WHERE d.id='00000000-0000-4000-8000-000000001500';
INSERT INTO program_version_credentials(id,program_version_id,outcome,credential_type,issuer_organization_id,completion_rule,position)
SELECT gen_random_uuid(),ov.program_version_id,'certificate','completion_certificate','ad000000-0000-4000-8000-000000000060','Finish the course.',1
FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id WHERE d.id='00000000-0000-4000-8000-000000001500';
INSERT INTO credential_definitions(id,issuer_id,title)
SELECT 'ce000000-0000-4000-8000-000000000020',op.operator_id,'Program certificate' FROM deployments d JOIN operations op ON op.id=d.operation_id WHERE d.id='00000000-0000-4000-8000-000000001500';
INSERT INTO credential_versions(id,definition_id,revision,requires_completion,requirements,state,award_kind,award_deployment_id,award_author_id,award_approver_id)
VALUES('ce000000-0000-4000-8000-000000000021','ce000000-0000-4000-8000-000000000020',1,true,'{}','published','completion_certificate',
 '00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-000000001800');
CREATE FUNCTION pg_temp.issue(p uuid,p_prior uuid) RETURNS void LANGUAGE sql AS $$
INSERT INTO credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,issuer_id,verification_code,award_enrollment_id,supersedes_id)
SELECT p,'ce000000-0000-4000-8000-000000000021',e.person_id,'00000000-0000-4000-8000-000000001800',now(),
 jsonb_build_object('title','Program certificate','issuerName',o.name),o.id,p::text,e.id,p_prior
FROM enrollments e JOIN deployments d ON d.id=e.deployment_id JOIN operations op ON op.id=d.operation_id JOIN organizations o ON o.id=op.operator_id
WHERE e.id='00000000-0000-4000-8000-000000001502' $$;
SELECT pg_temp.issue('ce000000-0000-4000-8000-000000000022',NULL);
DO $$
DECLARE r record; operator text;
BEGIN
 SELECT o.name INTO operator FROM deployments d JOIN operations op ON op.id=d.operation_id JOIN organizations o ON o.id=op.operator_id WHERE d.id='00000000-0000-4000-8000-000000001500';
 SELECT * INTO r FROM becomuna_auth.verify_credential('ce000000-0000-4000-8000-000000000022');
 IF r.issuer_name IS DISTINCT FROM 'Synthetic national body' OR r.delivered_by IS DISTINCT FROM operator THEN RAISE EXCEPTION 'the award does not name its issuer: %',r; END IF;
 IF (SELECT issuer_id FROM credential_issuances WHERE id='ce000000-0000-4000-8000-000000000022')='ad000000-0000-4000-8000-000000000060'
 THEN RAISE EXCEPTION 'the named issuer was given the record'; END IF;
 UPDATE relationships SET valid_to=now() WHERE id='ad000000-0000-4000-8000-000000000061';
 BEGIN
  PERFORM pg_temp.issue('ce000000-0000-4000-8000-000000000023','ce000000-0000-4000-8000-000000000022');
  RAISE EXCEPTION 'an unrelated organization was named as issuer';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'award issuer relationship has ended' THEN RAISE; END IF; END;
 SELECT * INTO r FROM becomuna_auth.verify_credential('ce000000-0000-4000-8000-000000000022');
 IF r.issuer_name IS DISTINCT FROM 'Synthetic national body' THEN RAISE EXCEPTION 'an earlier award lost its issuer'; END IF;
END $$;
ROLLBACK;
