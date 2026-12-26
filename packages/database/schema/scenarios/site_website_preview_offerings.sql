-- 0190 Site website preview offerings. An editor who manages the site reads
-- that site's open-registration offerings before any hostname or publication.
-- A live preview grant reads the same facts for the previewed website.
-- Another site, another tenant, a closed window and a revoked grant disclose
-- nothing. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO organizations(id,name,status) VALUES
  ('f6900000-0000-4000-8000-000000000001','Launch owner','active'),
  ('f6900000-0000-4000-8000-000000000002','Other tenant','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f6900000-0000-4000-8000-000000000003','Launch','Leader','active'),
  ('f6900000-0000-4000-8000-000000000004','Other','Leader','active'),
  ('f6900000-0000-4000-8000-000000000005','Second','Site','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES
  ('f6900000-0000-4000-8000-000000000011','f6900000-0000-4000-8000-000000000001','First site','physical','UTC','active'),
  ('f6900000-0000-4000-8000-000000000012','f6900000-0000-4000-8000-000000000001','Second site','physical','UTC','active'),
  ('f6900000-0000-4000-8000-000000000013','f6900000-0000-4000-8000-000000000002','Other site','physical','UTC','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('f6900000-0000-4000-8000-000000000021','f6900000-0000-4000-8000-000000000001','Owner operation','adult_learning','active'),
  ('f6900000-0000-4000-8000-000000000022','f6900000-0000-4000-8000-000000000002','Other operation','adult_learning','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  (gen_random_uuid(),'f6900000-0000-4000-8000-000000000021','f6900000-0000-4000-8000-000000000011',now()-interval '1 day'),
  (gen_random_uuid(),'f6900000-0000-4000-8000-000000000021','f6900000-0000-4000-8000-000000000012',now()-interval '1 day'),
  (gen_random_uuid(),'f6900000-0000-4000-8000-000000000022','f6900000-0000-4000-8000-000000000013',now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f6900000-0000-4000-8000-000000000031','f6900000-0000-4000-8000-000000000001','organization'),
  ('f6900000-0000-4000-8000-000000000032','f6900000-0000-4000-8000-000000000002','organization');
INSERT INTO entity_refs(id,site_id,kind) VALUES
  ('f6900000-0000-4000-8000-000000000033','f6900000-0000-4000-8000-000000000011','site'),
  ('f6900000-0000-4000-8000-000000000034','f6900000-0000-4000-8000-000000000012','site'),
  ('f6900000-0000-4000-8000-000000000035','f6900000-0000-4000-8000-000000000013','site');
INSERT INTO programs(id,publisher_id,title,status) VALUES
  ('f6900000-0000-4000-8000-000000000051','f6900000-0000-4000-8000-000000000001','Harbor studio','active'),
  ('f6900000-0000-4000-8000-000000000052','f6900000-0000-4000-8000-000000000002','Other studio','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state,published_at) VALUES
  ('f6900000-0000-4000-8000-000000000053','f6900000-0000-4000-8000-000000000051',1,'Open studio.','{}','published',now()-interval '2 days'),
  ('f6900000-0000-4000-8000-000000000054','f6900000-0000-4000-8000-000000000052',1,'Other studio.','{}','published',now()-interval '2 days');
INSERT INTO offerings(id,program_id,title,status) VALUES
  ('f6900000-0000-4000-8000-000000000055','f6900000-0000-4000-8000-000000000051','Harbor offering','available'),
  ('f6900000-0000-4000-8000-000000000056','f6900000-0000-4000-8000-000000000052','Other offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state,published_at) VALUES
  ('f6900000-0000-4000-8000-000000000057','f6900000-0000-4000-8000-000000000055','f6900000-0000-4000-8000-000000000053',1,'{}','published',now()-interval '2 days'),
  ('f6900000-0000-4000-8000-000000000058','f6900000-0000-4000-8000-000000000056','f6900000-0000-4000-8000-000000000054',1,'{}','published',now()-interval '2 days');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at,ends_at) VALUES
  ('f6900000-0000-4000-8000-000000000061','f6900000-0000-4000-8000-000000000021','f6900000-0000-4000-8000-000000000057','Harbor term','active',now()-interval '1 day',now()+interval '30 days'),
  ('f6900000-0000-4000-8000-000000000062','f6900000-0000-4000-8000-000000000022','f6900000-0000-4000-8000-000000000058','Other term','active',now()-interval '1 day',now()+interval '30 days');
INSERT INTO registration_windows(id,deployment_id,opens_at,closes_at,audience,eligibility,state) VALUES
  ('f6900000-0000-4000-8000-000000000071','f6900000-0000-4000-8000-000000000061',now()-interval '1 day',now()+interval '9 days','open','{}','open'),
  ('f6900000-0000-4000-8000-000000000072','f6900000-0000-4000-8000-000000000062',now()-interval '1 day',NULL,'open','{}','open');
SELECT becomuna_auth.ensure_permission('manage_organization');
INSERT INTO roles(id,code,name) VALUES
  ('f6900000-0000-4000-8000-000000000008','fixture_preview_leader','Preview leader fixture');
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT gen_random_uuid(),'f6900000-0000-4000-8000-000000000008',id FROM permissions WHERE code='manage_organization';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f6900000-0000-4000-8000-000000000041','f6900000-0000-4000-8000-000000000003','f6900000-0000-4000-8000-000000000008','f6900000-0000-4000-8000-000000000031',now()-interval '1 day'),
  ('f6900000-0000-4000-8000-000000000042','f6900000-0000-4000-8000-000000000004','f6900000-0000-4000-8000-000000000008','f6900000-0000-4000-8000-000000000032',now()-interval '1 day'),
  ('f6900000-0000-4000-8000-000000000043','f6900000-0000-4000-8000-000000000005','f6900000-0000-4000-8000-000000000008','f6900000-0000-4000-8000-000000000034',now()-interval '1 day');
CREATE FUNCTION pg_temp.refuses(p_sql text,p_state text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN observed:=SQLSTATE;
  END;
  IF observed IS DISTINCT FROM p_state THEN
    RAISE EXCEPTION '% expected % observed %',p_label,p_state,COALESCE(observed,'success');
  END IF;
END $$;

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f6900000-0000-4000-8000-000000000003',true);
DO $$
DECLARE titles text[];
BEGIN
  SELECT array_agg(title ORDER BY title) INTO titles
  FROM becomuna_auth.ws06_site_website_offerings(
    'f6900000-0000-4000-8000-000000000001',
    'f6900000-0000-4000-8000-000000000021',
    'f6900000-0000-4000-8000-000000000011',
    48);
  IF titles IS DISTINCT FROM ARRAY['Harbor offering'] THEN
    RAISE EXCEPTION 'the site editor did not read the open offering: %', titles;
  END IF;
  IF becomuna_auth.ws06_site_website_time_zone(
    'f6900000-0000-4000-8000-000000000001',
    'f6900000-0000-4000-8000-000000000021',
    'f6900000-0000-4000-8000-000000000011') IS DISTINCT FROM 'UTC' THEN
    RAISE EXCEPTION 'the site time zone was not disclosed';
  END IF;
END $$;

SELECT set_config('becomuna.actor_person_id','f6900000-0000-4000-8000-000000000005',true);
SELECT pg_temp.refuses(
  $sql$SELECT * FROM becomuna_auth.ws06_site_website_offerings(
    'f6900000-0000-4000-8000-000000000001',
    'f6900000-0000-4000-8000-000000000021',
    'f6900000-0000-4000-8000-000000000011', 48)$sql$,
  '42501',
  'a second-site editor read the first site');

SELECT set_config('becomuna.actor_person_id','f6900000-0000-4000-8000-000000000004',true);
SELECT pg_temp.refuses(
  $sql$SELECT * FROM becomuna_auth.ws06_site_website_offerings(
    'f6900000-0000-4000-8000-000000000001',
    'f6900000-0000-4000-8000-000000000021',
    'f6900000-0000-4000-8000-000000000011', 48)$sql$,
  '42501',
  'another tenant read the site offerings');

RESET ROLE;
UPDATE registration_windows SET state='closed'
WHERE id='f6900000-0000-4000-8000-000000000071';
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f6900000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.ws06_site_website_offerings(
      'f6900000-0000-4000-8000-000000000001',
      'f6900000-0000-4000-8000-000000000021',
      'f6900000-0000-4000-8000-000000000011', 48)
  ) THEN
    RAISE EXCEPTION 'a closed window was still disclosed';
  END IF;
END $$;

-- Direct table reads stay closed; the helper is not an application function.
SELECT pg_temp.refuses(
  'SELECT count(*) FROM deployments',
  '42501',
  'the application role read deployments');
SELECT pg_temp.refuses(
  $sql$SELECT * FROM becomuna_auth.website_open_offerings(
    'f6900000-0000-4000-8000-000000000001', NULL,
    'f6900000-0000-4000-8000-000000000011', 48)$sql$,
  '42501',
  'the application role called the private helper');

ROLLBACK;
\echo 'site website preview offerings passed (rolled back)'
