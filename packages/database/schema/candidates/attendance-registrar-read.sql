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
        AND (
          becomuna_auth.has_role_permission(
            ce.operation_id,ce.deployment_id,ce.class_id,'manage_delivery'
          ) OR becomuna_auth.effective_grant(
            ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_attendance'
          )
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

-- Preserve the canonical command signature. A replay must be attributed to
-- the same actor, and concurrent equal requests must resolve to one receipt.
CREATE OR REPLACE FUNCTION becomuna_auth.record_daily_attendance_decision(
  p_session uuid,
  p_digest text,
  p_attendance uuid,
  p_enrollment uuid,
  p_date date,
  p_state text,
  p_prior uuid,
  p_presence uuid[]
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  enrollment enrollments%ROWTYPE;
  deployment deployments%ROWTYPE;
  prior daily_attendance%ROWTYPE;
  existing daily_attendance%ROWTYPE;
BEGIN
  SELECT * INTO enrollment FROM enrollments WHERE id = p_enrollment;
  SELECT * INTO deployment FROM deployments WHERE id = enrollment.deployment_id;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, deployment.operation_id, deployment.id, NULL, 'write_attendance'
  );
  IF enrollment.id IS NULL OR enrollment.state <> 'active'
    OR p_attendance IS NULL OR p_date IS NULL OR p_state IS NULL
    OR p_state NOT IN ('present', 'absent', 'late', 'excused', 'partial')
    OR (p_state IN ('present', 'late', 'partial') AND coalesce(array_length(p_presence, 1), 0) = 0)
    OR (p_state IN ('absent', 'excused') AND coalesce(array_length(p_presence, 1), 0) > 0)
  THEN
    RAISE EXCEPTION 'daily attendance is invalid' USING ERRCODE='check_violation';
  END IF;
  -- Serialize both identical command IDs and competing decisions for a day.
  -- Separate namespaces avoid relying on a unique-index exception for replay.
  PERFORM pg_advisory_xact_lock(hashtextextended('attendance-id:' || p_attendance::text,0));
  PERFORM pg_advisory_xact_lock(hashtextextended('attendance-day:' || p_enrollment::text || ':' || p_date::text,0));
  SELECT * INTO existing FROM daily_attendance WHERE id = p_attendance;
  IF FOUND THEN
    IF existing.recorded_by IS DISTINCT FROM actor_id
      OR existing.enrollment_id IS DISTINCT FROM p_enrollment
      OR existing.attendance_date IS DISTINCT FROM p_date
      OR existing.state IS DISTINCT FROM p_state
      OR existing.supersedes_id IS DISTINCT FROM p_prior
    THEN
      RAISE EXCEPTION 'attendance command payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    IF (
      SELECT coalesce(array_agg(pin.presence_id ORDER BY pin.presence_id), ARRAY[]::uuid[])
      FROM daily_attendance_presence_pins pin
      WHERE pin.attendance_id = p_attendance
    ) IS DISTINCT FROM (
      SELECT coalesce(array_agg(value ORDER BY value), ARRAY[]::uuid[])
      FROM unnest(coalesce(p_presence, ARRAY[]::uuid[])) AS value
    ) THEN
      RAISE EXCEPTION 'attendance evidence payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;

  IF p_prior IS NULL AND EXISTS (
    SELECT 1 FROM daily_attendance
    WHERE enrollment_id = p_enrollment AND attendance_date = p_date AND is_current
  ) THEN
    RAISE EXCEPTION 'current attendance already exists' USING ERRCODE='check_violation';
  END IF;
  IF p_prior IS NOT NULL THEN
    SELECT * INTO prior FROM daily_attendance
    WHERE id = p_prior AND enrollment_id = p_enrollment AND attendance_date = p_date
    FOR UPDATE;
    IF prior.id IS NULL OR NOT prior.is_current THEN
      RAISE EXCEPTION 'attendance correction source is unavailable'
        USING ERRCODE='check_violation';
    END IF;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM unnest(coalesce(p_presence, ARRAY[]::uuid[])) AS requested(value)
    WHERE NOT EXISTS (
      SELECT 1 FROM physical_presence presence
      WHERE presence.id = requested.value
        AND presence.enrollment_id = p_enrollment
        AND presence.person_id = enrollment.person_id
        AND presence.arrived_at::date = p_date
    )
  ) THEN
    RAISE EXCEPTION 'attendance presence evidence mismatch'
      USING ERRCODE='check_violation';
  END IF;

  IF p_prior IS NOT NULL THEN
    UPDATE daily_attendance SET is_current = false WHERE id = p_prior;
  END IF;
  INSERT INTO daily_attendance(
    id, enrollment_id, attendance_date, state, recorded_by, supersedes_id, is_current
  ) VALUES (
    p_attendance, p_enrollment, p_date, p_state, actor_id, p_prior, true
  );
  INSERT INTO daily_attendance_presence_pins(
    id, attendance_id, presence_id, enrollment_id, person_id
  )
  SELECT md5('attendance-pin:' || p_attendance::text || ':' || value::text)::uuid,
    p_attendance, value, p_enrollment, enrollment.person_id
  FROM unnest(coalesce(p_presence, ARRAY[]::uuid[])) AS value;
  RETURN p_attendance;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.record_daily_attendance_decision(
  uuid,text,uuid,uuid,date,text,uuid,uuid[]
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_daily_attendance_decision(
  uuid,text,uuid,uuid,date,text,uuid,uuid[]
) TO becomuna_app;

-- Read an exact command receipt after insert or replay. This is not a roster
-- or a substitute for history authorization: it only returns the authenticated
-- command actor's immutable decision and its current revision status.
CREATE OR REPLACE FUNCTION becomuna_auth.daily_attendance_receipt(
  p_session uuid,p_digest text,p_attendance uuid
) RETURNS TABLE(attendance_id uuid,state text,is_current boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
BEGIN
  RETURN QUERY
  SELECT a.id,a.state,a.is_current
  FROM daily_attendance a
  JOIN enrollments e ON e.id=a.enrollment_id
  JOIN deployments d ON d.id=e.deployment_id
  WHERE a.id=p_attendance AND a.recorded_by=v_actor
    AND becomuna_auth.require_workspace_operation(d.operation_id)=d.operation_id
    AND becomuna_auth.has_role_permission(d.operation_id,d.id,NULL,'write_attendance');
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.daily_attendance_receipt(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.daily_attendance_receipt(uuid,text,uuid) TO becomuna_app;
