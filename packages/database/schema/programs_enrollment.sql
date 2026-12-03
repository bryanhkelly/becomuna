-- Programs, curriculum, deployment, and enrollment commands.
-- Security definer, fixed search path, executable only by becomuna_app.
-- Publication, registration, entitlement, and enrollment stay separate.

CREATE FUNCTION becomuna_auth.require_scoped_actor(
  p_session uuid, p_digest text, p_operation uuid, p_deployment uuid, p_class uuid, p_permission text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE actor_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.has_role_permission(p_operation, p_deployment, p_class, p_permission) THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN actor_id;
END $$;

CREATE FUNCTION becomuna_auth.can_see_deployment(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM deployments d
    WHERE d.id = p_deployment AND (
      becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'read_catalog')
      OR becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'write_catalog')
      OR becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'write_enrollment')
      OR EXISTS (
        SELECT 1 FROM enrollments e
        WHERE e.deployment_id = d.id AND e.person_id = becomuna_auth.actor()
          AND e.state IN ('pending', 'active', 'completed', 'withdrawn', 'transferred')
      )
      OR EXISTS (
        SELECT 1 FROM registration_windows w
        WHERE w.deployment_id = d.id AND w.state = 'open' AND w.audience = 'open'
          AND w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now())
      )
    )
  );
$$;

CREATE FUNCTION becomuna_auth.promote_waitlist(p_window uuid, p_reservation uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE waiting uuid;
BEGIN
  IF p_window IS NULL OR p_reservation IS NULL THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM seat_reservations WHERE id = p_reservation) THEN
    RETURN p_reservation;
  END IF;
  SELECT w.id INTO waiting
  FROM waitlist_entries w
  WHERE w.window_id = p_window AND w.state = 'waiting'
  ORDER BY w.queued_at, w.id
  LIMIT 1
  FOR UPDATE;
  IF waiting IS NULL THEN
    RETURN NULL;
  END IF;
  UPDATE waitlist_entries SET state = 'offered' WHERE id = waiting;
  INSERT INTO seat_reservations (id, waitlist_id, expires_at, state)
  VALUES (p_reservation, waiting, now() + interval '1 day', 'held');
  RETURN p_reservation;
END $$;

CREATE FUNCTION becomuna_auth.publish_offering(
  p_session uuid, p_digest text, p_operation uuid, p_program uuid, p_program_version uuid,
  p_offering uuid, p_offering_version uuid, p_program_title text, p_offering_title text,
  p_description text, p_revision integer, p_credit_eligible boolean
) RETURNS TABLE (
  program_id uuid, program_version_id uuid, offering_id uuid, offering_version_id uuid,
  offering_status text, version_state text, credit_eligible boolean, registration_open boolean
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  operator uuid;
  config jsonb := jsonb_build_object('creditEligible', p_credit_eligible);
  existing_program programs%ROWTYPE;
  existing_version offering_versions%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_scoped_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  IF operator IS NULL OR p_revision < 1 OR btrim(p_program_title) = '' OR btrim(p_offering_title) = '' OR btrim(p_description) = '' THEN
    RAISE EXCEPTION 'publication payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing_program FROM programs WHERE id = p_program;
  IF NOT FOUND THEN
    INSERT INTO programs (id, publisher_id, title, status)
    VALUES (p_program, operator, p_program_title, 'active');
  ELSIF existing_program.publisher_id <> operator OR existing_program.title <> p_program_title OR existing_program.status <> 'active' THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO program_versions (id, program_id, revision, description, configuration, state, published_at)
  VALUES (p_program_version, p_program, p_revision, p_description, config, 'published', now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM program_versions
    WHERE id = p_program_version AND program_id = p_program AND revision = p_revision
      AND description = p_description AND state = 'published'
      AND configuration = config
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO offerings (id, program_id, title, status)
  VALUES (p_offering, p_program, p_offering_title, 'available')
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM offerings
    WHERE id = p_offering AND program_id = p_program AND title = p_offering_title AND status = 'available'
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  SELECT * INTO existing_version FROM offering_versions WHERE id = p_offering_version;
  IF NOT FOUND THEN
    INSERT INTO offering_versions (id, offering_id, program_version_id, revision, configuration, state, published_at)
    VALUES (p_offering_version, p_offering, p_program_version, p_revision, config, 'published', now());
  ELSIF existing_version.offering_id <> p_offering
     OR existing_version.program_version_id <> p_program_version
     OR existing_version.revision <> p_revision
     OR existing_version.state <> 'published'
     OR existing_version.configuration <> config THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY
  SELECT p_program, p_program_version, p_offering, p_offering_version,
         'available'::text, 'published'::text, p_credit_eligible, false;
END $$;

CREATE FUNCTION becomuna_auth.deploy_offering(
  p_session uuid, p_digest text, p_operation uuid, p_offering_version uuid, p_deployment uuid,
  p_authorization uuid, p_name text, p_starts timestamptz, p_ends timestamptz
) RETURNS TABLE (
  deployment_id uuid, deployment_state text, offering_version_id uuid,
  authorization_id uuid, authorization_state text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  version_row offering_versions%ROWTYPE;
  offering_row offerings%ROWTYPE;
  existing deployments%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_scoped_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  IF btrim(p_name) = '' OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'deployment payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO version_row FROM offering_versions WHERE id = p_offering_version;
  SELECT * INTO offering_row FROM offerings WHERE id = version_row.offering_id;
  IF version_row.state <> 'published' OR offering_row.status <> 'available' THEN
    RAISE EXCEPTION 'offering is not published' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM deployments WHERE id = p_deployment;
  IF NOT FOUND THEN
    INSERT INTO deployments (id, operation_id, offering_version_id, name, state, starts_at, ends_at)
    VALUES (p_deployment, p_operation, p_offering_version, p_name, 'active', p_starts, p_ends);
  ELSIF existing.operation_id <> p_operation OR existing.offering_version_id <> p_offering_version
     OR existing.name <> p_name OR existing.state <> 'active' THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO operating_authorizations (id, operation_id, issuer_id, kind, valid_from, state, deployment_id)
  SELECT p_authorization, p_operation, o.operator_id, 'program', p_starts, 'approved', p_deployment
  FROM operations o WHERE o.id = p_operation
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM operating_authorizations
    WHERE id = p_authorization AND deployment_id = p_deployment AND operation_id = p_operation AND state = 'approved'
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY
  SELECT p_deployment, 'active'::text, p_offering_version, p_authorization, 'approved'::text;
END $$;

CREATE FUNCTION becomuna_auth.place_class(
  p_session uuid, p_digest text, p_deployment uuid, p_class uuid, p_title text, p_delivery_mode text,
  p_capacity integer, p_starts timestamptz, p_ends timestamptz, p_session_count integer,
  p_session_ids uuid[], p_event_ids uuid[]
) RETURNS TABLE (
  class_id uuid, deployment_id uuid, delivery_mode text, session_count integer, state text, capacity integer
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  dep deployments%ROWTYPE;
  calendar_id uuid;
  existing classes%ROWTYPE;
  placed integer;
  i integer;
BEGIN
  SELECT * INTO dep FROM deployments WHERE id = p_deployment;
  IF dep.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_scoped_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_catalog');
  IF dep.state <> 'active' OR btrim(p_title) = '' OR p_capacity IS NOT NULL AND p_capacity < 1 THEN
    RAISE EXCEPTION 'class placement is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM operating_authorizations oa
    WHERE oa.deployment_id = dep.id AND oa.state = 'approved'
      AND oa.valid_from <= now() AND (oa.valid_to IS NULL OR oa.valid_to > now())
  ) THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_delivery_mode = 'self_paced' THEN
    IF p_session_count <> 0 OR cardinality(p_session_ids) <> 0 OR cardinality(p_event_ids) <> 0 THEN
      RAISE EXCEPTION 'self-paced class has no sessions' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF p_delivery_mode NOT IN ('onsite', 'online_live', 'blended', 'facilitated')
     OR p_session_count < 1
     OR cardinality(p_session_ids) <> p_session_count
     OR cardinality(p_event_ids) <> p_session_count
     OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'session placement does not match the class' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM classes WHERE id = p_class;
  IF NOT FOUND THEN
    INSERT INTO classes (id, deployment_id, title, state, delivery_mode, capacity, starts_at, ends_at)
    VALUES (p_class, dep.id, p_title, 'active', p_delivery_mode, p_capacity, p_starts, p_ends);
  ELSIF existing.deployment_id <> dep.id OR existing.title <> p_title OR existing.delivery_mode <> p_delivery_mode
     OR existing.capacity IS DISTINCT FROM p_capacity OR existing.state <> 'active' THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  SELECT count(*) INTO placed FROM class_sessions WHERE class_id = p_class;
  IF placed <> 0 AND placed <> p_session_count THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_session_count > 0 AND placed = 0 THEN
    SELECT c.id INTO calendar_id FROM calendars c WHERE c.operation_id = dep.operation_id ORDER BY c.id LIMIT 1;
    IF calendar_id IS NULL THEN
      RAISE EXCEPTION 'operation calendar is required' USING ERRCODE = 'check_violation';
    END IF;
    FOR i IN 1..p_session_count LOOP
      INSERT INTO calendar_events (id, calendar_id, title, kind, starts_at, ends_at, state)
      VALUES (
        p_event_ids[i], calendar_id, p_title || ' session ' || i, 'instruction',
        p_starts + ((i - 1) * interval '1 day'),
        p_starts + ((i - 1) * interval '1 day') + interval '1 hour',
        'scheduled'
      );
      INSERT INTO class_sessions (id, class_id, delivery_mode, event_id, state)
      VALUES (p_session_ids[i], p_class, p_delivery_mode, p_event_ids[i], 'scheduled');
    END LOOP;
  END IF;
  RETURN QUERY
  SELECT p_class, dep.id, p_delivery_mode, p_session_count, 'active'::text, p_capacity;
END $$;

CREATE FUNCTION becomuna_auth.set_registration(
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
  actor_id := becomuna_auth.require_scoped_actor(p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_enrollment');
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
      closes_at = EXCLUDED.closes_at,
      opens_at = CASE WHEN registration_windows.opens_at IS NULL THEN EXCLUDED.opens_at ELSE registration_windows.opens_at END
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

CREATE FUNCTION becomuna_auth.submit_application(
  p_session uuid, p_digest text, p_deployment uuid, p_application uuid, p_person uuid
) RETURNS TABLE (application_id uuid, deployment_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE actor_id uuid; dep deployments%ROWTYPE; existing applications%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO dep FROM deployments WHERE id = p_deployment AND state = 'active';
  IF actor_id <> p_person OR dep.id IS NULL THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM applications WHERE id = p_application;
  IF NOT FOUND THEN
    INSERT INTO applications (id, deployment_id, person_id, submitted_at, state)
    VALUES (p_application, dep.id, p_person, now(), 'submitted');
  ELSIF existing.deployment_id <> dep.id OR existing.person_id <> p_person THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT p_application, dep.id, p_person, (SELECT state FROM applications WHERE id = p_application);
END $$;

CREATE FUNCTION becomuna_auth.decide_application(
  p_session uuid, p_digest text, p_application uuid, p_decision_id uuid, p_offer_id uuid,
  p_decision text, p_reason text
) RETURNS TABLE (application_id uuid, decision text, offer_id uuid, offer_state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  app applications%ROWTYPE;
  dep deployments%ROWTYPE;
  offer_state text;
BEGIN
  SELECT * INTO app FROM applications WHERE id = p_application FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = app.deployment_id;
  IF app.id IS NULL OR p_decision NOT IN ('admit', 'deny', 'waitlist', 'defer') OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'admission decision is invalid' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_scoped_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  INSERT INTO admission_decisions (id, application_id, actor_id, decision, reason, decided_at)
  VALUES (p_decision_id, app.id, actor_id, p_decision, p_reason, now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM admission_decisions
    WHERE id = p_decision_id AND application_id = app.id AND decision = p_decision AND actor_id = actor_id
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_decision = 'admit' THEN
    INSERT INTO admission_offers (id, decision_id, expires_at, state)
    VALUES (p_offer_id, p_decision_id, now() + interval '14 days', 'pending')
    ON CONFLICT (id) DO NOTHING;
    IF NOT EXISTS (
      SELECT 1 FROM admission_offers WHERE id = p_offer_id AND decision_id = p_decision_id AND state IN ('pending', 'accepted')
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    SELECT state INTO offer_state FROM admission_offers WHERE id = p_offer_id;
  ELSE
    offer_state := NULL;
  END IF;
  UPDATE applications SET state = 'decided' WHERE id = app.id AND state IN ('submitted', 'under_review', 'decided');
  RETURN QUERY SELECT app.id, p_decision, CASE WHEN p_decision = 'admit' THEN p_offer_id ELSE NULL END, offer_state;
END $$;

CREATE FUNCTION becomuna_auth.enroll_class(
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
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  credit_ok boolean;
  price_amount numeric;
  live_enrollment uuid;
  prior_id uuid;
  authz class_repeat_authorizations%ROWTYPE;
  existing class_enrollments%ROWTYPE;
  offer_person uuid;
  offer_deployment uuid;
  offer_decision text;
  offer_state text;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF cls.id IS NULL OR dep.state <> 'active' OR cls.state <> 'active' THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF actor_id <> p_person AND NOT becomuna_auth.has_role_permission(dep.operation_id, dep.id, cls.id, 'write_enrollment') THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_credit_mode NOT IN ('credit', 'noncredit', 'audit') THEN
    RAISE EXCEPTION 'credit mode is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  SELECT (ov.configuration->>'creditEligible')::boolean INTO credit_ok
  FROM offering_versions ov WHERE ov.id = dep.offering_version_id;
  IF p_credit_mode = 'credit' AND (credit_ok IS DISTINCT FROM true OR op.kind <> 'school') THEN
    RAISE EXCEPTION 'credit mode is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  IF p_credit_mode = 'credit' AND op.kind = 'school' AND p_offer IS NULL THEN
    RAISE EXCEPTION 'admission offer is required' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL THEN
    RAISE EXCEPTION 'registration is closed' USING ERRCODE = 'check_violation';
  END IF;
  SELECT amount INTO price_amount FROM prices
  WHERE offering_version_id = dep.offering_version_id
    AND valid_from <= now() AND (valid_to IS NULL OR valid_to > now())
  ORDER BY amount DESC LIMIT 1;
  IF price_amount IS NOT NULL AND price_amount > 0 AND NOT EXISTS (
    SELECT 1 FROM entitlements e
    WHERE e.offering_version_id = dep.offering_version_id AND e.state = 'active'
      AND e.valid_from <= now() AND (e.valid_to IS NULL OR e.valid_to > now())
      AND (e.person_id = p_person OR e.organization_id = op.operator_id)
  ) THEN
    RAISE EXCEPTION 'entitlement required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_offer IS NOT NULL THEN
    SELECT ap.person_id, ap.deployment_id, ad.decision, ao.state
      INTO offer_person, offer_deployment, offer_decision, offer_state
    FROM admission_offers ao
    JOIN admission_decisions ad ON ad.id = ao.decision_id
    JOIN applications ap ON ap.id = ad.application_id
    WHERE ao.id = p_offer
    FOR UPDATE OF ao;
    IF offer_person IS DISTINCT FROM p_person OR offer_deployment IS DISTINCT FROM dep.id
       OR offer_decision <> 'admit' OR offer_state NOT IN ('pending', 'accepted') THEN
      RAISE EXCEPTION 'admission offer is not available' USING ERRCODE = 'check_violation';
    END IF;
    IF offer_state = 'pending' THEN
      UPDATE admission_offers SET state = 'accepted' WHERE id = p_offer;
    END IF;
  END IF;
  SELECT id INTO prior_id FROM class_enrollments
  WHERE class_id = cls.id AND person_id = p_person AND state NOT IN ('pending', 'active')
  ORDER BY created_at DESC LIMIT 1;
  IF prior_id IS NOT NULL THEN
    IF p_repeat IS NULL THEN
      RAISE EXCEPTION 'repeat authorization required' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat FOR UPDATE;
    IF authz.id IS NULL OR authz.person_id <> p_person OR authz.prior_enrollment_id <> prior_id
       OR authz.revoked_at IS NOT NULL OR (authz.expires_at IS NOT NULL AND authz.expires_at <= now()) THEN
      RAISE EXCEPTION 'repeat authorization belongs to another learner' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF authz.consumed_by_enrollment_id IS NOT NULL AND authz.consumed_by_enrollment_id <> p_class_enrollment THEN
      RAISE EXCEPTION 'repeat authorization belongs to another learner' USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSIF p_repeat IS NOT NULL THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  SELECT * INTO existing FROM class_enrollments WHERE id = p_class_enrollment;
  IF FOUND THEN
    IF existing.class_id <> cls.id OR existing.person_id <> p_person OR existing.credit_mode <> p_credit_mode THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY
    SELECT existing.enrollment_id, existing.id, existing.class_id, existing.person_id, existing.state, existing.credit_mode, existing.previous_id;
    RETURN;
  END IF;
  SELECT id INTO live_enrollment FROM enrollments
  WHERE person_id = p_person AND deployment_id = dep.id AND state IN ('pending', 'active')
  FOR UPDATE;
  IF live_enrollment IS NULL THEN
    INSERT INTO enrollments (id, person_id, deployment_id, admission_offer_id, state, starts_at)
    VALUES (p_enrollment, p_person, dep.id, p_offer, 'active', now());
    live_enrollment := p_enrollment;
  ELSIF p_offer IS NOT NULL THEN
    UPDATE enrollments SET admission_offer_id = COALESCE(admission_offer_id, p_offer) WHERE id = live_enrollment;
  END IF;
  INSERT INTO class_enrollments (
    id, class_id, enrollment_id, person_id, state, credit_mode, starts_at, previous_id, deployment_id, operation_id
  ) VALUES (
    p_class_enrollment, cls.id, live_enrollment, p_person, 'active', p_credit_mode, now(), prior_id, dep.id, dep.operation_id
  );
  IF authz.id IS NOT NULL AND authz.consumed_by_enrollment_id IS NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = p_class_enrollment
    WHERE id = authz.id;
  END IF;
  RETURN QUERY
  SELECT live_enrollment, p_class_enrollment, cls.id, p_person, 'active'::text, p_credit_mode, prior_id;
END $$;

CREATE FUNCTION becomuna_auth.hold_seat(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_waitlist uuid, p_reservation uuid, p_expires timestamptz
) RETURNS TABLE (reservation_id uuid, waitlist_id uuid, class_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  win registration_windows%ROWTYPE;
  existing seat_reservations%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR (actor_id <> p_person AND NOT becomuna_auth.has_role_permission(dep.operation_id, dep.id, cls.id, 'write_enrollment')) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL OR p_expires <= now() THEN
    RAISE EXCEPTION 'reservation is not claimable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM seat_reservations WHERE id = p_reservation;
  IF FOUND THEN
    IF NOT EXISTS (
      SELECT 1 FROM waitlist_entries w
      WHERE w.id = existing.waitlist_id AND w.person_id = p_person AND w.window_id = win.id
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.waitlist_id, cls.id, p_person, existing.state;
    RETURN;
  END IF;
  INSERT INTO waitlist_entries (id, window_id, person_id, state, queued_at)
  VALUES (p_waitlist, win.id, p_person, 'offered', now());
  INSERT INTO seat_reservations (id, waitlist_id, expires_at, state)
  VALUES (p_reservation, p_waitlist, p_expires, 'held');
  RETURN QUERY SELECT p_reservation, p_waitlist, cls.id, p_person, 'held'::text;
END $$;

CREATE FUNCTION becomuna_auth.join_waitlist(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_waitlist uuid
) RETURNS TABLE (waitlist_id uuid, class_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  win registration_windows%ROWTYPE;
  existing waitlist_entries%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR actor_id <> p_person THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL THEN
    RAISE EXCEPTION 'registration is closed' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM waitlist_entries WHERE id = p_waitlist;
  IF FOUND THEN
    IF existing.person_id <> p_person OR existing.window_id <> win.id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, cls.id, p_person, existing.state;
    RETURN;
  END IF;
  INSERT INTO waitlist_entries (id, window_id, person_id, state, queued_at)
  VALUES (p_waitlist, win.id, p_person, 'waiting', now());
  RETURN QUERY SELECT p_waitlist, cls.id, p_person, 'waiting'::text;
END $$;

CREATE FUNCTION becomuna_auth.claim_reserved_seat(
  p_session uuid, p_digest text, p_reservation uuid, p_person uuid, p_enrollment uuid,
  p_class_enrollment uuid, p_credit_mode text
) RETURNS TABLE (class_enrollment_id uuid, enrollment_id uuid, reservation_state text, credit_mode text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  hold seat_reservations%ROWTYPE;
  entry waitlist_entries%ROWTYPE;
  win registration_windows%ROWTYPE;
  dep deployments%ROWTYPE;
  live_enrollment uuid;
  claimed uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation;
  SELECT * INTO entry FROM waitlist_entries WHERE id = hold.waitlist_id;
  SELECT * INTO win FROM registration_windows WHERE id = entry.window_id;
  SELECT * INTO dep FROM deployments WHERE id = win.deployment_id;
  IF hold.id IS NULL OR entry.person_id <> p_person
     OR (actor_id <> p_person AND NOT becomuna_auth.has_role_permission(dep.operation_id, dep.id, win.class_id, 'write_enrollment')) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_credit_mode NOT IN ('credit', 'noncredit', 'audit') THEN
    RAISE EXCEPTION 'credit mode is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  SELECT id INTO live_enrollment FROM enrollments
  WHERE person_id = p_person AND deployment_id = dep.id AND state IN ('pending', 'active');
  IF live_enrollment IS NULL THEN
    INSERT INTO enrollments (id, person_id, deployment_id, state, starts_at)
    VALUES (p_enrollment, p_person, dep.id, 'active', now());
    live_enrollment := p_enrollment;
  END IF;
  claimed := claim_class_seat(p_reservation, p_person, live_enrollment, p_class_enrollment, p_credit_mode);
  RETURN QUERY SELECT claimed, live_enrollment, 'consumed'::text, p_credit_mode;
END $$;

CREATE FUNCTION becomuna_auth.release_seat(
  p_session uuid, p_digest text, p_reservation uuid, p_promoted uuid
) RETURNS TABLE (reservation_id uuid, state text, promoted_reservation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  hold seat_reservations%ROWTYPE;
  entry waitlist_entries%ROWTYPE;
  win registration_windows%ROWTYPE;
  dep deployments%ROWTYPE;
  promoted uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation FOR UPDATE;
  SELECT * INTO entry FROM waitlist_entries WHERE id = hold.waitlist_id FOR UPDATE;
  SELECT * INTO win FROM registration_windows WHERE id = entry.window_id;
  SELECT * INTO dep FROM deployments WHERE id = win.deployment_id;
  IF hold.id IS NULL OR (
    actor_id <> entry.person_id
    AND NOT becomuna_auth.has_role_permission(dep.operation_id, dep.id, win.class_id, 'write_enrollment')
  ) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF hold.state = 'released' THEN
    RETURN QUERY SELECT hold.id, hold.state, NULL::uuid;
    RETURN;
  END IF;
  IF hold.state <> 'held' THEN
    RAISE EXCEPTION 'reservation is not releasable' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE seat_reservations SET state = 'released' WHERE id = hold.id;
  UPDATE waitlist_entries SET state = 'cancelled' WHERE id = entry.id AND state = 'offered';
  promoted := becomuna_auth.promote_waitlist(win.id, p_promoted);
  RETURN QUERY SELECT hold.id, 'released'::text, promoted;
END $$;

CREATE FUNCTION becomuna_auth.withdraw_class_enrollment(
  p_session uuid, p_digest text, p_class_enrollment uuid, p_promoted uuid
) RETURNS TABLE (class_enrollment_id uuid, state text, promoted_reservation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  row_ce class_enrollments%ROWTYPE;
  win_id uuid;
  promoted uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO row_ce FROM class_enrollments WHERE id = p_class_enrollment FOR UPDATE;
  IF row_ce.id IS NULL OR (
    actor_id <> row_ce.person_id
    AND NOT becomuna_auth.has_role_permission(row_ce.operation_id, row_ce.deployment_id, row_ce.class_id, 'write_enrollment')
  ) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF row_ce.state = 'withdrawn' THEN
    RETURN QUERY SELECT row_ce.id, row_ce.state, NULL::uuid;
    RETURN;
  END IF;
  IF row_ce.state <> 'active' THEN
    RAISE EXCEPTION 'enrollment is not withdrawable' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE class_enrollments SET state = 'withdrawn', ends_at = now() WHERE id = row_ce.id;
  SELECT id INTO win_id FROM registration_windows
  WHERE class_id = row_ce.class_id AND state = 'open'
  ORDER BY opens_at DESC LIMIT 1;
  promoted := becomuna_auth.promote_waitlist(win_id, p_promoted);
  RETURN QUERY SELECT row_ce.id, 'withdrawn'::text, promoted;
END $$;

CREATE FUNCTION becomuna_auth.authorize_repeat(
  p_session uuid, p_digest text, p_prior uuid, p_authorization uuid
) RETURNS TABLE (authorization_id uuid, person_id uuid, prior_enrollment_id uuid, consumed_by_enrollment_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  prior class_enrollments%ROWTYPE;
  existing class_repeat_authorizations%ROWTYPE;
BEGIN
  SELECT * INTO prior FROM class_enrollments WHERE id = p_prior;
  IF prior.id IS NULL OR prior.state IN ('pending', 'active') THEN
    RAISE EXCEPTION 'repeat authorization required' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_scoped_actor(
    p_session, p_digest, prior.operation_id, prior.deployment_id, prior.class_id, 'write_enrollment'
  );
  SELECT * INTO existing FROM class_repeat_authorizations WHERE id = p_authorization;
  IF NOT FOUND THEN
    INSERT INTO class_repeat_authorizations (id, prior_enrollment_id, person_id, approved_by, approved_at)
    VALUES (p_authorization, prior.id, prior.person_id, actor_id, now());
  ELSIF existing.prior_enrollment_id <> prior.id OR existing.person_id <> prior.person_id THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY
  SELECT id, person_id, prior_enrollment_id, consumed_by_enrollment_id
  FROM class_repeat_authorizations WHERE id = p_authorization;
END $$;

CREATE FUNCTION becomuna_auth.open_cohort(
  p_session uuid, p_digest text, p_deployment uuid, p_cohort uuid, p_code text, p_title text, p_capacity integer
) RETURNS TABLE (cohort_id uuid, deployment_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE actor_id uuid; dep deployments%ROWTYPE; existing cohorts%ROWTYPE;
BEGIN
  SELECT * INTO dep FROM deployments WHERE id = p_deployment;
  actor_id := becomuna_auth.require_scoped_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  IF dep.state <> 'active' OR btrim(p_code) = '' OR btrim(p_title) = '' OR p_capacity IS NOT NULL AND p_capacity < 1 THEN
    RAISE EXCEPTION 'cohort payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM cohorts WHERE id = p_cohort;
  IF NOT FOUND THEN
    INSERT INTO cohorts (id, deployment_id, code, title, capacity, state)
    VALUES (p_cohort, dep.id, p_code, p_title, p_capacity, 'active');
  ELSIF existing.deployment_id <> dep.id OR existing.code <> p_code OR existing.title <> p_title THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT p_cohort, dep.id, 'active'::text;
END $$;

CREATE FUNCTION becomuna_auth.join_cohort(
  p_session uuid, p_digest text, p_cohort uuid, p_enrollment uuid, p_member uuid
) RETURNS TABLE (member_id uuid, cohort_id uuid, enrollment_id uuid, class_enrollment_created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cohort_row cohorts%ROWTYPE;
  enr enrollments%ROWTYPE;
  members integer;
  before_count integer;
  after_count integer;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cohort_row FROM cohorts WHERE id = p_cohort FOR UPDATE;
  SELECT * INTO enr FROM enrollments WHERE id = p_enrollment;
  IF cohort_row.id IS NULL OR enr.id IS NULL OR enr.deployment_id <> cohort_row.deployment_id
     OR enr.state <> 'active'
     OR (actor_id <> enr.person_id AND NOT becomuna_auth.has_role_permission(
       (SELECT operation_id FROM deployments WHERE id = enr.deployment_id),
       enr.deployment_id, NULL, 'write_enrollment')) THEN
    RAISE EXCEPTION 'cohort membership not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM cohort_members WHERE id = p_member) THEN
    RETURN QUERY SELECT p_member, cohort_row.id, enr.id, false;
    RETURN;
  END IF;
  IF cohort_row.capacity IS NOT NULL THEN
    SELECT count(*) INTO members FROM cohort_members
    WHERE cohort_id = cohort_row.id AND valid_from <= now() AND (valid_to IS NULL OR valid_to > now());
    IF members >= cohort_row.capacity THEN
      RAISE EXCEPTION 'class capacity exceeded' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  SELECT count(*) INTO before_count FROM class_enrollments WHERE enrollment_id = enr.id;
  INSERT INTO cohort_members (id, cohort_id, enrollment_id, deployment_id, valid_from)
  VALUES (p_member, cohort_row.id, enr.id, cohort_row.deployment_id, now());
  SELECT count(*) INTO after_count FROM class_enrollments WHERE enrollment_id = enr.id;
  RETURN QUERY SELECT p_member, cohort_row.id, enr.id, after_count > before_count;
END $$;

CREATE FUNCTION becomuna_auth.associate_cohort_class(
  p_session uuid, p_digest text, p_cohort uuid, p_class uuid, p_link uuid
) RETURNS TABLE (link_id uuid, cohort_id uuid, class_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE actor_id uuid; cohort_row cohorts%ROWTYPE; cls classes%ROWTYPE;
BEGIN
  SELECT * INTO cohort_row FROM cohorts WHERE id = p_cohort;
  SELECT * INTO cls FROM classes WHERE id = p_class;
  IF cohort_row.id IS NULL OR cls.deployment_id IS DISTINCT FROM cohort_row.deployment_id THEN
    RAISE EXCEPTION 'cohort membership not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_scoped_actor(
    p_session, p_digest, (SELECT operation_id FROM deployments WHERE id = cohort_row.deployment_id),
    cohort_row.deployment_id, cls.id, 'write_enrollment'
  );
  INSERT INTO cohort_classes (id, cohort_id, class_id, deployment_id)
  VALUES (p_link, cohort_row.id, cls.id, cohort_row.deployment_id)
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM cohort_classes WHERE id = p_link AND cohort_id = cohort_row.id AND class_id = cls.id
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT p_link, cohort_row.id, cls.id;
END $$;

CREATE FUNCTION becomuna_auth.publish_curriculum(
  p_session uuid, p_digest text, p_operation uuid, p_course uuid, p_course_version uuid, p_unit uuid,
  p_lesson uuid, p_activity uuid, p_asset uuid, p_rights uuid, p_manifest uuid, p_item uuid, p_review uuid,
  p_title text, p_rights_approved boolean
) RETURNS TABLE (course_version_id uuid, state text, manifest_id uuid, review_decision text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  operator uuid;
  existing course_versions%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_scoped_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  IF operator IS NULL OR btrim(p_title) = '' THEN
    RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM course_versions WHERE id = p_course_version;
  IF FOUND THEN
    IF NOT p_rights_approved OR NOT EXISTS (SELECT 1 FROM courses WHERE id = p_course AND publisher_id = operator AND title = p_title) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.state, p_manifest, 'approved'::text;
    RETURN;
  END IF;
  IF NOT p_rights_approved THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO courses (id, publisher_id, title, code) VALUES (p_course, operator, p_title, 'ws02-' || left(p_course::text, 8));
  INSERT INTO course_versions (id, course_id, revision, title, state, published_at)
  VALUES (p_course_version, p_course, 1, p_title, 'published', now());
  INSERT INTO course_units (id, course_version_id, title, position) VALUES (p_unit, p_course_version, 'Unit 1', 1);
  INSERT INTO lessons (id, unit_id, title, position) VALUES (p_lesson, p_unit, 'Lesson 1', 1);
  INSERT INTO activities (id, lesson_id, title, kind, position, configuration)
  VALUES (p_activity, p_lesson, 'Practice', 'reading', 1, '{}'::jsonb);
  INSERT INTO assets (id, owner_id, storage_key, mime_type, digest, rights_state)
  VALUES (p_asset, operator, 'synthetic/' || p_asset::text, 'text/plain', 'sha256:synthetic', 'granted');
  INSERT INTO asset_rights_grants (id, asset_id, grantee_id, purpose, valid_from)
  VALUES (p_rights, p_asset, operator, 'instruction', now());
  INSERT INTO content_manifests (id, course_version_id, digest, approved_by, published_at)
  VALUES (p_manifest, p_course_version, 'sha256:manifest', actor_id, now());
  INSERT INTO content_manifest_items (id, manifest_id, asset_id, rights_grant_id, digest, usage_kind)
  VALUES (p_item, p_manifest, p_asset, p_rights, 'sha256:item', 'instruction');
  INSERT INTO publication_review_decisions (id, reviewer_id, decision, claim_key, decided_at, course_version_id)
  VALUES (p_review, actor_id, 'approved', 'curriculum:' || p_course_version::text, now(), p_course_version);
  RETURN QUERY SELECT p_course_version, 'published'::text, p_manifest, 'approved'::text;
END $$;

CREATE FUNCTION becomuna_auth.adopt_curriculum(
  p_session uuid, p_digest text, p_class uuid, p_course_version uuid, p_adoption uuid, p_class_adoption uuid
) RETURNS TABLE (adoption_id uuid, class_adoption_id uuid, course_version_id uuid, class_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  version_row course_versions%ROWTYPE;
  current_version uuid;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_scoped_actor(p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_catalog');
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version;
  IF version_row.state IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM publication_review_decisions
    WHERE course_version_id = version_row.id AND decision = 'approved'
  ) OR NOT EXISTS (
    SELECT 1 FROM asset_rights_grants g
    JOIN content_manifest_items i ON i.rights_grant_id = g.id
    JOIN content_manifests m ON m.id = i.manifest_id
    WHERE m.course_version_id = version_row.id AND g.revoked_at IS NULL
      AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now())
  ) THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM content_withdrawals w
    JOIN content_manifests m ON m.id = w.manifest_id
    WHERE m.course_version_id = version_row.id AND w.effective_at <= now()
  ) THEN
    RAISE EXCEPTION 'curriculum is withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  SELECT cv.id INTO current_version
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  JOIN course_versions cv ON cv.id = ca.course_version_id
  WHERE cca.class_id = cls.id AND cca.valid_to IS NULL
  LIMIT 1;
  IF current_version IS NOT NULL AND current_version <> version_row.id THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO course_adoptions (id, operation_id, course_version_id, approved_by, valid_from)
  VALUES (p_adoption, dep.operation_id, version_row.id, actor_id, now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM course_adoptions
    WHERE id = p_adoption AND operation_id = dep.operation_id AND course_version_id = version_row.id
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO class_curriculum_adoptions (id, class_id, adoption_id, valid_from)
  VALUES (p_class_adoption, cls.id, p_adoption, now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM class_curriculum_adoptions
    WHERE id = p_class_adoption AND class_id = cls.id AND adoption_id = p_adoption
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT p_adoption, p_class_adoption, version_row.id, cls.id;
END $$;

CREATE FUNCTION becomuna_auth.withdraw_curriculum(
  p_session uuid, p_digest text, p_course_version uuid, p_withdrawal uuid, p_reason text
) RETURNS TABLE (withdrawal_id uuid, course_version_id uuid, pinned_adoptions integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  version_row course_versions%ROWTYPE;
  course_row courses%ROWTYPE;
  op_id uuid;
  manifest_id uuid;
  pins integer;
BEGIN
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version;
  SELECT * INTO course_row FROM courses WHERE id = version_row.course_id;
  SELECT o.id INTO op_id FROM operations o
  WHERE o.operator_id = course_row.publisher_id AND o.status = 'active'
  ORDER BY o.id LIMIT 1;
  IF version_row.id IS NULL OR op_id IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'curriculum is withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_scoped_actor(p_session, p_digest, op_id, NULL, NULL, 'write_catalog');
  SELECT m.id INTO manifest_id FROM content_manifests m WHERE m.course_version_id = version_row.id ORDER BY m.published_at LIMIT 1;
  IF manifest_id IS NULL THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO content_withdrawals (id, manifest_id, actor_id, effective_at, reason)
  VALUES (p_withdrawal, manifest_id, actor_id, now(), p_reason)
  ON CONFLICT (id) DO NOTHING;
  UPDATE course_versions SET state = 'retired' WHERE id = version_row.id AND state = 'published';
  SELECT count(*) INTO pins
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  WHERE ca.course_version_id = version_row.id AND cca.valid_to IS NULL;
  RETURN QUERY SELECT p_withdrawal, version_row.id, pins;
END $$;

CREATE FUNCTION becomuna_auth.choose_track(
  p_session uuid, p_digest text, p_class_enrollment uuid, p_track uuid, p_track_version uuid,
  p_policy uuid, p_track_adoption uuid, p_selection uuid, p_title text
) RETURNS TABLE (selection_id uuid, class_enrollment_id uuid, policy_id uuid, learner_choice boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  ce class_enrollments%ROWTYPE;
  adoption_id uuid;
  course_id uuid;
  course_version uuid;
  operator uuid;
  policy_choice boolean;
  existing learner_track_selections%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO ce FROM class_enrollments WHERE id = p_class_enrollment;
  IF ce.id IS NULL OR ce.state <> 'active' OR btrim(p_title) = ''
     OR (actor_id <> ce.person_id AND NOT becomuna_auth.has_role_permission(ce.operation_id, ce.deployment_id, ce.class_id, 'write_enrollment')) THEN
    RAISE EXCEPTION 'track selection not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM learner_track_selections WHERE id = p_selection;
  IF FOUND THEN
    IF existing.class_enrollment_id <> ce.id THEN
      RAISE EXCEPTION 'track selection belongs to another learner' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN QUERY SELECT existing.id, existing.class_enrollment_id, existing.policy_id, true;
    RETURN;
  END IF;
  SELECT ca.id, cv.course_id, cv.id INTO adoption_id, course_id, course_version
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  JOIN course_versions cv ON cv.id = ca.course_version_id
  WHERE cca.class_id = ce.class_id AND cca.valid_to IS NULL
  ORDER BY cca.valid_from DESC LIMIT 1;
  IF adoption_id IS NULL THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  SELECT learner_choice_enabled INTO policy_choice
  FROM instructional_track_policies
  WHERE course_adoption_id = adoption_id AND state = 'published' AND withdrawn_at IS NULL
  ORDER BY revision DESC LIMIT 1;
  IF policy_choice IS FALSE THEN
    RAISE EXCEPTION 'track selection is not approved' USING ERRCODE = 'check_violation';
  END IF;
  SELECT operator_id INTO operator FROM operations WHERE id = ce.operation_id;
  INSERT INTO instructional_tracks (id, course_id, presenter_id, producer_id, title)
  VALUES (p_track, course_id, actor_id, operator, p_title)
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO instructional_track_versions (id, track_id, course_version_id, revision, state, approved_by, published_at)
  VALUES (p_track_version, p_track, course_version, 1, 'published', actor_id, now())
  ON CONFLICT (id) DO NOTHING;
  IF policy_choice IS NULL THEN
    INSERT INTO instructional_track_policies (
      id, course_adoption_id, revision, authoring_enabled, learner_choice_enabled, switching_enabled,
      practice_enabled, delivery_enabled, selection_rules, state, approved_by, published_at, valid_from
    ) VALUES (
      p_policy, adoption_id, 1, false, true, false, true, true, '{}'::jsonb, 'published', actor_id, now(), now()
    );
  ELSE
    SELECT id INTO p_policy FROM instructional_track_policies
    WHERE course_adoption_id = adoption_id AND state = 'published' AND learner_choice_enabled
    ORDER BY revision DESC LIMIT 1;
  END IF;
  INSERT INTO track_adoptions (id, track_version_id, course_adoption_id, approved_by, valid_from)
  VALUES (p_track_adoption, p_track_version, adoption_id, actor_id, now())
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO learner_track_selections (
    id, class_enrollment_id, track_adoption_id, selected_by, valid_from, policy_id, course_adoption_id
  ) VALUES (
    p_selection, ce.id, p_track_adoption, actor_id, now(), p_policy, adoption_id
  );
  RETURN QUERY SELECT p_selection, ce.id, p_policy, true;
END $$;

CREATE FUNCTION becomuna_auth.publish_supplement(
  p_session uuid, p_digest text, p_class uuid, p_course_version uuid, p_supplement uuid, p_revision uuid, p_title text
) RETURNS TABLE (supplement_id uuid, revision_id uuid, state text, course_version_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  lesson_id uuid;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  actor_id := becomuna_auth.require_scoped_actor(p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_catalog');
  SELECT l.id INTO lesson_id
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  JOIN course_versions cv ON cv.id = ca.course_version_id
  JOIN course_units u ON u.course_version_id = cv.id
  JOIN lessons l ON l.unit_id = u.id
  WHERE cca.class_id = cls.id AND cca.valid_to IS NULL AND cv.id = p_course_version
  ORDER BY l.position LIMIT 1;
  IF lesson_id IS NULL OR btrim(p_title) = '' THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO curriculum_supplements (id, class_id, operation_id, course_version_id, lesson_id, author_id, title)
  VALUES (p_supplement, cls.id, dep.operation_id, p_course_version, lesson_id, actor_id, p_title)
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO curriculum_supplement_revisions (id, supplement_id, revision, content, state, approved_by, published_at)
  VALUES (p_revision, p_supplement, 1, jsonb_build_object('title', p_title), 'published', actor_id, now())
  ON CONFLICT (id) DO NOTHING;
  RETURN QUERY SELECT p_supplement, p_revision, 'published'::text, p_course_version;
END $$;

CREATE FUNCTION becomuna_auth.start_course_attempt(
  p_session uuid, p_digest text, p_class_enrollment uuid, p_attempt uuid
) RETURNS TABLE (attempt_id uuid, class_enrollment_id uuid, attempt_no integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  ce class_enrollments%ROWTYPE;
  class_adoption uuid;
  adoption uuid;
  next_no integer;
  existing course_attempts%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO ce FROM class_enrollments WHERE id = p_class_enrollment;
  IF ce.id IS NULL OR ce.state <> 'active' OR (
    actor_id <> ce.person_id
    AND NOT becomuna_auth.has_role_permission(ce.operation_id, ce.deployment_id, ce.class_id, 'write_enrollment')
  ) THEN
    RAISE EXCEPTION 'course attempt not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM course_attempts WHERE id = p_attempt;
  IF FOUND THEN
    IF existing.class_enrollment_id <> ce.id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.class_enrollment_id, existing.attempt_no, existing.state;
    RETURN;
  END IF;
  SELECT cca.id, cca.adoption_id INTO class_adoption, adoption
  FROM class_curriculum_adoptions cca
  WHERE cca.class_id = ce.class_id AND cca.valid_to IS NULL
  ORDER BY cca.valid_from DESC LIMIT 1;
  IF class_adoption IS NULL THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE course_attempts
  SET state = 'abandoned', ended_at = now()
  WHERE class_enrollment_id = ce.id AND course_adoption_id = adoption AND state = 'started';
  SELECT coalesce(max(attempt_no), 0) + 1 INTO next_no
  FROM course_attempts WHERE class_enrollment_id = ce.id AND course_adoption_id = adoption;
  INSERT INTO course_attempts (
    id, class_enrollment_id, class_id, class_curriculum_adoption_id, course_adoption_id, attempt_no, state, started_at
  ) VALUES (
    p_attempt, ce.id, ce.class_id, class_adoption, adoption, next_no, 'started', now()
  );
  RETURN QUERY SELECT p_attempt, ce.id, next_no, 'started'::text;
END $$;

CREATE FUNCTION becomuna_auth.visible_programs(p_limit integer, p_after uuid)
RETURNS TABLE (id uuid, title text, status text, publisher_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT p.id, p.title, p.status, p.publisher_id
  FROM programs p
  WHERE (p_after IS NULL OR p.id > p_after)
    AND (
      EXISTS (
        SELECT 1 FROM operations o
        WHERE o.operator_id = p.publisher_id AND (
          becomuna_auth.has_role_permission(o.id, NULL, NULL, 'read_catalog')
          OR becomuna_auth.has_role_permission(o.id, NULL, NULL, 'write_catalog')
        )
      )
      OR EXISTS (
        SELECT 1 FROM offerings off
        JOIN offering_versions ov ON ov.offering_id = off.id
        JOIN deployments d ON d.offering_version_id = ov.id
        JOIN enrollments e ON e.deployment_id = d.id
        WHERE off.program_id = p.id AND e.person_id = becomuna_auth.actor()
          AND e.state IN ('pending', 'active', 'completed', 'withdrawn')
      )
    )
  ORDER BY p.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
$$;

CREATE FUNCTION becomuna_auth.visible_offerings(p_limit integer, p_after uuid)
RETURNS TABLE (
  offering_id uuid, offering_version_id uuid, program_id uuid, title text, status text,
  version_state text, revision integer, credit_eligible boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT off.id, ov.id, off.program_id, off.title, off.status, ov.state, ov.revision,
         COALESCE((ov.configuration->>'creditEligible')::boolean, false)
  FROM offerings off
  JOIN offering_versions ov ON ov.offering_id = off.id
  JOIN programs p ON p.id = off.program_id
  WHERE ov.state = 'published' AND off.status = 'available'
    AND (p_after IS NULL OR ov.id > p_after)
    AND (
      EXISTS (
        SELECT 1 FROM operations o
        WHERE o.operator_id = p.publisher_id AND (
          becomuna_auth.has_role_permission(o.id, NULL, NULL, 'read_catalog')
          OR becomuna_auth.has_role_permission(o.id, NULL, NULL, 'write_catalog')
        )
      )
      OR EXISTS (
        SELECT 1 FROM deployments d
        JOIN enrollments e ON e.deployment_id = d.id
        WHERE d.offering_version_id = ov.id AND e.person_id = becomuna_auth.actor()
      )
    )
  ORDER BY ov.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
$$;

CREATE FUNCTION becomuna_auth.visible_deployments(p_limit integer, p_after uuid)
RETURNS TABLE (id uuid, name text, state text, operation_id uuid, offering_version_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT d.id, d.name, d.state, d.operation_id, d.offering_version_id
  FROM deployments d
  WHERE (p_after IS NULL OR d.id > p_after)
    AND becomuna_auth.can_see_deployment(d.id)
  ORDER BY d.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
$$;

CREATE FUNCTION becomuna_auth.deployment_detail(p_deployment uuid)
RETURNS TABLE (
  id uuid, name text, state text, operation_id uuid, offering_version_id uuid, offering_id uuid,
  program_id uuid, credit_eligible boolean, authorization_state text, starts_at timestamptz,
  ends_at timestamptz, timezone text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT d.id, d.name, d.state, d.operation_id, d.offering_version_id, off.id, off.program_id,
         COALESCE((ov.configuration->>'creditEligible')::boolean, false),
         oa.state, d.starts_at, d.ends_at, c.timezone
  FROM deployments d
  JOIN offering_versions ov ON ov.id = d.offering_version_id
  JOIN offerings off ON off.id = ov.offering_id
  LEFT JOIN LATERAL (
    SELECT state FROM operating_authorizations
    WHERE deployment_id = d.id AND state = 'approved'
    ORDER BY valid_from DESC LIMIT 1
  ) oa ON true
  LEFT JOIN LATERAL (
    SELECT timezone FROM calendars WHERE operation_id = d.operation_id ORDER BY id LIMIT 1
  ) c ON true
  WHERE d.id = p_deployment AND becomuna_auth.can_see_deployment(d.id);
$$;

CREATE FUNCTION becomuna_auth.deployment_classes(p_deployment uuid)
RETURNS TABLE (id uuid, title text, state text, delivery_mode text, capacity integer, session_count integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id, c.title, c.state, c.delivery_mode, c.capacity,
         (SELECT count(*)::integer FROM class_sessions s WHERE s.class_id = c.id)
  FROM classes c
  WHERE c.deployment_id = p_deployment AND becomuna_auth.can_see_deployment(p_deployment)
  ORDER BY c.id
  LIMIT 50;
$$;

CREATE FUNCTION becomuna_auth.class_registration(p_class uuid)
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
         w.id, w.state, w.audience,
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
    SELECT id, state, audience FROM registration_windows
    WHERE class_id = c.id
    ORDER BY CASE WHEN state = 'open' THEN 0 ELSE 1 END, opens_at DESC
    LIMIT 1
  ) w ON true
  WHERE c.id = p_class AND (
    becomuna_auth.can_see_deployment(d.id)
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

CREATE FUNCTION becomuna_auth.class_curriculum(p_class uuid)
RETURNS TABLE (
  class_id uuid, course_version_id uuid, course_title text, adoption_id uuid,
  class_adoption_id uuid, pinned boolean, withdrawn boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id, cv.id, cv.title, ca.id, cca.id, true,
         EXISTS (
           SELECT 1 FROM content_withdrawals w
           JOIN content_manifests m ON m.id = w.manifest_id
           WHERE m.course_version_id = cv.id AND w.effective_at <= now()
         )
  FROM classes c
  JOIN deployments d ON d.id = c.deployment_id
  JOIN class_curriculum_adoptions cca ON cca.class_id = c.id AND cca.valid_to IS NULL
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  JOIN course_versions cv ON cv.id = ca.course_version_id
  WHERE c.id = p_class AND (
    becomuna_auth.has_role_permission(d.operation_id, d.id, c.id, 'read_catalog')
    OR becomuna_auth.has_role_permission(d.operation_id, d.id, c.id, 'write_catalog')
    OR EXISTS (
      SELECT 1 FROM class_enrollments ce
      WHERE ce.class_id = c.id AND ce.person_id = becomuna_auth.actor()
    )
  )
  ORDER BY cca.valid_from DESC
  LIMIT 1;
$$;

CREATE FUNCTION becomuna_auth.my_enrollment_placements(p_limit integer, p_after uuid)
RETURNS TABLE (
  enrollment_id uuid, deployment_id uuid, class_enrollment_id uuid, class_id uuid, state text, credit_mode text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT ce.enrollment_id, ce.deployment_id, ce.id, ce.class_id, ce.state, ce.credit_mode
  FROM class_enrollments ce
  WHERE ce.person_id = becomuna_auth.actor()
    AND (p_after IS NULL OR ce.id > p_after)
  ORDER BY ce.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
$$;

DO $$
DECLARE fn oid; name text;
DECLARE granted text[] := ARRAY[
  'publish_offering', 'deploy_offering', 'place_class', 'set_registration', 'submit_application',
  'decide_application', 'enroll_class', 'hold_seat', 'join_waitlist', 'claim_reserved_seat',
  'release_seat', 'withdraw_class_enrollment', 'authorize_repeat', 'open_cohort', 'join_cohort',
  'associate_cohort_class', 'publish_curriculum', 'adopt_curriculum', 'withdraw_curriculum',
  'choose_track', 'publish_supplement', 'start_course_attempt', 'visible_programs', 'visible_offerings',
  'visible_deployments', 'deployment_detail', 'deployment_classes', 'class_registration',
  'class_curriculum', 'my_enrollment_placements'
];
BEGIN
  FOREACH name IN ARRAY granted || ARRAY['require_scoped_actor', 'can_see_deployment', 'promote_waitlist']
  LOOP
    FOR fn IN
      SELECT p.oid FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'becomuna_auth' AND p.proname = name
    LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn::regprocedure);
    END LOOP;
  END LOOP;
  FOREACH name IN ARRAY granted LOOP
    FOR fn IN
      SELECT p.oid FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'becomuna_auth' AND p.proname = name
    LOOP
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO becomuna_app', fn::regprocedure);
    END LOOP;
  END LOOP;
END $$;
