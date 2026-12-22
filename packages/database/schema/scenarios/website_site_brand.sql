-- 0177 Site website brand. An editor who manages one site but not the
-- organization publishes a brand for that site's website and new versions of
-- it; a brand another site's website uses, and another site, stay refused.
-- The organization's administrator keeps every brand. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
-- Organizations: 01 owner, 02 other tenant. Persons: 03 owner administrator,
-- 04 other tenant's administrator, 05 administrator of the owner's second site
-- only. Sites 11 and 12 belong to the owner; 13 to the other tenant.
INSERT INTO organizations(id,name,status) VALUES
  ('f6800000-0000-4000-8000-000000000001','Launch owner','active'),
  ('f6800000-0000-4000-8000-000000000002','Other tenant','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f6800000-0000-4000-8000-000000000003','Launch','Leader','active'),
  ('f6800000-0000-4000-8000-000000000004','Other','Leader','active'),
  ('f6800000-0000-4000-8000-000000000005','Second','Site','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES
  ('f6800000-0000-4000-8000-000000000011','f6800000-0000-4000-8000-000000000001','First site','physical','UTC','active'),
  ('f6800000-0000-4000-8000-000000000012','f6800000-0000-4000-8000-000000000001','Second site','physical','UTC','active'),
  ('f6800000-0000-4000-8000-000000000013','f6800000-0000-4000-8000-000000000002','Other site','physical','UTC','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000001','Owner operation','adult_learning','active'),
  ('f6800000-0000-4000-8000-000000000022','f6800000-0000-4000-8000-000000000002','Other operation','adult_learning','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  (gen_random_uuid(),'f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000011',now()-interval '1 day'),
  (gen_random_uuid(),'f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000012',now()-interval '1 day'),
  (gen_random_uuid(),'f6800000-0000-4000-8000-000000000022','f6800000-0000-4000-8000-000000000013',now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f6800000-0000-4000-8000-000000000031','f6800000-0000-4000-8000-000000000001','organization'),
  ('f6800000-0000-4000-8000-000000000032','f6800000-0000-4000-8000-000000000002','organization');
INSERT INTO entity_refs(id,site_id,kind) VALUES
  ('f6800000-0000-4000-8000-000000000033','f6800000-0000-4000-8000-000000000011','site'),
  ('f6800000-0000-4000-8000-000000000034','f6800000-0000-4000-8000-000000000012','site'),
  ('f6800000-0000-4000-8000-000000000035','f6800000-0000-4000-8000-000000000013','site');
SELECT becomuna_auth.ensure_permission('manage_organization');
INSERT INTO roles(id,code,name) VALUES
  ('f6800000-0000-4000-8000-000000000008','fixture_launch_leader','Launch leader fixture');
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT gen_random_uuid(),'f6800000-0000-4000-8000-000000000008',id FROM permissions WHERE code='manage_organization';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f6800000-0000-4000-8000-000000000041','f6800000-0000-4000-8000-000000000003','f6800000-0000-4000-8000-000000000008','f6800000-0000-4000-8000-000000000031',now()-interval '1 day'),
  ('f6800000-0000-4000-8000-000000000042','f6800000-0000-4000-8000-000000000004','f6800000-0000-4000-8000-000000000008','f6800000-0000-4000-8000-000000000032',now()-interval '1 day'),
  ('f6800000-0000-4000-8000-000000000043','f6800000-0000-4000-8000-000000000005','f6800000-0000-4000-8000-000000000008','f6800000-0000-4000-8000-000000000034',now()-interval '1 day');
DO $$
DECLARE n integer; account uuid; self uuid; session uuid;
BEGIN
  FOR n IN 3..5 LOOP
    account:=('f6800000-0000-4000-8000-00000000005'||n)::uuid;
    self:=('f6800000-0000-4000-8000-00000000006'||n)::uuid;
    session:=('f6800000-0000-4000-8000-00000000007'||n)::uuid;
    INSERT INTO accounts(id,status) VALUES(account,'active');
    INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
      VALUES(self,account,('f6800000-0000-4000-8000-00000000000'||n)::uuid,'self',now()-interval '1 hour');
    INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
      VALUES(session,account,'fixture-launch-'||n,now()+interval '1 hour',('f6800000-0000-4000-8000-00000000000'||n)::uuid,self,now()-interval '1 minute',now(),'password');
    INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
      VALUES(gen_random_uuid(),session,account,('f6800000-0000-4000-8000-00000000000'||n)::uuid,self,'self','self',now()-interval '1 minute');
  END LOOP;
END $$;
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
-- The brand command at site 11 or 12 of the owner, as actor 3 or 5.
CREATE FUNCTION pg_temp.brand(p_actor integer,p_site integer,p_brand text,p_version text,p_name text,p_accent text,p_parent text)
RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT * FROM becomuna_auth.ws06_publish_brand_with_media(%L,%L,%L,%L,%L,%L,%L,%L,%L::jsonb,%L,%L::jsonb)',
    'f6800000-0000-4000-8000-00000000007'||p_actor,'fixture-launch-'||p_actor,
    'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021',
    'f6800000-0000-4000-8000-0000000000'||p_site,p_brand,p_version,p_name,
    jsonb_build_object('format','website-templates-brand/v1','accent',p_accent)::text,p_parent,'[]')
$$;
-- A website at site 11 or 12 whose first revision uses p_brand_version.
CREATE FUNCTION pg_temp.website(p_actor integer,p_site integer,p_website text,p_brand_version text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE scope text[]:=ARRAY['f6800000-0000-4000-8000-00000000007'||p_actor,'fixture-launch-'||p_actor,
  'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021',
  'f6800000-0000-4000-8000-0000000000'||p_site];
BEGIN
  PERFORM becomuna_auth.ws06_create_website(scope[1]::uuid,scope[2],scope[3]::uuid,scope[4]::uuid,scope[5]::uuid,
    p_website::uuid,gen_random_uuid(),'Website '||p_site);
  PERFORM becomuna_auth.ws06_create_website_revision(scope[1]::uuid,scope[2],scope[3]::uuid,scope[4]::uuid,scope[5]::uuid,
    p_website::uuid,gen_random_uuid(),
    current_setting('scenario.template_version')::uuid,
    p_brand_version::uuid,'{"website":{}}'::jsonb);
END $$;

SELECT set_config('scenario.template_version',
  (SELECT v.id::text FROM website_template_versions v WHERE v.state='published' ORDER BY v.id LIMIT 1),true);
SET LOCAL ROLE becomuna_app;
-- The second site's administrator publishes its website's brand, uses it,
-- and publishes a second version; a replay returns the same version.
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000005',true);
DO $$
DECLARE first record; second record; again record;
BEGIN
  EXECUTE pg_temp.brand(5,12,'f6800000-0000-4000-8000-0000000001a1','f6800000-0000-4000-8000-0000000001b1','Second site website','#0b6e4f',NULL) INTO first;
  IF first.revision<>1 OR first.state<>'published' THEN RAISE EXCEPTION 'site brand not published: %',first; END IF;
  PERFORM pg_temp.website(5,12,'f6800000-0000-4000-8000-0000000001c1','f6800000-0000-4000-8000-0000000001b1');
  EXECUTE pg_temp.brand(5,12,'f6800000-0000-4000-8000-0000000001a2','f6800000-0000-4000-8000-0000000001b2','Second site website','#1d4ed8','f6800000-0000-4000-8000-0000000001b1') INTO second;
  IF second.id<>first.id OR second.revision<>2 THEN RAISE EXCEPTION 'site brand version not continued: %',second; END IF;
  EXECUTE pg_temp.brand(5,12,'f6800000-0000-4000-8000-0000000001a2','f6800000-0000-4000-8000-0000000001b2','Second site website','#1d4ed8','f6800000-0000-4000-8000-0000000001b1') INTO again;
  IF again.version_id<>second.version_id THEN RAISE EXCEPTION 'site brand replay differed'; END IF;
  -- Another site of the same organization stays the organization's.
  PERFORM pg_temp.refuses(pg_temp.brand(5,11,'f6800000-0000-4000-8000-0000000001a3','f6800000-0000-4000-8000-0000000001b3','First site website','#b4441d',NULL),'42501','brand at a site the editor does not manage');
END $$;

-- The organization's administrator publishes a brand the first site's
-- website uses, and may continue the second site's brand as before.
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000003',true);
DO $$
DECLARE managed record;
BEGIN
  EXECUTE pg_temp.brand(3,11,'f6800000-0000-4000-8000-0000000001a4','f6800000-0000-4000-8000-0000000001b4','Owner brand','#374151',NULL) INTO managed;
  PERFORM pg_temp.website(3,11,'f6800000-0000-4000-8000-0000000001c2','f6800000-0000-4000-8000-0000000001b4');
  EXECUTE pg_temp.brand(3,12,'f6800000-0000-4000-8000-0000000001a5','f6800000-0000-4000-8000-0000000001b5','Second site website','#7a2e8e','f6800000-0000-4000-8000-0000000001b2') INTO managed;
  IF managed.revision<>3 THEN RAISE EXCEPTION 'manager did not continue the site brand: %',managed; END IF;
END $$;

-- A brand the first site's website uses stays with the organization: the
-- second site's administrator cannot publish a version of it, even from the
-- site they manage, and nothing is written.
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  PERFORM pg_temp.refuses(pg_temp.brand(5,12,'f6800000-0000-4000-8000-0000000001a6','f6800000-0000-4000-8000-0000000001b6','Owner brand','#2f6b2f','f6800000-0000-4000-8000-0000000001b4'),'42501','brand another site uses');
END $$;
RESET ROLE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM brand_versions WHERE id='f6800000-0000-4000-8000-0000000001b6') THEN
    RAISE EXCEPTION 'a refused brand version was written';
  END IF;
  IF (SELECT count(*) FROM brand_versions bv JOIN brands b ON b.id=bv.brand_id
      WHERE b.owner_id='f6800000-0000-4000-8000-000000000001') <> 4 THEN
    RAISE EXCEPTION 'unexpected brand versions';
  END IF;
END $$;
-- The private site path is not callable by the application role.
DO $$
BEGIN
  IF has_function_privilege('becomuna_app','becomuna_auth.ws06_publish_site_brand(uuid,text,uuid,uuid,uuid,uuid,text,jsonb,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'becomuna_app can call the private site brand path';
  END IF;
END $$;

ROLLBACK;
\echo 'site website brand passed (rolled back)'
