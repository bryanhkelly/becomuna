-- 0300-registration-deadlines: when a program takes applications and a class
-- takes registrations.
-- 1. Staff say when applications to a program open and close.
-- 2. Staff say when registration for a class opens and closes.
-- 3. Outside those times a new application, registration or place in line is
--    refused. A seat already offered keeps its own deadline. Enrollment staff
--    can still place someone after closing, and that is recorded.
-- 4. Someone with the address still opens the program or class after it closes,
--    or before it opens, and reads when.
-- One new table. Existing functions keep their signatures. No row is changed
-- when this is applied: without a date, everything stays as it is.

CREATE TABLE public.application_windows (
  deployment_id uuid PRIMARY KEY REFERENCES public.deployments(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  opens_at timestamptz,
  closes_at timestamptz,
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  CONSTRAINT application_windows_order_check CHECK (closes_at > opens_at),
  CONSTRAINT application_windows_revision_check CHECK (revision > 0)
);
COMMENT ON TABLE public.application_windows IS 'When a running program takes applications';
CREATE INDEX application_windows_updated_by_idx ON public.application_windows (updated_by);
ALTER TABLE public.application_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.application_windows FROM PUBLIC, becomuna_app;

-- 1. Applications ----------------------------------------------------------------

-- Why a program takes no new application now, or null when nothing stops one.
-- Without a date, or for a program without the switch, nothing does.
CREATE FUNCTION becomuna_auth.deployment_applications_refusal(p_deployment uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM deployments d JOIN offering_versions ov ON ov.id = d.offering_version_id
      JOIN program_version_releases r ON r.program_version_id = ov.program_version_id AND NOT r.registration_open
      WHERE d.id = p_deployment) THEN 'applications are closed'
    WHEN EXISTS (SELECT 1 FROM application_windows w WHERE w.deployment_id = p_deployment AND w.opens_at > now())
      THEN 'applications have not opened yet'
    WHEN EXISTS (SELECT 1 FROM application_windows w WHERE w.deployment_id = p_deployment AND w.closes_at <= now())
      THEN 'applications are closed'
  END
$$;
CREATE OR REPLACE FUNCTION becomuna_auth.deployment_applications_closed(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.deployment_applications_refusal(p_deployment) IS NOT NULL
$$;
CREATE OR REPLACE FUNCTION becomuna_auth.deployment_applications_open(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM deployments d
    JOIN operations op ON op.id = d.operation_id AND op.status = 'active'
    JOIN offering_versions ov ON ov.id = d.offering_version_id AND ov.state = 'published'
    JOIN offerings f ON f.id = ov.offering_id AND f.status = 'available'
    JOIN program_version_settings s ON s.program_version_id = ov.program_version_id AND s.admission = 'application'
    JOIN program_version_releases r ON r.program_version_id = ov.program_version_id
      AND r.page_live AND r.registration_open
    WHERE d.id = p_deployment AND d.state = 'active' AND (d.ends_at IS NULL OR d.ends_at > now())
      AND NOT becomuna_auth.deployment_applications_closed(d.id))
$$;
CREATE OR REPLACE FUNCTION becomuna_auth.save_application_draft(
  p_session uuid, p_digest text, p_deployment uuid, p_application uuid, p_person uuid
) RETURNS TABLE (application_id uuid, deployment_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE actor_id uuid; dep deployments%ROWTYPE; existing applications%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO dep FROM deployments WHERE id = p_deployment AND state = 'active';
  IF dep.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id, p_person, dep.operation_id, dep.id, NULL) THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM applications WHERE id = p_application FOR UPDATE;
  IF NOT FOUND THEN
    IF becomuna_auth.deployment_applications_closed(dep.id) THEN
      IF becomuna_auth.actor_is_self_or_enrollment_guardian(p_person) THEN
        RAISE EXCEPTION '%', becomuna_auth.deployment_applications_refusal(dep.id) USING ERRCODE = 'check_violation';
      END IF;
      PERFORM becomuna_auth.office_audit(p_session, actor_id, 'application.started_after_closing', 'application', p_application,
        jsonb_build_object('reason', becomuna_auth.deployment_applications_refusal(dep.id)));
    END IF;
    INSERT INTO applications (id, deployment_id, person_id, submitted_at, state)
    VALUES (p_application, dep.id, p_person, NULL, 'draft');
  ELSIF existing.deployment_id <> dep.id OR existing.person_id <> p_person THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  ELSIF existing.state <> 'draft' THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN QUERY SELECT p_application, dep.id, p_person, (SELECT state FROM applications WHERE id = p_application);
END $$;
CREATE OR REPLACE FUNCTION becomuna_auth.submit_application(
  p_session uuid, p_digest text, p_deployment uuid, p_application uuid, p_person uuid
) RETURNS TABLE (application_id uuid, deployment_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE actor_id uuid; dep deployments%ROWTYPE; existing applications%ROWTYPE;
  was_draft boolean;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO dep FROM deployments WHERE id = p_deployment AND state = 'active';
  IF dep.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id, p_person, dep.operation_id, dep.id, NULL) THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM applications WHERE id = p_application FOR UPDATE;
  IF NOT FOUND THEN
    IF becomuna_auth.deployment_applications_closed(dep.id) THEN
      IF becomuna_auth.actor_is_self_or_enrollment_guardian(p_person) THEN
        RAISE EXCEPTION '%', becomuna_auth.deployment_applications_refusal(dep.id) USING ERRCODE = 'check_violation';
      END IF;
      PERFORM becomuna_auth.office_audit(p_session, actor_id, 'application.sent_after_closing', 'application', p_application,
        jsonb_build_object('reason', becomuna_auth.deployment_applications_refusal(dep.id)));
    END IF;
    INSERT INTO applications (id, deployment_id, person_id, submitted_at, state)
    VALUES (p_application, dep.id, p_person, now(), 'submitted');
  ELSIF existing.deployment_id <> dep.id OR existing.person_id <> p_person THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  ELSIF existing.state = 'draft' THEN
    was_draft := true;
    IF existing.submitted_at IS NULL AND becomuna_auth.deployment_applications_closed(dep.id) THEN
      IF becomuna_auth.actor_is_self_or_enrollment_guardian(p_person) THEN
        RAISE EXCEPTION '%', becomuna_auth.deployment_applications_refusal(dep.id) USING ERRCODE = 'check_violation';
      END IF;
      PERFORM becomuna_auth.office_audit(p_session, actor_id, 'application.sent_after_closing', 'application', p_application,
        jsonb_build_object('reason', becomuna_auth.deployment_applications_refusal(dep.id)));
    END IF;
    UPDATE applications SET state = 'submitted', submitted_at = now()
    WHERE id = p_application AND state = 'draft';
  ELSIF existing.state NOT IN ('submitted', 'under_review', 'decided') THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  ELSE
    was_draft := false;
  END IF;
  IF was_draft THEN
    UPDATE admission_application_review_items
    SET state = 'satisfied', satisfied_at = clock_timestamp()
    WHERE application_id = p_application
      AND item_kind = 'information_request'
      AND state = 'open';
  END IF;
  RETURN QUERY SELECT p_application, dep.id, p_person, (SELECT state FROM applications WHERE id = p_application);
END $$;

-- A program or class anyone may join, whatever its dates say today. Only
-- reads of one named program or class use this; lists show what is open now.
CREATE FUNCTION becomuna_auth.deployment_announced(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM deployments d
    JOIN operations op ON op.id = d.operation_id AND op.status = 'active'
    JOIN offering_versions ov ON ov.id = d.offering_version_id AND ov.state = 'published'
    JOIN offerings f ON f.id = ov.offering_id AND f.status = 'available'
    WHERE d.id = p_deployment AND d.state = 'active' AND (d.ends_at IS NULL OR d.ends_at > now())
      AND (EXISTS (SELECT 1 FROM registration_windows w JOIN classes c ON c.id = w.class_id
          WHERE w.deployment_id = d.id AND w.state = 'open' AND w.audience = 'open'
            AND c.state = 'active' AND (c.ends_at IS NULL OR c.ends_at > now()))
        OR EXISTS (SELECT 1 FROM program_version_settings s
          JOIN program_version_releases r ON r.program_version_id = s.program_version_id AND r.page_live AND r.registration_open
          WHERE s.program_version_id = ov.program_version_id AND s.admission = 'application')))
$$;
CREATE OR REPLACE FUNCTION becomuna_auth.deployment_admission(p_deployment uuid)
RETURNS TABLE(takes_applications boolean, applications_open boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT rules.credit OR rules.chosen,
    d.state = 'active' AND (
      EXISTS (SELECT 1 FROM applications a WHERE a.deployment_id = d.id AND a.state = 'draft'
        AND a.submitted_at IS NOT NULL AND becomuna_auth.actor_is_self_or_enrollment_guardian(a.person_id))
      OR (NOT becomuna_auth.deployment_applications_closed(d.id) AND (rules.credit
        OR becomuna_auth.deployment_applications_open(d.id)
        OR (rules.chosen AND becomuna_auth.follows_application(d.id)))))
  FROM deployments d
  JOIN offering_versions ov ON ov.id = d.offering_version_id
  CROSS JOIN LATERAL (SELECT
    COALESCE((ov.configuration->>'creditEligible')::boolean, false) AS credit,
    EXISTS (SELECT 1 FROM program_version_settings s
      WHERE s.program_version_id = ov.program_version_id AND s.admission = 'application') AS chosen) rules
  WHERE d.id = p_deployment
    AND (becomuna_auth.can_see_deployment(d.id) OR becomuna_auth.follows_application(d.id)
      OR becomuna_auth.deployment_announced(d.id))
$$;
CREATE OR REPLACE FUNCTION becomuna_auth.deployment_detail(p_deployment uuid)
 RETURNS TABLE(id uuid, name text, state text, operation_id uuid, offering_version_id uuid, offering_id uuid, program_id uuid, credit_eligible boolean, authorization_state text, starts_at timestamp with time zone, ends_at timestamp with time zone, timezone text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT d.id, d.name, d.state, d.operation_id, d.offering_version_id, off.id, off.program_id,
         COALESCE((ov.configuration->>'creditEligible')::boolean, false),
         oa.state, d.starts_at, d.ends_at, c.timezone
  FROM deployments d
  JOIN offering_versions ov ON ov.id = d.offering_version_id
  JOIN offerings off ON off.id = ov.offering_id
  LEFT JOIN LATERAL (
    SELECT state FROM operating_authorizations
    WHERE state = 'approved' AND (deployment_id = d.id
      OR id = becomuna_auth.operating_authorization_for(d.operation_id, d.id))
    ORDER BY valid_from DESC LIMIT 1
  ) oa ON true
  LEFT JOIN LATERAL (
    SELECT timezone FROM calendars WHERE operation_id = d.operation_id ORDER BY id LIMIT 1
  ) c ON true
  WHERE d.id = p_deployment AND (
    becomuna_auth.can_see_deployment(d.id) OR becomuna_auth.follows_application(d.id)
    OR becomuna_auth.deployment_announced(d.id)
  );
$function$;
CREATE OR REPLACE FUNCTION becomuna_auth.deployment_classes(p_deployment uuid)
RETURNS TABLE (id uuid, title text, state text, delivery_mode text, capacity integer, session_count integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id, c.title, c.state, c.delivery_mode, c.capacity,
         (SELECT count(*)::integer FROM class_sessions s WHERE s.class_id = c.id)
  FROM classes c
  WHERE c.deployment_id = p_deployment AND (
    becomuna_auth.can_see_deployment(p_deployment)
    OR becomuna_auth.follows_application(p_deployment)
    OR becomuna_auth.deployment_announced(p_deployment)
  )
  ORDER BY c.id
  LIMIT 50;
$$;

CREATE FUNCTION becomuna_auth.application_window(p_deployment uuid)
RETURNS TABLE(opens_at timestamptz, closes_at timestamptz, revision integer, time_zone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT w.opens_at, w.closes_at, COALESCE(w.revision, 0), becomuna_auth.school_office_timezone(d.operation_id)
  FROM deployments d LEFT JOIN application_windows w ON w.deployment_id = d.id
  WHERE d.id = p_deployment AND (becomuna_auth.can_see_deployment(d.id)
    OR becomuna_auth.follows_application(d.id) OR becomuna_auth.deployment_announced(d.id))
$$;

CREATE FUNCTION becomuna_auth.set_application_window(
  p_session uuid, p_digest text, p_deployment uuid, p_expected integer, p_opens timestamptz, p_closes timestamptz
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; dep deployments%ROWTYPE; prior application_windows%ROWTYPE;
BEGIN
  SELECT * INTO dep FROM deployments WHERE id = p_deployment FOR UPDATE;
  IF dep.id IS NULL THEN RAISE EXCEPTION 'enrollment access denied' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  IF p_closes <= p_opens THEN
    RAISE EXCEPTION 'closing comes after opening' USING ERRCODE='check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM offering_versions ov LEFT JOIN program_version_settings s ON s.program_version_id = ov.program_version_id
      WHERE ov.id = dep.offering_version_id AND (s.admission = 'application' OR ov.configuration->>'creditEligible' = 'true')) THEN
    RAISE EXCEPTION 'program takes no applications' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO prior FROM application_windows w WHERE w.deployment_id = dep.id;
  -- The same dates again are the same request.
  IF prior.deployment_id IS NOT NULL AND prior.opens_at IS NOT DISTINCT FROM p_opens
     AND prior.closes_at IS NOT DISTINCT FROM p_closes AND p_expected IN (prior.revision, prior.revision - 1) THEN
    RETURN prior.revision;
  END IF;
  IF COALESCE(prior.revision, 0) IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'application dates revision conflict' USING ERRCODE='40001';
  END IF;
  INSERT INTO application_windows(deployment_id, opens_at, closes_at, updated_by) VALUES (dep.id, p_opens, p_closes, v_actor)
  ON CONFLICT (deployment_id) DO UPDATE SET opens_at = EXCLUDED.opens_at, closes_at = EXCLUDED.closes_at,
    revision = application_windows.revision + 1, updated_at = clock_timestamp(), updated_by = v_actor;
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'application_dates.set', 'deployment', dep.id,
    jsonb_build_object('opensAt', p_opens, 'closesAt', p_closes));
  RETURN p_expected + 1;
END $$;

-- 2. Class registration ----------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.set_registration(
  p_session uuid, p_digest text, p_class uuid, p_window uuid, p_open boolean, p_audience text
) RETURNS TABLE (window_id uuid, class_id uuid, state text, audience text, offering_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  offering_status text;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_enrollment');
  IF p_audience NOT IN ('enrolled', 'invited', 'open') THEN
    RAISE EXCEPTION 'registration payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT o.status INTO offering_status
  FROM offering_versions ov
  JOIN offerings o ON o.id = ov.offering_id
  WHERE ov.id = dep.offering_version_id;
  INSERT INTO registration_windows (id, deployment_id, class_id, opens_at, closes_at, capacity, audience, eligibility, state)
  VALUES (
    p_window, dep.id, cls.id, now(),
    CASE WHEN p_open THEN NULL ELSE now() END,
    cls.capacity, p_audience, '{}'::jsonb,
    CASE WHEN p_open THEN 'open' ELSE 'closed' END
  )
  ON CONFLICT (id) DO UPDATE
  SET state = EXCLUDED.state,
      audience = EXCLUDED.audience,
      -- Saving an open registration again keeps the closing time staff set.
      closes_at = CASE WHEN p_open THEN CASE WHEN registration_windows.state = 'open'
          AND registration_windows.closes_at > now() THEN registration_windows.closes_at END
        ELSE EXCLUDED.closes_at END,
      opens_at = CASE WHEN p_open AND registration_windows.state <> 'open'
        THEN LEAST(registration_windows.opens_at, now()) ELSE registration_windows.opens_at END
  WHERE registration_windows.class_id = cls.id AND registration_windows.deployment_id = dep.id;
  IF NOT EXISTS (
    SELECT 1 FROM registration_windows
    WHERE id = p_window AND class_id = cls.id
      AND state = CASE WHEN p_open THEN 'open' ELSE 'closed' END
      AND audience = p_audience
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY
  SELECT p_window, cls.id, CASE WHEN p_open THEN 'open' ELSE 'closed' END, p_audience, offering_status;
END $$;

-- Opens registration with its dates, or closes it. History reads it as the same
-- action as opening without dates.
CREATE FUNCTION becomuna_auth.set_registration_dates(
  p_session uuid, p_digest text, p_class uuid, p_window uuid, p_open boolean, p_audience text,
  p_opens timestamptz, p_closes timestamptz, p_command uuid
) RETURNS TABLE(window_id uuid, class_id uuid, state text, audience text, offering_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE dep deployments%ROWTYPE; saved jsonb; request_data jsonb; result_row record;
BEGIN
  PERFORM 1 FROM classes c WHERE c.id = p_class FOR UPDATE;
  SELECT d.* INTO dep FROM classes c JOIN deployments d ON d.id = c.deployment_id WHERE c.id = p_class;
  IF dep.id IS NULL THEN RAISE EXCEPTION 'registration not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  PERFORM becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, p_class, 'write_enrollment');
  request_data := jsonb_build_object('classId', p_class, 'windowId', p_window, 'open', p_open, 'audience', p_audience,
    'opensAt', p_opens, 'closesAt', p_closes);
  SELECT a.details->'result' INTO saved FROM audit_events a WHERE a.id = p_command;
  IF FOUND THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'set_registration', request_data);
    RETURN QUERY SELECT (saved->>'windowId')::uuid, p_class, saved->>'state', saved->>'audience', saved->>'offeringStatus';
    RETURN;
  END IF;
  IF p_closes <= p_opens THEN
    RAISE EXCEPTION 'closing comes after opening' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO result_row FROM becomuna_auth.set_registration(p_session, p_digest, p_class, p_window, p_open, p_audience);
  IF p_open THEN
    UPDATE registration_windows w SET opens_at = COALESCE(p_opens, LEAST(w.opens_at, now())), closes_at = p_closes WHERE w.id = p_window;
  END IF;
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'set_registration', request_data,
    jsonb_build_object('windowId', result_row.window_id, 'state', result_row.state, 'audience', result_row.audience, 'offeringStatus', result_row.offering_status));
  RETURN QUERY SELECT result_row.window_id, result_row.class_id, result_row.state, result_row.audience, result_row.offering_status;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.class_registration(p_class uuid)
RETURNS TABLE (
  class_id uuid, title text, delivery_mode text, state text, capacity integer, occupied integer,
  held integer, remaining integer, window_id uuid, window_state text, audience text,
  credit_eligible boolean, entitlement_required boolean, session_count integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id, c.title, c.delivery_mode, c.state, c.capacity,
         (SELECT count(*)::integer FROM class_enrollments ce WHERE ce.class_id = c.id AND ce.state IN ('pending', 'active')),
         held_seats(c.id, now()),
         CASE WHEN c.capacity IS NULL THEN NULL
              ELSE c.capacity
                - (SELECT count(*)::integer FROM class_enrollments ce WHERE ce.class_id = c.id AND ce.state IN ('pending', 'active'))
                - held_seats(c.id, now())
         END,
         w.id, CASE WHEN w.state <> 'open' THEN w.state WHEN w.opens_at > now() THEN 'scheduled'
           WHEN w.closes_at <= now() THEN 'closed' ELSE 'open' END, w.audience,
         COALESCE((ov.configuration->>'creditEligible')::boolean, false),
         EXISTS (
           SELECT 1 FROM prices pr
           WHERE pr.offering_version_id = d.offering_version_id AND pr.amount > 0
             AND pr.valid_from <= now() AND (pr.valid_to IS NULL OR pr.valid_to > now())
         ),
         (SELECT count(*)::integer FROM class_sessions s WHERE s.class_id = c.id)
  FROM classes c
  JOIN deployments d ON d.id = c.deployment_id
  JOIN offering_versions ov ON ov.id = d.offering_version_id
  LEFT JOIN LATERAL (
    SELECT id, state, audience, opens_at, closes_at FROM registration_windows
    WHERE class_id = c.id
    ORDER BY CASE WHEN state = 'open' THEN 0 ELSE 1 END, opens_at DESC
    LIMIT 1
  ) w ON true
  WHERE c.id = p_class AND (
    becomuna_auth.can_see_deployment(d.id)
    -- Someone admitted chooses a class after applications close, too.
    OR becomuna_auth.follows_application(d.id)
    -- Someone with the address reads when it opens, or that it has closed.
    OR becomuna_auth.deployment_announced(d.id)
    OR EXISTS (
      SELECT 1 FROM class_enrollments ce
      WHERE ce.class_id = c.id AND ce.person_id = becomuna_auth.actor()
    )
    OR EXISTS (
      SELECT 1 FROM class_staff_assignments sa
      WHERE sa.class_id = c.id AND sa.person_id = becomuna_auth.actor()
        AND sa.valid_from <= now() AND (sa.valid_to IS NULL OR sa.valid_to > now())
    )
  );
$$;

CREATE FUNCTION becomuna_auth.class_registration_dates(p_class uuid)
RETURNS TABLE(opens_at timestamptz, closes_at timestamptz, time_zone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT w.opens_at, w.closes_at, becomuna_auth.school_office_timezone(d.operation_id)
  FROM becomuna_auth.class_registration(p_class) r
  JOIN classes c ON c.id = r.class_id JOIN deployments d ON d.id = c.deployment_id
  LEFT JOIN registration_windows w ON w.id = r.window_id
$$;

-- 3. Outside the dates -------------------------------------------------------------

-- The registration that decides for this person: the one open now; otherwise the
-- one their offered seat belongs to; otherwise, for enrollment staff placing
-- somebody, the last one that closed. Its audience and consent still apply.
CREATE FUNCTION becomuna_auth.registration_window_for(p_class uuid, p_person uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT found.id FROM (
    SELECT w.id, w.opens_at,
      w.state = 'open' AND w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now()) AS open,
      EXISTS (SELECT 1 FROM waitlist_entries e JOIN seat_reservations r ON r.waitlist_id = e.id
        WHERE e.window_id = w.id AND e.person_id = p_person AND e.state = 'offered'
          AND r.state = 'held' AND r.expires_at > now()) AS offered,
      (w.state = 'closed' OR (w.state = 'open' AND w.closes_at <= now()))
        AND becomuna_auth.actor() IS NOT NULL AND NOT becomuna_auth.actor_is_self_or_enrollment_guardian(p_person) AS by_staff
    FROM registration_windows w WHERE w.class_id = p_class
  ) found
  WHERE found.open OR found.offered OR found.by_staff
  ORDER BY found.open DESC, found.offered DESC, found.opens_at DESC, found.id LIMIT 1
$$;
CREATE OR REPLACE FUNCTION becomuna_auth.assert_class_enrollment_eligible(
  p_actor uuid, p_person uuid, p_class uuid, p_credit_mode text, p_offer uuid, p_repeat uuid,
  p_class_enrollment uuid, p_purpose text
) RETURNS TABLE (prior_enrollment_id uuid, local_identifier text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  credit_ok boolean;
  price_amount numeric;
  prior_id uuid;
  authz class_repeat_authorizations%ROWTYPE;
  offer_person uuid;
  offer_application uuid;
  offer_application_state text;
  offer_decision_id uuid;
  offer_deployment uuid;
  offer_decision text;
  offer_state text;
  offer_expires timestamptz;
  profile_identifier text;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF cls.id IS NULL OR dep.state <> 'active' OR cls.state <> 'active' OR op.id IS NULL THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT becomuna_auth.enrollment_actor_may_represent(p_actor, p_person, dep.operation_id, dep.id, cls.id) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF op.status <> 'active' OR (cls.ends_at IS NOT NULL AND cls.ends_at <= now())
     OR (dep.ends_at IS NOT NULL AND dep.ends_at <= now()) THEN
    RAISE EXCEPTION 'class or enrollment is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF p_credit_mode NOT IN ('credit', 'noncredit', 'audit') THEN
    RAISE EXCEPTION 'credit mode is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  SELECT (ov.configuration->>'creditEligible')::boolean INTO credit_ok
  FROM offering_versions ov WHERE ov.id = dep.offering_version_id;
  IF p_credit_mode = 'credit' AND (credit_ok IS DISTINCT FROM true OR op.kind <> 'school') THEN
    RAISE EXCEPTION 'credit mode is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  SELECT profile.local_identifier INTO profile_identifier
  FROM person_operation_profiles profile
  WHERE profile.person_id = p_person AND profile.operation_id = dep.operation_id;
  IF p_credit_mode = 'credit' AND profile_identifier IS NULL AND NOT EXISTS (
    SELECT 1 FROM person_operation_profiles profile
    WHERE profile.person_id = p_person AND profile.operation_id = dep.operation_id
  ) THEN
    RAISE EXCEPTION 'learner profile is required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_purpose IS DISTINCT FROM 'transfer' THEN
    SELECT * INTO win FROM registration_windows
    WHERE id = becomuna_auth.registration_window_for(cls.id, p_person);
    IF win.id IS NULL AND EXISTS (SELECT 1 FROM registration_windows w
        WHERE w.class_id = cls.id AND w.state = 'open' AND w.opens_at > now()) THEN
      RAISE EXCEPTION 'registration has not opened yet' USING ERRCODE = 'check_violation';
    END IF;
    IF win.id IS NULL THEN
      RAISE EXCEPTION 'registration is closed' USING ERRCODE = 'check_violation';
    END IF;
    IF win.audience = 'enrolled' AND NOT EXISTS (
      SELECT 1 FROM enrollments enrolled
      WHERE enrolled.person_id = p_person AND enrolled.deployment_id = dep.id
        AND enrolled.state IN ('pending', 'active')
        AND enrolled.starts_at <= now() AND (enrolled.ends_at IS NULL OR enrolled.ends_at > now())
    ) THEN
      RAISE EXCEPTION 'registration audience is not eligible' USING ERRCODE = 'check_violation';
    END IF;
    IF win.audience = 'invited' AND NOT EXISTS (
      SELECT 1 FROM admission_offers ao
      JOIN admission_decisions ad ON ad.id = ao.decision_id
      JOIN applications ap ON ap.id = ad.application_id
      WHERE ao.id = p_offer AND ap.person_id = p_person AND ap.deployment_id = dep.id
        AND ad.decision = 'admit' AND ao.state IN ('pending','accepted')
        AND (ao.state = 'accepted' OR ao.expires_at IS NULL OR ao.expires_at > now())
    ) THEN
      RAISE EXCEPTION 'registration audience is not eligible' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF p_credit_mode = 'credit' AND p_offer IS NULL THEN
    RAISE EXCEPTION 'admission offer is required' USING ERRCODE = 'check_violation';
  END IF;
  SELECT amount INTO price_amount FROM prices
  WHERE offering_version_id = dep.offering_version_id
    AND valid_from <= now() AND (valid_to IS NULL OR valid_to > now())
  ORDER BY amount DESC LIMIT 1;
  IF price_amount IS NOT NULL AND price_amount > 0 AND NOT EXISTS (
    SELECT 1 FROM entitlements entitlement
    WHERE entitlement.offering_version_id = dep.offering_version_id AND entitlement.state = 'active'
      AND entitlement.valid_from <= now() AND (entitlement.valid_to IS NULL OR entitlement.valid_to > now())
      AND (entitlement.person_id = p_person OR entitlement.organization_id = op.operator_id)
  ) THEN
    RAISE EXCEPTION 'entitlement required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_offer IS NOT NULL THEN
    SELECT ap.person_id, ap.deployment_id, ad.decision, ao.state, ao.expires_at,
           ap.id, ap.state, ad.id
      INTO offer_person, offer_deployment, offer_decision, offer_state, offer_expires,
           offer_application, offer_application_state, offer_decision_id
    FROM admission_offers ao
    JOIN admission_decisions ad ON ad.id = ao.decision_id
    JOIN applications ap ON ap.id = ad.application_id
    WHERE ao.id = p_offer
    FOR SHARE OF ap;
    IF offer_person IS DISTINCT FROM p_person OR offer_deployment IS DISTINCT FROM dep.id
       OR offer_decision <> 'admit' OR offer_state NOT IN ('pending', 'accepted') THEN
      RAISE EXCEPTION 'admission offer is not available' USING ERRCODE = 'check_violation';
    END IF;
    -- Pending invitations must reflect the latest application decision. Lock
    -- the application against decide_application's FOR UPDATE before checking.
    -- Accepted admission is preserved; withdrawing it requires its lifecycle.
    IF offer_state = 'pending' AND (
      offer_application_state IS DISTINCT FROM 'decided'
      OR offer_decision_id IS DISTINCT FROM (
        SELECT d.id FROM admission_decisions d
        WHERE d.application_id = offer_application
        ORDER BY d.decided_at DESC, d.id DESC LIMIT 1
      )
    ) THEN
      RAISE EXCEPTION 'admission offer is not current' USING ERRCODE = 'check_violation';
    END IF;
    IF offer_state = 'pending' AND offer_expires IS NOT NULL AND offer_expires <= now() THEN
      RAISE EXCEPTION 'admission offer is expired' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF p_purpose IS DISTINCT FROM 'transfer' THEN
    SELECT id INTO prior_id FROM class_enrollments
    WHERE class_id = cls.id AND person_id = p_person AND state NOT IN ('pending', 'active')
    ORDER BY created_at DESC LIMIT 1;
    IF prior_id IS NOT NULL THEN
      IF p_repeat IS NULL THEN
        RAISE EXCEPTION 'repeat authorization required' USING ERRCODE = 'check_violation';
      END IF;
      SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat;
      IF authz.id IS NULL OR authz.person_id <> p_person OR authz.prior_enrollment_id <> prior_id
         OR authz.revoked_at IS NOT NULL OR (authz.expires_at IS NOT NULL AND authz.expires_at <= now())
         OR (authz.consumed_by_enrollment_id IS NOT NULL AND authz.consumed_by_enrollment_id IS DISTINCT FROM p_class_enrollment) THEN
        RAISE EXCEPTION 'repeat authorization belongs to another learner' USING ERRCODE = 'insufficient_privilege';
      END IF;
    ELSIF p_repeat IS NOT NULL THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  END IF;
  prior_enrollment_id := prior_id;
  local_identifier := profile_identifier;
  RETURN NEXT;
END $$;
CREATE OR REPLACE FUNCTION becomuna_auth.require_enrollment_consent(p_actor uuid, p_person uuid, p_class uuid, p_purpose text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
#variable_conflict use_column
DECLARE
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  prior class_enrollments%ROWTYPE;
  consent_row consents%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF p_purpose = 'transfer' THEN
    SELECT * INTO win FROM registration_windows
    WHERE class_id = cls.id AND state = 'open'
      AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
    ORDER BY opens_at DESC LIMIT 1;
  ELSE
    SELECT * INTO win FROM registration_windows
    WHERE id = becomuna_auth.registration_window_for(cls.id, p_person);
  END IF;
  IF win.id IS NULL OR win.consent_digest IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_purpose = 'transfer' THEN
    SELECT * INTO prior FROM class_enrollments
    WHERE person_id = p_person AND deployment_id = dep.id AND state = 'active'
    ORDER BY created_at DESC LIMIT 1;
    IF prior.consent_id IS NOT NULL THEN
      SELECT * INTO consent_row FROM consents WHERE id = prior.consent_id;
      IF consent_row.id IS NOT NULL
         AND consent_row.is_current
         AND consent_row.decision = 'granted'
         AND consent_row.subject_id = p_person
         AND consent_row.policy_revision = win.consent_digest
         AND consent_row.purpose='class_enrollment'
         AND consent_row.recorded_at<=now()
         AND EXISTS (SELECT 1 FROM consent_scopes s WHERE s.id=consent_row.consent_scope_id
           AND s.controller_id=op.operator_id AND s.purpose='class_enrollment' AND s.policy_version=win.consent_version
           AND (s.recipient_id IS NULL OR s.recipient_id=op.operator_id)
           AND (s.scope_id IS NULL OR becomuna_auth.scope_matches(s.scope_id,dep.operation_id,dep.id,cls.id)))
         AND (consent_row.expires_at IS NULL OR consent_row.expires_at > now()) THEN
        IF consent_row.actor_id IS DISTINCT FROM p_actor
           AND NOT becomuna_auth.enrollment_actor_may_represent(
             p_actor, p_person, dep.operation_id, dep.id, cls.id
           ) THEN
          RAISE EXCEPTION 'enrollment consent not authorized' USING ERRCODE = 'insufficient_privilege';
        END IF;
        RETURN prior.consent_id;
      END IF;
    END IF;
  END IF;
  SELECT c.* INTO consent_row
  FROM consents c
  JOIN consent_scopes s ON s.id = c.consent_scope_id
  WHERE c.subject_id = p_person
    AND c.is_current
    AND c.decision = 'granted'
    AND c.purpose = 'class_enrollment'
    AND c.policy_revision = win.consent_digest
    AND s.controller_id = op.operator_id
    AND s.purpose = 'class_enrollment'
    AND s.policy_version = win.consent_version
    AND c.recorded_at<=now()
    AND (s.recipient_id IS NULL OR s.recipient_id=op.operator_id)
    AND (s.scope_id IS NULL OR becomuna_auth.scope_matches(s.scope_id,dep.operation_id,dep.id,cls.id))
    AND (c.expires_at IS NULL OR c.expires_at > now())
  ORDER BY c.recorded_at DESC
  LIMIT 1;
  IF consent_row.id IS NULL THEN
    RAISE EXCEPTION 'enrollment consent required' USING ERRCODE = 'check_violation';
  END IF;
  IF consent_row.actor_id IS DISTINCT FROM p_actor
     AND NOT becomuna_auth.enrollment_actor_may_represent(
       p_actor, p_person, dep.operation_id, dep.id, cls.id
     ) THEN
    RAISE EXCEPTION 'enrollment consent not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN consent_row.id;
END $command$;
CREATE OR REPLACE FUNCTION becomuna_auth.accept_enrollment_consent(p_session uuid, p_digest text, p_person uuid, p_class uuid, p_consent uuid, p_scope uuid, p_version text, p_policy_digest text, p_accepted boolean)
 RETURNS TABLE(consent_id uuid, consent_scope_id uuid, subject_id uuid, actor_id uuid, policy_revision text, decision text, recorded_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  existing consents%ROWTYPE;
  scope consent_scopes%ROWTYPE;
  prior_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR SHARE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF cls.id IS NULL OR op.id IS NULL
     OR NOT becomuna_auth.enrollment_actor_may_represent(
       actor_id, p_person, dep.operation_id, dep.id, cls.id
     ) THEN
    RAISE EXCEPTION 'enrollment consent not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_accepted IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'current terms must be accepted' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO win FROM registration_windows
  WHERE id = becomuna_auth.registration_window_for(cls.id, p_person);
  IF win.id IS NULL OR win.consent_digest IS NULL THEN
    RAISE EXCEPTION 'enrollment consent policy is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF btrim(p_version) IS DISTINCT FROM win.consent_version
     OR p_policy_digest IS DISTINCT FROM win.consent_digest THEN
    RAISE EXCEPTION 'consent policy does not match' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM consents WHERE id = p_consent;
  IF FOUND THEN
    IF existing.subject_id IS DISTINCT FROM p_person
       OR existing.actor_id IS DISTINCT FROM actor_id
       OR existing.purpose IS DISTINCT FROM 'class_enrollment'
       OR existing.policy_revision IS DISTINCT FROM p_policy_digest
       OR existing.decision IS DISTINCT FROM 'granted'
       OR existing.consent_scope_id IS DISTINCT FROM p_scope THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.consent_scope_id, existing.subject_id,
      existing.actor_id, existing.policy_revision, existing.decision, existing.recorded_at;
    RETURN;
  END IF;
  -- Serialize all decisions for this subject, including first acceptance.
  PERFORM 1 FROM persons WHERE id=p_person FOR UPDATE;
  SELECT * INTO scope FROM consent_scopes WHERE id = p_scope;
  IF FOUND THEN
    IF scope.controller_id IS DISTINCT FROM op.operator_id
       OR scope.purpose IS DISTINCT FROM 'class_enrollment'
       OR scope.policy_version IS DISTINCT FROM win.consent_version
       OR (scope.recipient_id IS NOT NULL AND scope.recipient_id<>op.operator_id)
       OR (scope.scope_id IS NOT NULL AND NOT becomuna_auth.scope_matches(scope.scope_id,dep.operation_id,dep.id,cls.id)) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO consent_scopes(id, controller_id, purpose, policy_version)
    VALUES (p_scope, op.operator_id, 'class_enrollment', win.consent_version);
  END IF;
  SELECT id INTO prior_id FROM consents
  WHERE subject_id=p_person AND consent_scope_id=p_scope AND is_current FOR UPDATE;
  UPDATE consents SET is_current = false WHERE id=prior_id;
  INSERT INTO consents(
    id, subject_id, actor_id, purpose, policy_revision, decision,
    recorded_at, is_current, consent_scope_id, supersedes_id
  ) VALUES (
    p_consent, p_person, actor_id, 'class_enrollment', p_policy_digest, 'granted',
    now(), true, p_scope, prior_id
  );
  RETURN QUERY SELECT p_consent, p_scope, p_person, actor_id, p_policy_digest,
    'granted'::text, now();
END $command$;
CREATE OR REPLACE FUNCTION becomuna_auth.class_registration_readback(p_class uuid, p_person uuid)
RETURNS TABLE (
  class_id uuid, person_id uuid, window_id uuid, consent_version text,
  consent_text text, consent_digest text, current_consent_id uuid,
  enrollment_placements jsonb,
  waitlist_entries jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id, p_person, w.id, w.consent_version, w.consent_text,
         w.consent_digest,
         (
           SELECT consent.id
           FROM public.consents consent
           JOIN public.consent_scopes scope ON scope.id = consent.consent_scope_id
           WHERE consent.subject_id = p_person
             AND consent.is_current AND consent.decision = 'granted'
             AND consent.purpose = 'class_enrollment'
             AND consent.policy_revision = w.consent_digest
             AND consent.recorded_at <= now()
             AND (consent.expires_at IS NULL OR consent.expires_at > now())
             AND scope.controller_id = op.operator_id
             AND scope.purpose = 'class_enrollment'
             AND scope.policy_version = w.consent_version
             AND (scope.recipient_id IS NULL OR scope.recipient_id = op.operator_id)
             AND (scope.scope_id IS NULL OR
               becomuna_auth.scope_matches(scope.scope_id, d.operation_id, d.id, c.id))
           ORDER BY consent.recorded_at DESC, consent.id DESC LIMIT 1
         ),
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
             'classEnrollmentId', ce.id, 'enrollmentId', ce.enrollment_id,
             'state', ce.state, 'creditMode', ce.credit_mode,
             'consentId', ce.consent_id
           ) ORDER BY ce.created_at DESC, ce.id)
           FROM public.class_enrollments ce
           WHERE ce.class_id = c.id AND ce.person_id = p_person
         ), '[]'::jsonb),
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
             'waitlistId', e.id, 'windowId', e.window_id,
             'state', e.state, 'queuedAt', e.queued_at,
             'creditMode', CASE WHEN receipt.request->>'credit' IN ('credit','noncredit','audit')
               THEN receipt.request->>'credit' END,
             'admissionOfferId', receipt.request->>'offer',
             'repeatAuthorizationId', receipt.request->>'repeat',
             'reservations', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                 'reservationId', r.id, 'state', r.state,
                 'expiresAt', r.expires_at,
                 'classEnrollmentId', r.class_enrollment_id,
                 'unexpiredHold', r.state = 'held' AND r.expires_at > now()
               ) ORDER BY r.created_at DESC, r.id)
               FROM public.seat_reservations r WHERE r.waitlist_id = e.id
             ), '[]'::jsonb)
           ) ORDER BY e.queued_at DESC, e.id)
           FROM public.waitlist_entries e
           JOIN public.registration_windows rw ON rw.id = e.window_id
           LEFT JOIN LATERAL (
             SELECT a.details->'request' AS request
             FROM public.audit_events a
             WHERE a.object_type = 'program_command'
               AND a.details->'request'->>'person' = p_person::text
               AND a.details->'request'->>'class' = c.id::text
               AND (
                 (a.id = e.id AND a.action = 'join_waitlist')
                 OR (a.action = 'hold_seat' AND EXISTS (
                   SELECT 1 FROM public.seat_reservations sr
                   WHERE sr.waitlist_id = e.id AND sr.id = a.id
                     AND a.details->'request'->>'waitlist' = e.id::text
                 ))
               )
             ORDER BY a.occurred_at DESC, a.id DESC LIMIT 1
           ) receipt ON true
           WHERE rw.class_id = c.id AND rw.deployment_id = d.id
             AND e.person_id = p_person
         ), '[]'::jsonb)
  FROM public.classes c
  JOIN public.deployments d ON d.id = c.deployment_id
  JOIN public.operations op ON op.id = d.operation_id
  LEFT JOIN LATERAL (
    SELECT rw.id, rw.consent_version, rw.consent_text, rw.consent_digest
    FROM public.registration_windows rw
    WHERE rw.class_id = c.id AND rw.deployment_id = d.id
      AND rw.id = becomuna_auth.registration_window_for(c.id, p_person)
  ) w ON true
  WHERE c.id = p_class
    AND becomuna_auth.actor() IS NOT NULL
    AND EXISTS (SELECT 1 FROM becomuna_auth.class_registration(c.id))
    AND (
      p_person = becomuna_auth.actor()
      OR EXISTS (
        SELECT 1 FROM public.guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor()
          AND ga.dependent_id = p_person
          AND ga.revoked_at IS NULL
          AND ga.valid_from <= now()
          AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.scope @> '{"enrollment":true}'::jsonb
      )
    );
$$;
CREATE OR REPLACE FUNCTION becomuna_auth.enroll_class(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_enrollment uuid, p_class_enrollment uuid,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (
  enrollment_id uuid, class_enrollment_id uuid, class_id uuid, person_id uuid, state text,
  credit_mode text, previous_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  live_enrollment uuid;
  prior_id uuid;
  authz class_repeat_authorizations%ROWTYPE;
  existing class_enrollments%ROWTYPE;
  request_data jsonb;
  consent_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  request_data := jsonb_build_object(
    'person', p_person, 'class', p_class, 'enrollment', p_enrollment,
    'credit', p_credit_mode, 'offer', p_offer, 'repeat', p_repeat
  );
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(
    actor_id, p_person, dep.operation_id, dep.id, cls.id
  ) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM class_enrollments WHERE id = p_class_enrollment;
  IF FOUND THEN
    IF existing.class_id <> cls.id OR existing.person_id <> p_person
       OR existing.credit_mode <> p_credit_mode THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    PERFORM becomuna_auth.assert_program_replay(p_class_enrollment, 'enroll_class', request_data);
    RETURN QUERY
    SELECT existing.enrollment_id, existing.id, existing.class_id, existing.person_id,
      existing.state, existing.credit_mode, existing.previous_id;
    RETURN;
  END IF;
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) AS eligible;
  consent_id := becomuna_auth.require_enrollment_consent(actor_id, p_person, cls.id, 'enroll');
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted' WHERE id = p_offer AND state = 'pending';
  END IF;
  IF p_repeat IS NOT NULL THEN
    SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat FOR UPDATE;
  END IF;
  live_enrollment := becomuna_auth.ensure_program_enrollment(p_person, dep.id, p_enrollment, p_offer);
  INSERT INTO class_enrollments (
    id, class_id, enrollment_id, person_id, state, credit_mode, starts_at,
    previous_id, deployment_id, operation_id, consent_id
  ) VALUES (
    p_class_enrollment, cls.id, live_enrollment, p_person, 'active', p_credit_mode, now(),
    prior_id, dep.id, dep.operation_id, consent_id
  );
  IF authz.id IS NOT NULL AND authz.consumed_by_enrollment_id IS NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = p_class_enrollment
    WHERE id = authz.id;
  END IF;
  PERFORM becomuna_auth.record_program_receipt(
    p_class_enrollment, p_session, 'enroll_class', request_data, '{}'::jsonb
  );
  IF NOT becomuna_auth.actor_is_self_or_enrollment_guardian(p_person)
    AND NOT EXISTS (SELECT 1 FROM registration_windows w WHERE w.class_id = cls.id AND w.state = 'open'
      AND w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now())) THEN
    PERFORM becomuna_auth.office_audit(p_session, actor_id, 'registration.placed_after_closing', 'class', cls.id,
      jsonb_build_object('classEnrollmentId', p_class_enrollment, 'personId', p_person));
  END IF;
  RETURN QUERY
  SELECT live_enrollment, p_class_enrollment, cls.id, p_person, 'active'::text, p_credit_mode, prior_id;
END $$;

-- 4. What people read ----------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.public_program_page(p_program uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object(
    'programId', p.id, 'title', p.title,
    'organizationName', o.name,
    'registrationOpen', r.registration_open,
    'offerings', CASE WHEN r.registration_open THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
          'deploymentId', x.id, 'organizationName', x.organization_name,
          'siteNames', x.site_names, 'startsAt', x.starts_at, 'endsAt', x.ends_at,
          'registrationClosesAt', x.closes_at,
          'registrationOpen', x.open_windows > 0, 'registrationOpensAt', x.next_opens_at,
          'takesApplications', x.takes_applications, 'applicationsOpen', x.applications_open,
          'applicationsOpenAt', x.applications_open_at, 'applicationsCloseAt', x.applications_close_at,
          'timeZone', x.time_zone) ORDER BY x.starts_at NULLS LAST, x.organization_name, x.id)
        FROM (
          SELECT d.id, org.name AS organization_name, d.starts_at, d.ends_at,
                 CASE WHEN w.open_windows > 0 THEN w.closes_at ELSE dates.last_closed_at END AS closes_at,
                 COALESCE(w.open_windows, 0) AS open_windows, dates.next_opens_at,
                 v_settings.admission IS NOT DISTINCT FROM 'application' AS takes_applications,
                 becomuna_auth.deployment_applications_open(d.id) AS applications_open,
                 aw.opens_at AS applications_open_at, aw.closes_at AS applications_close_at,
                 becomuna_auth.school_office_timezone(d.operation_id) AS time_zone,
                 COALESCE((SELECT jsonb_agg(s.name ORDER BY s.name) FROM becomuna_auth.delivery_sites(d.id) ds(site_id)
                             JOIN sites s ON s.id = ds.site_id AND s.status = 'active'), '[]'::jsonb) AS site_names
            FROM offering_versions ov
            JOIN offerings f ON f.id = ov.offering_id AND f.status = 'available'
            JOIN deployments d ON d.offering_version_id = ov.id AND d.state = 'active'
             AND (d.ends_at IS NULL OR d.ends_at > now())
            JOIN operations op ON op.id = d.operation_id AND op.status = 'active'
            JOIN organizations org ON org.id = op.operator_id AND org.status = 'active'
            LEFT JOIN LATERAL (
              SELECT count(*) AS open_windows, CASE WHEN bool_or(c.closes_at IS NULL) THEN NULL ELSE max(c.closes_at) END AS closes_at
                FROM registration_windows c
               WHERE c.deployment_id = d.id AND c.state = 'open' AND c.audience = 'open'
                 AND c.opens_at <= now() AND (c.closes_at IS NULL OR c.closes_at > now())
              HAVING count(*) > 0
            ) w ON true
            LEFT JOIN LATERAL (
              SELECT min(c.opens_at) FILTER (WHERE c.opens_at > now()) AS next_opens_at,
                     max(c.closes_at) FILTER (WHERE c.closes_at <= now()) AS last_closed_at
                FROM registration_windows c
               WHERE c.deployment_id = d.id AND c.state = 'open' AND c.audience = 'open'
            ) dates ON true
            LEFT JOIN application_windows aw ON aw.deployment_id = d.id
            LEFT JOIN program_version_settings v_settings ON v_settings.program_version_id = ov.program_version_id
           WHERE ov.program_version_id = v.id AND ov.state = 'published'
             AND (w.open_windows > 0 OR becomuna_auth.deployment_announced(d.id))
           ORDER BY d.starts_at NULLS LAST, org.name, d.id LIMIT 50
        ) x), '[]'::jsonb) ELSE '[]'::jsonb END,
    'settings', becomuna_auth.program_settings_json(v.id) - 'review' - 'blueprintVersionId' - 'revision')
  FROM programs p
  JOIN program_versions v ON v.program_id = p.id AND v.state = 'published'
  JOIN program_version_releases r ON r.program_version_id = v.id AND r.page_live
  JOIN organizations o ON o.id = p.publisher_id
  WHERE p.id = p_program AND p.status = 'active'
  ORDER BY v.revision DESC LIMIT 1
$$;
CREATE OR REPLACE FUNCTION becomuna_auth.website_open_offerings(
  p_organization uuid, p_operation uuid, p_site uuid, p_limit integer
) RETURNS TABLE(
  deployment_id uuid, title text, description text, credit_eligible boolean,
  starts_at timestamptz, ends_at timestamptz, registration_closes_at timestamptz,
  prices jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT d.id,o.title,pv.description,COALESCE((ov.configuration->>'creditEligible')::boolean,false),
  d.starts_at,d.ends_at,
  -- Applying comes first where a program takes applications.
  CASE WHEN becomuna_auth.deployment_applications_open(d.id)
    THEN (SELECT aw.closes_at FROM application_windows aw WHERE aw.deployment_id=d.id) ELSE rw.closes_at END,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('amount',pr.amount::text,'currency',pr.currency,'validTo',pr.valid_to)
     ORDER BY pr.amount,pr.id)
   FROM prices pr WHERE pr.offering_version_id=ov.id
     AND pr.valid_from<=now() AND (pr.valid_to IS NULL OR pr.valid_to>now())),'[]'::jsonb)
 FROM organizations org
 JOIN operations op ON op.operator_id=org.id AND op.status='active'
 JOIN deployments d ON d.operation_id=op.id AND d.state='active'
 JOIN offering_versions ov ON ov.id=d.offering_version_id AND ov.state='published'
 JOIN offerings o ON o.id=ov.offering_id AND o.status='available'
 JOIN programs pg ON pg.id=o.program_id AND pg.status='active'
 JOIN program_versions pv ON pv.id=ov.program_version_id
 LEFT JOIN LATERAL (
  SELECT count(*) AS open_windows, CASE WHEN bool_or(x.closes_at IS NULL) THEN NULL ELSE max(x.closes_at) END AS closes_at
  FROM registration_windows x
  WHERE x.deployment_id=d.id AND x.state='open' AND x.audience='open'
    AND x.opens_at<=now() AND (x.closes_at IS NULL OR x.closes_at>now())
  HAVING count(*)>0
 ) rw ON true
 WHERE org.id=p_organization AND org.status='active'
   AND (rw.open_windows>0 OR becomuna_auth.deployment_applications_open(d.id))
   AND (
     (p_operation IS NOT NULL AND op.id=p_operation)
     OR (p_operation IS NULL AND p_site IS NOT NULL AND EXISTS (
       SELECT 1 FROM operation_sites os
       WHERE os.site_id=p_site AND os.operation_id=op.id
         AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())
     ))
   )
 ORDER BY d.starts_at NULLS LAST,o.title,d.id
 LIMIT least(greatest(coalesce(p_limit,24),1),48)
$$;
CREATE OR REPLACE FUNCTION becomuna_auth.record_history(
  p_session uuid, p_digest text, p_organization uuid, p_kind text, p_record uuid
) RETURNS TABLE (event_key text, happened_at timestamptz, event text, subject text, actor_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_audience text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  v_audience := becomuna_auth.record_audience(p_organization, p_kind, p_record);
  IF v_audience IS NULL OR p_kind = 'person' THEN
    RAISE EXCEPTION 'record not found' USING ERRCODE = 'no_data_found';
  END IF;
  RETURN QUERY
  WITH steps(source, happened, code, about, person_id) AS (
    -- An application.
    SELECT a.id, a.submitted_at, 'application.submitted', NULL::text, NULL::uuid
    FROM applications a WHERE p_kind = 'application' AND a.id = p_record
    UNION ALL
    SELECT i.id, i.created_at, CASE i.item_kind WHEN 'information_request'
      THEN 'application.information_requested' ELSE 'application.note_recorded' END, NULL, i.created_by
    FROM admission_application_review_items i
    WHERE p_kind = 'application' AND i.application_id = p_record
      AND (v_audience = 'staff' OR (i.audience = 'applicant' AND i.item_kind = 'information_request'))
    UNION ALL
    SELECT i.id, i.satisfied_at, 'application.information_received', NULL, NULL
    FROM admission_application_review_items i
    WHERE p_kind = 'application' AND i.application_id = p_record AND i.item_kind = 'information_request'
      AND (v_audience = 'staff' OR i.audience = 'applicant')
    UNION ALL
    SELECT d.id, d.decided_at, 'application.decided', d.decision, d.actor_id
    FROM admission_decisions d
    WHERE p_kind = 'application' AND d.application_id = p_record
      AND (v_audience = 'staff' OR NOT EXISTS (SELECT 1 FROM admission_decisions later
        WHERE later.application_id = d.application_id AND (later.decided_at, later.id) > (d.decided_at, d.id)))
    UNION ALL
    SELECT e.id, e.occurred_at, replace(e.action, 'application_reference.', 'application.reference_'), NULL, e.actor_id
    FROM audit_events e
    WHERE p_kind = 'application' AND v_audience = 'staff' AND e.object_id = p_record
      AND e.action IN ('application_reference.requested', 'application_reference.reminded', 'application_reference.withdrawn')

    -- A program.
    UNION ALL
    SELECT p.id, p.created_at, 'program.created', NULL, NULL
    FROM programs p WHERE p_kind = 'program' AND p.id = p_record
    UNION ALL
    SELECT v.id, v.published_at, 'program.published', v.revision::text,
      (SELECT e.actor_id FROM audit_events e WHERE e.object_type = 'program_command'
        AND e.action = 'publish_configured_program'
        AND e.details->'request'->>'programVersionId' = v.id::text ORDER BY e.occurred_at DESC LIMIT 1)
    FROM program_versions v WHERE p_kind = 'program' AND v.program_id = p_record
    UNION ALL
    SELECT f.id, f.created_at, 'program.offering_added', f.title, NULL
    FROM offerings f WHERE p_kind = 'program' AND f.program_id = p_record
    UNION ALL
    SELECT d.id, d.created_at, 'program.placed', d.name, NULL
    FROM offerings f JOIN offering_versions v ON v.offering_id = f.id
    JOIN deployments d ON d.offering_version_id = v.id
    JOIN operations o ON o.id = d.operation_id AND o.operator_id = p_organization
    WHERE p_kind = 'program' AND f.program_id = p_record
    UNION ALL
    SELECT e.id, e.occurred_at, CASE e.action
        WHEN 'set_program_page_live' THEN CASE WHEN e.details->'request'->>'live' = 'true'
          THEN 'program.page_shown' ELSE 'program.page_hidden' END
        WHEN 'confirm_program_review' THEN 'program.review_confirmed'
        ELSE 'program.changed' END,
      CASE WHEN e.action IN ('set_program_page_live', 'confirm_program_review') THEN NULL
        ELSE replace(e.action, 'set_program_', '') END, e.actor_id
    FROM program_versions v JOIN audit_events e ON e.object_type = 'program_command'
      AND e.details->'request'->>'programVersionId' = v.id::text
    WHERE p_kind = 'program' AND v.program_id = p_record
      AND e.action IN ('set_program_audience', 'set_program_outcomes', 'set_program_rules', 'set_program_admission',
        'set_program_pricing', 'set_program_page', 'set_program_calendar', 'set_program_registration',
        'set_program_page_live', 'confirm_program_review')

    -- A site program.
    UNION ALL
    SELECT d.id, d.created_at, 'deployment.created', NULL, NULL
    FROM deployments d WHERE p_kind = 'deployment' AND d.id = p_record
    UNION ALL
    SELECT c.id, c.created_at, 'deployment.class_added', c.title, NULL
    FROM classes c WHERE p_kind = 'deployment' AND c.deployment_id = p_record
    UNION ALL
    SELECT e.id, e.occurred_at, 'deployment.application_changed', NULL, e.actor_id
    FROM audit_events e WHERE p_kind = 'deployment' AND e.object_id = p_record
      AND e.action = 'admission_requirements.set'
    UNION ALL
    SELECT e.id, e.occurred_at, 'deployment.application_dates_set', NULL, e.actor_id
    FROM audit_events e WHERE p_kind = 'deployment' AND e.object_id = p_record
      AND e.action = 'application_dates.set'

    -- A class.
    UNION ALL
    SELECT c.id, c.created_at, 'class.created', NULL, NULL
    FROM classes c WHERE p_kind = 'class' AND c.id = p_record
    UNION ALL
    SELECT u.id, u.valid_from, 'class.curriculum_chosen', v.title, NULL
    FROM class_curriculum_adoptions u JOIN course_adoptions a ON a.id = u.adoption_id
    JOIN course_versions v ON v.id = a.course_version_id
    WHERE p_kind = 'class' AND u.class_id = p_record
    UNION ALL
    SELECT s.id, s.valid_from, 'class.staff_added', p.given_name || ' ' || p.family_name, NULL
    FROM class_staff_assignments s JOIN persons p ON p.id = s.person_id
    WHERE p_kind = 'class' AND s.class_id = p_record
    UNION ALL
    SELECT s.id, s.valid_to, 'class.staff_ended', p.given_name || ' ' || p.family_name, NULL
    FROM class_staff_assignments s JOIN persons p ON p.id = s.person_id
    WHERE p_kind = 'class' AND s.class_id = p_record
    UNION ALL
    SELECT e.id, e.occurred_at, CASE WHEN e.action = 'set_class_age_policy' THEN 'class.age_policy_changed'
        WHEN e.details->'request'->>'open' = 'true' THEN 'class.registration_opened'
        ELSE 'class.registration_closed' END, NULL, e.actor_id
    FROM audit_events e WHERE p_kind = 'class' AND e.details->'request'->>'classId' = p_record::text
      AND e.action IN ('set_registration', 'set_class_age_policy')
    UNION ALL
    SELECT e.id, e.occurred_at, 'class.placed_after_closing', NULL, e.actor_id
    FROM audit_events e WHERE p_kind = 'class' AND e.object_id = p_record AND e.action = 'registration.placed_after_closing'
    UNION ALL
    SELECT e.id, e.occurred_at, 'class.credits_set', NULL, e.actor_id
    FROM audit_events e WHERE p_kind = 'class' AND e.object_id = p_record AND e.action = 'class_credits.set'

    -- A curriculum.
    UNION ALL
    SELECT v.id, v.created_at, 'curriculum.version_created', v.revision::text, NULL
    FROM course_versions v WHERE p_kind = 'curriculum' AND v.course_id = p_record
    UNION ALL
    SELECT d.id, d.decided_at, CASE d.decision WHEN 'approved' THEN 'curriculum.approved'
      WHEN 'withdrawn' THEN 'curriculum.approval_withdrawn' ELSE 'curriculum.declined' END, v.revision::text, d.reviewer_id
    FROM course_versions v JOIN publication_review_decisions d ON d.course_version_id = v.id
    WHERE p_kind = 'curriculum' AND v.course_id = p_record
    UNION ALL
    SELECT v.id, v.published_at, 'curriculum.published', v.revision::text, NULL
    FROM course_versions v WHERE p_kind = 'curriculum' AND v.course_id = p_record
    UNION ALL
    SELECT x.id, x.effective_at, 'curriculum.withdrawn', v.revision::text, x.actor_id
    FROM course_versions v JOIN content_manifests m ON m.course_version_id = v.id
    JOIN content_withdrawals x ON x.manifest_id = m.id AND x.item_id IS NULL
    WHERE p_kind = 'curriculum' AND v.course_id = p_record

    -- A site: its status, its launch approval, its website and its documents.
    UNION ALL
    SELECT r.id, r.created_at, 'site.created', NULL, (SELECT l.actor_context_id
      FROM institution_lifecycle_events l WHERE l.site_id = r.id AND l.event_kind = 'created' LIMIT 1)
    FROM sites r WHERE p_kind = 'site' AND r.id = p_record
    UNION ALL
    SELECT l.id, l.recorded_at, 'site.status_changed', l.status, l.actor_context_id
    FROM institution_lifecycle_events l
    WHERE p_kind = 'site' AND l.site_id = p_record AND l.event_kind = 'transition'
    UNION ALL
    SELECT e.id, e.occurred_at, replace(e.action, 'site_launch.', 'site.launch_'), NULL, e.actor_id
    FROM entity_refs ref JOIN qualification_applications a ON a.subject_id = ref.id
    LEFT JOIN qualification_decisions d ON d.application_id = a.id
    JOIN audit_events e ON e.object_id IN (a.id, d.id)
    WHERE p_kind = 'site' AND ref.kind = 'site' AND ref.site_id = p_record
      AND e.action IN ('site_launch.requested', 'site_launch.approved', 'site_launch.declined', 'site_launch.withdrawn')
    UNION ALL
    SELECT w.id, step.happened, step.code, NULL, step.person_id
    FROM entity_refs ref JOIN website_bindings b ON b.entity_id = ref.id
    JOIN website_publications w ON w.website_id = b.website_id
    CROSS JOIN LATERAL (VALUES (w.published_at, 'site.website_published', w.published_by),
      (w.withdrawn_at, 'site.website_taken_down', NULL::uuid)) step(happened, code, person_id)
    WHERE p_kind = 'site' AND ref.kind = 'site' AND ref.site_id = p_record
      -- Publishing a new version replaces the one before it; only an address
      -- taken down is worth saying.
      AND NOT (step.code = 'site.website_taken_down' AND EXISTS (SELECT 1 FROM website_publications n
        WHERE n.website_id = w.website_id AND n.id <> w.id AND n.published_at >= w.published_at))
    UNION ALL
    SELECT e.id, e.occurred_at, 'site.details_changed', NULL, e.actor_id
    FROM audit_events e WHERE p_kind = 'site' AND e.object_id = p_record
      AND e.action IN ('site.profile.updated', 'site.setup_details.updated')
    UNION ALL
    SELECT e.id, e.occurred_at, replace(e.action, 'site.compliance_document.', 'site.document_'), c.title, e.actor_id
    FROM site_compliance_documents c JOIN audit_events e ON e.object_id = c.id
    WHERE p_kind = 'site' AND c.site_id = p_record
      AND e.action IN ('site.compliance_document.recorded', 'site.compliance_document.updated', 'site.compliance_document.archived')

    -- An organization.
    UNION ALL
    SELECT r.id, r.created_at, 'organization.created', NULL, (SELECT l.actor_context_id
      FROM institution_lifecycle_events l WHERE l.organization_id = r.id AND l.event_kind = 'created' LIMIT 1)
    FROM organizations r WHERE p_kind = 'organization' AND r.id = p_record
    UNION ALL
    SELECT l.id, l.recorded_at, 'organization.status_changed', l.status, l.actor_context_id
    FROM institution_lifecycle_events l
    WHERE p_kind = 'organization' AND l.organization_id = p_record AND l.event_kind = 'transition'
    UNION ALL
    SELECT s.id, s.created_at, 'organization.site_added', s.name, NULL
    FROM sites s WHERE p_kind = 'organization' AND s.owner_id = p_record
    UNION ALL
    SELECT e.id, e.occurred_at, CASE WHEN e.action LIKE 'organization.logo%' THEN 'organization.logo_changed'
      WHEN e.action = 'organization.structure.changed' THEN 'organization.structure_changed'
      ELSE 'organization.sign_in_rules_changed' END, NULL, e.actor_id
    FROM audit_events e WHERE p_kind = 'organization' AND e.object_id = p_record
      AND e.action IN ('organization.logo_set', 'organization.logo_removed', 'organization.structure.changed',
        'organization.session_policy.changed')
    UNION ALL
    SELECT e.id, e.occurred_at, 'organization.settings_changed', NULL, NULL
    FROM domain_events e WHERE p_kind = 'organization' AND e.aggregate_type = 'organization'
      AND e.aggregate_id = p_record AND e.event_kind = 'organization_settings_updated'
  ), told AS (
    -- An open-ended or not yet reached date is not something that happened.
    SELECT DISTINCT s.code || ':' || s.source::text AS event_key, s.happened, s.code, s.about, s.person_id
    FROM steps s WHERE s.happened <= clock_timestamp()
  )
  SELECT t.event_key, t.happened, t.code, t.about,
    CASE WHEN v_audience = 'staff' THEN (SELECT coalesce(p.preferred_name, p.given_name) || ' ' || p.family_name
      FROM persons p WHERE p.id = t.person_id) END
  FROM told t ORDER BY t.happened DESC, t.event_key LIMIT 100;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.deployment_applications_refusal(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.deployment_announced(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.registration_window_for(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.application_window(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_application_window(uuid, text, uuid, integer, timestamptz, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_registration_dates(uuid, text, uuid, uuid, boolean, text, timestamptz, timestamptz, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_registration_dates(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.application_window(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_application_window(uuid, text, uuid, integer, timestamptz, timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_registration_dates(uuid, text, uuid, uuid, boolean, text, timestamptz, timestamptz, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_registration_dates(uuid) TO becomuna_app;
