-- 0293-workspace-items-by-grant: a person's own items without reading everyone's.
-- The home summary asked, for every application and every student record on the
-- platform, whether this person may see it. It now starts from the person and
-- from the people named in their own access grants, and asks the same question
-- of those only. A grant is still judged by effective_grant and by
-- can_read_student_record, so what a person sees does not change.
-- One function is replaced with the same signature. No rows change.

CREATE OR REPLACE FUNCTION becomuna_auth.actor_workspace_items(p_operation uuid DEFAULT NULL::uuid)
 RETURNS TABLE(section text, item_id uuid, title text, state text, effective_at timestamp with time zone, details jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- What the person was granted about others, found once from their own grants.
  -- It only narrows the search: every record is still decided by the same check.
  WITH granted AS MATERIALIZED (
    SELECT DISTINCT perm.code, g.subject_id, scope.operation_id, scope.organization_id
    FROM individual_access_grants g
    JOIN permissions perm ON perm.id = g.permission_id
    JOIN entity_refs scope ON scope.id = g.scope_id
    WHERE g.grantee_id = becomuna_auth.actor()
      AND perm.code IN ('read_enrollment', 'read_academic_record')
  ), readable_records AS (
    -- One line for each operation of the institution, as before.
    SELECT sr.id AS record_id, op.id AS operation_id
    FROM academic_student_records sr
    JOIN operations op ON op.operator_id = sr.institution_id
    WHERE sr.person_id = becomuna_auth.actor()
      AND (p_operation IS NULL OR op.id = p_operation)
    UNION
    SELECT sr.id, op.id
    FROM granted
    JOIN academic_student_records sr ON sr.person_id = granted.subject_id
    JOIN operations op ON op.operator_id = sr.institution_id
      AND (op.id = granted.operation_id OR op.operator_id = granted.organization_id)
    WHERE granted.code = 'read_academic_record'
      AND (p_operation IS NULL OR op.id = p_operation)
      AND becomuna_auth.can_read_student_record(sr.id, op.id)
  )
  SELECT 'teaching_classes', c.id, c.title, c.state, c.starts_at,
    jsonb_build_object('classId', c.id, 'deliveryMode', c.delivery_mode)
  FROM class_staff_assignments assignment
  JOIN classes c ON c.id = assignment.class_id
  JOIN deployments d ON d.id = c.deployment_id
  WHERE assignment.person_id = becomuna_auth.actor()
    AND assignment.valid_from <= now()
    AND (assignment.valid_to IS NULL OR assignment.valid_to > now())
    AND (p_operation IS NULL OR d.operation_id = p_operation)

  UNION ALL

  SELECT 'learning_classes', ce.id, c.title, ce.state, c.starts_at,
    jsonb_build_object(
      'classId', c.id, 'creditMode', ce.credit_mode,
      'deploymentId', ce.deployment_id
    )
  FROM class_enrollments ce
  JOIN classes c ON c.id = ce.class_id
  WHERE ce.person_id = becomuna_auth.actor()
    AND ce.state IN ('pending', 'active')
    AND (p_operation IS NULL OR ce.operation_id = p_operation)

  UNION ALL

  SELECT 'conferences', b.id, series.title, b.state, event.starts_at,
    jsonb_build_object(
      'seriesId', series.id, 'learnerId', b.learner_id,
      'slotId', b.slot_id
    )
  FROM conference_bookings b
  JOIN conference_slots slot ON slot.id = b.slot_id
  JOIN conference_series series ON series.id = slot.series_id
  JOIN calendar_events event ON event.id = slot.event_id
  WHERE (
      b.booker_id = becomuna_auth.actor()
      OR b.learner_id = becomuna_auth.actor()
      OR series.organizer_id = becomuna_auth.actor()
    )
    AND (p_operation IS NULL OR series.operation_id = p_operation)

  UNION ALL

  SELECT 'dependents', ga.id,
    coalesce(person.given_name || ' ' || person.family_name, person.given_name),
    'authorized', ga.valid_from,
    jsonb_build_object('personId', ga.dependent_id, 'scope', ga.scope)
  FROM guardian_authorities ga
  JOIN persons person ON person.id = ga.dependent_id
  WHERE ga.guardian_id = becomuna_auth.actor()
    AND ga.valid_from <= now()
    AND (ga.valid_to IS NULL OR ga.valid_to > now())
    AND ga.revoked_at IS NULL

  UNION ALL

  SELECT 'admissions', a.id, 'Admission ' || a.id::text, a.state, a.submitted_at,
    jsonb_build_object('personId', a.person_id, 'deploymentId', a.deployment_id)
  FROM (
    SELECT becomuna_auth.actor() AS person_id
    UNION
    SELECT subject_id FROM granted WHERE code = 'read_enrollment'
  ) subject
  JOIN applications a ON a.person_id = subject.person_id
  JOIN deployments d ON d.id = a.deployment_id
  WHERE (p_operation IS NULL OR d.operation_id = p_operation)
    AND (
      a.person_id = becomuna_auth.actor()
      OR becomuna_auth.effective_grant(
        a.person_id, d.operation_id, d.id, NULL, 'read_enrollment'
      )
    )

  UNION ALL

  SELECT 'academic_records', sr.id, sr.student_number, sr.status, sr.created_at,
    jsonb_build_object('personId', sr.person_id, 'institutionId', sr.institution_id)
  FROM readable_records readable
  JOIN academic_student_records sr ON sr.id = readable.record_id

  UNION ALL

  SELECT 'facilitation', ss.id,
    coalesce(event.title, 'Supervision'), 'assigned',
    event.starts_at,
    jsonb_build_object(
      'blockId', block.id, 'operationId', block.operation_id,
      'role', ss.role
    )
  FROM supervision_staff ss
  JOIN supervision_blocks block ON block.id = ss.block_id
  LEFT JOIN calendar_events event ON event.id = block.event_id
  WHERE ss.person_id = becomuna_auth.actor()
    AND ss.released_at IS NULL
    AND (p_operation IS NULL OR block.operation_id = p_operation)
$function$;
