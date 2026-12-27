-- 0206 A published website opens at an address on Becomuna, only while its
-- site's launch approval stands, whichever of the two comes first. Nobody can
-- request one, another tenant reads nothing, and a withdrawn site closes.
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
CREATE FUNCTION pg_temp.expect(p_website uuid,p_state text,p_address text,p_opens boolean,p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE seen record; opens boolean;
BEGIN
  PERFORM set_config('becomuna.actor_person_id','f7e00000-0000-4000-8000-000000000012',true);
  SELECT * INTO seen FROM becomuna_auth.ws06_website_address('f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003',p_website);
  opens := EXISTS(SELECT 1 FROM becomuna_auth.ws06_resolve_public_website(coalesce(p_address,'harbor-school--new-hall')) r WHERE r.website_id=p_website);
  IF (seen.state,seen.address,opens) IS DISTINCT FROM (p_state,p_address,p_opens) THEN
    RAISE EXCEPTION '%: observed % % opens %',p_label,seen.state,seen.address,opens;
  END IF;
END $$;
SET LOCAL ROLE becomuna_app;

SELECT pg_temp.expect('f7e00000-0000-4000-8000-000000000061','not_published',NULL,false,'nothing published');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_approve_website_revision($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000064','f7e00000-0000-4000-8000-000000000081',NULL)$q$,'ok','approve 64');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_publish_website($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000064','f7e00000-0000-4000-8000-000000000082')$q$,'ok','publish 64');
SELECT pg_temp.expect('f7e00000-0000-4000-8000-000000000061','awaiting_launch_approval',NULL,false,'published before approval');
RESET ROLE;
INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,qualification_decision_id)
  VALUES ('f7e00000-0000-4000-8000-000000000043','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000002','institutional',now()-interval '1 hour','approved','f7e00000-0000-4000-8000-000000000042');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect('f7e00000-0000-4000-8000-000000000061','live','harbor-school--new-hall',true,'approval opens it');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_approve_website_revision($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000065','f7e00000-0000-4000-8000-000000000083',NULL)$q$,'ok','approve 65');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_publish_website($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000065','f7e00000-0000-4000-8000-000000000084')$q$,'ok','publish 65');
SELECT pg_temp.expect('f7e00000-0000-4000-8000-000000000061','live','harbor-school--new-hall',true,'publishing again keeps the address');
-- A rename does not break the link.
RESET ROLE;
UPDATE sites SET name='Old Hall',route_slug='old-hall' WHERE id='f7e00000-0000-4000-8000-000000000003';
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect('f7e00000-0000-4000-8000-000000000061','live','harbor-school--new-hall',true,'renaming keeps the address');
-- Nobody requests an included address, and another tenant reads nothing.
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_request_website_domain($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061','f7e00000-0000-4000-8000-000000000085','harbor-school--other')$q$,'23514','request an included address');
SELECT pg_temp.run(14,$q$SELECT * FROM becomuna_auth.ws06_website_address('f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061') WHERE ($S) IS NOT NULL$q$,'42501','another tenant reads the address');
-- A suspended approval closes the site, and it opens again with the approval.
RESET ROLE;
UPDATE operating_authorizations SET state='suspended' WHERE id='f7e00000-0000-4000-8000-000000000043';
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect('f7e00000-0000-4000-8000-000000000061','awaiting_launch_approval','harbor-school--new-hall',false,'suspended approval');
RESET ROLE;
UPDATE operating_authorizations SET state='approved' WHERE id='f7e00000-0000-4000-8000-000000000043';
UPDATE sites SET route_slug='new-hall' WHERE id='f7e00000-0000-4000-8000-000000000003';
-- A second website for the same names gets its own address.
INSERT INTO websites(id,owner_id,name,status) VALUES ('f7e00000-0000-4000-8000-000000000066','f7e00000-0000-4000-8000-000000000001','Second website','draft');
INSERT INTO website_bindings(id,website_id,entity_id) VALUES (gen_random_uuid(),'f7e00000-0000-4000-8000-000000000066','f7e00000-0000-4000-8000-000000000007');
INSERT INTO website_revisions(id,website_id,revision,template_version_id,brand_version_id,content,state)
  SELECT 'f7e00000-0000-4000-8000-000000000067','f7e00000-0000-4000-8000-000000000066',1,template_version_id,brand_version_id,'{}','draft' FROM website_revisions WHERE id='f7e00000-0000-4000-8000-000000000064';
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect('f7e00000-0000-4000-8000-000000000061','live','harbor-school--new-hall',true,'approval restored');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_approve_website_revision($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000066','f7e00000-0000-4000-8000-000000000067','f7e00000-0000-4000-8000-000000000086',NULL)$q$,'ok','approve 67');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_publish_website($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000066','f7e00000-0000-4000-8000-000000000067','f7e00000-0000-4000-8000-000000000087')$q$,'ok','publish 67');
SELECT pg_temp.expect('f7e00000-0000-4000-8000-000000000066','live','harbor-school--new-hall-2',true,'second website');
SELECT pg_temp.run(12,$q$SELECT * FROM becomuna_auth.ws06_withdraw_website($S,'f7e00000-0000-4000-8000-000000000001','f7e00000-0000-4000-8000-000000000004','f7e00000-0000-4000-8000-000000000003','f7e00000-0000-4000-8000-000000000061')$q$,'ok','withdraw');
SELECT pg_temp.expect('f7e00000-0000-4000-8000-000000000061','not_published','harbor-school--new-hall',false,'withdrawn');
-- The internal functions are not callable.
SELECT pg_temp.run(12,$q$SELECT becomuna_auth.refresh_included_website_address(gen_random_uuid()) WHERE ($S) IS NOT NULL$q$,'42501','refresh directly');
RESET ROLE;
ROLLBACK;
