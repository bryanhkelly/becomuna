-- Canonical 0057 learner credential access grants on the synthetic core
-- fixture: manager authority, attested restricted evidence, replay and
-- revocation. Synthetic file metadata is not object-store evidence. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'credential access acceptance requires a disposable test database';
  END IF;
END $guard$;

-- Owner-only fixture helper: a person holding one operation-scoped role
-- (reused by code) with the given permission, and an authenticated session.
CREATE FUNCTION pg_temp.credential_actor(p_label text, p_role text, p_permission text)
RETURNS TABLE(person_id uuid, session_id uuid, assignment_id uuid) LANGUAGE plpgsql AS $$
DECLARE person uuid:=gen_random_uuid(); acct uuid:=gen_random_uuid(); self_grant uuid:=gen_random_uuid();
 sess uuid:=gen_random_uuid(); assignment uuid:=gen_random_uuid(); role_ref uuid; perm uuid;
BEGIN
 INSERT INTO persons(id,given_name,family_name,status) VALUES(person,'Synthetic',p_label,'active');
 IF p_role IS NOT NULL THEN
  INSERT INTO roles(id,code,name) VALUES(gen_random_uuid(),p_role,p_role) ON CONFLICT ON CONSTRAINT roles_code_key DO NOTHING;
  SELECT r.id INTO STRICT role_ref FROM roles r WHERE r.code=p_role;
  INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),p_permission) ON CONFLICT ON CONSTRAINT permissions_code_key DO NOTHING;
  SELECT p.id INTO STRICT perm FROM permissions p WHERE p.code=p_permission;
  INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_ref,perm) ON CONFLICT DO NOTHING;
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  VALUES(assignment,person,role_ref,'00000000-0000-4000-8000-0000000000a4',now()-interval '1 hour');
 END IF;
 INSERT INTO accounts(id,status) VALUES(acct,'active');
 INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
 VALUES(self_grant,acct,person,'self',now()-interval '1 hour');
 INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,
  authenticated_at,last_activity_at,authentication_method)
 VALUES(sess,acct,p_label,now()+interval '1 hour',person,self_grant,now()-interval '1 minute',now(),'password');
 INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES(gen_random_uuid(),sess,acct,person,self_grant,'self','self',now()-interval '1 minute');
 RETURN QUERY SELECT person,sess,CASE WHEN p_role IS NULL THEN NULL ELSE assignment END;
END $$;

CREATE TEMP TABLE credential_fixture(kind text PRIMARY KEY, person_id uuid, session_id uuid, assignment_id uuid);
INSERT INTO credential_fixture SELECT 'manager',* FROM pg_temp.credential_actor('credential-manager','credential_access_manager','manage_organization');
INSERT INTO credential_fixture SELECT 'issuer',* FROM pg_temp.credential_actor('credential-issuer','credential_issuer','issue_learning_credential');
INSERT INTO credential_fixture SELECT 'outsider',* FROM pg_temp.credential_actor('credential-outsider',NULL,NULL);
-- Verified, activated, restricted organization evidence for the attestation.
INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state)
VALUES('5d000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',
 'synthetic/credential-evidence','application/pdf',repeat('a',64),'restricted');
INSERT INTO file_upload_intents(id,organization_id,operation_id,actor_id,content_type,byte_size,sha256,state,
 expires_at,verified_at,activated_asset_id,scan_provider,scan_reference,activated_at)
SELECT '5d000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000004',person_id,'application/pdf',2048,repeat('a',64),'verified',
 now()+interval '1 hour',now(),'5d000000-0000-4000-8000-000000000001','synthetic-scan','synthetic-clean',now()
FROM credential_fixture WHERE kind='manager';
INSERT INTO documents(id,owner_id,title,classification)
VALUES('5d000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','Synthetic duty evidence','restricted');
INSERT INTO document_versions(id,document_id,revision,asset_id,digest)
VALUES('5d000000-0000-4000-8000-000000000003','5d000000-0000-4000-8000-000000000002',1,
 '5d000000-0000-4000-8000-000000000001',repeat('a',64));
GRANT SELECT ON credential_fixture TO becomuna_app;

SET LOCAL ROLE becomuna_app;
DO $scenario$
DECLARE
 org uuid:='00000000-0000-4000-8000-000000000001';
 op uuid:='00000000-0000-4000-8000-000000000004';
 enrollment uuid:='00000000-0000-4000-8000-000000000012';
 learner uuid:='00000000-0000-4000-8000-00000000000b';
 evidence uuid:='5d000000-0000-4000-8000-000000000003';
 access uuid:='5d000000-0000-4000-8000-000000000010';
 reason text:='Synthetic registrar duty to issue completion awards';
 until timestamptz:=date_trunc('second',now())+interval '90 days';
 mgr record; issuer record; outsider record;
BEGIN
 SELECT * INTO STRICT mgr FROM credential_fixture WHERE kind='manager';
 SELECT * INTO STRICT issuer FROM credential_fixture WHERE kind='issuer';
 SELECT * INTO STRICT outsider FROM credential_fixture WHERE kind='outsider';
 PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
 PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);

 PERFORM set_config('becomuna.actor_person_id',outsider.person_id::text,true);
 BEGIN
  PERFORM becomuna_auth.grant_learner_credential_access(outsider.session_id,'credential-outsider',org,op,access,
   enrollment,issuer.person_id,issuer.assignment_id,'issue_learning_credential',evidence,until,reason);
  RAISE EXCEPTION 'non-manager granted learner credential access';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.list_learner_credential_grants(outsider.session_id,'credential-outsider',org,op,50,NULL);
  RAISE EXCEPTION 'non-manager listed learner credential grants';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 PERFORM set_config('becomuna.actor_person_id',mgr.person_id::text,true);
 BEGIN
  PERFORM becomuna_auth.grant_learner_credential_access(mgr.session_id,'credential-manager',org,op,access,
   enrollment,issuer.person_id,issuer.assignment_id,'issue_learning_credential',evidence,until,'too short');
  RAISE EXCEPTION 'unattested learner grant accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.grant_learner_credential_access(mgr.session_id,'credential-manager',org,op,access,
   enrollment,learner,issuer.assignment_id,'issue_learning_credential',evidence,until,reason);
  RAISE EXCEPTION 'learner granted authority over their own credentials';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.grant_learner_credential_access(mgr.session_id,'credential-manager',org,op,access,
   enrollment,issuer.person_id,issuer.assignment_id,'issue_learning_credential',gen_random_uuid(),until,reason);
  RAISE EXCEPTION 'unverified evidence accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.grant_learner_credential_access(mgr.session_id,'credential-manager',org,op,access,
   enrollment,issuer.person_id,issuer.assignment_id,'revoke_learning_credential',evidence,until,reason);
  RAISE EXCEPTION 'issuer role accepted for revoke authority';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 IF becomuna_auth.grant_learner_credential_access(mgr.session_id,'credential-manager',org,op,access,
   enrollment,issuer.person_id,issuer.assignment_id,'issue_learning_credential',evidence,until,reason)<>access
 OR becomuna_auth.grant_learner_credential_access(mgr.session_id,'credential-manager',org,op,access,
   enrollment,issuer.person_id,issuer.assignment_id,'issue_learning_credential',evidence,until,reason)<>access
 THEN RAISE EXCEPTION 'learner grant receipt mismatch'; END IF;
 BEGIN
  PERFORM becomuna_auth.grant_learner_credential_access(mgr.session_id,'credential-manager',org,op,access,
   enrollment,issuer.person_id,issuer.assignment_id,'issue_learning_credential',evidence,until+interval '1 day',reason);
  RAISE EXCEPTION 'changed learner grant replay accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_learner_credential_grants(mgr.session_id,'credential-manager',org,op,50,NULL) g
   WHERE g.grant_id=access AND g.learner_id=learner AND g.grantee_id=issuer.person_id
     AND g.permission='issue_learning_credential' AND g.evidence_version_id=evidence AND g.revoked_at IS NULL)
 THEN RAISE EXCEPTION 'learner grant not listed'; END IF;

 BEGIN
  PERFORM becomuna_auth.revoke_learner_credential_access(mgr.session_id,'credential-manager',org,op,access,'');
  RAISE EXCEPTION 'reasonless revocation accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF becomuna_auth.revoke_learner_credential_access(mgr.session_id,'credential-manager',org,op,access,'Duty ended')<>access
 OR becomuna_auth.revoke_learner_credential_access(mgr.session_id,'credential-manager',org,op,access,'Duty ended')<>access
 THEN RAISE EXCEPTION 'revocation receipt mismatch'; END IF;
 BEGIN
  PERFORM becomuna_auth.revoke_learner_credential_access(mgr.session_id,'credential-manager',org,op,access,'Different reason');
  RAISE EXCEPTION 'changed revocation replay accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_learner_credential_grants(mgr.session_id,'credential-manager',org,op,50,NULL) g
   WHERE g.grant_id=access AND g.revoked_at IS NOT NULL)
 THEN RAISE EXCEPTION 'revoked learner grant not listed as revoked'; END IF;
END
$scenario$;
RESET ROLE;
DO $verify$ BEGIN
 IF (SELECT count(*) FROM audit_events WHERE object_id='5d000000-0000-4000-8000-000000000010'
   AND action IN ('learner_credential_granted','learner_credential_revoked'))<>2
 THEN RAISE EXCEPTION 'learner grant audit trail incomplete or duplicated'; END IF;
END $verify$;
ROLLBACK;
