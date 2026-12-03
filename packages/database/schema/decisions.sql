-- One ledger calculation for reservations, direct consumption, and corrections.
CREATE FUNCTION learner_benefit_remaining(p_benefit uuid,p_at timestamptz)
RETURNS numeric LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT b.authorized_quantity-COALESCE((
  SELECT sum(CASE
    WHEN n.kind='reserve' OR (n.kind='consume' AND n.predecessor_id IS NULL) THEN n.quantity
    WHEN n.kind IN ('release','reverse') THEN -n.quantity
    WHEN n.kind='adjust' AND n.adjustment_direction='decrease' THEN n.quantity
    WHEN n.kind='adjust' AND n.adjustment_direction='increase' THEN -n.quantity
    ELSE 0 END)
  FROM learner_benefit_entries n WHERE n.benefit_id=b.id AND n.occurred_at<=p_at
 ),0) FROM learner_benefits b WHERE b.id=p_benefit
$$;
REVOKE ALL ON FUNCTION learner_benefit_remaining(uuid,timestamptz) FROM PUBLIC;

-- Canonical read decisions. These are derived from stored facts and return a reason
-- when the answer is no. They are not independently maintained statuses.

CREATE FUNCTION participation_decision(
  p_person uuid,
  p_class uuid,
  p_at timestamptz
) RETURNS TABLE (allowed boolean, code text, detail text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_class classes%ROWTYPE;
  v_deployment deployments%ROWTYPE;
  v_operation operations%ROWTYPE;
  v_enrolled boolean;
  v_class_enrolled boolean;
  v_window boolean;
  v_count integer;
  v_denied boolean := false;
BEGIN
  IF p_at IS NULL THEN
    p_at := now();
  END IF;

  SELECT * INTO v_class FROM classes WHERE id = p_class;
  IF NOT FOUND THEN
    allowed := false;
    code := 'class_missing';
    detail := 'No class matches the requested id.';
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT * INTO v_deployment FROM deployments WHERE id = v_class.deployment_id;
  SELECT * INTO v_operation FROM operations WHERE id = v_deployment.operation_id;

  IF v_class.state NOT IN ('planned', 'active') THEN
    allowed := false; code := 'class_inactive';
    detail := 'The class is not planned or active.';
    RETURN NEXT; v_denied := true;
  END IF;
  IF v_deployment.state <> 'active' THEN
    allowed := false; code := 'deployment_inactive';
    detail := 'The deployment is not active.';
    RETURN NEXT; v_denied := true;
  END IF;
  IF v_operation.status <> 'active' THEN
    allowed := false; code := 'operation_inactive';
    detail := 'The operation is not active.';
    RETURN NEXT; v_denied := true;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM operating_authorizations a
    WHERE a.operation_id = v_operation.id
      AND (a.deployment_id = v_deployment.id OR a.deployment_id IS NULL)
      AND a.state = 'approved'
      AND a.valid_from <= p_at
      AND (a.valid_to IS NULL OR a.valid_to > p_at)
  ) THEN
    allowed := false; code := 'authorization_missing';
    detail := 'No approved, unexpired operating authorization covers this operation and deployment.';
    RETURN NEXT; v_denied := true;
  END IF;

  v_enrolled := EXISTS (
    SELECT 1
    FROM enrollments e
    WHERE e.person_id = p_person
      AND e.deployment_id = v_deployment.id
      AND e.state IN ('pending', 'active')
      AND e.starts_at <= p_at
      AND (e.ends_at IS NULL OR e.ends_at > p_at)
  );
  v_class_enrolled := EXISTS (
    SELECT 1
    FROM class_enrollments ce
    WHERE ce.person_id = p_person
      AND ce.class_id = p_class
      AND ce.state IN ('pending', 'active')
      AND ce.starts_at <= p_at
      AND (ce.ends_at IS NULL OR ce.ends_at > p_at)
  );
  v_window := EXISTS (
    SELECT 1
    FROM registration_windows w
    WHERE w.deployment_id = v_deployment.id
      AND w.state = 'open'
      AND w.opens_at <= p_at
      AND (w.closes_at IS NULL OR w.closes_at > p_at)
      AND (w.class_id IS NULL OR w.class_id = p_class)
      AND (
        w.audience = 'open'
        OR (w.audience = 'enrolled' AND v_enrolled)
      )
  );

  IF EXISTS (
    SELECT 1
    FROM registration_windows w
    WHERE w.deployment_id = v_deployment.id
      AND w.state = 'open'
      AND w.opens_at <= p_at
      AND (w.closes_at IS NULL OR w.closes_at > p_at)
      AND (w.class_id IS NULL OR w.class_id = p_class)
      AND w.audience = 'invited'
      AND NOT v_class_enrolled
      AND NOT v_window
  ) THEN
    allowed := false; code := 'invitation_required';
    detail := 'The open window is invitation-only, and no invitation fact is recorded.';
    RETURN NEXT; v_denied := true;
  END IF;

  IF v_class.delivery_mode = 'self_paced' THEN
    IF NOT v_class_enrolled THEN
      allowed := false; code := 'enrollment_required';
      detail := 'Self-paced participation requires a live class enrollment.';
      RETURN NEXT; v_denied := true;
    ELSIF NOT EXISTS (
      SELECT 1
      FROM course_attempts a
      JOIN class_enrollments ce ON ce.id = a.class_enrollment_id
      WHERE ce.class_id = p_class
        AND ce.person_id = p_person
        AND ce.state IN ('pending', 'active')
        AND a.state = 'started'
    ) THEN
      allowed := false; code := 'course_attempt_required';
      detail := 'Self-paced participation requires a started course attempt under the class enrollment.';
      RETURN NEXT; v_denied := true;
    END IF;
  ELSE
    IF NOT v_class_enrolled AND NOT v_window THEN
      allowed := false; code := 'not_enrolled_or_registration_closed';
      detail := 'The person has no live class enrollment and no open registration window permits them.';
      RETURN NEXT; v_denied := true;
    ELSIF NOT v_class_enrolled AND EXISTS (
      SELECT 1 FROM class_sessions s
      WHERE s.class_id = p_class AND s.state IN ('scheduled', 'in_progress')
    ) THEN
      allowed := false; code := 'session_requires_enrollment';
      detail := 'A session is open, and attendance requires a class enrollment.';
      RETURN NEXT; v_denied := true;
    ELSIF v_class_enrolled AND EXISTS (
      SELECT 1 FROM class_sessions s
      WHERE s.class_id = p_class AND s.state IN ('scheduled', 'in_progress')
    ) AND NOT EXISTS (
      SELECT 1
      FROM session_participants sp
      JOIN class_sessions s ON s.id = sp.session_id
      JOIN class_enrollments ce ON ce.id = sp.class_enrollment_id
      WHERE s.class_id = p_class
        AND ce.person_id = p_person
        AND ce.state IN ('pending', 'active')
        AND s.state IN ('scheduled', 'in_progress')
    ) THEN
      allowed := false; code := 'session_required';
      detail := 'The class has an open session, and this enrollment is not a participant in it.';
      RETURN NEXT; v_denied := true;
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM entitlements e
    WHERE e.offering_version_id = v_deployment.offering_version_id
      AND (e.person_id = p_person OR e.organization_id = v_operation.operator_id)
  ) AND NOT EXISTS (
    SELECT 1
    FROM entitlements e
    WHERE e.offering_version_id = v_deployment.offering_version_id
      AND e.state = 'active'
      AND e.valid_from <= p_at
      AND (e.valid_to IS NULL OR e.valid_to > p_at)
      AND (e.person_id = p_person OR e.organization_id = v_operation.operator_id)
  ) THEN
    allowed := false; code := 'entitlement_required';
    detail := 'This offering has entitlements, and none is active for the person or the operating organization.';
    RETURN NEXT; v_denied := true;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM learner_benefits b
    JOIN entitlements e ON e.id = b.entitlement_id
    WHERE e.offering_version_id = v_deployment.offering_version_id
  ) AND NOT EXISTS (
    SELECT 1
    FROM learner_benefits b
    JOIN entitlements e ON e.id = b.entitlement_id
    WHERE e.offering_version_id = v_deployment.offering_version_id
      AND b.person_id = p_person
      AND b.valid_from <= p_at
      AND (b.valid_to IS NULL OR b.valid_to > p_at)
      AND learner_benefit_remaining(b.id,p_at) > 0
  ) THEN
    allowed := false; code := 'benefit_exhausted';
    detail := 'This offering consumes a learner benefit, and the person has no remaining balance.';
    RETURN NEXT; v_denied := true;
  END IF;

  IF v_class.capacity IS NOT NULL AND NOT v_class_enrolled THEN
    SELECT count(*) INTO v_count
    FROM class_enrollments ce
    WHERE ce.class_id = p_class AND ce.state IN ('pending', 'active');
    IF v_count + held_seats(p_class, p_at) >= v_class.capacity THEN
      allowed := false; code := 'capacity_full';
      detail := 'Live enrollments and unexpired seat reservations fill the class.';
      RETURN NEXT; v_denied := true;
    END IF;
  END IF;

  IF NOT v_denied THEN
    allowed := true; code := 'allowed';
    detail := 'Participation is permitted by the current facts.';
    RETURN NEXT;
  END IF;
END;
$$;

COMMENT ON FUNCTION participation_decision(uuid, uuid, timestamptz) IS
  'Read-time may_participate decision. Each denial names the failing gate. Affiliation, guardianship, and a stored status do not grant participation.';

REVOKE ALL ON FUNCTION participation_decision(uuid, uuid, timestamptz) FROM PUBLIC;

CREATE FUNCTION registration_availability(
  p_person uuid,
  p_class uuid,
  p_at timestamptz
) RETURNS TABLE (allowed boolean, code text, detail text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_class classes%ROWTYPE;
  v_enrolled boolean;
  v_class_enrolled boolean;
  v_open boolean;
  v_invited boolean;
  v_count integer;
BEGIN
  IF p_at IS NULL THEN
    p_at := now();
  END IF;
  SELECT * INTO v_class FROM classes WHERE id = p_class;
  IF NOT FOUND THEN
    allowed := false; code := 'class_missing';
    detail := 'No class matches the requested id.';
    RETURN NEXT;
    RETURN;
  END IF;
  v_class_enrolled := EXISTS (
    SELECT 1 FROM class_enrollments ce
    WHERE ce.person_id = p_person AND ce.class_id = p_class
      AND ce.state IN ('pending', 'active')
      AND ce.starts_at <= p_at
      AND (ce.ends_at IS NULL OR ce.ends_at > p_at)
  );
  IF v_class_enrolled THEN
    allowed := true; code := 'already_enrolled';
    detail := 'The person already has a live class enrollment.';
    RETURN NEXT;
    RETURN;
  END IF;
  v_enrolled := EXISTS (
    SELECT 1
    FROM enrollments e
    WHERE e.person_id = p_person AND e.deployment_id = v_class.deployment_id
      AND e.state IN ('pending', 'active')
      AND e.starts_at <= p_at
      AND (e.ends_at IS NULL OR e.ends_at > p_at)
  );
  v_open := EXISTS (
    SELECT 1 FROM registration_windows w
    WHERE w.deployment_id = v_class.deployment_id
      AND w.state = 'open' AND w.opens_at <= p_at
      AND (w.closes_at IS NULL OR w.closes_at > p_at)
      AND (w.class_id IS NULL OR w.class_id = p_class)
      AND (w.audience = 'open' OR (w.audience = 'enrolled' AND v_enrolled))
  );
  v_invited := EXISTS (
    SELECT 1 FROM registration_windows w
    WHERE w.deployment_id = v_class.deployment_id
      AND w.state = 'open' AND w.opens_at <= p_at
      AND (w.closes_at IS NULL OR w.closes_at > p_at)
      AND (w.class_id IS NULL OR w.class_id = p_class)
      AND w.audience = 'invited'
  );
  IF NOT v_open AND v_invited THEN
    allowed := false; code := 'invitation_required';
    detail := 'The open window is invitation-only, and no invitation fact is recorded.';
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT v_open THEN
    allowed := false; code := 'registration_closed';
    detail := 'No open registration window permits this person.';
    RETURN NEXT;
    RETURN;
  END IF;
  IF v_class.capacity IS NOT NULL THEN
    SELECT count(*) INTO v_count
    FROM class_enrollments ce
    WHERE ce.class_id = p_class AND ce.state IN ('pending', 'active');
    IF v_count + held_seats(p_class, p_at) >= v_class.capacity THEN
      allowed := false; code := 'capacity_full';
      detail := 'Live enrollments and unexpired seat reservations fill the class.';
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;
  allowed := true; code := 'allowed';
  detail := 'Registration is open for this person.';
  RETURN NEXT;
END;
$$;

CREATE FUNCTION invoice_line_balance(p_line uuid)
RETURNS TABLE (line_amount numeric, allocated numeric, outstanding numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT l.amount,
         COALESCE(SUM(CASE WHEN a.refund_id IS NULL THEN a.amount ELSE -a.amount END), 0),
         CASE
           WHEN l.invoice_state = 'void' THEN 0
           ELSE l.amount - COALESCE(SUM(CASE WHEN a.refund_id IS NULL THEN a.amount ELSE -a.amount END), 0)
         END
  FROM invoice_lines l
  LEFT JOIN payment_line_allocations a ON a.invoice_line_id = l.id
  WHERE l.id = p_line
  GROUP BY l.amount, l.invoice_state
$$;

CREATE FUNCTION session_status(p_session uuid, p_at timestamptz)
RETURNS TABLE (allowed boolean, code text, detail text, represented_person_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  sess auth_sessions%ROWTYPE;
  ctx auth_session_contexts%ROWTYPE;
BEGIN
  IF p_at IS NULL THEN
    p_at := now();
  END IF;
  SELECT * INTO sess FROM auth_sessions WHERE id = p_session;
  IF NOT FOUND THEN
    allowed := false; code := 'session_missing';
    detail := 'No auth session matches the requested id.';
    represented_person_id := NULL;
    RETURN NEXT;
    RETURN;
  END IF;
  IF sess.revoked_at IS NOT NULL AND sess.revoked_at <= p_at THEN
    allowed := false; code := 'session_revoked';
    detail := 'The auth session is revoked.';
    represented_person_id := NULL;
    RETURN NEXT;
    RETURN;
  END IF;
  IF p_at < sess.authenticated_at OR p_at > sess.expires_at THEN
    allowed := false; code := 'session_expired';
    detail := 'The auth session is outside its authenticated interval.';
    represented_person_id := NULL;
    RETURN NEXT;
    RETURN;
  END IF;
  SELECT * INTO ctx
  FROM auth_session_contexts c
  WHERE c.session_id = p_session
    AND c.valid_from <= p_at
    AND (c.ended_at IS NULL OR c.ended_at > p_at)
    AND (c.valid_to IS NULL OR c.valid_to > p_at)
  ORDER BY c.valid_from DESC
  LIMIT 1;
  IF NOT FOUND THEN
    allowed := false; code := 'context_missing';
    detail := 'The auth session has no open representation at this time.';
    represented_person_id := NULL;
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM account_person_grants g
    WHERE g.id = sess.self_grant_id AND g.account_id = sess.account_id
      AND g.person_id = sess.actor_person_id AND g.grant_kind = 'self'
      AND g.valid_from <= p_at AND (g.valid_to IS NULL OR g.valid_to > p_at)
      AND (g.revoked_at IS NULL OR g.revoked_at > p_at)
  ) OR NOT EXISTS (
    SELECT 1 FROM accounts a WHERE a.id = sess.account_id AND a.status = 'active'
  ) THEN
    allowed := false; code := 'actor_grant_invalid'; detail := 'The authenticated account or actor grant is no longer valid.';
    represented_person_id := NULL; RETURN NEXT; RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM account_person_grants g
    WHERE g.id = ctx.representation_grant_id AND g.account_id = sess.account_id
      AND g.person_id = ctx.represented_person_id AND g.grant_kind = ctx.grant_kind
      AND g.valid_from <= p_at AND (g.valid_to IS NULL OR g.valid_to > p_at)
      AND (g.revoked_at IS NULL OR g.revoked_at > p_at)
  ) THEN
    allowed := false; code := 'representation_grant_invalid'; detail := 'The representation grant is no longer valid.';
    represented_person_id := NULL; RETURN NEXT; RETURN;
  END IF;
  IF sess.registered_device_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM site_device_registrations dev JOIN site_device_policies pol ON pol.site_id=dev.site_id
      WHERE dev.id=sess.registered_device_id AND pol.id=sess.device_policy_id AND dev.state='active'
        AND pol.valid_from<=p_at AND (pol.valid_to IS NULL OR pol.valid_to>p_at)
        AND pol.allowed_categories ? dev.category
    ) THEN
      allowed:=false; code:='device_not_authorized'; detail:='The registered device or policy is not active.';
      represented_person_id:=NULL; RETURN NEXT; RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM site_device_policies pol WHERE pol.id=sess.device_policy_id
      AND p_at>=sess.last_activity_at+make_interval(mins=>pol.idle_timeout_minutes)) THEN
      allowed:=false; code:='session_idle'; detail:='The device session exceeded its idle limit.';
      represented_person_id:=NULL; RETURN NEXT; RETURN;
    END IF;
  END IF;
  allowed := true; code := 'allowed';
  detail := 'The session is open for the represented person.';
  represented_person_id := ctx.represented_person_id;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION registration_availability(uuid, uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION invoice_line_balance(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION session_status(uuid, timestamptz) FROM PUBLIC;
