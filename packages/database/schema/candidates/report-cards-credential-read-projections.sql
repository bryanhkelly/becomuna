-- Unallocated capability-restoration candidate. Not a deployed migration.
-- Reuse native Class checkpoints and adopted official grades; never calculate
-- official grades from drafts or reinterpret a transcript as a report card.
CREATE FUNCTION becomuna_auth.my_report_card_grades(
  p_operation uuid, p_learner uuid, p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE(
  grade_id uuid, student_record_id uuid, learner_id uuid,
  class_id uuid, class_title text, checkpoint_id uuid, checkpoint_title text,
  checkpoint_kind text, grading_period_id uuid, grading_period_title text,
  term_id uuid, term_name text, year_id uuid, year_name text,
  issuer_id uuid, issuer_name text, result jsonb,
  finalized_at timestamptz, supersedes_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $report_cards$
  SELECT g.id, g.student_record_id, sr.person_id,
    c.id, c.title, cp.id, cp.title, cp.kind, gp.id, gp.title,
    t.id, t.name, y.id, y.name, issuer.id, issuer.name, g.result,
    g.finalized_at, g.supersedes_id
  FROM public.official_academic_grades g
  JOIN public.academic_student_records sr ON sr.id=g.student_record_id
  JOIN public.class_enrollments ce ON ce.id=g.class_enrollment_id
    AND ce.person_id=sr.person_id AND ce.operation_id=g.operation_id
  JOIN public.classes c ON c.id=ce.class_id
  JOIN public.class_grade_checkpoints cp ON cp.id=g.grade_checkpoint_id
    AND cp.class_id=c.id
  JOIN public.organizations issuer ON issuer.id=g.issuer_id
  LEFT JOIN public.academic_terms t ON t.id=g.term_id
  LEFT JOIN public.academic_years y ON y.id=t.year_id AND y.operation_id=g.operation_id
  LEFT JOIN public.grading_periods gp ON gp.id=cp.grading_period_id AND gp.term_id=t.id
  WHERE becomuna_auth.actor() IS NOT NULL
    AND p_operation IS NOT NULL AND p_learner IS NOT NULL
    AND g.operation_id=p_operation AND sr.person_id=p_learner
    AND g.is_current AND g.finalized_at<=transaction_timestamp()
    AND (becomuna_auth.can_read_student_record(sr.id,g.operation_id)
      OR becomuna_auth.can_guardian_read_achievement(sr.person_id,g.operation_id,'academic_records'))
    AND (p_after IS NULL OR g.id>p_after)
  ORDER BY g.id
  LIMIT greatest(1,least(coalesce(p_limit,50),101))
$report_cards$;
REVOKE ALL ON FUNCTION becomuna_auth.my_report_card_grades(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_report_card_grades(uuid,uuid,integer,uuid) TO becomuna_app;

-- Private source-backed credential status. This is intentionally not a public
-- verification endpoint or a grant to read arbitrary recipients. Generic
-- external credentials and untyped award formats require separate disposition.
CREATE FUNCTION becomuna_auth.my_source_backed_credentials(
  p_issuer uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL,
  p_issuance uuid DEFAULT NULL,p_recipient uuid DEFAULT NULL,p_operation uuid DEFAULT NULL
) RETURNS TABLE(
  issuance_id uuid, credential_version_id uuid, person_id uuid,
  issuer_id uuid, issued_at timestamptz, expires_at timestamptz,
  revoked_at timestamptz, supersedes_id uuid, status text,
  award_kind text, title text, class_id uuid, issuer_name text, class_title text, recipient_name text,
  deployment_id uuid, award_source text, verified_minutes text
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $credential_status$
  SELECT i.id,i.credential_version_id,i.person_id,i.issuer_id,
    i.issued_at,i.expires_at,i.revoked_at,i.supersedes_id,
    CASE
      WHEN i.revoked_at IS NOT NULL THEN 'revoked'
      WHEN EXISTS (SELECT 1 FROM public.credential_issuances n
                   WHERE n.supersedes_id=i.id) THEN 'superseded'
      WHEN i.expires_at IS NOT NULL AND i.expires_at<=transaction_timestamp()
        THEN 'expired'
      WHEN v.state NOT IN ('published','retired') OR d.issuer_id<>i.issuer_id
        THEN 'source_invalid'
      WHEN v.requires_completion AND NOT EXISTS (
        SELECT 1 FROM public.credential_outcome_evidence pin
        JOIN public.class_outcomes o ON o.id=pin.outcome_id
        JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
        JOIN public.operations op ON op.id=ce.operation_id
        WHERE pin.issuance_id=i.id AND ce.person_id=i.person_id
          AND op.operator_id=i.issuer_id AND o.kind='completion'
          AND (v.award_class_id IS NULL OR ce.class_id=v.award_class_id)
          AND o.is_current AND o.completion_policy_version_id IS NOT NULL
          AND ce.state='completed' AND o.decided_at<=i.issued_at
      ) THEN 'source_invalid'
      WHEN v.award_deployment_id IS NOT NULL AND (
        NOT EXISTS (SELECT 1 FROM public.enrollments e WHERE e.id=i.award_enrollment_id
          AND e.person_id=i.person_id AND e.deployment_id=v.award_deployment_id
          AND e.state IN ('active','completed'))
        OR NOT EXISTS(SELECT 1 FROM public.credential_version_class_requirements r WHERE r.credential_version_id=v.id)
        OR (v.requires_completion AND EXISTS (
          SELECT 1 FROM public.credential_version_class_requirements r
          WHERE r.credential_version_id=v.id AND NOT EXISTS (
            SELECT 1 FROM public.credential_outcome_evidence pin
            JOIN public.class_outcomes o ON o.id=pin.outcome_id
            JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
            WHERE pin.issuance_id=i.id AND ce.enrollment_id=i.award_enrollment_id
              AND ce.class_id=r.class_id AND ce.state='completed' AND o.kind='completion'
              AND o.is_current AND o.completion_policy_version_id IS NOT NULL
              AND o.decided_at<=i.issued_at
          )
        ))
        OR EXISTS (SELECT 1 FROM public.credential_outcome_evidence pin
          JOIN public.class_outcomes o ON o.id=pin.outcome_id
          JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
          WHERE pin.issuance_id=i.id AND (
            NOT v.requires_completion OR ce.enrollment_id IS DISTINCT FROM i.award_enrollment_id
            OR NOT EXISTS (SELECT 1 FROM public.credential_version_class_requirements r
              WHERE r.credential_version_id=v.id AND r.class_id=ce.class_id)
          ))
        OR EXISTS (SELECT 1 FROM public.credential_time_pins pin
          JOIN public.verified_learning_time vt ON vt.id=pin.verified_time_id
          WHERE pin.issuance_id=i.id AND (
            v.requires_completion OR vt.enrollment_id IS DISTINCT FROM i.award_enrollment_id
            OR vt.verified_by IN (i.issued_by,i.person_id)
            OR NOT EXISTS (SELECT 1 FROM public.class_enrollments ce
              JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
              WHERE ce.id=vt.class_enrollment_id AND r.credential_version_id=v.id
                AND ce.enrollment_id=i.award_enrollment_id)
          ))
      ) THEN 'source_invalid'
      WHEN v.award_kind IS NOT NULL AND (i.snapshot->>'kind' IS DISTINCT FROM v.award_kind
        OR nullif(i.snapshot->>'title','') IS NULL OR nullif(i.snapshot->>'issuerName','') IS NULL
        OR nullif(i.snapshot->>'recipientName','') IS NULL OR nullif(i.snapshot->>'classTitle','') IS NULL)
        THEN 'source_invalid'
      WHEN EXISTS (
        SELECT 1 FROM public.credential_outcome_evidence pin
        JOIN public.class_outcomes o ON o.id=pin.outcome_id
        JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
        JOIN public.operations op ON op.id=ce.operation_id
        WHERE pin.issuance_id=i.id AND (
          NOT o.is_current OR ce.person_id<>i.person_id
          OR op.operator_id<>i.issuer_id OR o.decided_at>i.issued_at
        )
      ) THEN 'source_invalid'
      WHEN EXISTS (
        SELECT 1 FROM public.credential_time_pins pin
        JOIN public.verified_learning_time vt ON vt.id=pin.verified_time_id
        JOIN public.enrollments e ON e.id=vt.enrollment_id
        JOIN public.deployments dep ON dep.id=e.deployment_id
        JOIN public.operations op ON op.id=dep.operation_id
        WHERE pin.issuance_id=i.id AND (
          NOT vt.is_current OR vt.decision<>'verified'
          OR e.person_id<>i.person_id OR op.operator_id<>i.issuer_id
          OR vt.verified_at>i.issued_at
        )
      ) THEN 'source_invalid'
      WHEN NOT v.requires_completion AND NOT EXISTS (
        SELECT 1 FROM public.credential_time_pins pin WHERE pin.issuance_id=i.id
      ) THEN 'source_invalid'
      WHEN v.minimum_verified_minutes IS NOT NULL AND (
        SELECT coalesce(sum(vt.minutes),0)
        FROM public.verified_learning_time vt
        WHERE vt.id IN (SELECT pin.verified_time_id FROM public.credential_time_pins pin
                        WHERE pin.issuance_id=i.id)
      )<v.minimum_verified_minutes THEN 'source_invalid'
      ELSE 'current'
    END,
    v.award_kind, i.snapshot->>'title', v.award_class_id,
    i.snapshot->>'issuerName', i.snapshot->>'classTitle', i.snapshot->>'recipientName',
    v.award_deployment_id,
    CASE WHEN v.award_class_id IS NOT NULL THEN 'class_completion'
         WHEN v.award_deployment_id IS NOT NULL AND v.requires_completion THEN 'program_completion'
         WHEN v.award_deployment_id IS NOT NULL THEN 'verified_activity_time' END,
    i.snapshot->>'verifiedMinutes'
  FROM public.credential_issuances i
  JOIN public.credential_versions v ON v.id=i.credential_version_id
  JOIN public.credential_definitions d ON d.id=v.definition_id
  WHERE becomuna_auth.actor() IS NOT NULL
    AND i.person_id=coalesce(p_recipient,becomuna_auth.actor())
    AND (i.person_id=becomuna_auth.actor() OR (
      v.award_kind IS NOT NULL AND p_operation IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.deployments dp WHERE dp.operation_id=p_operation
          AND (dp.id=v.award_deployment_id OR EXISTS (SELECT 1 FROM public.classes cl WHERE cl.id=v.award_class_id AND cl.deployment_id=dp.id)))
      AND becomuna_auth.can_guardian_read_achievement(i.person_id,p_operation,'credentials')
    ))
    AND (p_operation IS NULL OR EXISTS (
      SELECT 1 FROM public.deployments dp WHERE dp.operation_id=p_operation
        AND (dp.id=v.award_deployment_id OR EXISTS (SELECT 1 FROM public.classes cl WHERE cl.id=v.award_class_id AND cl.deployment_id=dp.id))
    ))
    AND i.issuer_id=p_issuer AND i.issued_at<=transaction_timestamp()
    AND (v.requires_completion OR v.minimum_verified_minutes IS NOT NULL)
    AND (p_after IS NULL OR i.id>p_after)
    AND (p_issuance IS NULL OR i.id=p_issuance)
  ORDER BY i.id
  LIMIT greatest(1,least(coalesce(p_limit,50),101))
$credential_status$;
REVOKE ALL ON FUNCTION becomuna_auth.my_source_backed_credentials(uuid,integer,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_source_backed_credentials(uuid,integer,uuid,uuid,uuid,uuid) TO becomuna_app;
