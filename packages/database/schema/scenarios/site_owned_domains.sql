-- 0215 A site leader connects their site's own domain with nobody else's
-- approval. It opens only when the provider has confirmed it and the launch
-- approval stands, and no other website can take it, waiting or connected.
-- Rolled back.
\set ON_ERROR_STOP on
BEGIN;
-- Organizations: 01 owner, 02 other tenant. Site 03, operation 04; operation 09
-- belongs to 02. Persons: 11 administrator, 12 site leader, 13 registrar,
-- 14 other tenant's administrator, 15 other tenant's registrar.
INSERT INTO organizations(id,name,status) VALUES
  ('f7e00000-0000-4000-8000-000000000001','Harbor School','active'),('f7e00000-0000-4000-8000-000000000002','Address outsider','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES ('f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000001','New Hall!','virtual','UTC','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES ('f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000001','Address operation','other','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES (gen_random_uuid(),'f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003',now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,kind) VALUES ('f7e00000-0000-4000-8000-000000000005','f7e00000-0000-4000-8000-000000000001','organization'),('f7e00000-0000-4000-8000-000000000006','f7e00000-0000-4000-8000-000000000002','organization');
INSERT INTO entity_refs(id,site_id,kind) VALUES ('f7e00000-0000-4000-8000-000000000007','f7e00000-0000-4000-8000-000000000003','site');
INSERT INTO entity_refs(id,operation_id,kind) VALUES ('f7e00000-0000-4000-8000-000000000008','f7e00000-0000-4000-8000-000000000004','operation');
INSERT INTO persons(id,given_name,family_name,status)
  SELECT ('f7e00000-0000-4000-8000-0000000000'||n)::uuid,'Person '||n,'Approval','active' FROM generate_series(11,15) n;
INSERT INTO accounts(id,status) SELECT ('f7e00000-0000-4000-8000-0000000000'||n+10)::uuid,'active' FROM generate_series(11,15) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  SELECT ('f7e00000-0000-4000-8000-0000000000'||n+20)::uuid,('f7e00000-0000-4000-8000-0000000000'||n+10)::uuid,('f7e00000-0000-4000-8000-0000000000'||n)::uuid,'self',now()-interval '1 hour' FROM generate_series(11,15) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT ('f7e00000-0000-4000-8000-0000000000'||n+30)::uuid,('f7e00000-0000-4000-8000-0000000000'||n+10)::uuid,'address-'||n,now()+interval '1 hour',('f7e00000-0000-4000-8000-0000000000'||n)::uuid,('f7e00000-0000-4000-8000-0000000000'||n+20)::uuid,now()-interval '1 minute',now(),'password'
  FROM generate_series(11,15) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),id,account_id,actor_person_id,self_grant_id,'self','self',now()-interval '1 minute'
  FROM auth_sessions WHERE token_digest LIKE 'address-%';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  (gen_random_uuid(),'f7e00000-0000-4000-8000-000000000011',becomuna_auth.staff_role('organization_administrator','organization'),'f7e00000-0000-4000-8000-000000000005',now()-interval '1 day'),
  (gen_random_uuid(),'f7e00000-0000-4000-8000-000000000012',becomuna_auth.staff_role('site_leader','site'),'f7e00000-0000-4000-8000-000000000007',now()-interval '1 day'),
  (gen_random_uuid(),'f7e00000-0000-4000-8000-000000000014',becomuna_auth.staff_role('organization_administrator','organization'),'f7e00000-0000-4000-8000-000000000006',now()-interval '1 day');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES ('f7e00000-0000-4000-8000-000000000009','f7e00000-0000-4000-8000-000000000002','Address outside operation','other','active');
INSERT INTO entity_refs(id,operation_id,kind) VALUES ('f7e00000-0000-4000-8000-00000000000a','f7e00000-0000-4000-8000-000000000009','operation');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  (gen_random_uuid(),'f7e00000-0000-4000-8000-000000000013',becomuna_auth.staff_role('registrar','operation'),'f7e00000-0000-4000-8000-000000000008',now()-interval '1 day'),
  (gen_random_uuid(),'f7e00000-0000-4000-8000-000000000015',becomuna_auth.staff_role('registrar','operation'),'f7e00000-0000-4000-8000-00000000000a',now()-interval '1 day');
-- The launch approval the platform decides, not granted yet.
INSERT INTO qualification_definitions(id,owner_id,code,title) VALUES ('f7e00000-0000-4000-8000-000000000045','f7e00000-0000-4000-8000-000000000001','site-launch','Site launch');
INSERT INTO qualification_versions(id,definition_id,revision,state,purpose) VALUES ('f7e00000-0000-4000-8000-000000000046','f7e00000-0000-4000-8000-000000000045',1,'published','base');
INSERT INTO qualification_applications(id,applicant_id,subject_id,version_id,state) VALUES ('f7e00000-0000-4000-8000-000000000041','f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000007','f7e00000-0000-4000-8000-000000000046','decided');
INSERT INTO qualification_decisions(id,application_id,reviewer_id,decision,conditions,decided_at,is_current)
  VALUES ('f7e00000-0000-4000-8000-000000000042','f7e00000-0000-4000-8000-000000000041','f7e00000-0000-4000-8000-000000000014','approved','[]',now()-interval '1 hour',true);
INSERT INTO websites(id,owner_id,name,status) VALUES ('f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000001','Address website','draft');
INSERT INTO website_bindings(id,website_id,entity_id) VALUES (gen_random_uuid(),'f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000007');
INSERT INTO brands(id,owner_id,name) VALUES ('f7e00000-0000-4000-8000-000000000062','f7e00000-0000-4000-8000-000000000001','Address brand');
INSERT INTO brand_versions(id,brand_id,revision,tokens,state) VALUES ('f7e00000-0000-4000-8000-000000000063','f7e00000-0000-4000-8000-000000000062',1,'{}','published');
INSERT INTO website_revisions(id,website_id,revision,template_version_id,brand_version_id,content,state)
  SELECT v.id::uuid,'f7e00000-0000-4000-8000-000000000061',v.n,(SELECT id FROM website_template_versions ORDER BY id LIMIT 1),'f7e00000-0000-4000-8000-000000000063','{}','draft'
  FROM (VALUES('f7e00000-0000-4000-8000-000000000064',1),('f7e00000-0000-4000-8000-000000000065',2)) v(id,n);
-- 11 made revision one and 12 made revision two.
INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details) VALUES
  (gen_random_uuid(),'f7e00000-0000-4000-8000-000000000011','f7e00000-0000-4000-8000-000000000007','website_revision.created','website_revision','f7e00000-0000-4000-8000-000000000064',now(),'{}'),
  (gen_random_uuid(),'f7e00000-0000-4000-8000-000000000012','f7e00000-0000-4000-8000-000000000007','website_revision.created','website_revision','f7e00000-0000-4000-8000-000000000065',now(),'{}');

CREATE FUNCTION pg_temp.run(p_person integer,p_sql text,p_state text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text:='ok'; message text;
BEGIN
  PERFORM set_config('becomuna.actor_person_id','f7e00000-0000-4000-8000-0000000000'||p_person,true);
  BEGIN
    EXECUTE replace(p_sql,'$S',quote_literal('f7e00000-0000-4000-8000-0000000000'||p_person+30)||','||quote_literal('address-'||p_person));
  EXCEPTION WHEN OTHERS THEN observed:=SQLSTATE; message:=SQLERRM;
  END;
  IF observed IS DISTINCT FROM p_state THEN
    RAISE EXCEPTION '%: expected %, observed % (%)',p_label,p_state,observed,message;
  END IF;
END $$;
SET LOCAL ROLE becomuna_app;

RESET ROLE;
CREATE FUNCTION pg_temp.expect(p_state text,p_opens boolean,p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE seen text; opens boolean;
BEGIN
  PERFORM set_config('becomuna.actor_person_id','f7e00000-0000-4000-8000-000000000012',true);
  SELECT d.state INTO seen FROM becomuna_auth.ws06_website_domains('f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061') d WHERE d.hostname='www.harbor-school.test';
  opens := EXISTS(SELECT 1 FROM becomuna_auth.ws06_resolve_public_website('www.harbor-school.test') r WHERE r.website_id='f7e00000-0000-4000-8000-000000000061');
  IF (seen,opens) IS DISTINCT FROM (p_state,p_opens) THEN
    RAISE EXCEPTION '%: observed % opens %',p_label,seen,opens;
  END IF;
END $$;
-- A second website of the same site.
INSERT INTO websites(id,owner_id,name,status) VALUES ('f7e00000-0000-4000-8000-000000000066','f7e00000-0000-4000-8000-000000000001','Second website','draft');
INSERT INTO website_bindings(id,website_id,entity_id) VALUES (gen_random_uuid(),'f7e00000-0000-4000-8000-000000000066','f7e00000-0000-4000-8000-000000000007');
SET LOCAL ROLE becomuna_app;

SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_request_website_domain($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000085','www.harbor-school.test')$q$,'ok','request');
SELECT pg_temp.expect('pending',false,'requested');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_request_website_domain($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000086','WWW.HARBOR-SCHOOL.TEST')$q$,'ok','request again with a new key');
SELECT pg_temp.expect('pending',false,'asking again changes nothing');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_request_website_domain($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000066','f7e00000-0000-4000-8000-000000000087','www.harbor-school.test')$q$,'23505','another website takes a waiting domain');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_record_website_domain_check($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000085',false)$q$,'ok','not ready');
SELECT pg_temp.expect('pending',false,'not ready');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_approve_website_revision($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000064','f7e00000-0000-4000-8000-000000000081',NULL)$q$,'ok','approve');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_publish_website($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000064','f7e00000-0000-4000-8000-000000000082')$q$,'ok','publish');
SELECT pg_temp.expect('pending',false,'publishing does not open a waiting domain');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_record_website_domain_check($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000085',true)$q$,'ok','ready before launch approval');
SELECT pg_temp.expect('verified',false,'ready before launch approval');
RESET ROLE;
INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,qualification_decision_id)
  VALUES ('f7e00000-0000-4000-8000-000000000043','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000002','institutional',now()-interval '1 hour','approved','f7e00000-0000-4000-8000-000000000042');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect('active',true,'launch approval opens it');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_request_website_domain($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000088','www.harbor-school.test')$q$,'ok','request a connected domain');
SELECT pg_temp.expect('active',true,'asking again keeps it open');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_request_website_domain($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000066','f7e00000-0000-4000-8000-000000000087','www.harbor-school.test')$q$,'23505','another website takes a connected domain');
RESET ROLE;
UPDATE operating_authorizations SET state='suspended' WHERE id='f7e00000-0000-4000-8000-000000000043';
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect('verified',false,'suspended approval closes it');
RESET ROLE;
UPDATE operating_authorizations SET state='approved' WHERE id='f7e00000-0000-4000-8000-000000000043';
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect('active',true,'restored approval');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_record_website_domain_check($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000085',false)$q$,'ok','the provider no longer has it');
SELECT pg_temp.expect('pending',false,'no longer confirmed');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_record_website_domain_check($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000085',true)$q$,'ok','ready with launch approval');
SELECT pg_temp.expect('active',true,'ready with launch approval');
-- Only the people who run the site, and only its own domains.
SELECT pg_temp.run(14,$q$SELECT * FROM becomuna_auth.ws06_record_website_domain_check($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000085',true)$q$,'42501','another tenant records a check');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_record_website_domain_check($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000066','f7e00000-0000-4000-8000-000000000085',true)$q$,'42501','a domain of another website');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_record_website_domain_check($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000085',NULL)$q$,'42501','no answer');
SELECT pg_temp.run(14,$q$SELECT * FROM becomuna_auth.ws06_website_domains('f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061') WHERE ($S) IS NOT NULL$q$,'42501','another tenant reads the domains');
RESET ROLE;
DO $$ BEGIN
  IF (SELECT id FROM website_domains WHERE website_id='f7e00000-0000-4000-8000-000000000061' AND position('.' IN hostname)=0) IS NULL THEN
    RAISE EXCEPTION 'the included address is missing';
  END IF;
  IF (SELECT count(*) FROM website_domains WHERE hostname='www.harbor-school.test')<>1 THEN RAISE EXCEPTION 'one row for a domain'; END IF;
END $$;
SELECT set_config('scenario.included',(SELECT id::text FROM website_domains WHERE website_id='f7e00000-0000-4000-8000-000000000061' AND position('.' IN hostname)=0),true);
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_record_website_domain_check($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061',current_setting('scenario.included')::uuid,true)$q$,'42501','an included address cannot be checked');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_withdraw_website($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061')$q$,'ok','withdraw');
SELECT pg_temp.expect('active',false,'withdrawn');
RESET ROLE;
ROLLBACK;
