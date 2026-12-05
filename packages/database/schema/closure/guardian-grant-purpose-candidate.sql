-- V1 guardian authority must be purpose-bound; unsupported guardian-grant permissions fail closed.
-- Preserve existing dedicated read/registration/purchase/conference policies; guardian authority alone
-- is not staff grading, finance, physical presence recording or attendance-writing authority.
CREATE OR REPLACE FUNCTION becomuna_auth.effective_grant(p_subject uuid, p_operation uuid, p_deployment uuid, p_class uuid, p_permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
 SELECT EXISTS(
   SELECT 1 FROM individual_access_grants g
   JOIN role_assignments ra ON ra.id=g.role_assignment_id AND ra.person_id=g.grantee_id
   JOIN role_permissions rp ON rp.role_id=ra.role_id AND rp.permission_id=g.permission_id
   JOIN permissions perm ON perm.id=g.permission_id
   WHERE g.subject_id=p_subject AND g.grantee_id=becomuna_auth.actor() AND perm.code=p_permission
     AND g.revoked_at IS NULL AND g.valid_from<=now() AND g.valid_to>now()
     AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
     AND becomuna_auth.scope_matches(g.scope_id,p_operation,p_deployment,p_class)
     AND becomuna_auth.scope_matches(ra.scope_id,p_operation,p_deployment,p_class)
     AND (
       (g.basis='consent' AND EXISTS(SELECT 1 FROM consents c JOIN consent_scopes cs ON cs.id=c.consent_scope_id
         WHERE c.id=g.consent_id AND c.subject_id=g.subject_id AND c.purpose=g.purpose AND cs.purpose=g.purpose
           AND c.is_current AND c.decision='granted' AND c.recorded_at<=now() AND (c.expires_at IS NULL OR c.expires_at>now())
           AND cs.controller_id=(SELECT operator_id FROM operations WHERE id=p_operation)
           AND (cs.recipient_id IS NULL OR cs.recipient_id=(SELECT operator_id FROM operations WHERE id=p_operation))
           AND (cs.scope_id IS NULL OR becomuna_auth.scope_matches(cs.scope_id,p_operation,p_deployment,p_class))))
       OR (g.basis='guardian_authority' AND EXISTS(SELECT 1 FROM guardian_authorities ga
         WHERE ga.id=g.guardian_authority_id AND ga.guardian_id=g.grantee_id AND ga.dependent_id=g.subject_id
           AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.revoked_at IS NULL
           AND CASE perm.code
             WHEN 'read_learner' THEN g.purpose='instruction' AND ga.scope @> '{"instruction":true}'::jsonb
             WHEN 'read_gradebook' THEN g.purpose='learning' AND ga.scope @> '{"gradebook":true}'::jsonb
             WHEN 'read_attendance' THEN ga.scope @> '{"attendance":true}'::jsonb
             WHEN 'read_enrollment' THEN ga.scope @> '{"enrollment":true}'::jsonb
             WHEN 'write_enrollment' THEN ga.scope @> '{"enrollment":true}'::jsonb
             WHEN 'read_student_health' THEN ga.scope @> '{"health":true}'::jsonb
             WHEN 'read_student_support' THEN ga.scope @> '{"support":true}'::jsonb
             WHEN 'read_custody_status' THEN ga.scope @> '{"custody":true}'::jsonb
             ELSE false
           END))
       OR (g.basis IN ('statutory','institutional_duty','emergency') AND g.evidence_id IS NOT NULL)
     )
 )
$command$;
