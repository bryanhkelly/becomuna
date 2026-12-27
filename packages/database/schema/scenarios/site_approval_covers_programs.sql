-- 0203 One launch approval covers every program an operation runs, and nobody
-- types its reference. A program authorization still covers one program, and an
-- operation without a current approval, or another tenant's, runs nothing.
-- Website approval works without evidence. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
-- Organizations: 01 owner, 02 other tenant. Site 03, operation 04; operation 09
-- belongs to 02. Persons: 11 administrator, 12 site leader, 13 registrar,
-- 14 other tenant's administrator, 15 other tenant's registrar.
INSERT INTO organizations(id,name,status) VALUES
  ('f7b00000-0000-4000-8000-000000000001','Covers owner','active'),('f7b00000-0000-4000-8000-000000000002','Covers outsider','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES ('f7b00000-0000-4000-8000-000000000003','f7b00000-0000-4000-8000-000000000001','Covers site','virtual','UTC','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES ('f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000001','Covers operation','other','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES (gen_random_uuid(),'f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000003',now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,kind) VALUES ('f7b00000-0000-4000-8000-000000000005','f7b00000-0000-4000-8000-000000000001','organization'),('f7b00000-0000-4000-8000-000000000006','f7b00000-0000-4000-8000-000000000002','organization');
INSERT INTO entity_refs(id,site_id,kind) VALUES ('f7b00000-0000-4000-8000-000000000007','f7b00000-0000-4000-8000-000000000003','site');
INSERT INTO entity_refs(id,operation_id,kind) VALUES ('f7b00000-0000-4000-8000-000000000008','f7b00000-0000-4000-8000-000000000004','operation');
INSERT INTO persons(id,given_name,family_name,status)
  SELECT ('f7b00000-0000-4000-8000-0000000000'||n)::uuid,'Person '||n,'Approval','active' FROM generate_series(11,15) n;
INSERT INTO accounts(id,status) SELECT ('f7b00000-0000-4000-8000-0000000000'||n+10)::uuid,'active' FROM generate_series(11,15) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  SELECT ('f7b00000-0000-4000-8000-0000000000'||n+20)::uuid,('f7b00000-0000-4000-8000-0000000000'||n+10)::uuid,('f7b00000-0000-4000-8000-0000000000'||n)::uuid,'self',now()-interval '1 hour' FROM generate_series(11,15) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT ('f7b00000-0000-4000-8000-0000000000'||n+30)::uuid,('f7b00000-0000-4000-8000-0000000000'||n+10)::uuid,'covers-'||n,now()+interval '1 hour',('f7b00000-0000-4000-8000-0000000000'||n)::uuid,('f7b00000-0000-4000-8000-0000000000'||n+20)::uuid,now()-interval '1 minute',now(),'password'
  FROM generate_series(11,15) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),id,account_id,actor_person_id,self_grant_id,'self','self',now()-interval '1 minute'
  FROM auth_sessions WHERE token_digest LIKE 'covers-%';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  (gen_random_uuid(),'f7b00000-0000-4000-8000-000000000011',becomuna_auth.staff_role('organization_administrator','organization'),'f7b00000-0000-4000-8000-000000000005',now()-interval '1 day'),
  (gen_random_uuid(),'f7b00000-0000-4000-8000-000000000012',becomuna_auth.staff_role('site_leader','site'),'f7b00000-0000-4000-8000-000000000007',now()-interval '1 day'),
  (gen_random_uuid(),'f7b00000-0000-4000-8000-000000000014',becomuna_auth.staff_role('organization_administrator','organization'),'f7b00000-0000-4000-8000-000000000006',now()-interval '1 day');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES ('f7b00000-0000-4000-8000-000000000009','f7b00000-0000-4000-8000-000000000002','Covers outside operation','other','active');
INSERT INTO entity_refs(id,operation_id,kind) VALUES ('f7b00000-0000-4000-8000-00000000000a','f7b00000-0000-4000-8000-000000000009','operation');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  (gen_random_uuid(),'f7b00000-0000-4000-8000-000000000013',becomuna_auth.staff_role('registrar','operation'),'f7b00000-0000-4000-8000-000000000008',now()-interval '1 day'),
  (gen_random_uuid(),'f7b00000-0000-4000-8000-000000000015',becomuna_auth.staff_role('registrar','operation'),'f7b00000-0000-4000-8000-00000000000a',now()-interval '1 day');
INSERT INTO programs(id,publisher_id,title,status) VALUES ('f7b00000-0000-4000-8000-000000000051','f7b00000-0000-4000-8000-000000000001','Covers program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES ('f7b00000-0000-4000-8000-000000000052','f7b00000-0000-4000-8000-000000000051',1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES ('f7b00000-0000-4000-8000-000000000053','f7b00000-0000-4000-8000-000000000051','Covers offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES ('f7b00000-0000-4000-8000-000000000054','f7b00000-0000-4000-8000-000000000053','f7b00000-0000-4000-8000-000000000052',1,'{}','published');
-- The launch approval the platform decides, not granted yet.
INSERT INTO qualification_definitions(id,owner_id,code,title) VALUES ('f7b00000-0000-4000-8000-000000000045','f7b00000-0000-4000-8000-000000000001','site-launch','Site launch');
INSERT INTO qualification_versions(id,definition_id,revision,state,purpose) VALUES ('f7b00000-0000-4000-8000-000000000046','f7b00000-0000-4000-8000-000000000045',1,'published','base');
INSERT INTO qualification_applications(id,applicant_id,subject_id,version_id,state) VALUES ('f7b00000-0000-4000-8000-000000000041','f7b00000-0000-4000-8000-000000000001','f7b00000-0000-4000-8000-000000000007','f7b00000-0000-4000-8000-000000000046','decided');
INSERT INTO qualification_decisions(id,application_id,reviewer_id,decision,conditions,decided_at,is_current)
  VALUES ('f7b00000-0000-4000-8000-000000000042','f7b00000-0000-4000-8000-000000000041','f7b00000-0000-4000-8000-000000000014','approved','[]',now()-interval '1 hour',true);
INSERT INTO websites(id,owner_id,name,status) VALUES ('f7b00000-0000-4000-8000-000000000061','f7b00000-0000-4000-8000-000000000001','Covers website','draft');
INSERT INTO website_bindings(id,website_id,entity_id) VALUES (gen_random_uuid(),'f7b00000-0000-4000-8000-000000000061','f7b00000-0000-4000-8000-000000000007');
INSERT INTO brands(id,owner_id,name) VALUES ('f7b00000-0000-4000-8000-000000000062','f7b00000-0000-4000-8000-000000000001','Covers brand');
INSERT INTO brand_versions(id,brand_id,revision,tokens,state) VALUES ('f7b00000-0000-4000-8000-000000000063','f7b00000-0000-4000-8000-000000000062',1,'{}','published');
INSERT INTO website_revisions(id,website_id,revision,template_version_id,brand_version_id,content,state)
  SELECT v.id::uuid,'f7b00000-0000-4000-8000-000000000061',v.n,(SELECT id FROM website_template_versions ORDER BY id LIMIT 1),'f7b00000-0000-4000-8000-000000000063','{}','draft'
  FROM (VALUES('f7b00000-0000-4000-8000-000000000064',1),('f7b00000-0000-4000-8000-000000000065',2)) v(id,n);
-- 11 made revision one and 12 made revision two.
INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details) VALUES
  (gen_random_uuid(),'f7b00000-0000-4000-8000-000000000011','f7b00000-0000-4000-8000-000000000007','website_revision.created','website_revision','f7b00000-0000-4000-8000-000000000064',now(),'{}'),
  (gen_random_uuid(),'f7b00000-0000-4000-8000-000000000012','f7b00000-0000-4000-8000-000000000007','website_revision.created','website_revision','f7b00000-0000-4000-8000-000000000065',now(),'{}');
INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state)
  VALUES ('f7b00000-0000-4000-8000-000000000071','f7b00000-0000-4000-8000-000000000001','covers/evidence','application/pdf',repeat('a',64),'restricted');
INSERT INTO documents(id,owner_id,title,classification) VALUES ('f7b00000-0000-4000-8000-000000000072','f7b00000-0000-4000-8000-000000000001','Evidence','restricted');
INSERT INTO document_versions(id,document_id,revision,asset_id,digest) VALUES ('f7b00000-0000-4000-8000-000000000073','f7b00000-0000-4000-8000-000000000072',1,'f7b00000-0000-4000-8000-000000000071',repeat('a',64));

CREATE FUNCTION pg_temp.run(p_person integer,p_sql text,p_state text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text:='ok'; message text;
BEGIN
  PERFORM set_config('becomuna.actor_person_id','f7b00000-0000-4000-8000-0000000000'||p_person,true);
  BEGIN
    EXECUTE replace(p_sql,'$S',quote_literal('f7b00000-0000-4000-8000-0000000000'||p_person+30)||','||quote_literal('covers-'||p_person));
  EXCEPTION WHEN OTHERS THEN observed:=SQLSTATE; message:=SQLERRM;
  END;
  IF observed IS DISTINCT FROM p_state THEN
    RAISE EXCEPTION '%: expected %, observed % (%)',p_label,p_state,observed,message;
  END IF;
END $$;
SET LOCAL ROLE becomuna_app;

SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.deploy_offering($S,'f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000054','f7b00000-0000-4000-8000-000000000021',NULL,'Run 21','2026-01-01','2099-01-01')$q$,'23514','offer a program before launch approval');
RESET ROLE;
INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,qualification_decision_id)
  VALUES ('f7b00000-0000-4000-8000-000000000043','f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000002','institutional',now()-interval '1 hour','approved','f7b00000-0000-4000-8000-000000000042');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.deploy_offering($S,'f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000054','f7b00000-0000-4000-8000-000000000021',NULL,'Run 21','2026-01-01','2099-01-01')$q$,'ok','offer the first program');
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.deploy_offering($S,'f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000054','f7b00000-0000-4000-8000-000000000021',NULL,'Run 21','2026-01-01','2099-01-01')$q$,'ok','offer the first program again');
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.deploy_offering($S,'f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000054','f7b00000-0000-4000-8000-000000000022',NULL,'Run 22','2026-01-01','2099-01-01')$q$,'ok','offer a second program');
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.deploy_offering($S,'f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000054','f7b00000-0000-4000-8000-000000000023','f7b00000-0000-4000-8000-000000000043','Run 23','2026-01-01','2099-01-01')$q$,'ok','offer a third, naming the approval');
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.place_class($S,'f7b00000-0000-4000-8000-000000000021','f7b00000-0000-4000-8000-000000000031','Class 31','self_paced',10,NULL,NULL,0,ARRAY[]::uuid[],ARRAY[]::uuid[])$q$,'ok','class in the first program');
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.place_class($S,'f7b00000-0000-4000-8000-000000000022','f7b00000-0000-4000-8000-000000000032','Class 32','self_paced',10,NULL,NULL,0,ARRAY[]::uuid[],ARRAY[]::uuid[])$q$,'ok','class in the second program');
-- Another operation cannot use the approval, named or not.
SELECT pg_temp.run(15,$q$SELECT * FROM becomuna_auth.deploy_offering($S,'f7b00000-0000-4000-8000-000000000009','f7b00000-0000-4000-8000-000000000054','f7b00000-0000-4000-8000-000000000024',NULL,'Run 24','2026-01-01','2099-01-01')$q$,'23514','another tenant offers without approval');
SELECT pg_temp.run(15,$q$SELECT * FROM becomuna_auth.deploy_offering($S,'f7b00000-0000-4000-8000-000000000009','f7b00000-0000-4000-8000-000000000054','f7b00000-0000-4000-8000-000000000024','f7b00000-0000-4000-8000-000000000043','Run 24','2026-01-01','2099-01-01')$q$,'23514','another tenant names this approval');
SELECT pg_temp.run(15,$q$SELECT * FROM becomuna_auth.deploy_offering($S,'f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000054','f7b00000-0000-4000-8000-000000000024',NULL,'Run 24','2026-01-01','2099-01-01')$q$,'42501','another tenant offers here');
RESET ROLE;
DO $$ BEGIN
  IF (SELECT deployment_id FROM operating_authorizations WHERE id='f7b00000-0000-4000-8000-000000000043') IS NOT NULL THEN
    RAISE EXCEPTION 'the launch approval was used up by one program';
  END IF;
  IF (SELECT count(*) FROM (VALUES('f7b00000-0000-4000-8000-000000000021'),('f7b00000-0000-4000-8000-000000000022'),('f7b00000-0000-4000-8000-000000000023')) v(id) WHERE becomuna_auth.operating_authorization_for('f7b00000-0000-4000-8000-000000000004',v.id::uuid)='f7b00000-0000-4000-8000-000000000043')<>3 THEN
    RAISE EXCEPTION 'the launch approval does not cover every program';
  END IF;
  IF EXISTS (SELECT 1 FROM participation_decision('f7b00000-0000-4000-8000-000000000013','f7b00000-0000-4000-8000-000000000031',now()) d WHERE d.code='authorization_missing') THEN
    RAISE EXCEPTION 'learners are refused for a missing authorization';
  END IF;
  IF has_function_privilege('becomuna_app','becomuna_auth.operating_authorization_for(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'the application role can call the internal lookup';
  END IF;
END $$;

-- When the approval no longer stands, nothing new starts.
UPDATE qualification_decisions SET is_current=false WHERE id='f7b00000-0000-4000-8000-000000000042';
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.deploy_offering($S,'f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000054','f7b00000-0000-4000-8000-000000000025',NULL,'Run 25','2026-01-01','2099-01-01')$q$,'23514','offer after the approval lapsed');
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.place_class($S,'f7b00000-0000-4000-8000-000000000021','f7b00000-0000-4000-8000-000000000033','Class 33','self_paced',10,NULL,NULL,0,ARRAY[]::uuid[],ARRAY[]::uuid[])$q$,'23514','class after the approval lapsed');

-- A program authorization covers one program only.
RESET ROLE;
INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state)
  VALUES ('f7b00000-0000-4000-8000-000000000044','f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000002','program',now()-interval '1 hour','approved');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.deploy_offering($S,'f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000054','f7b00000-0000-4000-8000-000000000026',NULL,'Run 26','2026-01-01','2099-01-01')$q$,'ok','offer under a program authorization');
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.place_class($S,'f7b00000-0000-4000-8000-000000000026','f7b00000-0000-4000-8000-000000000034','Class 34','self_paced',10,NULL,NULL,0,ARRAY[]::uuid[],ARRAY[]::uuid[])$q$,'ok','class under a program authorization');
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.deploy_offering($S,'f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000054','f7b00000-0000-4000-8000-000000000027',NULL,'Run 27','2026-01-01','2099-01-01')$q$,'23514','offer a second under it');
SELECT pg_temp.run(13,$q$SELECT * FROM becomuna_auth.deploy_offering($S,'f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000054','f7b00000-0000-4000-8000-000000000027','f7b00000-0000-4000-8000-000000000044','Run 27','2026-01-01','2099-01-01')$q$,'23514','name it for a second');

-- Website approval: no evidence is fine, evidence that is not the organization's is not.
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_approve_website_revision($S,'f7b00000-0000-4000-8000-000000000001','f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000003','f7b00000-0000-4000-8000-000000000061','f7b00000-0000-4000-8000-000000000065','f7b00000-0000-4000-8000-000000000081','f7b00000-0000-4000-8000-000000000074')$q$,'23514','evidence the organization does not own');
SELECT pg_temp.run(14,$q$SELECT * FROM becomuna_auth.ws06_approve_website_revision($S,'f7b00000-0000-4000-8000-000000000001','f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000003','f7b00000-0000-4000-8000-000000000061','f7b00000-0000-4000-8000-000000000065','f7b00000-0000-4000-8000-000000000081',NULL)$q$,'42501','another tenant approves without evidence');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_approve_website_revision($S,'f7b00000-0000-4000-8000-000000000001','f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000003','f7b00000-0000-4000-8000-000000000061','f7b00000-0000-4000-8000-000000000065','f7b00000-0000-4000-8000-000000000081',NULL)$q$,'ok','site leader approves without evidence');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_approve_website_revision($S,'f7b00000-0000-4000-8000-000000000001','f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000003','f7b00000-0000-4000-8000-000000000061','f7b00000-0000-4000-8000-000000000065','f7b00000-0000-4000-8000-000000000081',NULL)$q$,'ok','the same approval again');
SELECT pg_temp.run(11,$q$SELECT * FROM becomuna_auth.ws06_approve_website_revision($S,'f7b00000-0000-4000-8000-000000000001','f7b00000-0000-4000-8000-000000000004','f7b00000-0000-4000-8000-000000000003','f7b00000-0000-4000-8000-000000000061','f7b00000-0000-4000-8000-000000000064','f7b00000-0000-4000-8000-000000000082','f7b00000-0000-4000-8000-000000000073')$q$,'ok','administrator approves with evidence');
RESET ROLE;
ROLLBACK;
