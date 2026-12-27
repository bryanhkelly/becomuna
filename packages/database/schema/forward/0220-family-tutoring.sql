-- An organization sells a set number of tutoring sessions to learners and
-- families. A package is an offering, so its price, order, checkout, invoice,
-- refund and payout are the ones that exist. The organization assigns a
-- verified tutor and times; each session is a service engagement with its own
-- earning, and sits on the tutor's calendar with the learner.
CREATE TABLE public.tutoring_packages (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  offering_version_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  session_count integer NOT NULL,
  session_minutes integer NOT NULL,
  created_by uuid NOT NULL,
  withdrawn_at timestamptz,
  CONSTRAINT tutoring_packages_pkey PRIMARY KEY (id),
  CONSTRAINT tutoring_packages_offering_version_id_key UNIQUE (offering_version_id),
  CONSTRAINT tutoring_packages_offering_version_id_fkey FOREIGN KEY (offering_version_id) REFERENCES public.offering_versions(id),
  CONSTRAINT tutoring_packages_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.operations(id),
  CONSTRAINT tutoring_packages_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.persons(id),
  CONSTRAINT tutoring_packages_size CHECK (session_count BETWEEN 1 AND 100 AND session_minutes BETWEEN 15 AND 240)
);
CREATE INDEX tutoring_packages_operation ON public.tutoring_packages (operation_id, id);
REVOKE ALL ON public.tutoring_packages FROM PUBLIC, becomuna_app;

CREATE TABLE public.tutoring_assignments (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  entitlement_id uuid NOT NULL,
  service_id uuid NOT NULL,
  assigned_by uuid NOT NULL,
  ended_at timestamptz,
  CONSTRAINT tutoring_assignments_pkey PRIMARY KEY (id),
  CONSTRAINT tutoring_assignments_entitlement_id_fkey FOREIGN KEY (entitlement_id) REFERENCES public.entitlements(id),
  CONSTRAINT tutoring_assignments_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.professional_service_offerings(id),
  CONSTRAINT tutoring_assignments_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES public.persons(id)
);
CREATE UNIQUE INDEX tutoring_assignments_current ON public.tutoring_assignments (entitlement_id) WHERE ended_at IS NULL;
CREATE INDEX tutoring_assignments_service ON public.tutoring_assignments (service_id);
REVOKE ALL ON public.tutoring_assignments FROM PUBLIC, becomuna_app;

CREATE TABLE public.tutoring_sessions (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  assignment_id uuid NOT NULL,
  event_id uuid NOT NULL,
  engagement_id uuid NOT NULL,
  held_at timestamptz,
  held_by uuid,
  CONSTRAINT tutoring_sessions_pkey PRIMARY KEY (id),
  CONSTRAINT tutoring_sessions_event_id_key UNIQUE (event_id),
  CONSTRAINT tutoring_sessions_engagement_id_key UNIQUE (engagement_id),
  CONSTRAINT tutoring_sessions_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES public.tutoring_assignments(id),
  CONSTRAINT tutoring_sessions_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.calendar_events(id),
  CONSTRAINT tutoring_sessions_engagement_id_fkey FOREIGN KEY (engagement_id) REFERENCES public.professional_service_engagements(id),
  CONSTRAINT tutoring_sessions_held_by_fkey FOREIGN KEY (held_by) REFERENCES public.persons(id),
  CONSTRAINT tutoring_sessions_held_pair CHECK ((held_at IS NULL) = (held_by IS NULL))
);
CREATE INDEX tutoring_sessions_assignment ON public.tutoring_sessions (assignment_id);
REVOKE ALL ON public.tutoring_sessions FROM PUBLIC, becomuna_app;

-- Program lists leave tutoring out too.
CREATE OR REPLACE FUNCTION becomuna_auth.sold_alone(p_version uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM material_listings m WHERE m.offering_version_id = p_version)
    OR EXISTS (SELECT 1 FROM tutoring_packages t WHERE t.offering_version_id = p_version)
$$;

-- A tutor needs a current qualification someone else verified, and for a learner not known to be 18 also a verified clearance.
CREATE FUNCTION becomuna_auth.tutor_eligible(p_organization uuid, p_tutor uuid, p_learner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT p_tutor <> p_learner AND becomuna_auth.service_provider_verified(p_organization, p_tutor)
    AND EXISTS (SELECT 1 FROM persons p WHERE p.id = p_tutor AND p.status = 'active')
    AND EXISTS (SELECT 1 FROM professional_qualifications q WHERE q.person_id = p_tutor AND q.organization_id = p_organization
      AND q.kind <> 'clearance' AND q.state = 'verified' AND q.revoked_at IS NULL AND q.verified_by <> q.person_id
      AND q.valid_from <= now() AND (q.valid_to IS NULL OR q.valid_to > now()))
    AND (becomuna_auth.private_message_adult(p_organization, p_learner) OR EXISTS (
      SELECT 1 FROM professional_qualifications q WHERE q.person_id = p_tutor AND q.organization_id = p_organization
        AND q.kind = 'clearance' AND q.state = 'verified' AND q.revoked_at IS NULL AND q.verified_by <> q.person_id
        AND q.valid_from <= now() AND (q.valid_to IS NULL OR q.valid_to > now())))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.tutor_eligible(uuid, uuid, uuid) FROM PUBLIC;

-- Tutoring that was bought and is not refunded, with its current tutor and its sessions.
CREATE FUNCTION becomuna_auth.bought_tutoring()
RETURNS TABLE(entitlement_id uuid, package_id uuid, operation_id uuid, organization_id uuid, title text, session_count integer, session_minutes integer,
  learner_id uuid, buyer_id uuid, currency text, bought_at timestamptz, assignment_id uuid, service_id uuid, tutor_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id, t.id, t.operation_id, o.operator_id, off.title, t.session_count, t.session_minutes, e.person_id, po.buyer_person_id,
    pl.currency, e.valid_from, a.id, a.service_id, s.provider_id
  FROM entitlements e
  JOIN tutoring_packages t ON t.offering_version_id = e.offering_version_id
  JOIN operations o ON o.id = t.operation_id
  JOIN offering_versions ov ON ov.id = t.offering_version_id JOIN offerings off ON off.id = ov.offering_id
  JOIN purchase_fulfillments f ON f.entitlement_id = e.id AND f.state = 'active'
  JOIN purchase_order_lines pl ON pl.id = f.line_id JOIN purchase_orders po ON po.id = pl.order_id
  LEFT JOIN tutoring_assignments a ON a.entitlement_id = e.id AND a.ended_at IS NULL
  LEFT JOIN professional_service_offerings s ON s.id = a.service_id
  WHERE e.state = 'active' AND e.person_id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION becomuna_auth.bought_tutoring() FROM PUBLIC;

-- Every session of one purchase. A cancelled session is given back.
CREATE FUNCTION becomuna_auth.tutoring_sessions_of(p_entitlement uuid)
RETURNS TABLE(session_id uuid, event_id uuid, engagement_id uuid, tutor_id uuid, starts_at timestamptz, ends_at timestamptz, state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT x.id, x.event_id, x.engagement_id, g.provider_person_id, ev.starts_at, ev.ends_at,
    CASE WHEN x.held_at IS NOT NULL AND EXISTS (SELECT 1 FROM professional_service_earnings n WHERE n.engagement_id = g.id) THEN 'confirmed'
      WHEN x.held_at IS NOT NULL THEN 'held' WHEN ev.state = 'cancelled' THEN 'cancelled' ELSE 'planned' END
  FROM tutoring_sessions x JOIN tutoring_assignments a ON a.id = x.assignment_id
  JOIN calendar_events ev ON ev.id = x.event_id JOIN professional_service_engagements g ON g.id = x.engagement_id
  WHERE a.entitlement_id = p_entitlement
$$;
REVOKE ALL ON FUNCTION becomuna_auth.tutoring_sessions_of(uuid) FROM PUBLIC;

-- Sets a price, so it needs the catalog and finance permissions.
CREATE FUNCTION becomuna_auth.publish_tutoring(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_package uuid, p_program uuid,
  p_program_version uuid, p_offering uuid, p_offering_version uuid, p_price uuid,
  p_title text, p_description text, p_count integer, p_minutes integer, p_amount numeric, p_currency text
) RETURNS TABLE(package_id uuid, price_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; prior tutoring_packages%ROWTYPE;
BEGIN
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  IF NOT EXISTS (SELECT 1 FROM operations o WHERE o.id = p_operation AND o.operator_id = p_organization) THEN
    RAISE EXCEPTION 'tutoring not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.publish_offering(p_session, p_digest, p_operation, p_program, p_program_version, p_offering,
    p_offering_version, btrim(p_title), btrim(p_title), btrim(p_description), 1, false);
  PERFORM becomuna_auth.publish_offering_price(p_session, p_digest, p_organization, p_offering_version, p_price,
    p_amount, p_currency, NULL);
  SELECT * INTO prior FROM tutoring_packages t WHERE t.id = p_package;
  IF FOUND THEN
    IF prior.offering_version_id IS DISTINCT FROM p_offering_version OR prior.session_count IS DISTINCT FROM p_count
       OR prior.session_minutes IS DISTINCT FROM p_minutes THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO tutoring_packages(id, offering_version_id, operation_id, session_count, session_minutes, created_by)
    VALUES (p_package, p_offering_version, p_operation, p_count, p_minutes, v_actor);
  END IF;
  RETURN QUERY SELECT p_package, p_price;
END $$;

-- Stops new sales. Sessions already bought are still given.
CREATE FUNCTION becomuna_auth.withdraw_tutoring(p_session uuid, p_digest text, p_organization uuid, p_package uuid)
RETURNS TABLE(package_id uuid, withdrawn_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v tutoring_packages%ROWTYPE;
BEGIN
  SELECT t.* INTO v FROM tutoring_packages t JOIN operations o ON o.id = t.operation_id
  WHERE t.id = p_package AND o.operator_id = p_organization FOR UPDATE OF t;
  PERFORM becomuna_auth.require_operation_actor(p_session, p_digest, v.operation_id, NULL, NULL, 'write_catalog');
  IF v.withdrawn_at IS NULL THEN
    UPDATE tutoring_packages t SET withdrawn_at = clock_timestamp() WHERE t.id = p_package RETURNING t.* INTO v;
    UPDATE offerings o SET status = 'withdrawn' FROM offering_versions ov
    WHERE ov.id = v.offering_version_id AND o.id = ov.offering_id;
  END IF;
  RETURN QUERY SELECT v.id, v.withdrawn_at;
END $$;

CREATE FUNCTION becomuna_auth.list_organization_tutoring(
  p_session uuid, p_digest text, p_organization uuid, p_limit integer, p_after uuid
) RETURNS TABLE(package_id uuid, title text, session_count integer, session_minutes integer, amount numeric, currency text,
  sold bigint, created_at timestamptz, withdrawn_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT (becomuna_auth.actor_has_organization_permission(p_organization, 'write_catalog')
    OR becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization')
    OR becomuna_auth.actor_has_organization_permission(p_organization, 'read_finance')) THEN
    RAISE EXCEPTION 'tutoring not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT t.id, off.title, t.session_count, t.session_minutes, price.amount, price.currency,
    (SELECT count(*) FROM purchase_order_lines pl WHERE pl.offering_version_id = t.offering_version_id AND pl.state = 'fulfilled'),
    t.created_at, t.withdrawn_at
  FROM tutoring_packages t
  JOIN operations o ON o.id = t.operation_id AND o.operator_id = p_organization
  JOIN offering_versions ov ON ov.id = t.offering_version_id JOIN offerings off ON off.id = ov.offering_id
  LEFT JOIN LATERAL (SELECT p.amount, p.currency FROM prices p WHERE p.offering_version_id = ov.id
    AND p.valid_from <= now() AND (p.valid_to IS NULL OR p.valid_to > now()) ORDER BY p.valid_from DESC, p.id LIMIT 1) price ON true
  WHERE p_after IS NULL OR t.id > p_after
  ORDER BY t.id LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

CREATE FUNCTION becomuna_auth.list_tutoring(p_session uuid, p_digest text, p_limit integer, p_after uuid)
RETURNS TABLE(package_id uuid, title text, description text, seller_name text, session_count integer, session_minutes integer,
  price_id uuid, amount numeric, currency text, can_buy_for_self boolean, children jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  SELECT t.id, off.title, pv.description, org.name, t.session_count, t.session_minutes, price.id, price.amount, price.currency,
    becomuna_auth.buys_materials_alone(org.id, v_actor),
    coalesce((SELECT jsonb_agg(jsonb_build_object('personId', p.id, 'name', concat_ws(' ', p.given_name, p.family_name)) ORDER BY p.given_name, p.id)
      FROM becomuna_auth.material_dependents(v_actor, t.operation_id) child(id) JOIN persons p ON p.id = child.id), '[]'::jsonb)
  FROM tutoring_packages t
  JOIN operations o ON o.id = t.operation_id AND o.status = 'active'
  JOIN organizations org ON org.id = o.operator_id AND org.status = 'active'
  JOIN offering_versions ov ON ov.id = t.offering_version_id AND ov.state = 'published'
  JOIN offerings off ON off.id = ov.offering_id AND off.status = 'available'
  JOIN program_versions pv ON pv.id = ov.program_version_id
  JOIN LATERAL (SELECT p.id, p.amount, p.currency FROM prices p WHERE p.offering_version_id = ov.id
    AND p.valid_from <= now() AND (p.valid_to IS NULL OR p.valid_to > now()) ORDER BY p.valid_from DESC, p.id LIMIT 1) price ON true
  WHERE t.withdrawn_at IS NULL AND (p_after IS NULL OR t.id > p_after)
    AND becomuna_auth.sees_operation_materials(t.operation_id)
  ORDER BY t.id LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

CREATE FUNCTION becomuna_auth.submit_tutoring_purchase(
  p_session uuid, p_digest text, p_package uuid, p_price uuid, p_beneficiary uuid, p_order uuid, p_line uuid, p_request uuid
) RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid, price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); t tutoring_packages%ROWTYPE;
BEGIN
  SELECT * INTO t FROM tutoring_packages WHERE id = p_package FOR SHARE;
  IF t.id IS NULL OR (t.withdrawn_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM purchase_orders o WHERE o.request_key = p_request)) THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- A package can be bought again once more sessions are wanted.
  RETURN QUERY SELECT * FROM becomuna_auth.place_family_order(v_actor, t.operation_id, t.offering_version_id, p_price,
    p_beneficiary, false, p_order, p_line, p_request);
END $$;

-- What the learner has, or what was bought for a child the reader still has authority over.
CREATE FUNCTION becomuna_auth.list_my_tutoring(p_session uuid, p_digest text, p_limit integer, p_after uuid)
RETURNS TABLE(entitlement_id uuid, title text, learner_id uuid, for_name text, session_count integer, session_minutes integer, held integer,
  planned integer, tutor_name text, next_starts_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  SELECT b.entitlement_id, b.title, b.learner_id, CASE WHEN b.learner_id <> v_actor THEN concat_ws(' ', p.given_name, p.family_name) END,
    b.session_count, b.session_minutes, n.held, n.planned, concat_ws(' ', tutor.given_name, tutor.family_name), n.next_at
  FROM becomuna_auth.bought_tutoring() b JOIN persons p ON p.id = b.learner_id LEFT JOIN persons tutor ON tutor.id = b.tutor_id
  CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE s.state IN ('held', 'confirmed'))::integer AS held,
      count(*) FILTER (WHERE s.state = 'planned')::integer AS planned,
      min(s.starts_at) FILTER (WHERE s.state = 'planned' AND s.ends_at > now()) AS next_at
    FROM becomuna_auth.tutoring_sessions_of(b.entitlement_id) s) n
  WHERE (p_after IS NULL OR b.entitlement_id > p_after)
    AND (b.learner_id = v_actor OR (b.buyer_id = v_actor AND EXISTS (
      SELECT 1 FROM guardian_authorities g WHERE g.guardian_id = v_actor AND g.dependent_id = b.learner_id
        AND g.revoked_at IS NULL AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now()))))
  ORDER BY b.entitlement_id LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

-- Staff who enroll learners arrange tutoring. This is everything bought that is not finished.
CREATE FUNCTION becomuna_auth.list_tutoring_to_arrange(p_session uuid, p_digest text, p_operation uuid, p_limit integer, p_after uuid)
RETURNS TABLE(entitlement_id uuid, title text, learner_name text, session_count integer, session_minutes integer, bought_at timestamptz,
  currency text, tutor_id uuid, tutor_name text, sessions jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.has_role_permission(p_operation, NULL, NULL, 'write_enrollment') THEN
    RAISE EXCEPTION 'tutoring not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT b.entitlement_id, b.title, concat_ws(' ', p.given_name, p.family_name), b.session_count, b.session_minutes, b.bought_at,
    b.currency, b.tutor_id, concat_ws(' ', tutor.given_name, tutor.family_name),
    coalesce((SELECT jsonb_agg(jsonb_build_object('sessionId', s.session_id, 'startsAt', s.starts_at, 'endsAt', s.ends_at, 'state', s.state)
      ORDER BY s.starts_at, s.session_id) FROM becomuna_auth.tutoring_sessions_of(b.entitlement_id) s WHERE s.state <> 'cancelled'), '[]'::jsonb)
  FROM becomuna_auth.bought_tutoring() b JOIN persons p ON p.id = b.learner_id LEFT JOIN persons tutor ON tutor.id = b.tutor_id
  WHERE b.operation_id = p_operation AND (p_after IS NULL OR b.entitlement_id > p_after)
    AND (SELECT count(*) FROM becomuna_auth.tutoring_sessions_of(b.entitlement_id) s WHERE s.state = 'confirmed') < b.session_count
  ORDER BY b.entitlement_id LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

CREATE FUNCTION becomuna_auth.list_tutors(p_session uuid, p_digest text, p_entitlement uuid)
RETURNS TABLE(person_id uuid, name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE b record;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO b FROM becomuna_auth.bought_tutoring() x WHERE x.entitlement_id = p_entitlement;
  IF b.entitlement_id IS NULL OR NOT becomuna_auth.has_role_permission(b.operation_id, NULL, NULL, 'write_enrollment') THEN
    RAISE EXCEPTION 'tutoring not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT p.id, concat_ws(' ', p.given_name, p.family_name) FROM persons p
  WHERE p.id IN (SELECT q.person_id FROM professional_qualifications q WHERE q.organization_id = b.organization_id)
    AND becomuna_auth.tutor_eligible(b.organization_id, p.id, b.learner_id)
  ORDER BY p.given_name, p.family_name, p.id LIMIT 200;
END $$;

-- Assigning another tutor ends the first assignment and cancels its sessions still ahead.
CREATE FUNCTION becomuna_auth.assign_tutor(
  p_session uuid, p_digest text, p_entitlement uuid, p_assignment uuid, p_service uuid, p_terms uuid, p_tutor uuid, p_rate numeric
) RETURNS TABLE(assignment_id uuid, tutor_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE b record; v_actor uuid; v_capability uuid; prior record;
BEGIN
  PERFORM 1 FROM entitlements WHERE id = p_entitlement FOR UPDATE;
  SELECT * INTO b FROM becomuna_auth.bought_tutoring() x WHERE x.entitlement_id = p_entitlement;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, b.operation_id, NULL, NULL, 'write_enrollment');
  SELECT a.id, s.provider_id, t.rate INTO prior FROM tutoring_assignments a JOIN professional_service_offerings s ON s.id = a.service_id
  JOIN professional_compensation_terms t ON t.service_id = s.id WHERE a.id = p_assignment;
  IF FOUND THEN
    IF prior.provider_id IS DISTINCT FROM p_tutor OR prior.rate IS DISTINCT FROM p_rate THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT p_assignment, p_tutor;
    RETURN;
  END IF;
  IF p_rate IS NULL OR p_rate < 0 OR NOT coalesce(becomuna_auth.tutor_eligible(b.organization_id, p_tutor, b.learner_id), false) THEN
    RAISE EXCEPTION 'verified tutor required' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO capabilities(id, code, name) VALUES (gen_random_uuid(), 'tutoring', 'Tutoring') ON CONFLICT (code) DO NOTHING;
  SELECT c.id INTO v_capability FROM capabilities c WHERE c.code = 'tutoring';
  UPDATE calendar_events ev SET state = 'cancelled' FROM becomuna_auth.tutoring_sessions_of(p_entitlement) s
  WHERE ev.id = s.event_id AND s.state = 'planned' AND s.starts_at > now() AND ev.state = 'scheduled';
  UPDATE tutoring_assignments a SET ended_at = clock_timestamp() WHERE a.entitlement_id = p_entitlement AND a.ended_at IS NULL;
  INSERT INTO professional_service_offerings(id, provider_id, owner_id, capability_id, title, state)
  VALUES (p_service, p_tutor, b.organization_id, v_capability, b.title, 'available');
  INSERT INTO professional_compensation_terms(id, service_id, payer_id, rate, currency, basis, valid_from)
  VALUES (p_terms, p_service, b.organization_id, p_rate, b.currency, 'session', now());
  INSERT INTO tutoring_assignments(id, entitlement_id, service_id, assigned_by) VALUES (p_assignment, p_entitlement, p_service, v_actor);
  RETURN QUERY SELECT p_assignment, p_tutor;
END $$;

-- The session goes on the tutor's calendar with the learner. The guardian who bought it is invited too.
CREATE FUNCTION becomuna_auth.schedule_tutoring_session(
  p_session uuid, p_digest text, p_entitlement uuid, p_tutoring_session uuid, p_event uuid, p_engagement uuid, p_starts timestamptz
) RETURNS TABLE(session_id uuid, starts_at timestamptz, ends_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE b record; v_actor uuid; v_ends timestamptz; v_calendar uuid; prior record;
BEGIN
  PERFORM 1 FROM entitlements WHERE id = p_entitlement FOR UPDATE;
  SELECT * INTO b FROM becomuna_auth.bought_tutoring() x WHERE x.entitlement_id = p_entitlement;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, b.operation_id, NULL, NULL, 'write_enrollment');
  v_ends := p_starts + make_interval(mins => b.session_minutes);
  SELECT ev.starts_at, ev.ends_at, a.entitlement_id INTO prior FROM tutoring_sessions x JOIN tutoring_assignments a ON a.id = x.assignment_id
  JOIN calendar_events ev ON ev.id = x.event_id WHERE x.id = p_tutoring_session;
  IF FOUND THEN
    IF prior.entitlement_id IS DISTINCT FROM p_entitlement OR prior.starts_at IS DISTINCT FROM p_starts THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT p_tutoring_session, prior.starts_at, prior.ends_at;
    RETURN;
  END IF;
  IF b.tutor_id IS NULL OR NOT becomuna_auth.tutor_eligible(b.organization_id, b.tutor_id, b.learner_id) THEN
    RAISE EXCEPTION 'verified tutor required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_starts IS NULL OR p_starts <= clock_timestamp() THEN
    RAISE EXCEPTION 'tutoring start is in the past' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.tutoring_sessions_of(p_entitlement) s WHERE s.state <> 'cancelled') >= b.session_count THEN
    RAISE EXCEPTION 'every tutoring session is planned' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('tutoring-person:' || who::text, 0))
  FROM unnest(ARRAY[least(b.tutor_id, b.learner_id), greatest(b.tutor_id, b.learner_id)]) who;
  IF becomuna_auth.calendar_person_busy(b.tutor_id, p_starts, v_ends) THEN
    RAISE EXCEPTION 'tutor is busy at that time' USING ERRCODE = 'check_violation';
  END IF;
  IF becomuna_auth.calendar_person_busy(b.learner_id, p_starts, v_ends) THEN
    RAISE EXCEPTION 'learner is busy at that time' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO calendars(id, operation_id, name, timezone, owner_person_id)
  VALUES (md5('personal-calendar:' || b.operation_id::text || ':' || b.tutor_id::text)::uuid, b.operation_id, 'Personal calendar',
    coalesce((SELECT c.timezone FROM calendars c WHERE c.operation_id = b.operation_id AND c.owner_person_id IS NULL ORDER BY c.created_at, c.id LIMIT 1),
      (SELECT s.timezone FROM operation_sites os JOIN sites s ON s.id = os.site_id WHERE os.operation_id = b.operation_id ORDER BY os.valid_from, s.id LIMIT 1), 'UTC'),
    b.tutor_id)
  ON CONFLICT DO NOTHING;
  SELECT c.id INTO v_calendar FROM calendars c WHERE c.operation_id = b.operation_id AND c.owner_person_id = b.tutor_id;
  INSERT INTO calendar_events(id, calendar_id, title, kind, starts_at, ends_at, state)
  VALUES (p_event, v_calendar, b.title, 'tutoring', p_starts, v_ends, 'scheduled');
  INSERT INTO calendar_participants(id, event_id, person_id, role, response_state, responded_at)
  VALUES (gen_random_uuid(), p_event, b.tutor_id, 'organizer', 'accepted', clock_timestamp()),
    (gen_random_uuid(), p_event, b.learner_id, 'invitee', 'accepted', clock_timestamp());
  IF b.buyer_id <> b.learner_id AND b.buyer_id <> b.tutor_id THEN
    INSERT INTO calendar_participants(id, event_id, person_id, role, response_state)
    VALUES (gen_random_uuid(), p_event, b.buyer_id, 'invitee', 'invited');
  END IF;
  INSERT INTO professional_service_engagements(id, service_id, operation_id, provider_person_id, learner_id, requested_by, state)
  VALUES (p_engagement, b.service_id, b.operation_id, b.tutor_id, b.learner_id, v_actor, 'scheduled');
  INSERT INTO tutoring_sessions(id, assignment_id, event_id, engagement_id) VALUES (p_tutoring_session, b.assignment_id, p_event, p_engagement);
  RETURN QUERY SELECT p_tutoring_session, p_starts, v_ends;
END $$;

CREATE FUNCTION becomuna_auth.cancel_tutoring_session(p_session uuid, p_digest text, p_tutoring_session uuid)
RETURNS TABLE(session_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE x tutoring_sessions%ROWTYPE; v_operation uuid;
BEGIN
  SELECT * INTO x FROM tutoring_sessions WHERE id = p_tutoring_session FOR UPDATE;
  SELECT g.operation_id INTO v_operation FROM professional_service_engagements g WHERE g.id = x.engagement_id;
  PERFORM becomuna_auth.require_operation_actor(p_session, p_digest, v_operation, NULL, NULL, 'write_enrollment');
  IF x.held_at IS NOT NULL THEN
    RAISE EXCEPTION 'tutoring session was held' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE calendar_events ev SET state = 'cancelled' WHERE ev.id = x.event_id AND ev.state = 'scheduled';
  RETURN QUERY SELECT x.id;
END $$;

-- The tutor's own sessions from the last 60 days on.
CREATE FUNCTION becomuna_auth.list_sessions_i_tutor(p_session uuid, p_digest text, p_limit integer, p_after uuid)
RETURNS TABLE(session_id uuid, event_id uuid, title text, learner_name text, starts_at timestamptz, ends_at timestamptz, state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  SELECT s.session_id, s.event_id, b.title, concat_ws(' ', p.given_name, p.family_name), s.starts_at, s.ends_at, s.state
  FROM becomuna_auth.bought_tutoring() b JOIN persons p ON p.id = b.learner_id
  CROSS JOIN LATERAL becomuna_auth.tutoring_sessions_of(b.entitlement_id) s
  WHERE s.tutor_id = v_actor AND s.state <> 'cancelled' AND s.starts_at > now() - interval '60 days'
    AND (p_after IS NULL OR s.session_id > p_after)
  ORDER BY s.session_id LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

-- The tutor says it was held. Someone else who arranges tutoring confirms it, which records what the tutor earned.
CREATE FUNCTION becomuna_auth.mark_tutoring_session_held(p_session uuid, p_digest text, p_tutoring_session uuid, p_earning uuid)
RETURNS TABLE(session_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); x tutoring_sessions%ROWTYPE;
  g professional_service_engagements%ROWTYPE; ev calendar_events%ROWTYPE; t professional_compensation_terms%ROWTYPE;
BEGIN
  SELECT * INTO x FROM tutoring_sessions WHERE id = p_tutoring_session FOR UPDATE;
  SELECT * INTO g FROM professional_service_engagements WHERE id = x.engagement_id FOR UPDATE;
  IF g.id IS NULL OR (g.provider_person_id <> v_actor AND NOT becomuna_auth.has_role_permission(g.operation_id, NULL, NULL, 'write_enrollment')) THEN
    RAISE EXCEPTION 'tutoring not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO ev FROM calendar_events WHERE id = x.event_id;
  IF ev.state = 'cancelled' OR ev.starts_at > now() THEN
    RAISE EXCEPTION 'tutoring session has not happened' USING ERRCODE = 'check_violation';
  END IF;
  IF x.held_at IS NULL THEN
    UPDATE tutoring_sessions SET held_at = clock_timestamp(), held_by = v_actor WHERE id = x.id;
    UPDATE professional_service_engagements e SET state = 'delivered' WHERE e.id = g.id;
    UPDATE calendar_events e SET state = 'completed' WHERE e.id = ev.id;
  END IF;
  IF g.provider_person_id <> v_actor AND NOT EXISTS (SELECT 1 FROM professional_service_earnings n WHERE n.engagement_id = g.id) THEN
    SELECT * INTO t FROM professional_compensation_terms WHERE service_id = g.service_id ORDER BY valid_from DESC, id LIMIT 1;
    INSERT INTO professional_service_earnings(id, engagement_id, terms_id, quantity, amount, approved_by)
    VALUES (p_earning, g.id, t.id, 1, t.rate, v_actor);
  END IF;
  RETURN QUERY SELECT x.id, CASE WHEN EXISTS (SELECT 1 FROM professional_service_earnings n WHERE n.engagement_id = g.id) THEN 'confirmed' ELSE 'held' END;
END $$;

-- For the seller: how many sessions of each sale were held.
CREATE FUNCTION becomuna_auth.organization_tutoring_sales(p_organization uuid, p_limit integer)
RETURNS TABLE(order_id uuid, title text, session_count integer, held integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT po.id, off.title, t.session_count, (SELECT count(*)::integer FROM purchase_fulfillments f
    CROSS JOIN LATERAL becomuna_auth.tutoring_sessions_of(f.entitlement_id) s WHERE f.line_id = pl.id AND s.state IN ('held', 'confirmed'))
  FROM purchase_orders po JOIN purchase_order_lines pl ON pl.order_id = po.id
  JOIN tutoring_packages t ON t.offering_version_id = pl.offering_version_id
  JOIN offering_versions ov ON ov.id = t.offering_version_id JOIN offerings off ON off.id = ov.offering_id
  WHERE po.seller_organization_id = p_organization AND pl.state IN ('fulfilled', 'refunded')
    AND (becomuna_auth.actor_has_organization_permission(p_organization, 'read_finance')
      OR becomuna_auth.actor_has_organization_permission(p_organization, 'write_finance'))
  ORDER BY po.created_at DESC, po.id LIMIT greatest(1, least(coalesce(p_limit, 50), 200))
$$;

-- A cancelled time cancels the tutor's engagement, and a refund cancels the times still ahead.
CREATE FUNCTION becomuna_auth.follow_tutoring_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  UPDATE professional_service_engagements g SET state = 'cancelled' FROM tutoring_sessions x
  WHERE x.event_id = NEW.id AND g.id = x.engagement_id AND g.state = 'scheduled';
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.follow_tutoring_event() FROM PUBLIC;
CREATE TRIGGER follow_tutoring_event AFTER UPDATE OF state ON public.calendar_events
FOR EACH ROW WHEN (NEW.state = 'cancelled' AND NEW.kind = 'tutoring') EXECUTE FUNCTION becomuna_auth.follow_tutoring_event();

CREATE FUNCTION becomuna_auth.follow_tutoring_refund() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  UPDATE calendar_events ev SET state = 'cancelled' FROM becomuna_auth.tutoring_sessions_of(NEW.entitlement_id) s
  WHERE ev.id = s.event_id AND s.state = 'planned' AND s.starts_at > now() AND ev.state = 'scheduled';
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.follow_tutoring_refund() FROM PUBLIC;
CREATE TRIGGER follow_tutoring_refund AFTER UPDATE OF state ON public.purchase_fulfillments
FOR EACH ROW WHEN (NEW.state IN ('refunded', 'cancelled') AND NEW.entitlement_id IS NOT NULL) EXECUTE FUNCTION becomuna_auth.follow_tutoring_refund();

DO $$ DECLARE f regprocedure; BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'becomuna_auth' AND p.proname IN ('publish_tutoring', 'withdraw_tutoring', 'list_organization_tutoring', 'list_tutoring',
      'submit_tutoring_purchase', 'list_my_tutoring', 'list_tutoring_to_arrange', 'list_tutors', 'assign_tutor', 'schedule_tutoring_session',
      'cancel_tutoring_session', 'list_sessions_i_tutor', 'mark_tutoring_session_held', 'organization_tutoring_sales')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO becomuna_app', f);
  END LOOP;
END $$;
