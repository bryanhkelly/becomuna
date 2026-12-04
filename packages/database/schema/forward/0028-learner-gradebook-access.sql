-- Class-scoped, evidence-backed instructional access; no general grant writer.
CREATE FUNCTION becomuna_auth.grant_learner_gradebook_access(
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
  AND code IN ('read_gradebook','write_gradebook');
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
   AND prior.purpose='instructional_gradebook' AND prior.basis='institutional_duty'
   AND prior.evidence_id=p_evidence AND prior.valid_to=p_valid_to
   AND EXISTS (SELECT 1 FROM audit_events a WHERE a.object_id=prior.id
    AND a.action='learner_gradebook_granted'
    AND a.details->>'classEnrollmentId'=p_enrollment::text
    AND a.details->>'attestation'=btrim(p_reason)) THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'learner grant replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 v_now:=clock_timestamp();
 IF p_valid_to<=v_now OR NOT EXISTS (
  SELECT 1 FROM class_enrollments x JOIN classes c ON c.id=x.class_id
   JOIN deployments d ON d.id=x.deployment_id JOIN enrollments e ON e.id=x.enrollment_id
  WHERE x.id=ce.id AND x.state='active' AND c.state='active'
   AND d.state='active' AND e.state='active'
   AND x.starts_at<=v_now AND e.starts_at<=v_now
   AND (c.starts_at IS NULL OR c.starts_at<=v_now)
   AND (d.starts_at IS NULL OR d.starts_at<=v_now)
   AND (x.ends_at IS NULL OR x.ends_at>=p_valid_to)
   AND (e.ends_at IS NULL OR e.ends_at>=p_valid_to)
   AND (c.ends_at IS NULL OR c.ends_at>=p_valid_to)
   AND (d.ends_at IS NULL OR d.ends_at>=p_valid_to)
 ) THEN RAISE EXCEPTION 'learner grant interval unavailable' USING ERRCODE='check_violation'; END IF;
 IF NOT EXISTS (
  SELECT 1 FROM role_assignments ra JOIN role_permissions rp ON rp.role_id=ra.role_id
   JOIN roles r ON r.id=ra.role_id JOIN persons p ON p.id=ra.person_id
  WHERE ra.id=p_role_assignment AND ra.person_id=p_grantee AND p.status='active'
   AND r.code='teacher' AND rp.permission_id=v_permission AND ra.revoked_at IS NULL
   AND ra.valid_from<=v_now AND (ra.valid_to IS NULL OR ra.valid_to>=p_valid_to)
   AND becomuna_auth.scope_covers(ra.scope_id,v_class_ref)
 ) OR NOT EXISTS (
  SELECT 1 FROM class_staff_assignments ca
  WHERE ca.class_id=ce.class_id AND ca.person_id=p_grantee
   AND ca.role IN ('teacher','instructor','grader') AND ca.valid_from<=v_now
   AND (ca.valid_to IS NULL OR ca.valid_to>=p_valid_to)
 ) OR NOT EXISTS (
  SELECT 1 FROM staff_assignments sa WHERE sa.operation_id=p_operation AND sa.person_id=p_grantee
   AND sa.role IN ('teacher','instructor','grader') AND sa.valid_from<=v_now
   AND (sa.valid_to IS NULL OR sa.valid_to>=p_valid_to)
 ) THEN RAISE EXCEPTION 'learner grant not authorized' USING ERRCODE='insufficient_privilege'; END IF;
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
  'instructional_gradebook','institutional_duty',p_evidence,v_now,p_valid_to);
 INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),v_actor,v_class_ref,'learner_gradebook_granted','individual_access_grant',p_grant,
  v_now,jsonb_build_object('classEnrollmentId',ce.id,'granteeId',p_grantee,'permission',p_permission,
  'evidenceId',p_evidence,'attestation',btrim(p_reason),'validTo',p_valid_to),p_session);
 RETURN p_grant;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.grant_learner_gradebook_access(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,timestamptz,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.grant_learner_gradebook_access(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,timestamptz,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.revoke_learner_gradebook_access(
 p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_grant uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; g individual_access_grants%ROWTYPE;
BEGIN
 v_actor:=becomuna_auth.require_staff_placement_manager(p_session,p_digest,p_organization,p_operation);
 SELECT a.* INTO g FROM individual_access_grants a JOIN entity_refs er ON er.id=a.scope_id
  JOIN classes c ON c.id=er.class_id JOIN deployments d ON d.id=c.deployment_id
 WHERE a.id=p_grant AND d.operation_id=p_operation AND a.purpose='instructional_gradebook'
  AND a.basis='institutional_duty' FOR UPDATE OF a;
 IF NOT FOUND THEN RAISE EXCEPTION 'learner grant not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN
  RAISE EXCEPTION 'revocation reason required' USING ERRCODE='check_violation';
 END IF;
 IF g.revoked_at IS NOT NULL THEN
  IF g.revoked_by=v_actor AND EXISTS(SELECT 1 FROM audit_events a
   WHERE a.object_id=g.id AND a.action='learner_gradebook_revoked'
   AND a.details->>'reason'=btrim(p_reason)) THEN RETURN g.id; END IF;
  RAISE EXCEPTION 'learner grant already revoked' USING ERRCODE='unique_violation';
 END IF;
 UPDATE individual_access_grants SET revoked_at=clock_timestamp(),revoked_by=v_actor WHERE id=g.id;
 INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),v_actor,g.scope_id,'learner_gradebook_revoked','individual_access_grant',g.id,
  clock_timestamp(),jsonb_build_object('reason',btrim(p_reason)),p_session);
 RETURN g.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_learner_gradebook_access(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_learner_gradebook_access(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;
