-- Unallocated forward candidate: registrar attendance read parity.
-- Promote through the serial migration owner only; do not edit migration 0013.
-- Retains learner, individual grant and purpose-bound guardian branches.
CREATE OR REPLACE FUNCTION becomuna_auth.my_daily_attendance(
  p_operation uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  attendance_id uuid,
  enrollment_id uuid,
  learner_id uuid,
  attendance_date date,
  state text,
  recorded_by uuid,
  is_current boolean,
  supersedes_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id, a.enrollment_id, e.person_id, a.attendance_date, a.state,
    a.recorded_by, a.is_current, a.supersedes_id
  FROM daily_attendance a
  JOIN enrollments e ON e.id = a.enrollment_id
  JOIN deployments d ON d.id = e.deployment_id
  WHERE d.operation_id = p_operation
    AND becomuna_auth.require_workspace_operation(p_operation) = p_operation
    AND (
      e.person_id = becomuna_auth.actor()
      OR becomuna_auth.has_role_permission(
        p_operation, d.id, NULL, 'read_attendance'
      )
      OR becomuna_auth.effective_grant(
        e.person_id, p_operation, d.id, NULL, 'read_attendance'
      )
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor()
          AND ga.dependent_id = e.person_id
          AND ga.valid_from <= now()
          AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.revoked_at IS NULL
          AND ga.scope @> '{"attendance":true}'::jsonb
      )
    )
    AND (p_after IS NULL OR a.id > p_after)
  ORDER BY a.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_daily_attendance(uuid,integer,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_daily_attendance(uuid,integer,uuid)
  TO becomuna_app;

-- A recording roster is not an expected-attendance denominator. It exposes
-- active common enrollments, their existing decision and matching evidence.
-- Only operation/deployment attendance staff may consume this directory.
CREATE OR REPLACE FUNCTION becomuna_auth.daily_attendance_recording_roster(
  p_operation uuid,
  p_date date,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE(
  enrollment_id uuid,
  learner_id uuid,
  given_name text,
  family_name text,
  deployment_id uuid,
  deployment_name text,
  attendance_id uuid,
  attendance_state text,
  presence_ids uuid[]
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id,e.person_id,p.given_name,p.family_name,d.id,d.name,
    a.id,a.state,COALESCE(evidence.ids,ARRAY[]::uuid[])
  FROM enrollments e
  JOIN deployments d ON d.id=e.deployment_id
  JOIN persons p ON p.id=e.person_id
  LEFT JOIN daily_attendance a ON a.enrollment_id=e.id
    AND a.attendance_date=p_date AND a.is_current
  LEFT JOIN LATERAL (
    SELECT array_agg(pr.id ORDER BY pr.id) AS ids
    FROM physical_presence pr
    WHERE pr.enrollment_id=e.id AND pr.person_id=e.person_id
      AND pr.arrived_at::date=p_date
  ) evidence ON true
  WHERE p_date IS NOT NULL AND p_date<=CURRENT_DATE
    AND d.operation_id=p_operation
    AND becomuna_auth.require_workspace_operation(p_operation)=p_operation
    AND e.state='active'
    AND e.starts_at::date<=p_date
    AND (e.ends_at IS NULL OR e.ends_at::date>=p_date)
    AND becomuna_auth.has_role_permission(
      p_operation,d.id,NULL,'read_attendance'
    )
    AND (p_after IS NULL OR e.id>p_after)
  ORDER BY e.id
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.daily_attendance_recording_roster(uuid,date,integer,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.daily_attendance_recording_roster(uuid,date,integer,uuid)
  TO becomuna_app;

-- Read the authoritative session revision without changing the existing
-- participants projection or treating connection telemetry as attendance.
CREATE OR REPLACE FUNCTION becomuna_auth.session_attendance_history(
  p_occurrence uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL,
  p_subject uuid DEFAULT NULL
) RETURNS TABLE(
  revision_id uuid,
  participant_id uuid,
  learner_id uuid,
  state text,
  recorded_by uuid,
  observed_at timestamptz,
  is_current boolean,
  supersedes_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id,sp.id,ce.person_id,a.state,a.recorded_by,
    a.observed_at,a.is_current,a.supersedes_id
  FROM session_attendance a
  JOIN session_participants sp ON sp.id=a.participant_id
  JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
  WHERE sp.session_id=p_occurrence
    AND (p_subject IS NULL OR ce.person_id=p_subject)
    AND becomuna_auth.require_workspace_operation(ce.operation_id)=ce.operation_id
    AND (
      ce.person_id=becomuna_auth.actor()
      OR (
        EXISTS (
          SELECT 1 FROM session_staff ss
          WHERE ss.session_id=sp.session_id
            AND ss.person_id=becomuna_auth.actor()
            AND ss.role IN ('teacher','instructor','facilitator')
        )
        AND becomuna_auth.has_role_permission(
          ce.operation_id,ce.deployment_id,ce.class_id,'manage_delivery'
        )
      )
      OR becomuna_auth.effective_grant(
        ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_attendance'
      )
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id=becomuna_auth.actor()
          AND ga.dependent_id=ce.person_id AND ga.revoked_at IS NULL
          AND ga.valid_from<=now()
          AND (ga.valid_to IS NULL OR ga.valid_to>now())
          AND ga.scope @> '{"attendance":true}'::jsonb
      )
    )
    AND (p_after IS NULL OR a.id>p_after)
  ORDER BY a.id
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.session_attendance_history(uuid,integer,uuid,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.session_attendance_history(uuid,integer,uuid,uuid)
  TO becomuna_app;

-- Personal records do not require a staff role or institutional workspace.
-- Authorization is based on the exact subject and the authenticated actor;
-- selecting a representation cannot confer attendance authority.
CREATE OR REPLACE FUNCTION becomuna_auth.personal_daily_attendance(
  p_subject uuid,
  p_operation uuid DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE(
  attendance_id uuid,
  enrollment_id uuid,
  learner_id uuid,
  operation_id uuid,
  operation_name text,
  attendance_date date,
  state text,
  recorded_by uuid,
  is_current boolean,
  supersedes_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id,e.id,e.person_id,o.id,o.name,a.attendance_date,
    a.state,a.recorded_by,a.is_current,a.supersedes_id
  FROM daily_attendance a
  JOIN enrollments e ON e.id=a.enrollment_id
  JOIN deployments d ON d.id=e.deployment_id
  JOIN operations o ON o.id=d.operation_id
  WHERE e.person_id=p_subject
    AND (p_operation IS NULL OR o.id=p_operation)
    AND (
      p_subject=becomuna_auth.actor()
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id=becomuna_auth.actor()
          AND ga.dependent_id=p_subject AND ga.revoked_at IS NULL
          AND ga.valid_from<=now()
          AND (ga.valid_to IS NULL OR ga.valid_to>now())
          AND ga.scope @> '{"attendance":true}'::jsonb
      )
    )
    AND (p_after IS NULL OR a.id>p_after)
  ORDER BY a.id
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.personal_daily_attendance(uuid,uuid,integer,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.personal_daily_attendance(uuid,uuid,integer,uuid)
  TO becomuna_app;
