-- Candidate acceptance. Disposable database only, after canonical migrations
-- and core.sql. Apply study-group-class-lifecycle.sql in the same transaction.
-- Fixture membership is owner-seeded to test read isolation; this does NOT
-- validate a production membership or guardian approval command.
\set ON_ERROR_STOP on
BEGIN;
\ir study-group-class-lifecycle.sql

CREATE TEMP TABLE study_group_fixture(
 kind text PRIMARY KEY, session_id uuid, digest text, actor_id uuid
);
GRANT SELECT ON study_group_fixture TO becomuna_app;

DO $$
DECLARE a uuid; g uuid; s uuid; p uuid; k text;
 teacher uuid:='00000000-0000-4000-8000-00000000000c';
 learner uuid:='00000000-0000-4000-8000-00000000000b';
 c uuid:='00000000-0000-4000-8000-000000000010';
 scope_id uuid; role_id uuid:=gen_random_uuid(); perm uuid;
BEGIN
 -- Extend the core fixture window for clock-independent acceptance.
 UPDATE deployments SET starts_at=now()-interval '1 day',ends_at=now()+interval '30 days'
 WHERE id='00000000-0000-4000-8000-000000000009';
 UPDATE classes SET starts_at=now()-interval '1 day',ends_at=now()+interval '30 days'
 WHERE id=c;
 UPDATE enrollments SET starts_at=now()-interval '1 day',ends_at=NULL
 WHERE id='00000000-0000-4000-8000-000000000011';
 UPDATE class_enrollments SET starts_at=now()-interval '1 day',ends_at=NULL
 WHERE id='00000000-0000-4000-8000-000000000012';
 SELECT id INTO scope_id FROM entity_refs WHERE class_id=c AND kind='class' LIMIT 1;
 IF scope_id IS NULL THEN
  scope_id:=gen_random_uuid(); INSERT INTO entity_refs(id,class_id,kind) VALUES(scope_id,c,'class');
 END IF;
 INSERT INTO roles(id,code,name) VALUES(role_id,'study_group_fixture_'||role_id,'Study group fixture');
 INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),'manage_delivery') ON CONFLICT(code) DO NOTHING;
 SELECT id INTO perm FROM permissions WHERE code='manage_delivery';
 INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_id,perm);
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES(gen_random_uuid(),teacher,role_id,scope_id,now()-interval '1 hour');
 IF NOT EXISTS(SELECT 1 FROM class_staff_assignments WHERE class_id=c AND person_id=teacher
  AND role IN ('teacher','instructor','facilitator') AND valid_from<=now() AND (valid_to IS NULL OR valid_to>now())) THEN
  INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES(gen_random_uuid(),c,teacher,'teacher',now()-interval '1 hour');
 END IF;
 FOR k,p IN SELECT * FROM (VALUES ('teacher',teacher),('learner',learner),
  ('unrelated','00000000-0000-4000-8000-00000000000e'::uuid)) f LOOP
  a:=gen_random_uuid();g:=gen_random_uuid();s:=gen_random_uuid();
  INSERT INTO accounts(id,status) VALUES(a,'active');
  INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES(g,a,p,'self',now()-interval '1 hour');
  INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES(s,a,'study-group-fixture-'||s,now()+interval '1 hour',p,g,now()-interval '1 minute',now(),'password');
  INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES(gen_random_uuid(),s,a,p,g,'self','self',now()-interval '1 minute');
  INSERT INTO study_group_fixture VALUES(k,s,'study-group-fixture-'||s,p);
 END LOOP;
END $$;

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.workspace_organization_id','00000000-0000-4000-8000-000000000001',true);
SELECT set_config('becomuna.workspace_operation_ids','00000000-0000-4000-8000-000000000004',true);
SELECT set_config('becomuna.workspace_organization_wide','false',true);
DO $$
DECLARE f record; c uuid:='00000000-0000-4000-8000-000000000010';
 grp uuid:='d1000000-0000-4000-8000-000000000001'; ev uuid:='d1000000-0000-4000-8000-000000000002';
BEGIN
 SELECT * INTO f FROM study_group_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF becomuna_auth.create_class_study_group(f.session_id,f.digest,c,grp,ev,'AI practice')<>grp THEN
  RAISE EXCEPTION 'missing creation receipt'; END IF;
 PERFORM becomuna_auth.create_class_study_group(f.session_id,f.digest,c,grp,ev,'AI practice');
 BEGIN
  PERFORM becomuna_auth.create_class_study_group(f.session_id,f.digest,c,grp,ev,'Different title');
  RAISE EXCEPTION 'changed replay accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_class_study_groups(f.session_id,f.digest,c)
  WHERE group_id=grp AND state='active' AND can_manage AND own_member_id IS NULL) THEN
  RAISE EXCEPTION 'staff projection missing'; END IF;
 BEGIN
  PERFORM becomuna_auth.list_class_study_groups(f.session_id,'wrong',c);
  RAISE EXCEPTION 'invalid session accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- A valid teacher credential cannot escape the selected organization.
 PERFORM set_config('becomuna.workspace_organization_id','00000000-0000-4000-8000-000000000002',true);
 BEGIN
  PERFORM becomuna_auth.list_class_study_groups(f.session_id,f.digest,c);
  RAISE EXCEPTION 'wrong workspace accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('becomuna.workspace_organization_id','00000000-0000-4000-8000-000000000001',true);
 SELECT * INTO f FROM study_group_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_class_study_groups(f.session_id,f.digest,c) WHERE group_id=grp) THEN
  RAISE EXCEPTION 'private group leaked to nonmember'; END IF;
 BEGIN
  PERFORM becomuna_auth.create_class_study_group(f.session_id,f.digest,c,gen_random_uuid(),gen_random_uuid(),'Unauthorized');
  RAISE EXCEPTION 'learner bypassed group creation policy';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO f FROM study_group_fixture WHERE kind='unrelated';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 BEGIN
  PERFORM becomuna_auth.list_class_study_groups(f.session_id,f.digest,c);
  RAISE EXCEPTION 'unrelated person read groups';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- Owner readback and seed a permitted membership for projection verification.
DO $$ BEGIN
 IF (SELECT count(*) FROM domain_events WHERE id='d1000000-0000-4000-8000-000000000002'
  AND event_kind='study_group_created')<>1 THEN RAISE EXCEPTION 'creation did not persist exactly once'; END IF;
 IF NOT EXISTS(SELECT 1 FROM study_groups WHERE id='d1000000-0000-4000-8000-000000000001'
  AND title='AI practice' AND state='active') THEN RAISE EXCEPTION 'missing group'; END IF;
 INSERT INTO study_group_members(id,group_id,class_enrollment_id,class_id)
 VALUES('d1000000-0000-4000-8000-000000000003','d1000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000010');
END $$;

SET LOCAL ROLE becomuna_app;
DO $$
DECLARE f record; c uuid:='00000000-0000-4000-8000-000000000010';
 grp uuid:='d1000000-0000-4000-8000-000000000001'; ev uuid:='d1000000-0000-4000-8000-000000000004';
BEGIN
 SELECT * INTO f FROM study_group_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_class_study_groups(f.session_id,f.digest,c)
 WHERE group_id=grp AND NOT can_manage AND own_member_id='d1000000-0000-4000-8000-000000000003') THEN
  RAISE EXCEPTION 'own membership not visible'; END IF;
 BEGIN
  PERFORM becomuna_auth.close_class_study_group(f.session_id,f.digest,c,grp,ev,'Not allowed');
  RAISE EXCEPTION 'learner closed group';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO f FROM study_group_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.close_class_study_group(f.session_id,f.digest,c,grp,ev,'Finished');
 PERFORM becomuna_auth.close_class_study_group(f.session_id,f.digest,c,grp,ev,'Finished');
 BEGIN
  PERFORM becomuna_auth.close_class_study_group(f.session_id,f.digest,c,grp,ev,'Different reason');
  RAISE EXCEPTION 'closure replay mismatch accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_class_study_groups(f.session_id,f.digest,c)
 WHERE group_id=grp AND state='closed') THEN RAISE EXCEPTION 'closure projection missing'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM study_groups WHERE id='d1000000-0000-4000-8000-000000000001' AND state='closed')
 OR NOT EXISTS(SELECT 1 FROM study_group_members WHERE id='d1000000-0000-4000-8000-000000000003')
 OR (SELECT count(*) FROM domain_events WHERE id='d1000000-0000-4000-8000-000000000004'
 AND event_kind='study_group_closed')<>1 THEN RAISE EXCEPTION 'closure failed persisted readback'; END IF;
END $$;
-- Session revocation is enforced even when actor and workspace remain valid.
UPDATE auth_sessions SET revoked_at=now()
WHERE id=(SELECT session_id FROM study_group_fixture WHERE kind='teacher');
SET LOCAL ROLE becomuna_app;
DO $$
DECLARE f record;
BEGIN
 SELECT * INTO f FROM study_group_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 BEGIN
  PERFORM becomuna_auth.list_class_study_groups(f.session_id,f.digest,'00000000-0000-4000-8000-000000000010');
  RAISE EXCEPTION 'revoked session read groups';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
