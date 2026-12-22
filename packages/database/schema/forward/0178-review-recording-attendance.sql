-- 0178-review-recording-attendance: three fixes from the December 22 code
-- review. Signatures and grants of the replaced functions are unchanged.

-- ---------------------------------------------------------------------------
-- 1. A recording that is still running is not abandoned.
-- ---------------------------------------------------------------------------
-- claim_native_meeting_recordings stops claiming a recording after 200
-- attempts, and only a completed recording reset the count. The worker checks
-- every 15 to 30 seconds, so a recording longer than about 50 minutes was
-- never stopped, never became available and never expired. A successful check
-- (still recording, or stopping) now resets the count; attempts count
-- failures in a row.
CREATE OR REPLACE FUNCTION becomuna_auth.complete_native_meeting_recording(
  p_provider_connection uuid,p_recording uuid,p_outcome text,
  p_started_at timestamptz,p_ended_at timestamptz,p_size bigint,p_duration_ms bigint,p_failure text
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_state text;
BEGIN
  IF p_outcome IS NULL OR p_outcome NOT IN ('active','stopping','complete','failed','deleted') THEN
    RAISE EXCEPTION 'Invalid native meeting recording outcome' USING ERRCODE='22023';
  END IF;
  SELECT r.state INTO v_state FROM public.native_meeting_recordings r
   WHERE r.id=p_recording AND r.provider_connection_id=p_provider_connection FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid native meeting recording' USING ERRCODE='22023';
  END IF;
  IF p_outcome='deleted' THEN
    IF v_state<>'available' THEN
      RAISE EXCEPTION 'Invalid native meeting recording outcome' USING ERRCODE='22023';
    END IF;
    UPDATE public.native_meeting_recordings SET state='expired',deleted_at=v_now,leased_until=NULL
     WHERE id=p_recording;
    RETURN 'expired';
  END IF;
  IF v_state NOT IN ('recording','stopping') THEN
    -- A finished recording stays as it is; a repeated report is harmless.
    RETURN v_state;
  END IF;
  IF p_outcome='active' THEN
    UPDATE public.native_meeting_recordings
       SET recording_started_at=coalesce(recording_started_at,p_started_at),
           leased_until=v_now + interval '15 seconds',attempts=0
     WHERE id=p_recording;
    RETURN v_state;
  ELSIF p_outcome='stopping' THEN
    UPDATE public.native_meeting_recordings
       SET state='stopping',leased_until=v_now + interval '15 seconds',attempts=0
     WHERE id=p_recording;
    RETURN 'stopping';
  ELSIF p_outcome='complete' THEN
    UPDATE public.native_meeting_recordings
       SET state='available',recording_started_at=coalesce(recording_started_at,p_started_at),
           ended_at=coalesce(p_ended_at,v_now),size_bytes=p_size,duration_ms=p_duration_ms,
           expires_at=coalesce(p_ended_at,v_now) + interval '90 days',leased_until=NULL,attempts=0
     WHERE id=p_recording;
    RETURN 'available';
  END IF;
  UPDATE public.native_meeting_recordings
     SET state='failed',ended_at=coalesce(p_ended_at,v_now),
         failure=coalesce(nullif(left(btrim(coalesce(p_failure,'')),200),''),'The recording failed.'),
         leased_until=NULL
   WHERE id=p_recording;
  RETURN 'failed';
END $$;

-- ---------------------------------------------------------------------------
-- 2. Daily attendance uses the presence's local date.
-- ---------------------------------------------------------------------------
-- A presence is dated in the time zone of the site where it was recorded, as
-- expected_daily_attendance already does, not the database session's (UTC on
-- primary): an evening arrival after midnight UTC was dated the next day, so
-- the roster showed no evidence and recording the decision was refused as an
-- evidence mismatch. The roster's enrollment dates and "not in the future"
-- tolerate every time zone, as the operation has none of its own.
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
      AND (SELECT (pr.arrived_at AT TIME ZONE site.timezone)::date
        FROM supervision_blocks sb
        JOIN spaces sp ON sp.id=sb.space_id
        JOIN sites site ON site.id=sp.site_id
        WHERE sb.id=pr.block_id)=p_date
  ) evidence ON true
  WHERE p_date IS NOT NULL
    -- Not in the future anywhere: the earliest time zone is UTC+14.
    AND p_date<=(now() AT TIME ZONE 'Etc/GMT-14')::date
    AND d.operation_id=p_operation
    AND becomuna_auth.require_workspace_operation(p_operation)=p_operation
    AND e.state='active'
    -- The enrollment overlaps p_date in some time zone (UTC-12 to UTC+14).
    AND e.starts_at<((p_date+1)::timestamp AT TIME ZONE 'Etc/GMT+12')
    AND (e.ends_at IS NULL OR e.ends_at>=(p_date::timestamp AT TIME ZONE 'Etc/GMT-14'))
    AND becomuna_auth.has_role_permission(
      p_operation,d.id,NULL,'read_attendance'
    )
    AND (p_after IS NULL OR e.id>p_after)
  ORDER BY e.id
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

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
        AND (
          SELECT (presence.arrived_at AT TIME ZONE site.timezone)::date
          FROM supervision_blocks sb
          JOIN spaces sp ON sp.id = sb.space_id
          JOIN sites site ON site.id = sp.site_id
          WHERE sb.id = presence.block_id
        ) = p_date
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

-- ---------------------------------------------------------------------------
-- 3. An internal helper is not executable by the application role.
-- ---------------------------------------------------------------------------
-- instruction_materialize_session_activities writes session activities without
-- checking the caller; only definer commands that check first call it.
REVOKE ALL ON FUNCTION becomuna_auth.instruction_materialize_session_activities(uuid,uuid,uuid,timestamptz)
  FROM PUBLIC, becomuna_app;
