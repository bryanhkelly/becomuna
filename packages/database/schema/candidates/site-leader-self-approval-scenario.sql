-- Candidate scenario: a site leader or organization administrator approves their
-- own work without a second person. Someone who does not lead the site still
-- needs another person for their own award, and another tenant gets nothing.
-- Runs with site-leader-self-approval.sql applied. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
-- Organizations: 01 owner, 02 other tenant. Site 03, operation 04.
-- Persons: 11 administrator, 12 site leader, 13 award staff who leads nothing,
-- 14 other tenant's administrator, 15 second award approver.
INSERT INTO organizations(id,name,status) VALUES
  ('f7a00000-0000-4000-8000-000000000001','Self approval owner','active'),('f7a00000-0000-4000-8000-000000000002','Self approval outsider','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES ('f7a00000-0000-4000-8000-000000000003','f7a00000-0000-4000-8000-000000000001','Self approval site','virtual','UTC','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES ('f7a00000-0000-4000-8000-000000000004','f7a00000-0000-4000-8000-000000000001','Self approval operation','other','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES (gen_random_uuid(),'f7a00000-0000-4000-8000-000000000004','f7a00000-0000-4000-8000-000000000003',now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,kind) VALUES ('f7a00000-0000-4000-8000-000000000005','f7a00000-0000-4000-8000-000000000001','organization'),('f7a00000-0000-4000-8000-000000000006','f7a00000-0000-4000-8000-000000000002','organization');
INSERT INTO entity_refs(id,site_id,kind) VALUES ('f7a00000-0000-4000-8000-000000000007','f7a00000-0000-4000-8000-000000000003','site');
INSERT INTO entity_refs(id,operation_id,kind) VALUES ('f7a00000-0000-4000-8000-000000000008','f7a00000-0000-4000-8000-000000000004','operation');
INSERT INTO persons(id,given_name,family_name,status)
  SELECT ('f7a00000-0000-4000-8000-0000000000'||n)::uuid,'Person '||n,'Approval','active' FROM generate_series(11,15) n;
INSERT INTO accounts(id,status) SELECT ('f7a00000-0000-4000-8000-0000000000'||n+10)::uuid,'active' FROM generate_series(11,15) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  SELECT ('f7a00000-0000-4000-8000-0000000000'||n+20)::uuid,('f7a00000-0000-4000-8000-0000000000'||n+10)::uuid,('f7a00000-0000-4000-8000-0000000000'||n)::uuid,'self',now()-interval '1 hour' FROM generate_series(11,15) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT ('f7a00000-0000-4000-8000-0000000000'||n+30)::uuid,('f7a00000-0000-4000-8000-0000000000'||n+10)::uuid,'self-approval-'||n,now()+interval '1 hour',('f7a00000-0000-4000-8000-0000000000'||n)::uuid,('f7a00000-0000-4000-8000-0000000000'||n+20)::uuid,now()-interval '1 minute',now(),'password'
  FROM generate_series(11,15) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),id,account_id,actor_person_id,self_grant_id,'self','self',now()-interval '1 minute'
  FROM auth_sessions WHERE token_digest LIKE 'self-approval-%';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  (gen_random_uuid(),'f7a00000-0000-4000-8000-000000000011',becomuna_auth.staff_role('organization_administrator','organization'),'f7a00000-0000-4000-8000-000000000005',now()-interval '1 day'),
  (gen_random_uuid(),'f7a00000-0000-4000-8000-000000000012',becomuna_auth.staff_role('site_leader','site'),'f7a00000-0000-4000-8000-000000000007',now()-interval '1 day'),
  (gen_random_uuid(),'f7a00000-0000-4000-8000-000000000014',becomuna_auth.staff_role('organization_administrator','organization'),'f7a00000-0000-4000-8000-000000000006',now()-interval '1 day');
-- 12 and 13 author and approve awards; 15 only approves.
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  SELECT gen_random_uuid(),p::uuid,becomuna_auth.staff_role(r,'operation'),'f7a00000-0000-4000-8000-000000000008',now()-interval '1 day'
  FROM (VALUES('f7a00000-0000-4000-8000-000000000012','credential_author'),('f7a00000-0000-4000-8000-000000000012','credential_approver'),('f7a00000-0000-4000-8000-000000000013','credential_author'),
    ('f7a00000-0000-4000-8000-000000000013','credential_approver'),('f7a00000-0000-4000-8000-000000000015','credential_approver')) v(p,r);

INSERT INTO programs(id,publisher_id,title,status) VALUES ('f7a00000-0000-4000-8000-000000000051','f7a00000-0000-4000-8000-000000000001','Self approval program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES ('f7a00000-0000-4000-8000-000000000052','f7a00000-0000-4000-8000-000000000051',1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES ('f7a00000-0000-4000-8000-000000000053','f7a00000-0000-4000-8000-000000000051','Self approval offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES ('f7a00000-0000-4000-8000-000000000054','f7a00000-0000-4000-8000-000000000053','f7a00000-0000-4000-8000-000000000052',1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at,ends_at)
  VALUES ('f7a00000-0000-4000-8000-000000000055','f7a00000-0000-4000-8000-000000000004','f7a00000-0000-4000-8000-000000000054','Self approval run','active',now()-interval '1 day',now()+interval '30 days');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity,starts_at)
  VALUES ('f7a00000-0000-4000-8000-000000000056','f7a00000-0000-4000-8000-000000000055','Self approval class','active','self_paced',10,now()-interval '1 day');

INSERT INTO websites(id,owner_id,name,status) VALUES ('f7a00000-0000-4000-8000-000000000061','f7a00000-0000-4000-8000-000000000001','Self approval website','draft');
INSERT INTO website_bindings(id,website_id,entity_id) VALUES (gen_random_uuid(),'f7a00000-0000-4000-8000-000000000061','f7a00000-0000-4000-8000-000000000007');
INSERT INTO brands(id,owner_id,name) VALUES ('f7a00000-0000-4000-8000-000000000062','f7a00000-0000-4000-8000-000000000001','Self approval brand');
INSERT INTO brand_versions(id,brand_id,revision,tokens,state) VALUES ('f7a00000-0000-4000-8000-000000000063','f7a00000-0000-4000-8000-000000000062',1,'{}','published');
INSERT INTO website_revisions(id,website_id,revision,template_version_id,brand_version_id,content,state)
  SELECT v.id::uuid,'f7a00000-0000-4000-8000-000000000061',v.n,(SELECT id FROM website_template_versions ORDER BY id LIMIT 1),'f7a00000-0000-4000-8000-000000000063','{}','draft'
  FROM (VALUES('f7a00000-0000-4000-8000-000000000064',1),('f7a00000-0000-4000-8000-000000000065',2)) v(id,n);
-- 11 made revision one and 12 made revision two.
INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details) VALUES
  (gen_random_uuid(),'f7a00000-0000-4000-8000-000000000011','f7a00000-0000-4000-8000-000000000007','website_revision.created','website_revision','f7a00000-0000-4000-8000-000000000064',now(),'{}'),
  (gen_random_uuid(),'f7a00000-0000-4000-8000-000000000012','f7a00000-0000-4000-8000-000000000007','website_revision.created','website_revision','f7a00000-0000-4000-8000-000000000065',now(),'{}');
INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state)
  VALUES ('f7a00000-0000-4000-8000-000000000071','f7a00000-0000-4000-8000-000000000001','self-approval/evidence','application/pdf',repeat('a',64),'restricted');
INSERT INTO documents(id,owner_id,title,classification) VALUES ('f7a00000-0000-4000-8000-000000000072','f7a00000-0000-4000-8000-000000000001','Evidence','restricted');
INSERT INTO document_versions(id,document_id,revision,asset_id,digest) VALUES ('f7a00000-0000-4000-8000-000000000073','f7a00000-0000-4000-8000-000000000072',1,'f7a00000-0000-4000-8000-000000000071',repeat('a',64));

CREATE FUNCTION pg_temp.run(p_person integer,p_sql text,p_state text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text:='ok'; message text;
BEGIN
  PERFORM set_config('becomuna.actor_person_id','f7a00000-0000-4000-8000-0000000000'||p_person,true);
  BEGIN
    EXECUTE replace(p_sql,'$S',quote_literal('f7a00000-0000-4000-8000-0000000000'||p_person+30)||','||quote_literal('self-approval-'||p_person));
  EXCEPTION WHEN OTHERS THEN observed:=SQLSTATE; message:=SQLERRM;
  END;
  IF observed IS DISTINCT FROM p_state THEN
    RAISE EXCEPTION '%: expected %, observed % (%)',p_label,p_state,observed,message;
  END IF;
END $$;
SET LOCAL ROLE becomuna_app;

-- Website: each leader approves the revision they made.
SELECT pg_temp.run(14,$q$SELECT * FROM becomuna_auth.ws06_approve_website_revision($S,'f7a00000-0000-4000-8000-000000000001','f7a00000-0000-4000-8000-000000000004','f7a00000-0000-4000-8000-000000000003','f7a00000-0000-4000-8000-000000000061','f7a00000-0000-4000-8000-000000000064','f7a00000-0000-4000-8000-000000000081','f7a00000-0000-4000-8000-000000000073')$q$,'42501','another tenant approves the website');
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.ws06_approve_website_revision($S,'f7a00000-0000-4000-8000-000000000001','f7a00000-0000-4000-8000-000000000004','f7a00000-0000-4000-8000-000000000003','f7a00000-0000-4000-8000-000000000061','f7a00000-0000-4000-8000-000000000064','f7a00000-0000-4000-8000-000000000081','f7a00000-0000-4000-8000-000000000073')$q$,'42501','staff who do not lead the site approve the website');
SELECT pg_temp.run(11,$q$SELECT * FROM becomuna_auth.ws06_approve_website_revision($S,'f7a00000-0000-4000-8000-000000000001','f7a00000-0000-4000-8000-000000000004','f7a00000-0000-4000-8000-000000000003','f7a00000-0000-4000-8000-000000000061','f7a00000-0000-4000-8000-000000000064','f7a00000-0000-4000-8000-000000000081','f7a00000-0000-4000-8000-000000000073')$q$,'ok','administrator approves their own website');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_approve_website_revision($S,'f7a00000-0000-4000-8000-000000000001','f7a00000-0000-4000-8000-000000000004','f7a00000-0000-4000-8000-000000000003','f7a00000-0000-4000-8000-000000000061','f7a00000-0000-4000-8000-000000000065','f7a00000-0000-4000-8000-000000000082','f7a00000-0000-4000-8000-000000000073')$q$,'ok','site leader approves their own website');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_publish_website($S,'f7a00000-0000-4000-8000-000000000001','f7a00000-0000-4000-8000-000000000004','f7a00000-0000-4000-8000-000000000003','f7a00000-0000-4000-8000-000000000061','f7a00000-0000-4000-8000-000000000065','f7a00000-0000-4000-8000-000000000083')$q$,'ok','site leader publishes it');

-- Credential roles: an administrator takes them; nobody else can.
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.assign_role($S,'f7a00000-0000-4000-8000-000000000084','f7a00000-0000-4000-8000-000000000001','f7a00000-0000-4000-8000-000000000013','credential_issuer','operation','f7a00000-0000-4000-8000-000000000004')$q$,'42501','staff give themselves a role');
SELECT pg_temp.run(14,$q$SELECT * FROM becomuna_auth.assign_role($S,'f7a00000-0000-4000-8000-000000000084','f7a00000-0000-4000-8000-000000000001','f7a00000-0000-4000-8000-000000000014','credential_author','operation','f7a00000-0000-4000-8000-000000000004')$q$,'42501','another tenant takes a role');
SELECT pg_temp.run(11,$q$SELECT * FROM becomuna_auth.assign_role($S,'f7a00000-0000-4000-8000-000000000084','f7a00000-0000-4000-8000-000000000001','f7a00000-0000-4000-8000-000000000011','credential_author','operation','f7a00000-0000-4000-8000-000000000004')$q$,'ok','administrator takes the author role');
SELECT pg_temp.run(11,$q$SELECT * FROM becomuna_auth.assign_role($S,'f7a00000-0000-4000-8000-000000000085','f7a00000-0000-4000-8000-000000000001','f7a00000-0000-4000-8000-000000000011','credential_approver','operation','f7a00000-0000-4000-8000-000000000004')$q$,'ok','administrator takes the approver role');

-- A role starts at the clock, which is after this transaction's now().
RESET ROLE;
UPDATE role_assignments SET valid_from=now() WHERE valid_from>now() AND person_id='f7a00000-0000-4000-8000-000000000011';
SET LOCAL ROLE becomuna_app;

-- Class awards.
SELECT pg_temp.run(11,$q$SELECT becomuna_auth.create_class_award_draft($S,'f7a00000-0000-4000-8000-000000000056','f7a00000-0000-4000-8000-000000000091','f7a00000-0000-4000-8000-000000000092',1,'Administrator award','digital_badge')$q$,'ok','administrator drafts');
SELECT pg_temp.run(11,$q$SELECT becomuna_auth.transition_class_award_version($S,'f7a00000-0000-4000-8000-000000000092','published')$q$,'ok','administrator approves their own award');
SELECT pg_temp.run(12,$q$SELECT becomuna_auth.create_class_award_draft($S,'f7a00000-0000-4000-8000-000000000056','f7a00000-0000-4000-8000-000000000093','f7a00000-0000-4000-8000-000000000094',1,'Site leader award','digital_badge')$q$,'ok','site leader drafts');
SELECT pg_temp.run(12,$q$SELECT becomuna_auth.transition_class_award_version($S,'f7a00000-0000-4000-8000-000000000094','published')$q$,'ok','site leader approves their own award');
SELECT pg_temp.run(13,$q$SELECT becomuna_auth.create_class_award_draft($S,'f7a00000-0000-4000-8000-000000000056','f7a00000-0000-4000-8000-000000000095','f7a00000-0000-4000-8000-000000000096',1,'Staff award','digital_badge')$q$,'ok','staff draft');
SELECT pg_temp.run(13,$q$SELECT becomuna_auth.transition_class_award_version($S,'f7a00000-0000-4000-8000-000000000096','published')$q$,'42501','staff approve their own award');
SELECT pg_temp.run(15,$q$SELECT becomuna_auth.transition_class_award_version($S,'f7a00000-0000-4000-8000-000000000096','published')$q$,'ok','another approver approves the staff award');

-- Program awards.
SELECT pg_temp.run(12,$q$SELECT becomuna_auth.create_deployment_award_draft($S,'f7a00000-0000-4000-8000-000000000055','f7a00000-0000-4000-8000-000000000097','f7a00000-0000-4000-8000-000000000098',1,'Program award','completion_certificate',ARRAY['f7a00000-0000-4000-8000-000000000056']::uuid[],NULL)$q$,'ok','site leader drafts a program award');
SELECT pg_temp.run(12,$q$SELECT becomuna_auth.transition_deployment_award_version($S,'f7a00000-0000-4000-8000-000000000055','f7a00000-0000-4000-8000-000000000098','published')$q$,'ok','site leader approves their own program award');
SELECT pg_temp.run(13,$q$SELECT becomuna_auth.create_deployment_award_draft($S,'f7a00000-0000-4000-8000-000000000055','f7a00000-0000-4000-8000-000000000099','f7a00000-0000-4000-8000-00000000009a',1,'Staff program award','completion_certificate',ARRAY['f7a00000-0000-4000-8000-000000000056']::uuid[],NULL)$q$,'ok','staff draft a program award');
SELECT pg_temp.run(13,$q$SELECT becomuna_auth.transition_deployment_award_version($S,'f7a00000-0000-4000-8000-000000000055','f7a00000-0000-4000-8000-00000000009a','published')$q$,'42501','staff approve their own program award');

RESET ROLE;
-- The record still says who approved.
DO $$ BEGIN
  IF (SELECT count(*) FROM publication_review_decisions WHERE website_revision_id IN ('f7a00000-0000-4000-8000-000000000064','f7a00000-0000-4000-8000-000000000065') AND decision='approved')<>2
    OR (SELECT count(*) FROM credential_versions WHERE id IN ('f7a00000-0000-4000-8000-000000000092','f7a00000-0000-4000-8000-000000000094','f7a00000-0000-4000-8000-000000000098') AND award_approver_id=award_author_id)<>3 THEN
    RAISE EXCEPTION 'approvals were not recorded';
  END IF;
  IF has_function_privilege('becomuna_app','becomuna_auth.actor_leads_operation_site(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'the application role can call the internal check';
  END IF;
END $$;
ROLLBACK;
