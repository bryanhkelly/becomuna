-- 0181 Site Story. A person who manages the site saves, replays, changes and
-- removes its story; another site and another tenant are refused, nothing is
-- written for them, and the table is not reachable directly. Rolled back.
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
CREATE FUNCTION pg_temp.save(p_actor integer,p_site integer,p_story text)
RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT * FROM becomuna_auth.ws06_set_site_story(%L,%L,%L,%L,%L,%L)',
    'f6800000-0000-4000-8000-00000000007'||p_actor,'fixture-launch-'||p_actor,
    'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021',
    'f6800000-0000-4000-8000-0000000000'||p_site,p_story)
$$;
CREATE FUNCTION pg_temp.story(p_site integer) RETURNS text LANGUAGE sql AS $$
  SELECT s.story FROM becomuna_auth.ws06_site_story(
    'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021',
    ('f6800000-0000-4000-8000-0000000000'||p_site)::uuid) s
$$;
SET LOCAL ROLE becomuna_app;

SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000005',true);
DO $$
DECLARE first record; again record; changed record;
BEGIN
  IF pg_temp.story(12) IS NOT NULL THEN RAISE EXCEPTION 'a site starts without a story'; END IF;
  EXECUTE pg_temp.save(5,12,'  Started in a boathouse in 1998.  ') INTO first;
  IF first.story<>'Started in a boathouse in 1998.' THEN RAISE EXCEPTION 'story not trimmed: %',first; END IF;
  EXECUTE pg_temp.save(5,12,'Started in a boathouse in 1998.') INTO again;
  IF again.updated_at<>first.updated_at THEN RAISE EXCEPTION 'the same story saved again'; END IF;
  EXECUTE pg_temp.save(5,12,'Started in a boathouse; now three rooms.') INTO changed;
  IF pg_temp.story(12)<>'Started in a boathouse; now three rooms.' THEN RAISE EXCEPTION 'change not read'; END IF;
  PERFORM pg_temp.refuses(pg_temp.save(5,12,repeat('x',2001)),'23514','an over-long story');
  PERFORM pg_temp.refuses(pg_temp.save(5,11,'Not my site.'),'42501','story at another site');
  PERFORM pg_temp.refuses('SELECT pg_temp.story(11)','42501','read at another site');
  PERFORM pg_temp.refuses('SELECT * FROM site_stories','42501','direct table read');
END $$;

-- The organization's administrator removes the story at the first site's
-- sibling, and saves one at the first site.
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000003',true);
DO $$
DECLARE removed record;
BEGIN
  EXECUTE pg_temp.save(3,11,'The first site.');
  EXECUTE pg_temp.save(3,12,'  ') INTO removed;
  IF removed.story IS NOT NULL OR pg_temp.story(12) IS NOT NULL THEN RAISE EXCEPTION 'story not removed'; END IF;
END $$;

SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  PERFORM pg_temp.refuses(
    format('SELECT * FROM becomuna_auth.ws06_set_site_story(%L,%L,%L,%L,%L,%L)',
      'f6800000-0000-4000-8000-000000000074','fixture-launch-4',
      'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021',
      'f6800000-0000-4000-8000-000000000012','Not my tenant.'),
    '42501','story from another tenant');
END $$;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT count(*) FROM site_stories)<>1
    OR (SELECT updated_by FROM site_stories WHERE site_id='f6800000-0000-4000-8000-000000000011')
       <>'f6800000-0000-4000-8000-000000000003' THEN
    RAISE EXCEPTION 'unexpected site stories';
  END IF;
  IF (SELECT count(*) FROM audit_events WHERE action='site_story.saved'
      AND scope_id IN ('f6800000-0000-4000-8000-000000000033','f6800000-0000-4000-8000-000000000034'))<>4 THEN
    RAISE EXCEPTION 'each change is audited once';
  END IF;
END $$;

ROLLBACK;
\echo 'site story passed (rolled back)'
