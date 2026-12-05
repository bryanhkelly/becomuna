-- Study Groups membership candidate acceptance, disposable database only.
\set ON_ERROR_STOP on
BEGIN;
\ir study-group-class-lifecycle.sql
\ir study-group-membership-lifecycle.sql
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
  ('unrelated','00000000-0000-4000-8000-00000000000e'::uuid),('second','00000000-0000-4000-8000-000000000014'::uuid)) f LOOP
  a:=gen_random_uuid();g:=gen_random_uuid();s:=gen_random_uuid();
  INSERT INTO accounts(id,status) VALUES(a,'active');
  INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES(g,a,p,'self',now()-interval '1 hour');
  INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES(s,a,'study-group-fixture-'||s,now()+interval '1 hour',p,g,now()-interval '1 minute',now(),'password');
  INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES(gen_random_uuid(),s,a,p,g,'self','self',now()-interval '1 minute');
  INSERT INTO study_group_fixture VALUES(k,s,'study-group-fixture-'||s,p);
 END LOOP;
 UPDATE person_operation_profiles SET birth_date=NULL
 WHERE person_id=learner AND operation_id='00000000-0000-4000-8000-000000000004';
 UPDATE enrollments SET starts_at=now()-interval '1 day',ends_at=NULL
 WHERE id='00000000-0000-4000-8000-000000000018';
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
 VALUES('d2000000-0000-4000-8000-000000000008',c,'00000000-0000-4000-8000-000000000018',
 '00000000-0000-4000-8000-000000000014','active','noncredit',now()-interval '1 hour',
 '00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000004');
 INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
 VALUES(gen_random_uuid(),'00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000004','Bea','2000-01-01')
 ON CONFLICT(person_id,operation_id) DO UPDATE SET birth_date=excluded.birth_date;
END $$;


SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.workspace_organization_id','00000000-0000-4000-8000-000000000001',true);
SELECT set_config('becomuna.workspace_operation_ids','00000000-0000-4000-8000-000000000004',true);
SELECT set_config('becomuna.workspace_organization_wide','false',true);

DO $$
DECLARE f record; c uuid:='00000000-0000-4000-8000-000000000010';
 grp uuid:='d2000000-0000-4000-8000-000000000001';
 e1 uuid:='00000000-0000-4000-8000-000000000012';
 e2 uuid:='d2000000-0000-4000-8000-000000000008';
 m1 uuid:='d2000000-0000-4000-8000-000000000003';
 m2 uuid:='d2000000-0000-4000-8000-000000000004';
 invite1 uuid:='d2000000-0000-4000-8000-000000000005';
BEGIN
 SELECT * INTO f FROM study_group_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.create_class_study_group(f.session_id,f.digest,c,grp,'d2000000-0000-4000-8000-000000000002','Membership practice');
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,c,grp,e1,m1,invite1,'invite');
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,c,grp,e1,m1,invite1,'invite');
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,c,grp,e2,m2,gen_random_uuid(),'invite');
 IF (SELECT count(*) FROM becomuna_auth.list_study_group_memberships(f.session_id,f.digest,c,grp))<>2 THEN
  RAISE EXCEPTION 'staff roster incomplete'; END IF;
 SELECT * INTO f FROM study_group_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 IF (SELECT count(*) FROM becomuna_auth.list_my_study_group_invitations(f.session_id,f.digest,c) WHERE group_id=grp AND member_id=m1)<>1
 OR (SELECT count(*) FROM becomuna_auth.list_study_group_memberships(f.session_id,f.digest,c,grp))<>1
 OR EXISTS(SELECT 1 FROM becomuna_auth.list_class_study_groups(f.session_id,f.digest,c) WHERE group_id=grp)
 THEN RAISE EXCEPTION 'invitation privacy or membership boundary failed'; END IF;
 BEGIN
  PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,c,grp,e2,m2,gen_random_uuid(),'accept');
  RAISE EXCEPTION 'learner accepted another learner invitation';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,c,grp,e1,m1,gen_random_uuid(),'accept');
  RAISE EXCEPTION 'unknown-age learner accepted without guardian permission';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
-- Owner-only fixtures simulate a verified adult profile and a single-seat group.
UPDATE person_operation_profiles SET birth_date='2000-01-01'
WHERE person_id='00000000-0000-4000-8000-00000000000b'
 AND operation_id='00000000-0000-4000-8000-000000000004';
UPDATE study_groups SET capacity=1 WHERE id='d2000000-0000-4000-8000-000000000001';
SET LOCAL ROLE becomuna_app;
DO $$
DECLARE f record; c uuid:='00000000-0000-4000-8000-000000000010';
 grp uuid:='d2000000-0000-4000-8000-000000000001';
 e1 uuid:='00000000-0000-4000-8000-000000000012';
 e2 uuid:='d2000000-0000-4000-8000-000000000008';
 m1 uuid:='d2000000-0000-4000-8000-000000000003';
 m2 uuid:='d2000000-0000-4000-8000-000000000004';
 accept1 uuid:='d2000000-0000-4000-8000-000000000006';
 leave1 uuid:='d2000000-0000-4000-8000-000000000007';
BEGIN
 SELECT * INTO f FROM study_group_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,c,grp,e1,m1,accept1,'accept');
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,c,grp,e1,m1,accept1,'accept');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_class_study_groups(f.session_id,f.digest,c) WHERE group_id=grp AND own_member_id=m1)
 THEN RAISE EXCEPTION 'accepted member cannot see group'; END IF;
 SELECT * INTO f FROM study_group_fixture WHERE kind='second';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 BEGIN
  PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,c,grp,e2,m2,gen_random_uuid(),'accept');
  RAISE EXCEPTION 'capacity exceeded';
 EXCEPTION WHEN check_violation THEN NULL; END;
 SELECT * INTO f FROM study_group_fixture WHERE kind='learner';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,c,grp,e1,m1,leave1,'leave');
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,c,grp,e1,m1,leave1,'leave');
 IF EXISTS(SELECT 1 FROM becomuna_auth.list_class_study_groups(f.session_id,f.digest,c) WHERE group_id=grp)
 THEN RAISE EXCEPTION 'departed membership still sees group'; END IF;
 SELECT * INTO f FROM study_group_fixture WHERE kind='second';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,c,grp,e2,m2,gen_random_uuid(),'accept');
 SELECT * INTO f FROM study_group_fixture WHERE kind='teacher';
 PERFORM set_config('becomuna.actor_person_id',f.actor_id::text,true);
 PERFORM becomuna_auth.study_group_membership_action(f.session_id,f.digest,c,grp,e2,m2,gen_random_uuid(),'revoke');
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM study_group_members WHERE group_id='d2000000-0000-4000-8000-000000000001')<>2
 OR NOT EXISTS(SELECT 1 FROM study_group_members WHERE id='d2000000-0000-4000-8000-000000000003' AND state='left')
 OR NOT EXISTS(SELECT 1 FROM study_group_members WHERE id='d2000000-0000-4000-8000-000000000004' AND state='revoked')
 OR (SELECT count(*) FROM domain_events WHERE aggregate_type='study_group_member'
 AND aggregate_id IN ('d2000000-0000-4000-8000-000000000003','d2000000-0000-4000-8000-000000000004'))<>6
 THEN RAISE EXCEPTION 'membership lifecycle persistence or replay failed'; END IF;
END $$;
ROLLBACK;
