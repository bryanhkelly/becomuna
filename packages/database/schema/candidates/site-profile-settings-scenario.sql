-- Disposable candidate rehearsal; fixture, commands and privileges roll back.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'site profile settings require a disposable database';
  END IF;
END $$;
-- Exercise the installed functions without candidate DDL.
INSERT INTO organizations(id,name,status) VALUES
  ('f3420000-0000-4000-8000-000000000001','Resource owner','active'),
  ('f3420000-0000-4000-8000-000000000002','Local consumer','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f3420000-0000-4000-8000-000000000003','Resource','Owner','active'),
  ('f3420000-0000-4000-8000-000000000004','Local','Owner','active'),
  ('f3420000-0000-4000-8000-000000000005','Unrelated','Learner','active');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f3420000-0000-4000-8000-000000000006','f3420000-0000-4000-8000-000000000001','organization'),
  ('f3420000-0000-4000-8000-000000000007','f3420000-0000-4000-8000-000000000002','organization');
INSERT INTO roles(id,code,name) VALUES
  ('f3420000-0000-4000-8000-000000000008','fixture_resource_manager','Resource manager fixture');
INSERT INTO permissions(id,code) VALUES
  ('f3420000-0000-4000-8000-000000000009','manage_organization') ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT 'f3420000-0000-4000-8000-000000000010','f3420000-0000-4000-8000-000000000008',id FROM permissions WHERE code='manage_organization';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f3420000-0000-4000-8000-000000000011','f3420000-0000-4000-8000-000000000003','f3420000-0000-4000-8000-000000000008','f3420000-0000-4000-8000-000000000006',now()-interval '1 day'),
  ('f3420000-0000-4000-8000-000000000012','f3420000-0000-4000-8000-000000000004','f3420000-0000-4000-8000-000000000008','f3420000-0000-4000-8000-000000000007',now()-interval '1 day');
INSERT INTO accounts(id,status) VALUES ('f3420000-0000-4000-8000-000000000030','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3420000-0000-4000-8000-000000000031','f3420000-0000-4000-8000-000000000030','f3420000-0000-4000-8000-000000000003','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3420000-0000-4000-8000-000000000032','f3420000-0000-4000-8000-000000000030','fixture-profile-3',now()+interval '1 hour','f3420000-0000-4000-8000-000000000003','f3420000-0000-4000-8000-000000000031',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3420000-0000-4000-8000-000000000033','f3420000-0000-4000-8000-000000000032','f3420000-0000-4000-8000-000000000030','f3420000-0000-4000-8000-000000000003','f3420000-0000-4000-8000-000000000031','self','self',now()-interval '1 minute');
INSERT INTO accounts(id,status) VALUES ('f3420000-0000-4000-8000-000000000034','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3420000-0000-4000-8000-000000000035','f3420000-0000-4000-8000-000000000034','f3420000-0000-4000-8000-000000000004','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3420000-0000-4000-8000-000000000036','f3420000-0000-4000-8000-000000000034','fixture-profile-4',now()+interval '1 hour','f3420000-0000-4000-8000-000000000004','f3420000-0000-4000-8000-000000000035',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3420000-0000-4000-8000-000000000037','f3420000-0000-4000-8000-000000000036','f3420000-0000-4000-8000-000000000034','f3420000-0000-4000-8000-000000000004','f3420000-0000-4000-8000-000000000035','self','self',now()-interval '1 minute');
INSERT INTO accounts(id,status) VALUES ('f3420000-0000-4000-8000-000000000038','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3420000-0000-4000-8000-000000000039','f3420000-0000-4000-8000-000000000038','f3420000-0000-4000-8000-000000000005','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3420000-0000-4000-8000-000000000040','f3420000-0000-4000-8000-000000000038','fixture-profile-5',now()+interval '1 hour','f3420000-0000-4000-8000-000000000005','f3420000-0000-4000-8000-000000000039',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3420000-0000-4000-8000-000000000041','f3420000-0000-4000-8000-000000000040','f3420000-0000-4000-8000-000000000038','f3420000-0000-4000-8000-000000000005','f3420000-0000-4000-8000-000000000039','self','self',now()-interval '1 minute');


INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  ('f3420000-0000-4000-8000-000000000050','Main hall','physical','UTC','active','f3420000-0000-4000-8000-000000000001'),
  ('f3420000-0000-4000-8000-000000000051','Second hall','physical','UTC','active','f3420000-0000-4000-8000-000000000001'),
  ('f3420000-0000-4000-8000-000000000052','Consumer hall','physical','UTC','active','f3420000-0000-4000-8000-000000000002');
INSERT INTO entity_refs(id,site_id,kind) VALUES
  ('f3420000-0000-4000-8000-000000000053','f3420000-0000-4000-8000-000000000050','site'),('f3420000-0000-4000-8000-000000000054','f3420000-0000-4000-8000-000000000051','site'),('f3420000-0000-4000-8000-000000000055','f3420000-0000-4000-8000-000000000052','site');

-- Delegate administration of the second site only to the third actor.
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  VALUES ('f3420000-0000-4000-8000-000000000013','f3420000-0000-4000-8000-000000000005','f3420000-0000-4000-8000-000000000008','f3420000-0000-4000-8000-000000000054',now()-interval '1 day');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3420000-0000-4000-8000-000000000003',true);
DO $$
DECLARE
  initial_profile jsonb;
  updated_profile jsonb;
BEGIN
  initial_profile := becomuna_auth.get_site_profile_settings('f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000050');
  IF initial_profile->>'name' IS DISTINCT FROM 'Main hall'
     OR initial_profile->>'timezone' IS DISTINCT FROM 'UTC'
     OR initial_profile->'profileRevision' IS DISTINCT FROM 'null'::jsonb THEN
    RAISE EXCEPTION 'initial site profile readback failed';
  END IF;
  updated_profile := becomuna_auth.update_site_profile_settings('f3420000-0000-4000-8000-000000000032','fixture-profile-3','f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000050','f3420000-0000-4000-8000-000000000080',initial_profile,'Community University','America/Los_Angeles');
  IF updated_profile->>'name' IS DISTINCT FROM 'Community University'
     OR updated_profile->>'timezone' IS DISTINCT FROM 'America/Los_Angeles'
     OR updated_profile->>'profileRevision' IS DISTINCT FROM 'f3420000-0000-4000-8000-000000000080'
     OR updated_profile->>'status' IS DISTINCT FROM 'active'
     OR updated_profile IS DISTINCT FROM becomuna_auth.get_site_profile_settings('f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000050') THEN
    RAISE EXCEPTION 'updated site profile readback failed';
  END IF;
  IF becomuna_auth.update_site_profile_settings('f3420000-0000-4000-8000-000000000032','fixture-profile-3','f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000050','f3420000-0000-4000-8000-000000000080',initial_profile,'Community University','America/Los_Angeles') IS DISTINCT FROM updated_profile THEN
    RAISE EXCEPTION 'identical profile replay failed';
  END IF;
  BEGIN
    PERFORM becomuna_auth.update_site_profile_settings('f3420000-0000-4000-8000-000000000032','fixture-profile-3','f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000050','f3420000-0000-4000-8000-000000000080',initial_profile,'Different name','America/Los_Angeles');
    RAISE EXCEPTION 'conflicting replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.update_site_profile_settings('f3420000-0000-4000-8000-000000000032','fixture-profile-3','f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000050','f3420000-0000-4000-8000-000000000081',initial_profile,'Stale edit','UTC');
    RAISE EXCEPTION 'stale update accepted';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.update_site_profile_settings('f3420000-0000-4000-8000-000000000032','fixture-profile-3','f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000050','f3420000-0000-4000-8000-000000000082',updated_profile,'Invalid zone','Not/A_Zone');
    RAISE EXCEPTION 'invalid timezone accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.update_site_profile_settings(
      'f3420000-0000-4000-8000-000000000036','fixture-profile-4','f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000050','f3420000-0000-4000-8000-000000000083',updated_profile,'Wrong session','UTC');
    RAISE EXCEPTION 'wrong session accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3420000-0000-4000-8000-000000000004',true);
DO $$ BEGIN
  BEGIN
    PERFORM becomuna_auth.get_site_profile_settings('f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000050');
    RAISE EXCEPTION 'foreign organization profile disclosed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.update_site_profile_settings(
      'f3420000-0000-4000-8000-000000000036','fixture-profile-4','f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000050','f3420000-0000-4000-8000-000000000084','{}','Foreign edit','UTC');
    RAISE EXCEPTION 'foreign organization profile edit accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3420000-0000-4000-8000-000000000005',true);
DO $$
DECLARE
  initial_profile jsonb;
  updated_profile jsonb;
BEGIN
  initial_profile := becomuna_auth.get_site_profile_settings('f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000051');
  updated_profile := becomuna_auth.update_site_profile_settings(
    'f3420000-0000-4000-8000-000000000040','fixture-profile-5','f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000051','f3420000-0000-4000-8000-000000000085',
    initial_profile,'Delegated learning site','America/Chicago');
  IF updated_profile->>'name' IS DISTINCT FROM 'Delegated learning site'
     OR updated_profile->>'timezone' IS DISTINCT FROM 'America/Chicago' THEN
    RAISE EXCEPTION 'delegated site administrator edit failed';
  END IF;
  BEGIN
    PERFORM becomuna_auth.get_site_profile_settings('f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000050');
    RAISE EXCEPTION 'sibling site profile disclosed to delegated manager';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.update_site_profile_settings(
      'f3420000-0000-4000-8000-000000000040','fixture-profile-5','f3420000-0000-4000-8000-000000000001','f3420000-0000-4000-8000-000000000050','f3420000-0000-4000-8000-000000000086',
      initial_profile,'Sibling edit','UTC');
    RAISE EXCEPTION 'sibling site edit accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(*) FROM domain_events WHERE aggregate_id='f3420000-0000-4000-8000-000000000050' AND event_kind='site.profile.updated')<>1
     OR (SELECT count(*) FROM audit_events WHERE object_id='f3420000-0000-4000-8000-000000000050' AND action='site.profile.updated')<>1
     OR NOT EXISTS (SELECT 1 FROM sites WHERE id='f3420000-0000-4000-8000-000000000050' AND name='Community University' AND timezone='America/Los_Angeles' AND status='active')
     OR NOT EXISTS (SELECT 1 FROM sites WHERE id='f3420000-0000-4000-8000-000000000051' AND name='Delegated learning site' AND timezone='America/Chicago')
  THEN
    RAISE EXCEPTION 'persisted update, isolation or audit replay failed';
  END IF;
END $$;
ROLLBACK;
SELECT 'Site profile settings authorization and replay rehearsal passed' AS evidence;
