-- Unallocated extension of the existing identity/organization role and individual
-- grant lifecycle. Apply after the Class award lifecycle and after owner allocation.
-- Dedicated operation-scoped responsibilities must be assigned by a separate
-- authorized manager; recipient access is separately evidence-backed and revocable.
CREATE OR REPLACE FUNCTION becomuna_auth.staff_role(p_code text, p_scope_kind text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE role_id uuid;
BEGIN
  -- Separate delegated award duties, never implicitly widen existing staff roles.
  IF p_code IN ('credential_author','credential_approver','credential_issuer','credential_revoker') THEN
    IF p_scope_kind IS DISTINCT FROM 'operation' THEN
      RAISE EXCEPTION 'credential responsibility requires operation scope' USING ERRCODE='check_violation';
    END IF;
    role_id:=becomuna_auth.ensure_role(p_code,CASE p_code
      WHEN 'credential_author' THEN 'Credential author'
      WHEN 'credential_approver' THEN 'Credential approver'
      WHEN 'credential_issuer' THEN 'Credential issuer'
      ELSE 'Credential revoker' END);
    PERFORM becomuna_auth.ensure_role_permission(role_id,CASE p_code
      WHEN 'credential_author' THEN 'author_learning_credential'
      WHEN 'credential_approver' THEN 'approve_learning_credential'
      WHEN 'credential_issuer' THEN 'issue_learning_credential'
      ELSE 'revoke_learning_credential' END);
    RETURN role_id;
  END IF;
  IF p_code = 'organization_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('organization_administrator', 'Organization administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    RETURN role_id;
  END IF;
  IF p_code = 'partner_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('partner_administrator', 'Partner administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'coordinate_partner');
    RETURN role_id;
  END IF;
  IF p_code = 'registrar' THEN
    IF p_scope_kind NOT IN ('organization', 'operation', 'site', 'network') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('registrar', 'Registrar');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_enrollment');
    RETURN role_id;
  END IF;
  IF p_code = 'site_leader' THEN
    IF p_scope_kind IS DISTINCT FROM 'site' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('site_leader', 'Site leader');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    RETURN role_id;
  END IF;
  IF p_code = 'room_facilitator' THEN
    IF p_scope_kind NOT IN ('operation', 'site') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('room_facilitator', 'Room facilitator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'facilitate_room');
    RETURN role_id;
  END IF;
  IF p_code = 'teacher' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    SELECT id INTO role_id FROM roles WHERE code = 'teacher';
    IF role_id IS NULL THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    RETURN role_id;
  END IF;
  IF p_code = 'learner' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('learner', 'Learner');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_learner');
    RETURN role_id;
  END IF;
  IF p_code = 'guardian' THEN
    IF p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('guardian', 'Guardian');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'guardian_relationship');
    RETURN role_id;
  END IF;
  RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.assign_role(
  p_session uuid,
  p_digest text,
  p_assignment uuid,
  p_organization uuid,
  p_person uuid,
  p_role_code text,
  p_scope_kind text,
  p_scope_id uuid
) RETURNS TABLE (
  assignment_id uuid,
  person_id uuid,
  role_code text,
  scope_kind text,
  scope_id uuid,
  state text,
  valid_from timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing role_assignments%ROWTYPE;
  role_id uuid;
  scope_ref uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_assignment IS NULL OR p_role_code NOT IN (
    'teacher', 'registrar', 'organization_administrator', 'partner_administrator',
    'room_facilitator', 'site_leader', 'learner', 'guardian',
    'credential_author','credential_approver','credential_issuer','credential_revoker'
  ) THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_role_code IN ('credential_author','credential_approver','credential_issuer','credential_revoker')
     AND p_person=becomuna_auth.actor() THEN
    RAISE EXCEPTION 'independent credential role assignment required' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM persons WHERE id = p_person AND status = 'active') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  scope_ref := becomuna_auth.resolve_scope_ref(p_organization, p_scope_kind, p_scope_id);
  IF NOT becomuna_auth.actor_covers(scope_ref, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  role_id := becomuna_auth.staff_role(p_role_code, p_scope_kind);
  SELECT * INTO existing FROM role_assignments WHERE role_assignments.id = p_assignment;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM p_person OR existing.role_id IS DISTINCT FROM role_id
       OR existing.scope_id IS DISTINCT FROM scope_ref THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from)
    VALUES (p_assignment, p_person, role_id, scope_ref, clock_timestamp());
    existing.valid_from := clock_timestamp();
    existing.revoked_at := NULL;
  END IF;
  assignment_id := p_assignment;
  person_id := p_person;
  role_code := p_role_code;
  scope_kind := p_scope_kind;
  scope_id := p_scope_id;
  state := CASE WHEN existing.revoked_at IS NOT NULL THEN 'revoked' ELSE 'active' END;
  valid_from := COALESCE(existing.valid_from, clock_timestamp());
  RETURN NEXT;
END $$;

CREATE FUNCTION becomuna_auth.grant_learner_credential_access(
 p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_grant uuid,
 p_enrollment uuid,p_grantee uuid,p_role_assignment uuid,p_permission text,
 p_evidence uuid,p_valid_to timestamptz,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; ce class_enrollments%ROWTYPE; v_class_ref uuid;
 v_permission uuid; prior individual_access_grants%ROWTYPE; v_now timestamptz;
BEGIN
 -- The same operation management authority and serialization boundary as staffing.
 v_actor:=becomuna_auth.require_staff_placement_manager(p_session,p_digest,p_organization,p_operation);
 SELECT * INTO ce FROM class_enrollments WHERE id=p_enrollment AND operation_id=p_operation;
 IF ce.id IS NULL OR p_grantee IS NULL OR p_grantee=v_actor OR p_grantee=ce.person_id THEN
  RAISE EXCEPTION 'learner grant not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 v_class_ref:=becomuna_auth.resolve_scope_ref(p_organization,'class',ce.class_id);
 SELECT id INTO v_permission FROM permissions WHERE code=p_permission
  AND code IN ('issue_learning_credential','revoke_learning_credential');
 IF p_grant IS NULL OR v_permission IS NULL OR p_reason IS NULL
  OR length(btrim(p_reason)) NOT BETWEEN 20 AND 1000
  OR p_valid_to IS NULL OR NOT isfinite(p_valid_to) THEN
  RAISE EXCEPTION 'learner grant declaration invalid' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM individual_access_grants WHERE id=p_grant;
 IF FOUND THEN
  IF prior.scope_id IS DISTINCT FROM v_class_ref OR prior.granted_by IS DISTINCT FROM v_actor THEN
   RAISE EXCEPTION 'learner grant not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF prior.subject_id=ce.person_id AND prior.grantee_id=p_grantee
   AND prior.role_assignment_id=p_role_assignment AND prior.permission_id=v_permission
   AND prior.purpose='credential_administration' AND prior.basis='institutional_duty'
   AND prior.evidence_id=p_evidence AND prior.valid_to=p_valid_to
   AND EXISTS (SELECT 1 FROM audit_events a WHERE a.object_id=prior.id
    AND a.action='learner_credential_granted'
    AND a.details->>'classEnrollmentId'=p_enrollment::text
    AND a.details->>'attestation'=btrim(p_reason)) THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'learner grant replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 v_now:=clock_timestamp();
 -- Awards may be issued or withdrawn after completion; do not expire authority
 -- merely because the instructional placement ended. Bound it to the explicit
 -- role interval, evidence and a maximum one-year administrative interval.
 IF p_valid_to<=v_now OR p_valid_to>v_now+interval '365 days'
 OR ce.state NOT IN ('active','completed') THEN
   RAISE EXCEPTION 'learner credential grant interval unavailable' USING ERRCODE='check_violation';
 END IF;
 IF NOT EXISTS (
  SELECT 1 FROM role_assignments ra JOIN role_permissions rp ON rp.role_id=ra.role_id
   JOIN roles r ON r.id=ra.role_id JOIN persons p ON p.id=ra.person_id
  WHERE ra.id=p_role_assignment AND ra.person_id=p_grantee AND p.status='active'
   AND r.code=CASE p_permission WHEN 'issue_learning_credential' THEN 'credential_issuer' ELSE 'credential_revoker' END
   AND rp.permission_id=v_permission AND ra.revoked_at IS NULL
   AND ra.valid_from<=v_now AND (ra.valid_to IS NULL OR ra.valid_to>=p_valid_to)
   AND becomuna_auth.scope_covers(ra.scope_id,v_class_ref)
 ) THEN RAISE EXCEPTION 'learner credential grant not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 -- The manager explicitly attests institutional duty against a verified, restricted,
 -- immutable document version from this operation; a caller-supplied UUID alone is insufficient.
 IF NOT EXISTS (
  SELECT 1 FROM document_versions dv JOIN documents d ON d.id=dv.document_id
   JOIN file_upload_intents u ON u.activated_asset_id=dv.asset_id
   JOIN assets a ON a.id=dv.asset_id
  WHERE dv.id=p_evidence AND d.owner_id=p_organization AND d.classification='restricted'
   AND a.owner_id=p_organization AND a.digest=dv.digest AND u.sha256=dv.digest
   AND u.organization_id=p_organization AND u.operation_id=p_operation
   AND u.state='verified' AND u.verified_at IS NOT NULL AND u.activated_at IS NOT NULL
   AND u.scan_reference IS NOT NULL AND u.recipient_id IS NULL AND u.assignment_revision_id IS NULL
 ) THEN RAISE EXCEPTION 'learner grant evidence unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,
  permission_id,granted_by,purpose,basis,evidence_id,valid_from,valid_to)
 VALUES(p_grant,ce.person_id,p_grantee,v_class_ref,p_role_assignment,v_permission,v_actor,
  'credential_administration','institutional_duty',p_evidence,v_now,p_valid_to);
 INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),v_actor,v_class_ref,'learner_credential_granted','individual_access_grant',p_grant,
  v_now,jsonb_build_object('classEnrollmentId',ce.id,'granteeId',p_grantee,'permission',p_permission,
  'evidenceId',p_evidence,'attestation',btrim(p_reason),'validTo',p_valid_to),p_session);
 RETURN p_grant;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.grant_learner_credential_access(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,timestamptz,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.grant_learner_credential_access(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,timestamptz,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.revoke_learner_credential_access(
 p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_grant uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; g individual_access_grants%ROWTYPE;
BEGIN
 v_actor:=becomuna_auth.require_staff_placement_manager(p_session,p_digest,p_organization,p_operation);
 SELECT a.* INTO g FROM individual_access_grants a JOIN entity_refs er ON er.id=a.scope_id
  JOIN classes c ON c.id=er.class_id JOIN deployments d ON d.id=c.deployment_id
 WHERE a.id=p_grant AND d.operation_id=p_operation AND a.purpose='credential_administration'
  AND a.basis='institutional_duty' FOR UPDATE OF a;
 IF NOT FOUND THEN RAISE EXCEPTION 'learner grant not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN
  RAISE EXCEPTION 'revocation reason required' USING ERRCODE='check_violation';
 END IF;
 IF g.revoked_at IS NOT NULL THEN
  IF g.revoked_by=v_actor AND EXISTS(SELECT 1 FROM audit_events a
   WHERE a.object_id=g.id AND a.action='learner_credential_revoked'
   AND a.details->>'reason'=btrim(p_reason)) THEN RETURN g.id; END IF;
  RAISE EXCEPTION 'learner grant already revoked' USING ERRCODE='unique_violation';
 END IF;
 UPDATE individual_access_grants SET revoked_at=clock_timestamp(),revoked_by=v_actor WHERE id=g.id;
 INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),v_actor,g.scope_id,'learner_credential_revoked','individual_access_grant',g.id,
  clock_timestamp(),jsonb_build_object('reason',btrim(p_reason)),p_session);
 RETURN g.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_learner_credential_access(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_learner_credential_access(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;

-- Manager-only readback of the same grants, including revoked/expired history.
-- This read deliberately does not call the mutating staff placement lock helper.
CREATE FUNCTION becomuna_auth.list_learner_credential_grants(
 p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_limit integer,p_after uuid
) RETURNS TABLE(grant_id uuid,learner_id uuid,learner_name text,grantee_id uuid,grantee_name text,
 class_id uuid,class_title text,permission text,role_assignment_id uuid,evidence_version_id uuid,
 valid_from timestamptz,valid_to timestamptz,revoked_at timestamptz,state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_workspace_operation(p_operation);
 IF NOT EXISTS(SELECT 1 FROM public.operations o JOIN public.entity_refs er
   ON er.operation_id=o.id AND er.kind='operation'
   WHERE o.id=p_operation AND o.operator_id=p_organization AND o.status='active'
    AND becomuna_auth.actor_covers(er.id,'manage_organization')) THEN
   RAISE EXCEPTION 'credential grant management unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 RETURN QUERY SELECT g.id,g.subject_id,concat_ws(' ',learner.given_name,learner.family_name),
  g.grantee_id,concat_ws(' ',grantee.given_name,grantee.family_name),c.id,c.title,perm.code,
  g.role_assignment_id,g.evidence_id,g.valid_from,g.valid_to,g.revoked_at,
  CASE WHEN g.revoked_at IS NOT NULL OR ra.revoked_at IS NOT NULL THEN 'revoked'
       WHEN g.valid_to<=transaction_timestamp() OR ra.valid_to<=transaction_timestamp() THEN 'expired'
       WHEN g.valid_from>transaction_timestamp() OR ra.valid_from>transaction_timestamp() THEN 'pending'
       WHEN grantee.status<>'active' OR NOT EXISTS(SELECT 1 FROM public.role_permissions rp
          WHERE rp.role_id=ra.role_id AND rp.permission_id=g.permission_id) THEN 'inactive'
       ELSE 'active' END
 FROM public.individual_access_grants g
 JOIN public.entity_refs er ON er.id=g.scope_id AND er.kind='class'
 JOIN public.classes c ON c.id=er.class_id
 JOIN public.deployments d ON d.id=c.deployment_id
 JOIN public.permissions perm ON perm.id=g.permission_id
 JOIN public.role_assignments ra ON ra.id=g.role_assignment_id
 JOIN public.persons learner ON learner.id=g.subject_id
 JOIN public.persons grantee ON grantee.id=g.grantee_id
 WHERE d.operation_id=p_operation AND g.purpose='credential_administration'
  AND g.basis='institutional_duty' AND perm.code IN ('issue_learning_credential','revoke_learning_credential')
  AND (p_after IS NULL OR g.id>p_after)
 ORDER BY g.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.list_learner_credential_grants(uuid,text,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_learner_credential_grants(uuid,text,uuid,uuid,integer,uuid) TO becomuna_app;
