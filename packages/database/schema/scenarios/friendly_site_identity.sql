-- Friendly route identity and authorized resolution; fixtures roll back.
BEGIN;
INSERT INTO organizations(id,name,status) VALUES
  ('f3300000-0000-4000-8000-000000000001','Resource owner','active'),
  ('f3300000-0000-4000-8000-000000000002','Local consumer','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f3300000-0000-4000-8000-000000000003','Resource','Owner','active'),
  ('f3300000-0000-4000-8000-000000000004','Local','Owner','active'),
  ('f3300000-0000-4000-8000-000000000005','Unrelated','Learner','active');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f3300000-0000-4000-8000-000000000006','f3300000-0000-4000-8000-000000000001','organization'),
  ('f3300000-0000-4000-8000-000000000007','f3300000-0000-4000-8000-000000000002','organization');
INSERT INTO roles(id,code,name) VALUES
  ('f3300000-0000-4000-8000-000000000008','fixture_resource_manager','Resource manager fixture');
INSERT INTO permissions(id,code) VALUES
  ('f3300000-0000-4000-8000-000000000009','manage_organization') ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT 'f3300000-0000-4000-8000-000000000010','f3300000-0000-4000-8000-000000000008',id FROM permissions WHERE code='manage_organization';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f3300000-0000-4000-8000-000000000011','f3300000-0000-4000-8000-000000000003','f3300000-0000-4000-8000-000000000008','f3300000-0000-4000-8000-000000000006',now()-interval '1 day'),
  ('f3300000-0000-4000-8000-000000000012','f3300000-0000-4000-8000-000000000004','f3300000-0000-4000-8000-000000000008','f3300000-0000-4000-8000-000000000007',now()-interval '1 day');
INSERT INTO accounts(id,status) VALUES ('f3300000-0000-4000-8000-000000000030','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3300000-0000-4000-8000-000000000031','f3300000-0000-4000-8000-000000000030','f3300000-0000-4000-8000-000000000003','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3300000-0000-4000-8000-000000000032','f3300000-0000-4000-8000-000000000030','fixture-friendly-3',now()+interval '1 hour','f3300000-0000-4000-8000-000000000003','f3300000-0000-4000-8000-000000000031',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3300000-0000-4000-8000-000000000033','f3300000-0000-4000-8000-000000000032','f3300000-0000-4000-8000-000000000030','f3300000-0000-4000-8000-000000000003','f3300000-0000-4000-8000-000000000031','self','self',now()-interval '1 minute');
INSERT INTO accounts(id,status) VALUES ('f3300000-0000-4000-8000-000000000034','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3300000-0000-4000-8000-000000000035','f3300000-0000-4000-8000-000000000034','f3300000-0000-4000-8000-000000000004','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3300000-0000-4000-8000-000000000036','f3300000-0000-4000-8000-000000000034','fixture-friendly-4',now()+interval '1 hour','f3300000-0000-4000-8000-000000000004','f3300000-0000-4000-8000-000000000035',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3300000-0000-4000-8000-000000000037','f3300000-0000-4000-8000-000000000036','f3300000-0000-4000-8000-000000000034','f3300000-0000-4000-8000-000000000004','f3300000-0000-4000-8000-000000000035','self','self',now()-interval '1 minute');
INSERT INTO accounts(id,status) VALUES ('f3300000-0000-4000-8000-000000000038','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3300000-0000-4000-8000-000000000039','f3300000-0000-4000-8000-000000000038','f3300000-0000-4000-8000-000000000005','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3300000-0000-4000-8000-000000000040','f3300000-0000-4000-8000-000000000038','fixture-friendly-5',now()+interval '1 hour','f3300000-0000-4000-8000-000000000005','f3300000-0000-4000-8000-000000000039',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3300000-0000-4000-8000-000000000041','f3300000-0000-4000-8000-000000000040','f3300000-0000-4000-8000-000000000038','f3300000-0000-4000-8000-000000000005','f3300000-0000-4000-8000-000000000039','self','self',now()-interval '1 minute');


INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  ('f3300000-0000-4000-8000-000000000050','Main hall','physical','UTC','active','f3300000-0000-4000-8000-000000000001'),
  ('f3300000-0000-4000-8000-000000000051','Second hall','physical','UTC','active','f3300000-0000-4000-8000-000000000001'),
  ('f3300000-0000-4000-8000-000000000052','Consumer hall','physical','UTC','active','f3300000-0000-4000-8000-000000000002');
INSERT INTO entity_refs(id,site_id,kind) VALUES
  ('f3300000-0000-4000-8000-000000000053','f3300000-0000-4000-8000-000000000050','site'),('f3300000-0000-4000-8000-000000000054','f3300000-0000-4000-8000-000000000051','site'),('f3300000-0000-4000-8000-000000000055','f3300000-0000-4000-8000-000000000052','site');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3300000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  PERFORM * FROM becomuna_auth.claim_friendly_site_identity('f3300000-0000-4000-8000-000000000032','fixture-friendly-3','f3300000-0000-4000-8000-000000000001','f3300000-0000-4000-8000-000000000050','national-network','main-hall');
  PERFORM * FROM becomuna_auth.claim_friendly_site_identity('f3300000-0000-4000-8000-000000000032','fixture-friendly-3','f3300000-0000-4000-8000-000000000001','f3300000-0000-4000-8000-000000000050','national-network','main-hall');
  IF (SELECT count(*) FROM becomuna_auth.resolve_friendly_site_identity('f3300000-0000-4000-8000-000000000032','fixture-friendly-3','national-network','main-hall',NULL,NULL,NULL) r WHERE r.site_id='f3300000-0000-4000-8000-000000000050' AND r.organization_id='f3300000-0000-4000-8000-000000000001')<>1 THEN
    RAISE EXCEPTION 'owner route resolution failed';
  END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_friendly_site_identity('f3300000-0000-4000-8000-000000000032','fixture-friendly-3','national-network','main-hall','f3300000-0000-4000-8000-000000000002',NULL,NULL)) THEN
    RAISE EXCEPTION 'wrong organization selection accepted';
  END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_friendly_site_identity('f3300000-0000-4000-8000-000000000032','fixture-friendly-3','national-network','main-hall','f3300000-0000-4000-8000-000000000001',NULL,'f3300000-0000-4000-8000-000000000051')) THEN
    RAISE EXCEPTION 'wrong site selection accepted';
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.claim_friendly_site_identity('f3300000-0000-4000-8000-000000000032','fixture-friendly-3','f3300000-0000-4000-8000-000000000001','f3300000-0000-4000-8000-000000000051','national-network','main-hall');
    RAISE EXCEPTION 'same-organization slug collision accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  -- A rename keeps the old address working and reports the current names.
  PERFORM * FROM becomuna_auth.claim_friendly_site_identity('f3300000-0000-4000-8000-000000000032','fixture-friendly-3','f3300000-0000-4000-8000-000000000001','f3300000-0000-4000-8000-000000000050','national-net','renamed');
  IF (SELECT count(*) FROM becomuna_auth.resolve_friendly_site_identity('f3300000-0000-4000-8000-000000000032','fixture-friendly-3','national-network','main-hall',NULL,NULL,NULL) r
      WHERE r.site_id='f3300000-0000-4000-8000-000000000050' AND r.organization_slug='national-net' AND r.site_slug='renamed')<>1
    OR (SELECT count(*) FROM becomuna_auth.resolve_friendly_site_identity('f3300000-0000-4000-8000-000000000032','fixture-friendly-3','national-net','main-hall',NULL,NULL,NULL))<>1
    OR (SELECT count(*) FROM becomuna_auth.resolve_friendly_site_identity('f3300000-0000-4000-8000-000000000032','fixture-friendly-3','national-net','renamed',NULL,NULL,NULL))<>1 THEN
    RAISE EXCEPTION 'renamed route resolution failed';
  END IF;
  -- The old name stays reserved: another site cannot take over its links.
  BEGIN
    PERFORM * FROM becomuna_auth.claim_friendly_site_identity('f3300000-0000-4000-8000-000000000032','fixture-friendly-3','f3300000-0000-4000-8000-000000000001','f3300000-0000-4000-8000-000000000051','national-net','main-hall');
    RAISE EXCEPTION 'old site slug taken over';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  -- Its own site can take it back.
  PERFORM * FROM becomuna_auth.claim_friendly_site_identity('f3300000-0000-4000-8000-000000000032','fixture-friendly-3','f3300000-0000-4000-8000-000000000001','f3300000-0000-4000-8000-000000000050','national-network','main-hall');
  IF (SELECT count(*) FROM becomuna_auth.resolve_friendly_site_identity('f3300000-0000-4000-8000-000000000032','fixture-friendly-3','national-net','renamed',NULL,NULL,NULL) r
      WHERE r.organization_slug='national-network' AND r.site_slug='main-hall')<>1 THEN
    RAISE EXCEPTION 'restored route resolution failed';
  END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f3300000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_friendly_site_identity('f3300000-0000-4000-8000-000000000036','fixture-friendly-4','national-network','main-hall',NULL,NULL,NULL)) THEN
    RAISE EXCEPTION 'cross-organization route disclosed';
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.claim_friendly_site_identity('f3300000-0000-4000-8000-000000000036','fixture-friendly-4','f3300000-0000-4000-8000-000000000002','f3300000-0000-4000-8000-000000000052','national-network','main-hall');
    RAISE EXCEPTION 'global organization slug collision accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.claim_friendly_site_identity('f3300000-0000-4000-8000-000000000036','fixture-friendly-4','f3300000-0000-4000-8000-000000000002','f3300000-0000-4000-8000-000000000052','national-net','main-hall');
    RAISE EXCEPTION 'old organization slug taken over';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_friendly_site_identity('f3300000-0000-4000-8000-000000000036','fixture-friendly-4','national-net','renamed',NULL,NULL,NULL)) THEN
    RAISE EXCEPTION 'old cross-organization route disclosed';
  END IF;
  PERFORM * FROM becomuna_auth.claim_friendly_site_identity('f3300000-0000-4000-8000-000000000036','fixture-friendly-4','f3300000-0000-4000-8000-000000000002','f3300000-0000-4000-8000-000000000052','local-church','main-hall');
  IF (SELECT count(*) FROM becomuna_auth.resolve_friendly_site_identity('f3300000-0000-4000-8000-000000000036','fixture-friendly-4','local-church','main-hall',NULL,NULL,NULL))<>1 THEN
    RAISE EXCEPTION 'same site slug in distinct organization unavailable';
  END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM audit_events WHERE action='route.organization.claimed' AND object_id='f3300000-0000-4000-8000-000000000001')<>1
    OR (SELECT count(*) FROM audit_events WHERE action='route.site.claimed' AND object_id='f3300000-0000-4000-8000-000000000050')<>1 THEN
    RAISE EXCEPTION 'route identity replay duplicated evidence';
  END IF;
  IF (SELECT count(*) FROM audit_events WHERE action='route.site.renamed' AND object_id='f3300000-0000-4000-8000-000000000050')<>2
    OR (SELECT count(*) FROM audit_events WHERE action='route.organization.renamed' AND object_id='f3300000-0000-4000-8000-000000000001')<>2 THEN
    RAISE EXCEPTION 'route rename evidence missing';
  END IF;
  IF has_table_privilege('becomuna_app','site_route_aliases','SELECT') OR has_table_privilege('becomuna_app','organization_route_aliases','SELECT') THEN
    RAISE EXCEPTION 'old route names readable directly';
  END IF;
END $$;
ROLLBACK;
SELECT 'Friendly site identity and scoped resolution passed' AS evidence;
