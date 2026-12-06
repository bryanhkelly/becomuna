-- Canonical attendance: registrar reads, excuses, daily batches,
-- exact-site verification and advance absence notices.
-- Promoted from candidate SQL; apply only through the numbered migration runner.

-- Source: candidates/attendance-registrar-read.sql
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

-- Source: candidates/attendance-excuse-workflow.sql
-- Unallocated attendance workflow extension. Reuses attendance_excuses,
-- daily_attendance, domain_events and audit_events. No alternate decision ledger.
-- A pending request and its single review are immutable separate rows, linked
-- by the original absent revision. A subsequent independent attendance correction
-- invalidates a pending request; it cannot silently excuse a different revision.
CREATE FUNCTION becomuna_auth.submit_attendance_excuse(
 p_session uuid,p_digest text,p_request uuid,p_attendance uuid,p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 a daily_attendance%ROWTYPE; e enrollments%ROWTYPE; prior attendance_excuses%ROWTYPE;
BEGIN
 IF p_request IS NULL OR p_attendance IS NULL OR p_reason IS NULL
    OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000
 THEN RAISE EXCEPTION 'invalid excuse request' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO a FROM daily_attendance WHERE id=p_attendance;
 SELECT * INTO e FROM enrollments WHERE id=a.enrollment_id;
 IF e.id IS NULL OR NOT (e.person_id=v_actor OR EXISTS(
   SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=v_actor
    AND ga.dependent_id=e.person_id AND ga.revoked_at IS NULL
    AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
    AND ga.scope @> '{"attendance":true}'::jsonb
 )) THEN RAISE EXCEPTION 'excuse subject not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-excuse-id:'||p_request::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-excuse:'||a.id::text,0));
 SELECT * INTO prior FROM attendance_excuses WHERE id=p_request;
 IF FOUND THEN
   IF prior.attendance_id<>p_attendance OR prior.actor_id<>v_actor
      OR prior.reason<>btrim(p_reason) OR prior.decision<>'pending'
   THEN RAISE EXCEPTION 'excuse replay conflict' USING ERRCODE='unique_violation'; END IF;
   RETURN prior.id;
 END IF;
 -- The request never creates an absence for an unmarked day.
 SELECT * INTO a FROM daily_attendance WHERE id=p_attendance FOR UPDATE;
 IF NOT a.is_current OR a.state<>'absent' OR EXISTS(
   SELECT 1 FROM attendance_excuses x WHERE x.attendance_id=a.id
 ) THEN RAISE EXCEPTION 'attendance excuse unavailable' USING ERRCODE='check_violation'; END IF;
 INSERT INTO attendance_excuses(id,attendance_id,actor_id,reason,decision)
 VALUES(p_request,a.id,v_actor,btrim(p_reason),'pending');
 INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(md5('excuse-submitted:'||p_request::text)::uuid,v_actor,'attendance.excuse.submitted',
   'attendance_excuse',p_request,clock_timestamp(),jsonb_build_object('attendanceId',a.id),p_session);
 RETURN p_request;
END $$;

CREATE FUNCTION becomuna_auth.review_attendance_excuse(
 p_session uuid,p_digest text,p_request uuid,p_review uuid,p_operation uuid,
 p_decision text,p_reason text,p_correction uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 request_row attendance_excuses%ROWTYPE; review_row attendance_excuses%ROWTYPE;
 a daily_attendance%ROWTYPE; e enrollments%ROWTYPE; d deployments%ROWTYPE;
 v_actor uuid;
BEGIN
 IF p_request IS NULL OR p_review IS NULL OR p_review=p_request
   OR p_decision IS NULL OR p_decision NOT IN ('approved','denied')
   OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000
   OR ((p_decision='approved') IS DISTINCT FROM (p_correction IS NOT NULL))
 THEN RAISE EXCEPTION 'invalid excuse review' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO request_row FROM attendance_excuses WHERE id=p_request AND decision='pending';
 SELECT * INTO a FROM daily_attendance WHERE id=request_row.attendance_id;
 SELECT * INTO e FROM enrollments WHERE id=a.enrollment_id;
 SELECT * INTO d FROM deployments WHERE id=e.deployment_id;
 v_actor:=becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,NULL,'write_attendance');
 IF request_row.id IS NULL OR request_row.actor_id=v_actor OR d.operation_id IS DISTINCT FROM p_operation THEN
   RAISE EXCEPTION 'excuse review not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-excuse-id:'||p_review::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-excuse:'||a.id::text,0));
 SELECT * INTO review_row FROM attendance_excuses WHERE id=p_review;
 IF FOUND THEN
   IF review_row.attendance_id<>a.id OR review_row.actor_id<>v_actor
      OR review_row.decision<>p_decision OR review_row.reason<>btrim(p_reason)
      OR (p_decision='approved' AND NOT EXISTS(
        SELECT 1 FROM daily_attendance c WHERE c.id=p_correction AND c.supersedes_id=a.id
         AND c.recorded_by=v_actor AND c.state='excused'))
   THEN RAISE EXCEPTION 'excuse review replay conflict' USING ERRCODE='unique_violation'; END IF;
   RETURN review_row.id;
 END IF;
 IF p_correction IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('attendance-id:'||p_correction::text,0));
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-day:'||a.enrollment_id::text||':'||a.attendance_date::text,0));
 SELECT * INTO a FROM daily_attendance WHERE id=request_row.attendance_id FOR UPDATE;
 IF NOT a.is_current OR a.state<>'absent' OR EXISTS(
   SELECT 1 FROM attendance_excuses x WHERE x.attendance_id=a.id AND x.decision IN ('approved','denied')
 ) THEN RAISE EXCEPTION 'excuse request no longer reviewable' USING ERRCODE='check_violation'; END IF;
 IF p_decision='approved' THEN
   PERFORM becomuna_auth.record_daily_attendance_decision(
     p_session,p_digest,p_correction,a.enrollment_id,a.attendance_date,'excused',a.id,ARRAY[]::uuid[]);
 END IF;
 INSERT INTO attendance_excuses(id,attendance_id,actor_id,reason,decision)
 VALUES(p_review,a.id,v_actor,btrim(p_reason),p_decision);
 INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(md5('excuse-reviewed:'||p_review::text)::uuid,v_actor,'attendance.excuse.reviewed',
   'attendance_excuse',p_request,clock_timestamp(),
   jsonb_build_object('reviewId',p_review,'decision',p_decision,'correctionId',p_correction),p_session);
 -- The notification contains no reason or sensitive narrative.
 INSERT INTO notifications(id,person_id,kind,payload,state)
 VALUES(md5('excuse-notification:'||p_review::text)::uuid,request_row.actor_id,'workflow',
   jsonb_build_object('event','attendance.excuse.reviewed','requestId',p_request,'decision',p_decision),'unread');
 RETURN p_review;
END $$;

CREATE FUNCTION becomuna_auth.list_attendance_excuse_requests(
 p_subject uuid,p_operation uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(
 request_id uuid,attendance_id uuid,enrollment_id uuid,learner_id uuid,
 operation_id uuid,attendance_date date,request_actor_id uuid,request_reason text,
 review_id uuid,review_decision text,review_reason text,review_actor_id uuid,
 reviewable boolean,requested_at timestamptz,reviewed_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT x.id,a.id,e.id,e.person_id,d.operation_id,a.attendance_date,
   x.actor_id,x.reason,r.id,coalesce(r.decision,'pending'),r.reason,r.actor_id,
   a.is_current AND a.state='absent' AND r.id IS NULL,x.created_at,r.created_at
 FROM attendance_excuses x
 JOIN daily_attendance a ON a.id=x.attendance_id
 JOIN enrollments e ON e.id=a.enrollment_id
 JOIN deployments d ON d.id=e.deployment_id
 LEFT JOIN LATERAL (
   SELECT z.id,z.decision,z.reason,z.actor_id,z.created_at FROM attendance_excuses z
   WHERE z.attendance_id=a.id AND z.decision IN ('approved','denied')
   ORDER BY z.created_at DESC,z.id DESC LIMIT 1
 ) r ON true
 WHERE x.decision='pending' AND (p_after IS NULL OR x.id>p_after)
   AND (p_operation IS NULL OR d.operation_id=p_operation)
   AND (
     (p_subject IS NOT NULL AND e.person_id=p_subject AND (
       e.person_id=becomuna_auth.actor() OR (
         x.actor_id=becomuna_auth.actor() AND EXISTS(
           SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=becomuna_auth.actor()
             AND ga.dependent_id=p_subject AND ga.revoked_at IS NULL AND ga.valid_from<=now()
             AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.scope @> '{"attendance":true}'::jsonb
         )
       )
     ))
     OR (p_subject IS NULL AND p_operation IS NOT NULL
       AND becomuna_auth.require_workspace_operation(p_operation)=p_operation
       AND becomuna_auth.has_role_permission(p_operation,d.id,NULL,'write_attendance'))
   )
 ORDER BY x.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.submit_attendance_excuse(uuid,text,uuid,uuid,text),
 becomuna_auth.review_attendance_excuse(uuid,text,uuid,uuid,uuid,text,text,uuid),
 becomuna_auth.list_attendance_excuse_requests(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_attendance_excuse(uuid,text,uuid,uuid,text),
 becomuna_auth.review_attendance_excuse(uuid,text,uuid,uuid,uuid,text,text,uuid),
 becomuna_auth.list_attendance_excuse_requests(uuid,uuid,integer,uuid) TO becomuna_app;

-- Source: candidates/attendance-operations.sql
-- Unallocated attendance operations. Do not allocate a migration number
-- until the serial integration owner reconciles all active candidates.
-- A scheduled day is a projection of canonical occurrences, not a new fact.
CREATE FUNCTION becomuna_auth.expected_daily_attendance_rows(
 p_operation uuid,p_date date
) RETURNS TABLE(
 enrollment_id uuid,learner_id uuid,given_name text,family_name text,
 deployment_id uuid,deployment_name text,site_ids uuid[],occurrence_ids uuid[],
 attendance_id uuid,attendance_state text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH physical_locations AS (
   SELECT rr.event_id,min(s.id::text)::uuid AS site_id
   FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
   JOIN sites s ON s.id=sp.site_id
   WHERE rr.state IN ('confirmed','released')
     AND s.kind='physical' AND sp.kind<>'virtual'
   GROUP BY rr.event_id
   HAVING count(DISTINCT s.id)=1
 ), scheduled AS (
   SELECT e.id AS en,loc.site_id,cs.id AS occurrence
   FROM class_sessions cs
   JOIN calendar_events ev ON ev.id=cs.event_id
   JOIN calendars cal ON cal.id=ev.calendar_id
   JOIN physical_locations loc ON loc.event_id=ev.id
   JOIN sites site ON site.id=loc.site_id
   JOIN classes c ON c.id=cs.class_id
   JOIN class_enrollments ce ON ce.class_id=c.id
   JOIN enrollments e ON e.id=ce.enrollment_id AND e.person_id=ce.person_id
   JOIN deployments d ON d.id=e.deployment_id AND c.deployment_id=d.id
   JOIN operations o ON o.id=d.operation_id
   WHERE d.operation_id=p_operation AND cal.operation_id=p_operation
     AND ev.kind='instruction' AND ev.state IN ('scheduled','completed')
     AND cs.state IN ('scheduled','in_progress','completed')
     AND cs.delivery_mode IN ('onsite','facilitated')
     AND c.state IN ('active','completed')
     AND e.state IN ('active','completed','transferred','withdrawn')
     AND ce.state IN ('active','completed','transferred','withdrawn')
     AND (e.state='active' OR e.ends_at IS NOT NULL)
     AND (ce.state='active' OR ce.ends_at IS NOT NULL)
     AND ce.starts_at<ev.ends_at AND (ce.ends_at IS NULL OR ce.ends_at>ev.starts_at)
     AND e.starts_at<ev.ends_at AND (e.ends_at IS NULL OR e.ends_at>ev.starts_at)
     AND (ev.starts_at AT TIME ZONE site.timezone)::date=p_date
     AND EXISTS(SELECT 1 FROM operation_sites os WHERE os.operation_id=p_operation
       AND os.site_id=site.id AND os.valid_from<=ev.starts_at
       AND (os.valid_to IS NULL OR os.valid_to>ev.starts_at))
     AND EXISTS(SELECT 1 FROM deployment_sites ds WHERE ds.deployment_id=d.id AND ds.site_id=site.id)
     AND (o.kind<>'school' OR EXISTS(
       SELECT 1 FROM academic_placements ap
       JOIN academic_years ay ON ay.id=ap.year_id
       JOIN academic_student_records sr ON sr.id=ap.student_record_id
       WHERE ap.enrollment_id=e.id AND sr.person_id=e.person_id
         AND sr.institution_id=o.operator_id AND ay.operation_id=o.id
         AND p_date BETWEEN ay.starts_on AND ay.ends_on
         AND (ap.valid_from IS NULL OR ap.valid_from<ev.ends_at)
         AND (ap.valid_to IS NULL OR ap.valid_to>ev.starts_at)
     ))
     AND becomuna_auth.require_workspace_operation(p_operation)=p_operation
     AND becomuna_auth.has_role_permission(p_operation,d.id,NULL,'read_attendance')
 ), days AS (
   SELECT en,array_agg(DISTINCT site_id ORDER BY site_id) AS sites,
     array_agg(DISTINCT occurrence ORDER BY occurrence) AS occurrences
   FROM scheduled GROUP BY en
 )
 SELECT e.id,e.person_id,p.given_name,p.family_name,d.id,d.name,days.sites,days.occurrences,
   a.id,a.state
 FROM days JOIN enrollments e ON e.id=days.en
 JOIN persons p ON p.id=e.person_id JOIN deployments d ON d.id=e.deployment_id
 LEFT JOIN daily_attendance a ON a.enrollment_id=e.id AND a.attendance_date=p_date AND a.is_current
 ORDER BY e.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.expected_daily_attendance_rows(uuid,date) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.expected_daily_attendance(
 p_operation uuid,p_date date,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(
 enrollment_id uuid,learner_id uuid,given_name text,family_name text,
 deployment_id uuid,deployment_name text,site_ids uuid[],occurrence_ids uuid[],
 attendance_id uuid,attendance_state text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT r.* FROM becomuna_auth.expected_daily_attendance_rows(p_operation,p_date) r
 WHERE p_after IS NULL OR r.enrollment_id>p_after
 ORDER BY r.enrollment_id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

-- Record a selected batch atomically through the same single-day command.
-- No implicit marking: every row is an explicit decision with its own evidence.
-- A domain event retains a compact payload fingerprint for exact batch replay.
CREATE FUNCTION becomuna_auth.record_daily_attendance_batch(
 p_session uuid,p_digest text,p_operation uuid,p_date date,p_batch uuid,p_entries jsonb
) RETURNS uuid[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 row_data jsonb; normalized jsonb; old domain_events%ROWTYPE;
 fingerprint text; result_ids uuid[]:=ARRAY[]::uuid[]; entry_ids uuid[];
 en_key uuid; revision_key uuid; prior_key uuid; presence_keys uuid[];
BEGIN
 PERFORM becomuna_auth.require_workspace_operation(p_operation);
 IF p_batch IS NULL OR p_date IS NULL OR jsonb_typeof(p_entries) IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'invalid attendance batch' USING ERRCODE='check_violation'; END IF;
 IF jsonb_array_length(p_entries) NOT BETWEEN 1 AND 50
 THEN RAISE EXCEPTION 'attendance batch must contain 1-50 explicit rows' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_entries) x
   WHERE jsonb_typeof(x)<>'object' OR x->>'enrollmentId' IS NULL OR x->>'attendanceId' IS NULL
     OR x->>'state' IS NULL OR jsonb_typeof(x->'presenceIds') IS DISTINCT FROM 'array'
     OR EXISTS(SELECT 1 FROM jsonb_object_keys(x) k WHERE k NOT IN ('enrollmentId','attendanceId','state','priorAttendanceId','presenceIds')))
 THEN RAISE EXCEPTION 'invalid attendance batch row' USING ERRCODE='check_violation'; END IF;
 IF (SELECT count(DISTINCT (x->>'enrollmentId')::uuid) FROM jsonb_array_elements(p_entries) x)<>jsonb_array_length(p_entries)
   OR (SELECT count(DISTINCT (x->>'attendanceId')::uuid) FROM jsonb_array_elements(p_entries) x)<>jsonb_array_length(p_entries)
 THEN RAISE EXCEPTION 'duplicate attendance batch row' USING ERRCODE='check_violation'; END IF;
 SELECT jsonb_agg(jsonb_build_object(
   'enrollmentId',(x->>'enrollmentId')::uuid,'attendanceId',(x->>'attendanceId')::uuid,
   'state',x->>'state','priorAttendanceId',(x->>'priorAttendanceId')::uuid,
   'presenceIds',coalesce((SELECT jsonb_agg(v::uuid ORDER BY v::uuid) FROM jsonb_array_elements_text(x->'presenceIds') v),'[]'::jsonb)
 ) ORDER BY (x->>'enrollmentId')::uuid) INTO normalized FROM jsonb_array_elements(p_entries) x;
 fingerprint:=encode(sha256(convert_to(jsonb_build_object('actor',v_actor,
   'operation',p_operation,'date',p_date,'entries',normalized)::text,'UTF8')),'hex');
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-batch:'||p_batch::text,0));
 SELECT * INTO old FROM domain_events WHERE id=p_batch;
 IF FOUND AND (old.event_kind<>'attendance.batch_recorded' OR old.payload->>'fingerprint' IS DISTINCT FROM fingerprint)
 THEN RAISE EXCEPTION 'attendance batch replay conflict' USING ERRCODE='unique_violation'; END IF;
 -- Acquire revision locks first (same namespace/order as the single command),
 -- then day locks in enrollment order to avoid overlapping batch deadlocks.
 SELECT array_agg((x->>'attendanceId')::uuid ORDER BY (x->>'attendanceId')::uuid)
   INTO entry_ids FROM jsonb_array_elements(normalized) x;
 FOREACH revision_key IN ARRAY entry_ids LOOP
   PERFORM pg_advisory_xact_lock(hashtextextended('attendance-id:'||revision_key::text,0));
 END LOOP;
 FOR row_data IN SELECT x FROM jsonb_array_elements(normalized) x LOOP
   en_key:=(row_data->>'enrollmentId')::uuid;
   PERFORM pg_advisory_xact_lock(hashtextextended('attendance-day:'||en_key::text||':'||p_date::text,0));
 END LOOP;
 FOR row_data IN SELECT x FROM jsonb_array_elements(normalized) x LOOP
   en_key:=(row_data->>'enrollmentId')::uuid; revision_key:=(row_data->>'attendanceId')::uuid;
   prior_key:=(row_data->>'priorAttendanceId')::uuid;
   IF NOT EXISTS(SELECT 1 FROM enrollments e JOIN deployments d ON d.id=e.deployment_id
     WHERE e.id=en_key AND d.operation_id=p_operation)
   THEN RAISE EXCEPTION 'attendance enrollment outside batch operation' USING ERRCODE='insufficient_privilege'; END IF;
   SELECT coalesce(array_agg(v::uuid),ARRAY[]::uuid[]) INTO presence_keys
     FROM jsonb_array_elements_text(row_data->'presenceIds') v;
   result_ids:=array_append(result_ids,becomuna_auth.record_daily_attendance_decision(
     p_session,p_digest,revision_key,en_key,p_date,row_data->>'state',prior_key,presence_keys));
 END LOOP;
 IF old.id IS NULL THEN
   INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
   VALUES(p_batch,'attendance.batch_recorded','daily_attendance_batch',p_batch,clock_timestamp(),
     jsonb_build_object('fingerprint',fingerprint,'operationId',p_operation,'date',p_date,'count',cardinality(result_ids)));
 END IF;
 RETURN result_ids;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.expected_daily_attendance(uuid,date,integer,uuid),
 becomuna_auth.record_daily_attendance_batch(uuid,text,uuid,date,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.expected_daily_attendance(uuid,date,integer,uuid),
 becomuna_auth.record_daily_attendance_batch(uuid,text,uuid,date,uuid,jsonb) TO becomuna_app;

-- Aggregate the same uncapped, authorized learner-day rows used by the roster.
-- Counts are not formal district attendance rates, and unmarked is not absent.
CREATE FUNCTION becomuna_auth.attendance_period_summary(p_operation uuid,p_from date,p_to date)
RETURNS TABLE(attendance_date date,expected bigint,marked bigint,unmarked bigint,
 present bigint,late bigint,partial bigint,absent bigint,excused bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>30 OR p_to>current_date
 THEN RAISE EXCEPTION 'select at most 31 historical/current days' USING ERRCODE='check_violation'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(p_operation);
 IF NOT becomuna_auth.has_role_permission(p_operation,NULL,NULL,'read_attendance')
 THEN RAISE EXCEPTION 'operation-wide attendance reporting requires explicit authority' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN QUERY SELECT p_from+g.n,count(r.enrollment_id),count(r.attendance_id),
  count(r.enrollment_id) FILTER(WHERE r.attendance_id IS NULL),
  count(*) FILTER(WHERE r.attendance_state='present'),count(*) FILTER(WHERE r.attendance_state='late'),
  count(*) FILTER(WHERE r.attendance_state='partial'),count(*) FILTER(WHERE r.attendance_state='absent'),
  count(*) FILTER(WHERE r.attendance_state='excused')
 FROM generate_series(0,p_to-p_from) g(n)
 LEFT JOIN LATERAL becomuna_auth.expected_daily_attendance_rows(p_operation,p_from+g.n) r ON true
 GROUP BY g.n ORDER BY g.n;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.attendance_period_summary(uuid,date,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.attendance_period_summary(uuid,date,date) TO becomuna_app;

-- Source: candidates/attendance-site-verification.sql
-- Candidate only: promote with the attendance restoration migration.
-- The site console is an occurrence/evidence view, not schoolwide SIS access.
-- Explicit site authority plus program/class/individual authority is required.
CREATE OR REPLACE FUNCTION becomuna_auth.site_attendance_authorized(
 p_operation uuid,p_site uuid,p_deployment uuid,p_class uuid,p_subject uuid,p_permission text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS (
   SELECT 1 FROM operation_sites os
   JOIN sites s ON s.id=os.site_id
   JOIN deployment_sites ds ON ds.site_id=s.id AND ds.deployment_id=p_deployment
   JOIN deployments d ON d.id=ds.deployment_id AND d.operation_id=os.operation_id
   JOIN entity_refs sr ON sr.kind='site' AND sr.site_id=s.id
   JOIN role_assignments ra ON ra.scope_id=sr.id AND ra.person_id=becomuna_auth.actor()
   JOIN role_permissions rp ON rp.role_id=ra.role_id
   JOIN permissions perm ON perm.id=rp.permission_id
   WHERE os.operation_id=p_operation AND s.id=p_site AND s.kind='physical'
     AND s.status='active' AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())
     AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
     AND perm.code=p_permission
     AND becomuna_auth.require_workspace_operation(p_operation)=p_operation
     AND (
       becomuna_auth.has_role_permission(p_operation,p_deployment,p_class,p_permission)
       OR becomuna_auth.effective_grant(p_subject,p_operation,p_deployment,p_class,p_permission)
     )
 )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.site_attendance_authorized(uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;

-- A physical session with several candidate locations is intentionally omitted.
-- A learner is only visible through an eligible enrollment at this exact site.
CREATE OR REPLACE FUNCTION becomuna_auth.site_session_attendance_roster(
 p_operation uuid,p_site uuid,p_date date,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(
 participant_id uuid,occurrence_id uuid,class_id uuid,class_title text,
 enrollment_id uuid,learner_id uuid,given_name text,family_name text,
 starts_at timestamptz,ends_at timestamptz,session_state text,
 revision_id uuid,attendance_state text,run_id uuid,verification_closes_at timestamptz,can_record boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT sp.id,cs.id,c.id,c.title,e.id,e.person_id,p.given_name,p.family_name,
   ev.starts_at,ev.ends_at,cs.state,a.id,a.state,run.id,run.closes_at,
   (cs.state IN ('in_progress','completed')
    AND (cs.delivery_mode<>'facilitated' OR (run.id IS NOT NULL AND now()<run.closes_at AND now()>=run.started_at))
    AND becomuna_auth.site_attendance_authorized(p_operation,p_site,d.id,c.id,e.person_id,'write_attendance')
    AND becomuna_auth.effective_grant(e.person_id,p_operation,d.id,c.id,'write_attendance')
    AND EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=cs.id
      AND ss.person_id=becomuna_auth.actor() AND ss.role IN ('teacher','instructor','facilitator')))
 FROM session_participants sp
 JOIN class_sessions cs ON cs.id=sp.session_id
 JOIN classes c ON c.id=cs.class_id
 JOIN deployments d ON d.id=c.deployment_id
 JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id AND ce.class_id=c.id
 JOIN enrollments e ON e.id=ce.enrollment_id AND e.person_id=ce.person_id AND e.deployment_id=d.id
 JOIN persons p ON p.id=e.person_id
 JOIN calendar_events ev ON ev.id=cs.event_id
 JOIN calendars cal ON cal.id=ev.calendar_id AND cal.operation_id=p_operation
 JOIN sites site ON site.id=p_site
 LEFT JOIN session_attendance a ON a.participant_id=sp.id AND a.is_current
 LEFT JOIN LATERAL (
   SELECT r.id,r.started_at,
     least(coalesce(r.ended_at,r.started_at+interval '8 hours'),r.started_at+interval '8 hours')+interval '48 hours' AS closes_at
   FROM session_delivery_runs r
   WHERE r.session_id=cs.id AND r.delivery_mode='facilitated'
     AND r.facilitator_id=becomuna_auth.actor() AND r.state IN ('running','ended') AND r.started_at IS NOT NULL
   ORDER BY r.started_at DESC,r.id LIMIT 1
 ) run ON true
 WHERE d.operation_id=p_operation AND p_date IS NOT NULL
   AND cs.delivery_mode IN ('onsite','facilitated')
   AND cs.state IN ('scheduled','in_progress','completed')
   AND ev.state IN ('scheduled','completed')
   AND (ev.starts_at AT TIME ZONE site.timezone)::date=p_date
   AND EXISTS(SELECT 1 FROM resource_reservations rr JOIN spaces s ON s.id=rr.space_id
     WHERE rr.event_id=ev.id AND rr.state IN ('confirmed','released') AND s.site_id=p_site AND s.kind<>'virtual')
   AND NOT EXISTS(SELECT 1 FROM resource_reservations rr JOIN spaces s ON s.id=rr.space_id
     WHERE rr.event_id=ev.id AND rr.state IN ('confirmed','released') AND s.site_id<>p_site)
   AND e.state IN ('active','completed','transferred','withdrawn')
   AND ce.state IN ('active','completed','transferred','withdrawn')
   AND (e.state='active' OR e.ends_at IS NOT NULL)
   AND (ce.state='active' OR ce.ends_at IS NOT NULL)
   AND e.starts_at<ev.ends_at AND (e.ends_at IS NULL OR e.ends_at>ev.starts_at)
   AND ce.starts_at<ev.ends_at AND (ce.ends_at IS NULL OR ce.ends_at>ev.starts_at)
   AND becomuna_auth.site_attendance_authorized(p_operation,p_site,d.id,c.id,e.person_id,'read_attendance')
   AND (p_after IS NULL OR sp.id>p_after)
 ORDER BY sp.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.site_session_attendance_roster(uuid,uuid,date,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.site_session_attendance_roster(uuid,uuid,date,integer,uuid) TO becomuna_app;

-- Independent facilitated-room verification reuses the existing attestation
-- ledger. The run and explanation are pinned in the existing audit stream.
-- Pairing, device contact and playback never authorize or synthesize a mark.
CREATE OR REPLACE FUNCTION becomuna_auth.record_attendance(
 p_session uuid,p_token_digest text,p_participant uuid,p_revision uuid,
 p_expected_head uuid,p_state text,p_run uuid,p_reason text,p_site uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_token_digest);
 ce class_enrollments%ROWTYPE; sp session_participants%ROWTYPE;
 cs class_sessions%ROWTYPE; prior session_attendance%ROWTYPE;
 existing session_attendance%ROWTYPE; r session_delivery_runs%ROWTYPE;
 receipt audit_events%ROWTYPE; v_end timestamptz; v_now timestamptz:=clock_timestamp();
 reason_text text:=nullif(btrim(p_reason),''); audit_key uuid;
BEGIN
 IF p_revision IS NULL OR p_state IS NULL OR p_state NOT IN ('present','absent','late','excused','partial')
 THEN RAISE EXCEPTION 'invalid session attendance decision' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 SELECT * INTO cs FROM class_sessions WHERE id=sp.session_id;
 IF ce.id IS NULL OR NOT becomuna_auth.effective_grant(
   ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_attendance')
   OR NOT EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=sp.session_id
     AND ss.person_id=v_actor AND ss.role IN ('teacher','instructor','facilitator'))
 THEN RAISE EXCEPTION 'attendance command not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(ce.operation_id);
 IF p_site IS NOT NULL AND (
   NOT becomuna_auth.site_attendance_authorized(ce.operation_id,p_site,ce.deployment_id,ce.class_id,ce.person_id,'write_attendance')
   OR NOT EXISTS(SELECT 1 FROM resource_reservations rr JOIN spaces s ON s.id=rr.space_id
     WHERE rr.event_id=cs.event_id AND rr.state IN ('confirmed','released') AND s.site_id=p_site AND s.kind<>'virtual')
   OR EXISTS(SELECT 1 FROM resource_reservations rr JOIN spaces s ON s.id=rr.space_id
     WHERE rr.event_id=cs.event_id AND rr.state IN ('confirmed','released') AND s.site_id<>p_site)
 ) THEN RAISE EXCEPTION 'attendance outside authorized site' USING ERRCODE='insufficient_privilege'; END IF;
 IF cs.delivery_mode='facilitated' OR p_run IS NOT NULL THEN
   SELECT * INTO r FROM session_delivery_runs WHERE id=p_run AND session_id=cs.id FOR SHARE;
   IF r.id IS NULL OR r.delivery_mode<>'facilitated' OR r.facilitator_id<>v_actor
      OR r.started_at IS NULL OR r.state NOT IN ('running','ended')
   THEN RAISE EXCEPTION 'exact facilitated run and host required' USING ERRCODE='insufficient_privilege'; END IF;
   IF reason_text IS NULL OR length(reason_text)>2000
   THEN RAISE EXCEPTION 'independent verification explanation required' USING ERRCODE='check_violation'; END IF;
 ELSIF reason_text IS NOT NULL THEN
   RAISE EXCEPTION 'verification explanation requires an exact run' USING ERRCODE='check_violation';
 END IF;
 audit_key:=md5('session-attendance-verification:'||p_revision::text)::uuid;
 SELECT * INTO existing FROM session_attendance WHERE id=p_revision;
 IF FOUND THEN
   IF existing.participant_id<>p_participant OR existing.recorded_by<>v_actor OR existing.state<>p_state
      OR existing.supersedes_id IS DISTINCT FROM p_expected_head
   THEN RAISE EXCEPTION 'session attendance replay conflict' USING ERRCODE='unique_violation'; END IF;
   SELECT * INTO receipt FROM audit_events WHERE id=audit_key;
   IF p_run IS NOT NULL AND (receipt.id IS NULL OR receipt.details->>'runId' IS DISTINCT FROM p_run::text
      OR receipt.details->>'explanation' IS DISTINCT FROM reason_text)
   THEN RAISE EXCEPTION 'verification replay conflict' USING ERRCODE='unique_violation'; END IF;
   RETURN existing.id;
 END IF;
 IF cs.state NOT IN ('in_progress','completed')
 THEN RAISE EXCEPTION 'attendance requires open or completed session' USING ERRCODE='check_violation'; END IF;
 IF p_run IS NOT NULL THEN
   v_end:=least(coalesce(r.ended_at,r.started_at+interval '8 hours'),r.started_at+interval '8 hours');
   IF v_now<r.started_at OR v_now>=v_end+interval '48 hours'
   THEN RAISE EXCEPTION 'independent verification window closed' USING ERRCODE='check_violation'; END IF;
 END IF;
 SELECT * INTO prior FROM session_attendance WHERE participant_id=sp.id AND is_current FOR UPDATE;
 IF prior.id IS DISTINCT FROM p_expected_head
 THEN RAISE EXCEPTION 'attendance revision conflict' USING ERRCODE='serialization_failure'; END IF;
 IF prior.id IS NOT NULL THEN UPDATE session_attendance SET is_current=false WHERE id=prior.id; END IF;
 INSERT INTO session_attendance(id,participant_id,recorded_by,state,observed_at,supersedes_id,is_current)
 VALUES(p_revision,p_participant,v_actor,p_state,v_now,prior.id,true);
 IF p_run IS NOT NULL THEN
   INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
   VALUES(audit_key,v_actor,'session.attendance.independently_verified','session_attendance',p_revision,v_now,
     jsonb_build_object('runId',p_run,'participantId',p_participant,'explanation',reason_text,
       'effectiveEnd',v_end,'windowClosesAt',v_end+interval '48 hours'),p_session);
 END IF;
 RETURN p_revision;
END $$;

-- Preserve the pre-existing signature, but never let it bypass facilitated
-- verification. Non-facilitated attendance retains its canonical workflow.
CREATE OR REPLACE FUNCTION becomuna_auth.record_attendance(
 p_session uuid,p_token_digest text,p_participant uuid,p_revision uuid,p_expected_head uuid,p_state text
) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.record_attendance(p_session,p_token_digest,p_participant,p_revision,p_expected_head,p_state,NULL::uuid,NULL::text,NULL::uuid)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.record_attendance(uuid,text,uuid,uuid,uuid,text,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_attendance(uuid,text,uuid,uuid,uuid,text,uuid,text,uuid) TO becomuna_app;

-- A staff-only precondition for the existing session attendance UI.
-- The client never guesses a delivery mode or computes authority from pairing.
CREATE OR REPLACE FUNCTION becomuna_auth.session_attendance_verification_context(p_occurrence uuid)
RETURNS TABLE(
 requires_verification boolean,run_id uuid,closes_at timestamptz,verification_open boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT cs.delivery_mode='facilitated',r.id,r.closes_at,
   cs.state IN ('in_progress','completed') AND
   (cs.delivery_mode<>'facilitated' OR (r.id IS NOT NULL AND now()>=r.started_at AND now()<r.closes_at))
 FROM class_sessions cs JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
 LEFT JOIN LATERAL (
   SELECT run.id,run.started_at,
     least(coalesce(run.ended_at,run.started_at+interval '8 hours'),run.started_at+interval '8 hours')+interval '48 hours' closes_at
   FROM session_delivery_runs run
   WHERE run.session_id=cs.id AND run.delivery_mode='facilitated'
     AND run.facilitator_id=becomuna_auth.actor() AND run.state IN ('running','ended') AND run.started_at IS NOT NULL
   ORDER BY run.started_at DESC,run.id LIMIT 1
 ) r ON true
 WHERE cs.id=p_occurrence AND becomuna_auth.require_workspace_operation(d.operation_id)=d.operation_id
   AND EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=cs.id AND ss.person_id=becomuna_auth.actor()
     AND ss.role IN ('teacher','instructor','facilitator'))
   AND (becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery')
     OR EXISTS(SELECT 1 FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
       WHERE sp.session_id=cs.id AND becomuna_auth.effective_grant(ce.person_id,d.operation_id,d.id,c.id,'write_attendance')))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.session_attendance_verification_context(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.session_attendance_verification_context(uuid) TO becomuna_app;

-- Source: candidates/attendance-advance-notices.sql
-- Unallocated model addition: a prospective notice has no attendance decision FK
-- because the official determination may not exist yet. It never creates one.
CREATE TABLE IF NOT EXISTS attendance_absence_notices (
 id uuid PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT now(),
 enrollment_id uuid NOT NULL REFERENCES enrollments(id),
 attendance_date date NOT NULL,
 reported_by uuid NOT NULL REFERENCES persons(id),
 reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 2000),
 state text NOT NULL DEFAULT 'submitted' CHECK (state IN ('submitted','acknowledged','withdrawn')),
 resolution_id uuid UNIQUE,
 resolved_by uuid REFERENCES persons(id),
 resolved_at timestamptz,
 CONSTRAINT attendance_notice_resolution CHECK (
   (state='submitted' AND num_nonnulls(resolution_id,resolved_by,resolved_at)=0)
   OR (state IN ('acknowledged','withdrawn') AND num_nonnulls(resolution_id,resolved_by,resolved_at)=3)
 )
);
CREATE UNIQUE INDEX IF NOT EXISTS attendance_notice_one_open_day ON attendance_absence_notices(enrollment_id,attendance_date)
 WHERE state IN ('submitted','acknowledged');
CREATE INDEX IF NOT EXISTS attendance_notice_enrollment_date ON attendance_absence_notices(enrollment_id,attendance_date);
ALTER TABLE attendance_absence_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON attendance_absence_notices FROM PUBLIC,becomuna_app;

-- Internal schedule projection: actual noncanceled native occurrences, in the
-- unique physical site timezone when available; remote sessions use calendar time.
-- Ambiguous physical/multisite delivery does not guess a learner's location.
CREATE FUNCTION becomuna_auth.attendance_notice_schedule(p_subject uuid,p_from date,p_to date)
RETURNS TABLE(enrollment_id uuid,operation_id uuid,operation_name text,program_name text,
 attendance_date date,occurrence_ids uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH locations AS (
   SELECT rr.event_id,count(DISTINCT s.id) AS site_count,min(s.timezone) AS timezone
   FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
   JOIN sites s ON s.id=sp.site_id
   WHERE rr.state IN ('confirmed','released') AND s.kind='physical' AND sp.kind<>'virtual'
   GROUP BY rr.event_id
 ), days AS (
   SELECT e.id AS en,d.operation_id AS op,o.name AS operation_name,d.name AS program_name,
     (ev.starts_at AT TIME ZONE CASE WHEN loc.site_count=1 THEN loc.timezone ELSE cal.timezone END)::date AS day,
     cs.id AS occurrence
   FROM enrollments e JOIN deployments d ON d.id=e.deployment_id JOIN operations o ON o.id=d.operation_id
   JOIN class_enrollments ce ON ce.enrollment_id=e.id AND ce.person_id=e.person_id
   JOIN classes c ON c.id=ce.class_id AND c.deployment_id=d.id
   JOIN class_sessions cs ON cs.class_id=c.id
   JOIN calendar_events ev ON ev.id=cs.event_id
   JOIN calendars cal ON cal.id=ev.calendar_id AND cal.operation_id=d.operation_id
   LEFT JOIN locations loc ON loc.event_id=ev.id
   WHERE e.person_id=p_subject AND e.state='active' AND ce.state='active'
     AND c.state='active' AND cs.state='scheduled' AND ev.state='scheduled'
     AND ev.kind='instruction'
     AND e.starts_at<ev.ends_at AND (e.ends_at IS NULL OR e.ends_at>ev.starts_at)
     AND ce.starts_at<ev.ends_at AND (ce.ends_at IS NULL OR ce.ends_at>ev.starts_at)
     AND ev.ends_at>now()
     AND (cs.delivery_mode='online_live' OR (cs.delivery_mode IN ('onsite','facilitated') AND loc.site_count=1))
 )
 SELECT en,op,operation_name,program_name,day,array_agg(DISTINCT occurrence ORDER BY occurrence)
 FROM days WHERE day BETWEEN p_from AND p_to
 GROUP BY en,op,operation_name,program_name,day
$$;
REVOKE ALL ON FUNCTION becomuna_auth.attendance_notice_schedule(uuid,date,date) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.personal_attendance_notice_days(p_subject uuid,p_from date,p_to date)
RETURNS TABLE(enrollment_id uuid,operation_id uuid,operation_name text,program_name text,
 attendance_date date,occurrence_ids uuid[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>30
 THEN RAISE EXCEPTION 'select a date range of at most 31 days' USING ERRCODE='check_violation'; END IF;
 IF p_subject IS NULL OR NOT (p_subject=becomuna_auth.actor() OR EXISTS(
  SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=becomuna_auth.actor()
   AND ga.dependent_id=p_subject AND ga.revoked_at IS NULL AND ga.valid_from<=now()
   AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.scope @> '{"attendance":true}'::jsonb
 )) THEN RAISE EXCEPTION 'attendance notice subject not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN QUERY SELECT s.* FROM becomuna_auth.attendance_notice_schedule(p_subject,p_from,p_to) s
 ORDER BY s.attendance_date,s.enrollment_id;
END $$;

CREATE FUNCTION becomuna_auth.submit_attendance_absence_notice(
 p_session uuid,p_digest text,p_notice uuid,p_enrollment uuid,p_date date,p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 e enrollments%ROWTYPE; prior attendance_absence_notices%ROWTYPE;
BEGIN
 IF p_notice IS NULL OR p_date IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000
 THEN RAISE EXCEPTION 'invalid absence notice' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO e FROM enrollments WHERE id=p_enrollment;
 IF e.id IS NULL OR NOT (e.person_id=v_actor OR EXISTS(
  SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=v_actor AND ga.dependent_id=e.person_id
   AND ga.revoked_at IS NULL AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
   AND ga.scope @> '{"attendance":true}'::jsonb
 )) THEN RAISE EXCEPTION 'absence notice not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('absence-notice-id:'||p_notice::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-day:'||p_enrollment::text||':'||p_date::text,0));
 SELECT * INTO prior FROM attendance_absence_notices WHERE id=p_notice;
 IF FOUND THEN
  IF prior.reported_by<>v_actor OR prior.enrollment_id<>p_enrollment OR prior.attendance_date<>p_date OR prior.reason<>btrim(p_reason)
  THEN RAISE EXCEPTION 'absence notice replay conflict' USING ERRCODE='unique_violation'; END IF;
  RETURN prior.id;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.attendance_notice_schedule(e.person_id,p_date,p_date) s WHERE s.enrollment_id=e.id)
 OR EXISTS(SELECT 1 FROM daily_attendance a WHERE a.enrollment_id=e.id AND a.attendance_date=p_date AND a.is_current)
 THEN RAISE EXCEPTION 'advance notice requires an upcoming scheduled day without an official decision' USING ERRCODE='check_violation'; END IF;
 INSERT INTO attendance_absence_notices(id,enrollment_id,attendance_date,reported_by,reason)
 VALUES(p_notice,p_enrollment,p_date,v_actor,btrim(p_reason));
 INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(md5('absence-notice:'||p_notice::text)::uuid,v_actor,'attendance.notice.submitted','attendance_absence_notice',p_notice,clock_timestamp(),
 jsonb_build_object('enrollmentId',p_enrollment,'date',p_date),p_session);
 RETURN p_notice;
END $$;

CREATE FUNCTION becomuna_auth.resolve_attendance_absence_notice(
 p_session uuid,p_digest text,p_notice uuid,p_resolution uuid,p_state text,p_operation uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 n attendance_absence_notices%ROWTYPE; e enrollments%ROWTYPE; d deployments%ROWTYPE;
BEGIN
 IF p_resolution IS NULL OR p_state IS NULL OR p_state NOT IN ('acknowledged','withdrawn')
 THEN RAISE EXCEPTION 'invalid notice transition' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO n FROM attendance_absence_notices WHERE id=p_notice FOR UPDATE;
 SELECT * INTO e FROM enrollments WHERE id=n.enrollment_id;
 SELECT * INTO d FROM deployments WHERE id=e.deployment_id;
 IF n.id IS NULL THEN RAISE EXCEPTION 'notice unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_state='acknowledged' THEN
  IF p_operation IS DISTINCT FROM d.operation_id THEN RAISE EXCEPTION 'notice outside operation' USING ERRCODE='insufficient_privilege'; END IF;
  PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,NULL,'write_attendance');
 ELSE
  IF n.reported_by<>v_actor OR NOT (e.person_id=v_actor OR EXISTS(
   SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=v_actor AND ga.dependent_id=e.person_id
   AND ga.revoked_at IS NULL AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
   AND ga.scope @> '{"attendance":true}'::jsonb))
  THEN RAISE EXCEPTION 'notice withdrawal not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 END IF;
 IF n.resolution_id=p_resolution AND n.resolved_by=v_actor AND n.state=p_state THEN RETURN p_resolution; END IF;
 IF n.state<>'submitted' THEN RAISE EXCEPTION 'notice already resolved' USING ERRCODE='check_violation'; END IF;
 UPDATE attendance_absence_notices SET state=p_state,resolution_id=p_resolution,resolved_by=v_actor,resolved_at=clock_timestamp() WHERE id=n.id;
 INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(md5('absence-notice-resolution:'||p_resolution::text)::uuid,v_actor,'attendance.notice.'||p_state,
 'attendance_absence_notice',n.id,clock_timestamp(),jsonb_build_object('resolutionId',p_resolution),p_session);
 IF p_state='acknowledged' THEN
  INSERT INTO notifications(id,person_id,kind,payload,state)
  VALUES(md5('absence-notice-notification:'||p_resolution::text)::uuid,n.reported_by,'workflow',
   jsonb_build_object('event','attendance.notice.acknowledged','noticeId',n.id),'unread');
 END IF;
 RETURN p_resolution;
END $$;

CREATE FUNCTION becomuna_auth.list_attendance_absence_notices(
 p_subject uuid,p_operation uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(notice_id uuid,enrollment_id uuid,learner_id uuid,operation_id uuid,program_name text,
 attendance_date date,reported_by uuid,reason text,state text,resolved_by uuid,resolved_at timestamptz,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT n.id,e.id,e.person_id,d.operation_id,d.name,n.attendance_date,n.reported_by,n.reason,n.state,n.resolved_by,n.resolved_at,n.created_at
 FROM attendance_absence_notices n JOIN enrollments e ON e.id=n.enrollment_id JOIN deployments d ON d.id=e.deployment_id
 WHERE (p_operation IS NULL OR d.operation_id=p_operation) AND (p_after IS NULL OR n.id>p_after)
 AND ((p_subject IS NOT NULL AND e.person_id=p_subject AND
  (e.person_id=becomuna_auth.actor() OR (n.reported_by=becomuna_auth.actor() AND EXISTS(
   SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=becomuna_auth.actor() AND ga.dependent_id=p_subject
   AND ga.revoked_at IS NULL AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
   AND ga.scope @> '{"attendance":true}'::jsonb))))
 OR (p_subject IS NULL AND p_operation IS NOT NULL
  AND becomuna_auth.require_workspace_operation(p_operation)=p_operation
  AND becomuna_auth.has_role_permission(p_operation,d.id,NULL,'write_attendance')))
 ORDER BY n.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.personal_attendance_notice_days(uuid,date,date),
 becomuna_auth.submit_attendance_absence_notice(uuid,text,uuid,uuid,date,text),
 becomuna_auth.resolve_attendance_absence_notice(uuid,text,uuid,uuid,text,uuid),
 becomuna_auth.list_attendance_absence_notices(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.personal_attendance_notice_days(uuid,date,date),
 becomuna_auth.submit_attendance_absence_notice(uuid,text,uuid,uuid,date,text),
 becomuna_auth.resolve_attendance_absence_notice(uuid,text,uuid,uuid,text,uuid),
 becomuna_auth.list_attendance_absence_notices(uuid,uuid,integer,uuid) TO becomuna_app;
