-- WS-02 forward integrity corrections; preserve the applied 0006 artifact.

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
    WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
    ORDER BY opens_at DESC LIMIT 1;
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
    SELECT ap.person_id, ap.deployment_id, ad.decision, ao.state, ao.expires_at
      INTO offer_person, offer_deployment, offer_decision, offer_state, offer_expires
    FROM admission_offers ao
    JOIN admission_decisions ad ON ad.id = ao.decision_id
    JOIN applications ap ON ap.id = ad.application_id
    WHERE ao.id = p_offer;
    IF offer_person IS DISTINCT FROM p_person OR offer_deployment IS DISTINCT FROM dep.id
       OR offer_decision <> 'admit' OR offer_state NOT IN ('pending', 'accepted') THEN
      RAISE EXCEPTION 'admission offer is not available' USING ERRCODE = 'check_violation';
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

CREATE OR REPLACE FUNCTION becomuna_auth.place_class(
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
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_catalog');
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
     OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts
     OR p_starts + ((p_session_count - 1) * interval '1 day') + interval '1 hour' > p_ends THEN
    RAISE EXCEPTION 'session placement does not match the class' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM classes WHERE id = p_class;
  IF NOT FOUND THEN
    INSERT INTO classes (id, deployment_id, title, state, delivery_mode, capacity, starts_at, ends_at)
    VALUES (p_class, dep.id, p_title, 'active', p_delivery_mode, p_capacity, p_starts, p_ends);
  ELSIF existing.deployment_id <> dep.id OR existing.title <> p_title OR existing.delivery_mode <> p_delivery_mode
     OR existing.capacity IS DISTINCT FROM p_capacity OR existing.state <> 'active'
     OR existing.starts_at IS DISTINCT FROM p_starts OR existing.ends_at IS DISTINCT FROM p_ends THEN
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

CREATE OR REPLACE FUNCTION becomuna_auth.decide_application(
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
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  INSERT INTO admission_decisions (id, application_id, actor_id, decision, reason, decided_at)
  VALUES (p_decision_id, app.id, actor_id, p_decision, p_reason, now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM admission_decisions
    WHERE id = p_decision_id AND application_id = app.id AND decision = p_decision AND reason = p_reason
      AND admission_decisions.actor_id = becomuna_auth.actor()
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

CREATE FUNCTION becomuna_auth.ensure_program_enrollment(
  p_person uuid, p_deployment uuid, p_enrollment uuid, p_offer uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/enrollment/' || p_person::text || '/' || p_deployment::text, 0));
  SELECT id INTO v_id FROM enrollments
   WHERE person_id = p_person AND deployment_id = p_deployment AND state IN ('pending','active') FOR UPDATE;
  IF v_id IS NULL THEN
    INSERT INTO enrollments(id,person_id,deployment_id,admission_offer_id,state,starts_at)
    VALUES(p_enrollment,p_person,p_deployment,p_offer,'active',now())
    ON CONFLICT DO NOTHING;
    SELECT id INTO v_id FROM enrollments
     WHERE person_id = p_person AND deployment_id = p_deployment AND state IN ('pending','active') FOR UPDATE;
    IF v_id IS NULL THEN RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation'; END IF;
  END IF;
  IF p_offer IS NOT NULL THEN
    UPDATE enrollments SET admission_offer_id = COALESCE(admission_offer_id,p_offer) WHERE id=v_id;
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.ensure_program_enrollment(uuid,uuid,uuid,uuid) FROM PUBLIC;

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
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,cls.id) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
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
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) AS eligible;
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted'
    WHERE id = p_offer AND state = 'pending';
  END IF;
  IF p_repeat IS NOT NULL THEN
    SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat FOR UPDATE;
  END IF;
  live_enrollment := becomuna_auth.ensure_program_enrollment(p_person,dep.id,p_enrollment,p_offer);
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

CREATE OR REPLACE FUNCTION becomuna_auth.hold_seat(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_waitlist uuid, p_reservation uuid, p_expires timestamptz,
  p_credit_mode text, p_offer uuid, p_repeat uuid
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
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,cls.id) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM seat_reservations WHERE id = p_reservation;
  IF FOUND THEN
    IF NOT EXISTS (
      SELECT 1 FROM waitlist_entries w
      WHERE w.id = existing.waitlist_id AND w.person_id = p_person AND w.id = p_waitlist
        AND EXISTS (SELECT 1 FROM registration_windows rw WHERE rw.id=w.window_id AND rw.class_id=cls.id)
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.waitlist_id, cls.id, p_person, existing.state;
    RETURN;
  END IF;
  PERFORM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, NULL, 'enroll'
  );
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL OR p_expires <= now() THEN
    RAISE EXCEPTION 'reservation is not claimable' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO waitlist_entries (id, window_id, person_id, state, queued_at)
  VALUES (p_waitlist, win.id, p_person, 'offered', now());
  INSERT INTO seat_reservations (id, waitlist_id, expires_at, state)
  VALUES (p_reservation, p_waitlist, p_expires, 'held');
  RETURN QUERY SELECT p_reservation, p_waitlist, cls.id, p_person, 'held'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.join_waitlist(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_waitlist uuid,
  p_credit_mode text, p_offer uuid, p_repeat uuid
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
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,cls.id) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM waitlist_entries WHERE id = p_waitlist;
  IF FOUND THEN
    IF existing.person_id <> p_person OR NOT EXISTS (SELECT 1 FROM registration_windows rw WHERE rw.id=existing.window_id AND rw.class_id=cls.id) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, cls.id, p_person, existing.state;
    RETURN;
  END IF;
  PERFORM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, NULL, 'enroll'
  );
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL THEN
    RAISE EXCEPTION 'registration is closed' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO waitlist_entries (id, window_id, person_id, state, queued_at)
  VALUES (p_waitlist, win.id, p_person, 'waiting', now());
  RETURN QUERY SELECT p_waitlist, cls.id, p_person, 'waiting'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.claim_reserved_seat(
  p_session uuid, p_digest text, p_reservation uuid, p_person uuid, p_enrollment uuid,
  p_class_enrollment uuid, p_credit_mode text, p_offer uuid, p_repeat uuid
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
  prior_id uuid;
  existing class_enrollments%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation;
  SELECT * INTO entry FROM waitlist_entries WHERE id = hold.waitlist_id;
  SELECT * INTO win FROM registration_windows WHERE id = entry.window_id;
  SELECT * INTO dep FROM deployments WHERE id = win.deployment_id;
  PERFORM id FROM classes WHERE id=win.class_id FOR UPDATE;
  SELECT * INTO hold FROM seat_reservations WHERE id=p_reservation FOR UPDATE;
  IF hold.id IS NULL OR entry.person_id <> p_person OR win.class_id IS NULL
     OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,win.class_id) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF hold.state='consumed' THEN
    SELECT * INTO existing FROM class_enrollments WHERE id=hold.class_enrollment_id;
    IF existing.id IS DISTINCT FROM p_class_enrollment OR existing.person_id IS DISTINCT FROM p_person
       OR existing.credit_mode IS DISTINCT FROM p_credit_mode THEN
      RAISE EXCEPTION 'reservation already consumed' USING ERRCODE='check_violation';
    END IF;
    RETURN QUERY SELECT existing.id,existing.enrollment_id,'consumed'::text,existing.credit_mode;
    RETURN;
  END IF;
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, win.class_id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) eligible;
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted' WHERE id = p_offer AND state = 'pending';
  END IF;
  live_enrollment := becomuna_auth.ensure_program_enrollment(p_person,dep.id,p_enrollment,p_offer);
  claimed := claim_class_seat(p_reservation, p_person, live_enrollment, p_class_enrollment, p_credit_mode);
  IF prior_id IS NOT NULL THEN
    UPDATE class_enrollments SET previous_id=prior_id WHERE id=claimed;
  END IF;
  IF p_repeat IS NOT NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = claimed
    WHERE id = p_repeat AND consumed_by_enrollment_id IS NULL;
  END IF;
  RETURN QUERY SELECT claimed, live_enrollment, 'consumed'::text, p_credit_mode;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.release_seat(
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
  PERFORM c.id FROM classes c JOIN registration_windows w ON w.class_id=c.id
    JOIN waitlist_entries e ON e.window_id=w.id JOIN seat_reservations r ON r.waitlist_id=e.id
    WHERE r.id=p_reservation FOR UPDATE OF c;
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation FOR UPDATE;
  SELECT * INTO entry FROM waitlist_entries WHERE id = hold.waitlist_id FOR UPDATE;
  SELECT * INTO win FROM registration_windows WHERE id = entry.window_id;
  SELECT * INTO dep FROM deployments WHERE id = win.deployment_id;
  IF hold.id IS NULL OR (
    NOT becomuna_auth.enrollment_actor_may_represent(actor_id,entry.person_id,dep.operation_id,dep.id,win.class_id)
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

CREATE OR REPLACE FUNCTION becomuna_auth.withdraw_class_enrollment(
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
  PERFORM c.id FROM classes c JOIN class_enrollments ce ON ce.class_id=c.id
    WHERE ce.id=p_class_enrollment FOR UPDATE OF c;
  SELECT * INTO row_ce FROM class_enrollments WHERE id = p_class_enrollment FOR UPDATE;
  IF row_ce.id IS NULL OR (
    NOT becomuna_auth.enrollment_actor_may_represent(actor_id,row_ce.person_id,row_ce.operation_id,row_ce.deployment_id,row_ce.class_id)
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

CREATE OR REPLACE FUNCTION becomuna_auth.join_cohort(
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
    IF NOT EXISTS (SELECT 1 FROM cohort_members WHERE id=p_member AND cohort_id=p_cohort AND enrollment_id=p_enrollment) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT p_member, cohort_row.id, enr.id, false;
    RETURN;
  END IF;
  IF cohort_row.state <> 'active' THEN RAISE EXCEPTION 'cohort membership unavailable' USING ERRCODE='check_violation'; END IF;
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

CREATE OR REPLACE FUNCTION becomuna_auth.adopt_curriculum(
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
  manifest uuid;
  operator uuid;
  actual_adoption uuid;
  existing_link class_curriculum_adoptions%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_catalog');
  SELECT * INTO existing_link FROM class_curriculum_adoptions WHERE id=p_class_adoption;
  IF FOUND THEN
    IF existing_link.class_id IS DISTINCT FROM cls.id OR NOT EXISTS (
      SELECT 1 FROM course_adoptions ca WHERE ca.id=existing_link.adoption_id
        AND ca.operation_id=dep.operation_id AND ca.course_version_id=p_course_version
    ) THEN RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation'; END IF;
    RETURN QUERY SELECT existing_link.adoption_id,existing_link.id,p_course_version,cls.id;
    RETURN;
  END IF;
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version FOR SHARE;
  SELECT operator_id INTO operator FROM operations WHERE id=dep.operation_id;
  SELECT id INTO manifest FROM content_manifests WHERE course_version_id=p_course_version
    ORDER BY published_at DESC,id DESC LIMIT 1;
  IF version_row.state IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT decision FROM publication_review_decisions WHERE course_version_id=version_row.id
       ORDER BY decided_at DESC,id DESC LIMIT 1) IS DISTINCT FROM 'approved'
     OR manifest IS NULL OR EXISTS (
       SELECT 1 FROM content_manifest_items i
       JOIN assets a ON a.id=i.asset_id
       LEFT JOIN asset_rights_grants g ON g.id=i.rights_grant_id
       WHERE i.manifest_id=manifest AND (
         g.id IS NULL OR g.asset_id IS DISTINCT FROM i.asset_id OR g.purpose IS DISTINCT FROM i.usage_kind
         OR g.revoked_at IS NOT NULL OR g.valid_from>now() OR (g.valid_to IS NOT NULL AND g.valid_to<=now())
         OR i.digest IS DISTINCT FROM a.digest OR NOT EXISTS (
           SELECT 1 FROM asset_rights_grants applicable
           WHERE applicable.asset_id=i.asset_id AND applicable.grantee_id=operator
             AND applicable.purpose=i.usage_kind AND applicable.revoked_at IS NULL
             AND applicable.valid_from<=now() AND (applicable.valid_to IS NULL OR applicable.valid_to>now())
         )
       )
     ) OR EXISTS (
       SELECT 1 FROM course_units u JOIN lessons l ON l.unit_id=u.id
       JOIN activities a ON a.lesson_id=l.id JOIN activity_assets aa ON aa.activity_id=a.id
       WHERE u.course_version_id=version_row.id AND NOT EXISTS (
         SELECT 1 FROM content_manifest_items i WHERE i.manifest_id=manifest AND i.asset_id=aa.asset_id
       )
     ) THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE='check_violation';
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
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/course-adoption/' || dep.operation_id::text || '/' || p_course_version::text,0));
  SELECT id INTO actual_adoption FROM course_adoptions
    WHERE operation_id=dep.operation_id AND course_version_id=p_course_version
      AND valid_from<=now() AND (valid_to IS NULL OR valid_to>now());
  IF actual_adoption IS NULL THEN
    INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from)
    VALUES(p_adoption,dep.operation_id,p_course_version,actor_id,now());
    actual_adoption := p_adoption;
  END IF;
  INSERT INTO class_curriculum_adoptions (id, class_id, adoption_id, valid_from)
  VALUES (p_class_adoption, cls.id, actual_adoption, now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM class_curriculum_adoptions
    WHERE id = p_class_adoption AND class_id = cls.id AND adoption_id = actual_adoption
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT actual_adoption, p_class_adoption, version_row.id, cls.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.withdraw_curriculum(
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
    AND (becomuna_auth.has_role_permission(o.id,NULL,NULL,'write_catalog')
      OR becomuna_auth.actor_has_organization_permission(o.operator_id,'write_catalog'))
  ORDER BY o.id LIMIT 1;
  IF version_row.id IS NULL OR op_id IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'curriculum is withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, op_id, NULL, NULL, 'write_catalog');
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

CREATE OR REPLACE FUNCTION becomuna_auth.start_course_attempt(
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
  SELECT * INTO ce FROM class_enrollments WHERE id = p_class_enrollment FOR UPDATE;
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

CREATE OR REPLACE FUNCTION becomuna_auth.transfer_class(p_session uuid,p_digest text,p_prior uuid,p_target uuid,p_new uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; prior class_enrollments%ROWTYPE; target classes%ROWTYPE; parent enrollments%ROWTYPE; operator uuid; operation_ref uuid; covered boolean := false;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM c.id FROM classes c WHERE c.id IN (p_target,(SELECT class_id FROM class_enrollments WHERE id=p_prior)) ORDER BY c.id FOR UPDATE;
 SELECT * INTO prior FROM class_enrollments WHERE id=p_prior FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 IF prior.id IS NULL OR target.id IS NULL OR target.deployment_id<>prior.deployment_id THEN
   RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT operator_id INTO operator FROM operations WHERE id = prior.operation_id AND status = 'active';
 IF operator IS NOT NULL THEN
   BEGIN
     operation_ref := becomuna_auth.resolve_scope_ref(operator, 'operation', prior.operation_id);
     covered := becomuna_auth.actor_covers(operation_ref, 'write_enrollment');
   EXCEPTION WHEN insufficient_privilege THEN
     covered := false;
   END;
 END IF;
 IF NOT covered
    AND NOT becomuna_auth.has_role_permission(prior.operation_id, prior.deployment_id, target.id, 'write_enrollment')
    AND NOT becomuna_auth.effective_grant(prior.person_id, prior.operation_id, prior.deployment_id, target.id, 'write_enrollment') THEN
   RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO parent FROM enrollments WHERE id=prior.enrollment_id FOR SHARE;
 PERFORM becomuna_auth.assert_class_enrollment_eligible(
   actor_id, prior.person_id, target.id, prior.credit_mode, parent.admission_offer_id, NULL, NULL, 'transfer'
 );
 IF EXISTS(SELECT 1 FROM class_enrollments WHERE id=p_new AND previous_id=prior.id AND class_id=target.id AND person_id=prior.person_id) THEN RETURN p_new; END IF;
 PERFORM id FROM classes WHERE id IN (prior.class_id,target.id) ORDER BY id FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 SELECT * INTO parent FROM enrollments WHERE id=prior.enrollment_id FOR SHARE;
 IF prior.state<>'active' OR prior.class_id=target.id OR target.state<>'active' OR
  (target.ends_at IS NOT NULL AND target.ends_at<=now()) OR parent.state<>'active' OR
  (parent.ends_at IS NOT NULL AND parent.ends_at<=now()) OR prior.starts_at>=now()
 THEN RAISE EXCEPTION 'class transfer is unavailable' USING ERRCODE='check_violation'; END IF;
 UPDATE class_enrollments SET state='transferred',ends_at=now() WHERE id=prior.id;
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,previous_id,deployment_id,operation_id)
 VALUES(p_new,target.id,parent.id,prior.person_id,'active',prior.credit_mode,now(),prior.id,prior.deployment_id,prior.operation_id);
 RETURN p_new;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.choose_track(
  p_session uuid,p_digest text,p_class_enrollment uuid,p_track uuid,p_track_version uuid,
  p_policy uuid,p_track_adoption uuid,p_selection uuid,p_title text
) RETURNS TABLE(selection_id uuid,class_enrollment_id uuid,policy_id uuid,learner_choice boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; ce class_enrollments%ROWTYPE; v_adoption uuid; v_policy instructional_track_policies%ROWTYPE;
  v_track uuid; v_count integer; existing learner_track_selections%ROWTYPE;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO ce FROM class_enrollments WHERE id=p_class_enrollment FOR UPDATE;
  IF ce.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(v_actor,ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id) THEN
    RAISE EXCEPTION 'track selection not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM learner_track_selections WHERE id=p_selection;
  IF FOUND THEN
    IF existing.class_enrollment_id IS DISTINCT FROM ce.id OR NOT EXISTS (
      SELECT 1 FROM track_adoptions ta JOIN instructional_track_versions tv ON tv.id=ta.track_version_id
      JOIN instructional_tracks t ON t.id=tv.track_id WHERE ta.id=existing.track_adoption_id AND t.title=p_title
    ) THEN RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation'; END IF;
    RETURN QUERY SELECT existing.id,existing.class_enrollment_id,existing.policy_id,true;
    RETURN;
  END IF;
  IF ce.state <> 'active' THEN RAISE EXCEPTION 'track selection not approved' USING ERRCODE='check_violation'; END IF;
  SELECT cca.adoption_id INTO v_adoption FROM class_curriculum_adoptions cca
    WHERE cca.class_id=ce.class_id AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
    ORDER BY cca.valid_from DESC LIMIT 1;
  SELECT * INTO v_policy FROM instructional_track_policies ip
    WHERE ip.course_adoption_id=v_adoption AND ip.state='published' AND ip.withdrawn_at IS NULL
      AND ip.valid_from<=now() AND (ip.valid_to IS NULL OR ip.valid_to>now())
    ORDER BY ip.revision DESC LIMIT 1;
  IF v_policy.id IS NULL OR NOT v_policy.learner_choice_enabled THEN
    RAISE EXCEPTION 'track selection is not approved' USING ERRCODE='check_violation';
  END IF;
  SELECT count(*) INTO v_count FROM track_adoptions ta JOIN instructional_track_versions tv ON tv.id=ta.track_version_id
    JOIN instructional_tracks t ON t.id=tv.track_id
    WHERE ta.course_adoption_id=v_adoption AND tv.state='published' AND tv.approved_by IS NOT NULL
      AND t.title=p_title AND ta.valid_from<=now() AND (ta.valid_to IS NULL OR ta.valid_to>now());
  IF v_count<>1 THEN RAISE EXCEPTION 'track selection is not approved' USING ERRCODE='check_violation'; END IF;
  SELECT ta.id INTO v_track FROM track_adoptions ta JOIN instructional_track_versions tv ON tv.id=ta.track_version_id
    JOIN instructional_tracks t ON t.id=tv.track_id
    WHERE ta.course_adoption_id=v_adoption AND tv.state='published' AND tv.approved_by IS NOT NULL
      AND t.title=p_title AND ta.valid_from<=now() AND (ta.valid_to IS NULL OR ta.valid_to>now());
  IF EXISTS(SELECT 1 FROM learner_track_selections l WHERE l.class_enrollment_id=ce.id AND l.course_adoption_id=v_adoption AND l.valid_to IS NULL) THEN
    IF NOT v_policy.switching_enabled THEN RAISE EXCEPTION 'track switching is not approved' USING ERRCODE='check_violation'; END IF;
    UPDATE learner_track_selections l SET valid_to=now()
    WHERE l.class_enrollment_id=ce.id AND l.course_adoption_id=v_adoption AND l.valid_to IS NULL;
  END IF;
  INSERT INTO learner_track_selections(id,class_enrollment_id,track_adoption_id,selected_by,valid_from,policy_id,course_adoption_id)
  VALUES(p_selection,ce.id,v_track,v_actor,now(),v_policy.id,v_adoption);
  RETURN QUERY SELECT p_selection,ce.id,v_policy.id,true;
END $$;
