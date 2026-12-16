-- Dedicated disposable database: prove acceptance across a committed transaction.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'becomuna_test_self_role_invitations' THEN
    RAISE EXCEPTION 'pending role discovery requires a disposable database';
  END IF;
END $$;
-- Exercise the installed functions without candidate DDL.
INSERT INTO organizations(id,name,status) VALUES
  ('f3430000-0000-4000-8000-000000000001','Resource owner','active'),
  ('f3430000-0000-4000-8000-000000000002','Local consumer','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f3430000-0000-4000-8000-000000000003','Resource','Owner','active'),
  ('f3430000-0000-4000-8000-000000000004','Local','Owner','active'),
  ('f3430000-0000-4000-8000-000000000005','Unrelated','Learner','active');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f3430000-0000-4000-8000-000000000006','f3430000-0000-4000-8000-000000000001','organization'),
  ('f3430000-0000-4000-8000-000000000007','f3430000-0000-4000-8000-000000000002','organization');
INSERT INTO roles(id,code,name) VALUES
  ('f3430000-0000-4000-8000-000000000008','fixture_pending_role_manager','Resource manager fixture');
INSERT INTO permissions(id,code) VALUES
  ('f3430000-0000-4000-8000-000000000009','manage_organization') ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT 'f3430000-0000-4000-8000-000000000010','f3430000-0000-4000-8000-000000000008',id FROM permissions WHERE code='manage_organization';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f3430000-0000-4000-8000-000000000011','f3430000-0000-4000-8000-000000000003','f3430000-0000-4000-8000-000000000008','f3430000-0000-4000-8000-000000000006',now()-interval '1 day'),
  ('f3430000-0000-4000-8000-000000000012','f3430000-0000-4000-8000-000000000004','f3430000-0000-4000-8000-000000000008','f3430000-0000-4000-8000-000000000007',now()-interval '1 day');
INSERT INTO accounts(id,status) VALUES ('f3430000-0000-4000-8000-000000000030','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3430000-0000-4000-8000-000000000031','f3430000-0000-4000-8000-000000000030','f3430000-0000-4000-8000-000000000003','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3430000-0000-4000-8000-000000000032','f3430000-0000-4000-8000-000000000030','fixture-pending-role-3',now()+interval '1 hour','f3430000-0000-4000-8000-000000000003','f3430000-0000-4000-8000-000000000031',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3430000-0000-4000-8000-000000000033','f3430000-0000-4000-8000-000000000032','f3430000-0000-4000-8000-000000000030','f3430000-0000-4000-8000-000000000003','f3430000-0000-4000-8000-000000000031','self','self',now()-interval '1 minute');
INSERT INTO accounts(id,status) VALUES ('f3430000-0000-4000-8000-000000000034','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3430000-0000-4000-8000-000000000035','f3430000-0000-4000-8000-000000000034','f3430000-0000-4000-8000-000000000004','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3430000-0000-4000-8000-000000000036','f3430000-0000-4000-8000-000000000034','fixture-pending-role-4',now()+interval '1 hour','f3430000-0000-4000-8000-000000000004','f3430000-0000-4000-8000-000000000035',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3430000-0000-4000-8000-000000000037','f3430000-0000-4000-8000-000000000036','f3430000-0000-4000-8000-000000000034','f3430000-0000-4000-8000-000000000004','f3430000-0000-4000-8000-000000000035','self','self',now()-interval '1 minute');
INSERT INTO accounts(id,status) VALUES ('f3430000-0000-4000-8000-000000000038','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3430000-0000-4000-8000-000000000039','f3430000-0000-4000-8000-000000000038','f3430000-0000-4000-8000-000000000005','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3430000-0000-4000-8000-000000000040','f3430000-0000-4000-8000-000000000038','fixture-pending-role-5',now()+interval '1 hour','f3430000-0000-4000-8000-000000000005','f3430000-0000-4000-8000-000000000039',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3430000-0000-4000-8000-000000000041','f3430000-0000-4000-8000-000000000040','f3430000-0000-4000-8000-000000000038','f3430000-0000-4000-8000-000000000005','f3430000-0000-4000-8000-000000000039','self','self',now()-interval '1 minute');


INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  ('f3430000-0000-4000-8000-000000000050','Main hall','physical','UTC','active','f3430000-0000-4000-8000-000000000001'),
  ('f3430000-0000-4000-8000-000000000051','Second hall','physical','UTC','active','f3430000-0000-4000-8000-000000000001'),
  ('f3430000-0000-4000-8000-000000000052','Consumer hall','physical','UTC','active','f3430000-0000-4000-8000-000000000002');
INSERT INTO entity_refs(id,site_id,kind) VALUES
  ('f3430000-0000-4000-8000-000000000053','f3430000-0000-4000-8000-000000000050','site'),('f3430000-0000-4000-8000-000000000054','f3430000-0000-4000-8000-000000000051','site'),('f3430000-0000-4000-8000-000000000055','f3430000-0000-4000-8000-000000000052','site');

-- Actor 5 is signed in but has no active organizational assignment.
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f3430000-0000-4000-8000-000000000080','f3430000-0000-4000-8000-000000000005','f3430000-0000-4000-8000-000000000008','f3430000-0000-4000-8000-000000000006','infinity'),
  ('f3430000-0000-4000-8000-000000000081','f3430000-0000-4000-8000-000000000005','f3430000-0000-4000-8000-000000000008','f3430000-0000-4000-8000-000000000054','infinity'),
  ('f3430000-0000-4000-8000-000000000082','f3430000-0000-4000-8000-000000000004','f3430000-0000-4000-8000-000000000008','f3430000-0000-4000-8000-000000000053','infinity');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3430000-0000-4000-8000-000000000005',true);
DO $$
DECLARE
  accepted record;
BEGIN
  IF EXISTS (SELECT 1 FROM becomuna_auth.actor_workspaces()) THEN
    RAISE EXCEPTION 'pending role fixture already has workspace authority';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.list_my_pending_role_assignments(
    'f3430000-0000-4000-8000-000000000040','fixture-pending-role-5',50,NULL))<>2 THEN
    RAISE EXCEPTION 'own pending roles missing or foreign role exposed';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM becomuna_auth.list_my_pending_role_assignments(
      'f3430000-0000-4000-8000-000000000040','fixture-pending-role-5',1,NULL)
    WHERE assignment_id='f3430000-0000-4000-8000-000000000080' AND organization_id='f3430000-0000-4000-8000-000000000001'
      AND scope_kind='organization' AND scope_id='f3430000-0000-4000-8000-000000000001'
  ) OR NOT EXISTS (
    SELECT 1 FROM becomuna_auth.list_my_pending_role_assignments(
      'f3430000-0000-4000-8000-000000000040','fixture-pending-role-5',1,'f3430000-0000-4000-8000-000000000080')
    WHERE assignment_id='f3430000-0000-4000-8000-000000000081' AND scope_kind='site' AND scope_id='f3430000-0000-4000-8000-000000000051'
  ) THEN
    RAISE EXCEPTION 'pending role keyset or named scope mismatch';
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.list_my_pending_role_assignments(
      'f3430000-0000-4000-8000-000000000036','fixture-pending-role-4',50,NULL);
    RAISE EXCEPTION 'foreign session accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.list_my_pending_role_assignments(
      'f3430000-0000-4000-8000-000000000040','incorrect-digest',50,NULL);
    RAISE EXCEPTION 'invalid credential accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.accept_role_assignment(
      'f3430000-0000-4000-8000-000000000040','fixture-pending-role-5','f3430000-0000-4000-8000-000000000082');
    RAISE EXCEPTION 'foreign assignment accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  SELECT * INTO STRICT accepted FROM becomuna_auth.accept_role_assignment(
    'f3430000-0000-4000-8000-000000000040','fixture-pending-role-5','f3430000-0000-4000-8000-000000000080');
  IF accepted.assignment_id IS DISTINCT FROM 'f3430000-0000-4000-8000-000000000080'::uuid
     OR accepted.state IS DISTINCT FROM 'active'
     OR (SELECT count(*) FROM becomuna_auth.list_my_pending_role_assignments(
       'f3430000-0000-4000-8000-000000000040','fixture-pending-role-5',50,NULL))<>1 THEN
    RAISE EXCEPTION 'accepted role remained pending or other invitation disappeared';
  END IF;
  -- Acceptance records clock_timestamp(); workspace reads use transaction now().
  -- Verify the effective grant in a fresh transaction after commit.
END $$;
SELECT set_config('becomuna.actor_person_id','f3430000-0000-4000-8000-000000000004',true);
DO $$ BEGIN
  IF (SELECT count(*) FROM becomuna_auth.list_my_pending_role_assignments(
    'f3430000-0000-4000-8000-000000000036','fixture-pending-role-4',50,NULL))<>1
     OR NOT EXISTS (SELECT 1 FROM becomuna_auth.list_my_pending_role_assignments(
       'f3430000-0000-4000-8000-000000000036','fixture-pending-role-4',50,NULL) WHERE assignment_id='f3430000-0000-4000-8000-000000000082') THEN
    RAISE EXCEPTION 'other actor received incorrect invitations';
  END IF;
END $$;
RESET ROLE;
COMMIT;
BEGIN;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3430000-0000-4000-8000-000000000005',true);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.actor_workspaces()
    WHERE organization_id='f3430000-0000-4000-8000-000000000001' AND permission_code='manage_organization') THEN
    RAISE EXCEPTION 'accepted role not reflected in workspace';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.list_my_pending_role_assignments(
    'f3430000-0000-4000-8000-000000000040','fixture-pending-role-5',50,NULL))<>1 THEN
    RAISE EXCEPTION 'pending invitation readback changed across commit';
  END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'Self pending roles, scoped acceptance and readback passed' AS evidence;
