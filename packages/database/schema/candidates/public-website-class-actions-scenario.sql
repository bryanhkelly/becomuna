-- Isolated candidate rehearsal. DDL, synthetic rows and privileges roll back.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'public class actions require a disposable database';
  END IF;
END $$;
\ir public-website-class-actions.sql
INSERT INTO organizations(id,name,status) VALUES ('f3410000-0000-4000-8000-000000000001','Class action fixture','active'),('f3410000-0000-4000-8000-000000000017','Foreign action fixture','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES ('f3410000-0000-4000-8000-000000000002','Fixture','Publisher','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  ('f3410000-0000-4000-8000-000000000003','Fixture site','physical','UTC','active','f3410000-0000-4000-8000-000000000001'),
  ('f3410000-0000-4000-8000-000000000004','Unrelated site','physical','UTC','active','f3410000-0000-4000-8000-000000000001');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES ('f3410000-0000-4000-8000-000000000005','f3410000-0000-4000-8000-000000000001','Fixture operation','community_learning','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  ('f3410000-0000-4000-8000-000000000020','f3410000-0000-4000-8000-000000000005','f3410000-0000-4000-8000-000000000003',now()-interval '1 day'),
  ('f3410000-0000-4000-8000-000000000021','f3410000-0000-4000-8000-000000000005','f3410000-0000-4000-8000-000000000004',now()-interval '1 day');
INSERT INTO programs(id,publisher_id,title,status) VALUES ('f3410000-0000-4000-8000-000000000006','f3410000-0000-4000-8000-000000000001','Fixture program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state,published_at) VALUES
  ('f3410000-0000-4000-8000-000000000007','f3410000-0000-4000-8000-000000000006',1,'Fixture description','{}','published',now()-interval '1 day');
INSERT INTO offerings(id,program_id,title,status) VALUES ('f3410000-0000-4000-8000-000000000008','f3410000-0000-4000-8000-000000000006','Fixture offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state,published_at) VALUES
  ('f3410000-0000-4000-8000-000000000009','f3410000-0000-4000-8000-000000000008','f3410000-0000-4000-8000-000000000007',1,'{}','published',now()-interval '1 day');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at,ends_at) VALUES
  ('f3410000-0000-4000-8000-000000000010','f3410000-0000-4000-8000-000000000005','f3410000-0000-4000-8000-000000000009','Fixture delivery','active',now()-interval '1 day',now()+interval '1 day');
INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id) VALUES
  ('f3410000-0000-4000-8000-000000000022','f3410000-0000-4000-8000-000000000005','f3410000-0000-4000-8000-000000000001','program',now()-interval '1 day','approved','f3410000-0000-4000-8000-000000000010');
INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES ('f3410000-0000-4000-8000-000000000023','f3410000-0000-4000-8000-000000000010','f3410000-0000-4000-8000-000000000003');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES
  ('f3410000-0000-4000-8000-000000000011','f3410000-0000-4000-8000-000000000010','Fixture class','active','online_live',now()-interval '1 day',now()+interval '1 day');
INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,closes_at,audience,eligibility,state) VALUES
  ('f3410000-0000-4000-8000-000000000016','f3410000-0000-4000-8000-000000000010','f3410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour','open','{}','open');
INSERT INTO entity_refs(id,site_id,kind) VALUES ('f3410000-0000-4000-8000-000000000024','f3410000-0000-4000-8000-000000000003','site'),('f3410000-0000-4000-8000-000000000025','f3410000-0000-4000-8000-000000000004','site');
INSERT INTO websites(id,owner_id,name,status) VALUES ('f3410000-0000-4000-8000-000000000012','f3410000-0000-4000-8000-000000000001','Fixture publication','active');
INSERT INTO website_bindings(id,website_id,entity_id) VALUES ('f3410000-0000-4000-8000-000000000026','f3410000-0000-4000-8000-000000000012','f3410000-0000-4000-8000-000000000024');
INSERT INTO website_domains(id,website_id,hostname,state,verified_at) VALUES
  ('f3410000-0000-4000-8000-000000000027','f3410000-0000-4000-8000-000000000012','class-action-fixture.invalid','active',now());
INSERT INTO website_templates(id,code,name) VALUES ('f3410000-0000-4000-8000-000000000028','fixture-class-actions','Fixture template');
INSERT INTO website_template_versions(id,template_id,revision,contract,state) VALUES ('f3410000-0000-4000-8000-000000000029','f3410000-0000-4000-8000-000000000028',1,'{}','published');
INSERT INTO brands(id,owner_id,name) VALUES ('f3410000-0000-4000-8000-000000000030','f3410000-0000-4000-8000-000000000001','Fixture brand');
INSERT INTO brand_versions(id,brand_id,revision,tokens,state) VALUES ('f3410000-0000-4000-8000-000000000031','f3410000-0000-4000-8000-000000000030',1,'{}','published');
INSERT INTO website_revisions(id,website_id,revision,template_version_id,brand_version_id,content,state) VALUES
  ('f3410000-0000-4000-8000-000000000013','f3410000-0000-4000-8000-000000000012',1,'f3410000-0000-4000-8000-000000000029','f3410000-0000-4000-8000-000000000031',jsonb_build_object('registrationActions','[{"itemId":"workshop","classId":"f3410000-0000-4000-8000-000000000011","code":"fixture-public-class"}]'::jsonb),'published');
INSERT INTO website_publications(id,website_revision_id,published_by,published_at,website_id) VALUES
  ('f3410000-0000-4000-8000-000000000014','f3410000-0000-4000-8000-000000000013','f3410000-0000-4000-8000-000000000002',now(),'f3410000-0000-4000-8000-000000000012');
-- This site has no launch approval, so publishing closed its connected domain.
UPDATE website_domains SET state='active' WHERE id='f3410000-0000-4000-8000-000000000027';
INSERT INTO website_go_links(id,code,state,owner_id,class_id,title,starts_at,expires_at) VALUES
  ('f3410000-0000-4000-8000-000000000015','fixture-public-class','active','f3410000-0000-4000-8000-000000000001','f3410000-0000-4000-8000-000000000011','Fixture class',now()-interval '1 hour',now()+interval '1 hour');

SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  IF (SELECT count(*) FROM becomuna_auth.resolve_public_website_class_actions('class-action-fixture.invalid','f3410000-0000-4000-8000-000000000014','f3410000-0000-4000-8000-000000000013') WHERE item_id='workshop' AND code='fixture-public-class')<>1 THEN
    RAISE EXCEPTION 'authorized public class action missing';
  END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_public_website_class_actions('unknown.invalid','f3410000-0000-4000-8000-000000000014','f3410000-0000-4000-8000-000000000013'))
     OR EXISTS(SELECT 1 FROM becomuna_auth.resolve_public_website_class_actions('class-action-fixture.invalid','f3410000-0000-4000-8000-000000000099','f3410000-0000-4000-8000-000000000013'))
     OR EXISTS(SELECT 1 FROM becomuna_auth.resolve_public_website_class_actions('class-action-fixture.invalid','f3410000-0000-4000-8000-000000000014','f3410000-0000-4000-8000-000000000099')) THEN
    RAISE EXCEPTION 'wrong hostname, publication or revision accepted';
  END IF;
END $$;
RESET ROLE;
UPDATE registration_windows SET audience='invited' WHERE id='f3410000-0000-4000-8000-000000000016';
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_public_website_class_actions('class-action-fixture.invalid','f3410000-0000-4000-8000-000000000014','f3410000-0000-4000-8000-000000000013')) THEN
    RAISE EXCEPTION 'private registration exposed';
  END IF;
END $$;
RESET ROLE;

UPDATE registration_windows SET audience='open',state='closed' WHERE id='f3410000-0000-4000-8000-000000000016';
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_public_website_class_actions('class-action-fixture.invalid','f3410000-0000-4000-8000-000000000014','f3410000-0000-4000-8000-000000000013')) THEN
    RAISE EXCEPTION 'closed registration exposed';
  END IF;
END $$;
RESET ROLE;

UPDATE registration_windows SET state='open' WHERE id='f3410000-0000-4000-8000-000000000016';
UPDATE website_go_links SET state='paused' WHERE id='f3410000-0000-4000-8000-000000000015';
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_public_website_class_actions('class-action-fixture.invalid','f3410000-0000-4000-8000-000000000014','f3410000-0000-4000-8000-000000000013')) THEN
    RAISE EXCEPTION 'paused link exposed';
  END IF;
END $$;
RESET ROLE;

UPDATE website_go_links SET state='active',starts_at=now()+interval '2 hours',expires_at=now()+interval '3 hours' WHERE id='f3410000-0000-4000-8000-000000000015';
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_public_website_class_actions('class-action-fixture.invalid','f3410000-0000-4000-8000-000000000014','f3410000-0000-4000-8000-000000000013')) THEN
    RAISE EXCEPTION 'scheduled link exposed';
  END IF;
END $$;
RESET ROLE;

UPDATE website_go_links SET starts_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' WHERE id='f3410000-0000-4000-8000-000000000015';
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_public_website_class_actions('class-action-fixture.invalid','f3410000-0000-4000-8000-000000000014','f3410000-0000-4000-8000-000000000013')) THEN
    RAISE EXCEPTION 'expired link exposed';
  END IF;
END $$;
RESET ROLE;

UPDATE website_go_links SET starts_at=now()-interval '1 hour',expires_at=now()+interval '1 hour' WHERE id='f3410000-0000-4000-8000-000000000015';
UPDATE website_bindings SET entity_id='f3410000-0000-4000-8000-000000000025' WHERE id='f3410000-0000-4000-8000-000000000026';
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_public_website_class_actions('class-action-fixture.invalid','f3410000-0000-4000-8000-000000000014','f3410000-0000-4000-8000-000000000013')) THEN
    RAISE EXCEPTION 'wrong delivery site exposed';
  END IF;
END $$;
RESET ROLE;

UPDATE website_bindings SET entity_id='f3410000-0000-4000-8000-000000000024' WHERE id='f3410000-0000-4000-8000-000000000026';
UPDATE website_go_links SET owner_id='f3410000-0000-4000-8000-000000000017' WHERE id='f3410000-0000-4000-8000-000000000015';
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_public_website_class_actions('class-action-fixture.invalid','f3410000-0000-4000-8000-000000000014','f3410000-0000-4000-8000-000000000013')) THEN
    RAISE EXCEPTION 'foreign link exposed';
  END IF;
END $$;
RESET ROLE;

UPDATE website_go_links SET owner_id='f3410000-0000-4000-8000-000000000001' WHERE id='f3410000-0000-4000-8000-000000000015';
UPDATE website_publications SET withdrawn_at=now() WHERE id='f3410000-0000-4000-8000-000000000014';
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_public_website_class_actions('class-action-fixture.invalid','f3410000-0000-4000-8000-000000000014','f3410000-0000-4000-8000-000000000013')) THEN
    RAISE EXCEPTION 'withdrawn publication exposed';
  END IF;
END $$;
RESET ROLE;

ROLLBACK;
SELECT 'Public website class action candidate passed (rolled back)' AS evidence;
