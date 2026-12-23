-- 0179 Site Story consent. A person who manages the site grants or revokes
-- reuse of its Site Story as website copy; each decision is appended to the
-- deciding person's lineage and the site's permission is the most recent
-- decision. Another site and another tenant are refused. Rolled back.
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
CREATE FUNCTION pg_temp.record(p_actor integer,p_site integer,p_consent text,p_granted boolean)
RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT * FROM becomuna_auth.ws06_record_site_story_consent(%L,%L,%L,%L,%L,%L,%L)',
    'f6800000-0000-4000-8000-00000000007'||p_actor,'fixture-launch-'||p_actor,
    CASE WHEN p_actor=4 THEN 'f6800000-0000-4000-8000-000000000002' ELSE 'f6800000-0000-4000-8000-000000000001' END,
    CASE WHEN p_actor=4 THEN 'f6800000-0000-4000-8000-000000000022' ELSE 'f6800000-0000-4000-8000-000000000021' END,
    'f6800000-0000-4000-8000-0000000000'||p_site,p_consent,p_granted)
$$;
CREATE FUNCTION pg_temp.current_decision(p_site integer) RETURNS text LANGUAGE sql AS $$
  SELECT c.decision FROM becomuna_auth.ws06_site_story_consent(
    'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021',
    ('f6800000-0000-4000-8000-0000000000'||p_site)::uuid) c
$$;
SET LOCAL ROLE becomuna_app;

-- The second site's administrator grants, replays and is refused a changed replay.
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000005',true);
DO $$
DECLARE first record; again record;
BEGIN
  IF pg_temp.current_decision(12) IS NOT NULL THEN RAISE EXCEPTION 'a site starts without a decision'; END IF;
  EXECUTE pg_temp.record(5,12,'f6800000-0000-4000-8000-0000000002c1',true) INTO first;
  IF first.decision<>'granted' OR first.actor_id<>'f6800000-0000-4000-8000-000000000005' THEN
    RAISE EXCEPTION 'grant not recorded: %',first;
  END IF;
  IF pg_temp.current_decision(12)<>'granted' THEN RAISE EXCEPTION 'grant not read'; END IF;
  EXECUTE pg_temp.record(5,12,'f6800000-0000-4000-8000-0000000002c1',true) INTO again;
  IF again.recorded_at<>first.recorded_at THEN RAISE EXCEPTION 'replay recorded again'; END IF;
  PERFORM pg_temp.refuses(pg_temp.record(5,12,'f6800000-0000-4000-8000-0000000002c1',false),'23505','changed replay');
  -- A site the editor does not manage, for the read and the command.
  PERFORM pg_temp.refuses(pg_temp.record(5,11,'f6800000-0000-4000-8000-0000000002c9',true),'42501','consent at another site');
  PERFORM pg_temp.refuses('SELECT pg_temp.current_decision(11)','42501','read at another site');
END $$;

-- The organization's administrator revokes; the most recent decision wins.
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000003',true);
DO $$
DECLARE revoked record;
BEGIN
  PERFORM pg_sleep(0.01);
  EXECUTE pg_temp.record(3,12,'f6800000-0000-4000-8000-0000000002c2',false) INTO revoked;
  IF revoked.decision<>'revoked' THEN RAISE EXCEPTION 'revocation not recorded: %',revoked; END IF;
  IF pg_temp.current_decision(12)<>'revoked' THEN RAISE EXCEPTION 'revocation not read'; END IF;
END $$;

-- The site's administrator grants again: their earlier grant is superseded.
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  PERFORM pg_sleep(0.01);
  EXECUTE pg_temp.record(5,12,'f6800000-0000-4000-8000-0000000002c3',true);
  IF pg_temp.current_decision(12)<>'granted' THEN RAISE EXCEPTION 'second grant not read'; END IF;
END $$;

-- Another tenant's administrator cannot record a decision for the site.
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  PERFORM pg_temp.refuses(
    format('SELECT * FROM becomuna_auth.ws06_record_site_story_consent(%L,%L,%L,%L,%L,%L,%L)',
      'f6800000-0000-4000-8000-000000000074','fixture-launch-4',
      'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021',
      'f6800000-0000-4000-8000-000000000012','f6800000-0000-4000-8000-0000000002c8',true),
    '42501','consent from another tenant');
END $$;
RESET ROLE;

DO $$
DECLARE scope consent_scopes%ROWTYPE; first consents%ROWTYPE; third consents%ROWTYPE;
BEGIN
  SELECT * INTO STRICT scope FROM consent_scopes s
  WHERE s.scope_id='f6800000-0000-4000-8000-000000000034' AND s.purpose='site_story';
  IF scope.controller_id<>'f6800000-0000-4000-8000-000000000001'
    OR scope.policy_version<>'site-story-website-copy/v1' THEN
    RAISE EXCEPTION 'unexpected consent scope: %',scope;
  END IF;
  SELECT * INTO STRICT first FROM consents WHERE id='f6800000-0000-4000-8000-0000000002c1';
  SELECT * INTO STRICT third FROM consents WHERE id='f6800000-0000-4000-8000-0000000002c3';
  IF first.is_current OR third.supersedes_id IS DISTINCT FROM first.id OR NOT third.is_current THEN
    RAISE EXCEPTION 'the grant lineage is not kept';
  END IF;
  IF (SELECT count(*) FROM consents WHERE consent_scope_id=scope.id)<>3 THEN
    RAISE EXCEPTION 'refused decisions were written';
  END IF;
  IF (SELECT count(*) FROM consent_scopes WHERE purpose='site_story'
      AND scope_id IN ('f6800000-0000-4000-8000-000000000033','f6800000-0000-4000-8000-000000000035'))<>0 THEN
    RAISE EXCEPTION 'a refused site gained a consent scope';
  END IF;
  IF (SELECT count(*) FROM audit_events WHERE action='site_story_consent.recorded'
      AND scope_id='f6800000-0000-4000-8000-000000000034')<>3 THEN
    RAISE EXCEPTION 'each decision is audited once';
  END IF;
END $$;

ROLLBACK;
\echo 'site story consent passed (rolled back)'
