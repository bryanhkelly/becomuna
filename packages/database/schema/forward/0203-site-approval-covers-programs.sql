-- A site's launch approval covers every program its operation runs, and website
-- approval no longer needs an evidence document.
--
-- An institutional authorization, which launch approval grants, is for the whole
-- operation. Before this it was used up by the first deployment. A 'program'
-- authorization still covers one deployment. Every function keeps its signature,
-- so its grants stand.

-- The authorization that lets an operation run a deployment now: one bound to
-- that deployment, else a current institutional one whose launch approval still
-- stands. Null when there is none. It grants nothing.
CREATE FUNCTION becomuna_auth.operating_authorization_for(p_operation uuid, p_deployment uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id FROM operating_authorizations a
  WHERE a.operation_id=p_operation AND a.state='approved'
    AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now())
    AND (a.deployment_id=p_deployment OR (
      a.kind='institutional' AND (a.qualification_decision_id IS NULL OR EXISTS (
        SELECT 1 FROM qualification_decisions d
        WHERE d.id=a.qualification_decision_id AND d.is_current AND d.decision='approved'
          AND (d.valid_to IS NULL OR d.valid_to>now())
      ))
    ))
  ORDER BY (a.deployment_id=p_deployment) DESC NULLS LAST, a.valid_from DESC, a.id
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION becomuna_auth.operating_authorization_for(uuid,uuid) FROM PUBLIC;

-- No named authorization means the operation's own: its launch approval, else one
-- unused program authorization. Only a program authorization is used up.
CREATE OR REPLACE FUNCTION becomuna_auth.deploy_offering(p_session uuid, p_digest text, p_operation uuid, p_offering_version uuid, p_deployment uuid, p_authorization uuid, p_name text, p_starts timestamp with time zone, p_ends timestamp with time zone)
 RETURNS TABLE(deployment_id uuid, deployment_state text, offering_version_id uuid, authorization_id uuid, authorization_state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  version_row offering_versions%ROWTYPE;
  offering_row offerings%ROWTYPE;
  existing deployments%ROWTYPE;
  auth_row operating_authorizations%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  IF btrim(p_name) = '' OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'deployment payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  -- Serialize against the existing commercial proposal's offering-version lock.
  SELECT * INTO version_row FROM offering_versions WHERE id = p_offering_version FOR UPDATE;
  SELECT * INTO offering_row FROM offerings WHERE id = version_row.offering_id;
  IF version_row.state <> 'published' OR offering_row.status <> 'available' THEN
    RAISE EXCEPTION 'offering is not published' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM distribution_agreements da
      WHERE da.offering_version_id=p_offering_version AND da.curriculum_proposed_by IS NOT NULL
        AND da.terms @> '{"kind":"curriculum_distribution_v1"}') THEN
    RAISE EXCEPTION 'curriculum license offering cannot be deployed as a delivery offering'
      USING ERRCODE='check_violation';
  END IF;
  IF p_authorization IS NULL THEN
    p_authorization := becomuna_auth.operating_authorization_for(p_operation, p_deployment);
    IF p_authorization IS NULL THEN
      SELECT a.id INTO p_authorization FROM operating_authorizations a
      WHERE a.operation_id = p_operation AND a.kind = 'program' AND a.deployment_id IS NULL
        AND a.state = 'approved' AND a.valid_from <= now()
        AND (a.valid_to IS NULL OR a.valid_to > now())
      ORDER BY a.valid_from, a.id LIMIT 1 FOR UPDATE SKIP LOCKED;
    END IF;
  END IF;
  SELECT * INTO auth_row FROM operating_authorizations WHERE id = p_authorization FOR UPDATE;
  IF auth_row.id IS NULL OR auth_row.operation_id <> p_operation
     OR auth_row.state <> 'approved' OR auth_row.kind NOT IN ('program', 'institutional')
     OR auth_row.valid_from > now()
     OR (auth_row.valid_to IS NOT NULL AND auth_row.valid_to <= now()) THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  IF auth_row.qualification_decision_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM qualification_decisions decision
    WHERE decision.id = auth_row.qualification_decision_id
      AND decision.is_current AND decision.decision = 'approved'
      AND (decision.valid_to IS NULL OR decision.valid_to > now())
  ) THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM deployments WHERE id = p_deployment;
  IF NOT FOUND THEN
    IF auth_row.kind = 'program' AND auth_row.deployment_id IS NOT NULL THEN
      RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO deployments (id, operation_id, offering_version_id, name, state, starts_at, ends_at)
    VALUES (p_deployment, p_operation, p_offering_version, p_name, 'active', p_starts, p_ends);
    UPDATE operating_authorizations SET deployment_id = p_deployment
    WHERE id = auth_row.id AND kind = 'program';
  ELSIF existing.operation_id <> p_operation OR existing.offering_version_id <> p_offering_version
     OR existing.name <> p_name OR existing.state <> 'active'
     OR existing.starts_at IS DISTINCT FROM p_starts OR existing.ends_at IS DISTINCT FROM p_ends
     OR (auth_row.kind = 'program' AND auth_row.deployment_id IS DISTINCT FROM p_deployment) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY
  SELECT p_deployment, 'active'::text, p_offering_version, p_authorization, 'approved'::text;
END $function$;

-- Classes run under the same authorization as their deployment.
CREATE OR REPLACE FUNCTION becomuna_auth.place_class(p_session uuid, p_digest text, p_deployment uuid, p_class uuid, p_title text, p_delivery_mode text, p_capacity integer, p_starts timestamp with time zone, p_ends timestamp with time zone, p_session_count integer, p_session_ids uuid[], p_event_ids uuid[])
 RETURNS TABLE(class_id uuid, deployment_id uuid, delivery_mode text, session_count integer, state text, capacity integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  IF becomuna_auth.operating_authorization_for(dep.operation_id, dep.id) IS NULL THEN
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
  -- Class scope identity is not an access grant; create it atomically with placement.
  INSERT INTO entity_refs(id,kind,class_id)
  VALUES(gen_random_uuid(),'class',p_class)
  ON CONFLICT (class_id) WHERE class_id IS NOT NULL DO NOTHING;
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
END $function$;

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
  WHERE d.id = p_deployment AND becomuna_auth.can_see_deployment(d.id);
$function$;

CREATE OR REPLACE FUNCTION public.participation_decision(p_person uuid, p_class uuid, p_at timestamp with time zone)
 RETURNS TABLE(allowed boolean, code text, detail text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
      AND (a.deployment_id = v_deployment.id OR a.deployment_id IS NULL OR a.kind = 'institutional')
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
$function$;

-- The leader's approval stands on its own. Evidence that is named must still
-- belong to the organization.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_approve_website_revision(p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_site uuid, p_website uuid, p_revision_id uuid, p_review_id uuid, p_evidence uuid)
 RETURNS TABLE(id uuid, state text, review_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor uuid; target uuid; existing website_revisions%ROWTYPE;
        prior_review publication_review_decisions%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  SELECT r.* INTO existing
  FROM website_revisions r JOIN website_bindings b ON b.website_id=r.website_id
  JOIN websites w ON w.id=r.website_id
  WHERE r.id=p_revision_id AND r.website_id=p_website
    AND w.owner_id=p_organization AND b.entity_id=target
  FOR UPDATE;
  IF NOT FOUND OR existing.state NOT IN ('draft','approved') THEN
    RAISE EXCEPTION 'website revision cannot be approved' USING ERRCODE='23514';
  END IF;
  IF NOT becomuna_auth.ws06_site_story_consent_current(p_website,existing.content) THEN
    RAISE EXCEPTION 'site story requires current publication consent' USING ERRCODE='23514';
  END IF;
  IF p_evidence IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM document_versions version
    JOIN documents document ON document.id=version.document_id
    WHERE version.id=p_evidence AND document.owner_id=p_organization
  ) THEN
    RAISE EXCEPTION 'publication evidence is outside the organization'
      USING ERRCODE='23514';
  END IF;
  SELECT * INTO prior_review
  FROM publication_review_decisions decision
  WHERE decision.id=p_review_id;
  IF FOUND THEN
    IF prior_review.website_revision_id IS DISTINCT FROM existing.id
      OR prior_review.reviewer_id IS DISTINCT FROM actor
      OR prior_review.decision IS DISTINCT FROM 'approved'
      OR prior_review.claim_key IS DISTINCT FROM 'site_publication'
      OR prior_review.evidence_id IS DISTINCT FROM p_evidence
    THEN
      RAISE EXCEPTION 'publication review payload conflict'
        USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO publication_review_decisions(
    id,website_revision_id,reviewer_id,decision,claim_key,evidence_id,decided_at
    ) VALUES(
      p_review_id,existing.id,actor,'approved','site_publication',p_evidence,clock_timestamp()
    );
  END IF;
  UPDATE website_revisions r SET state='approved'
  WHERE r.id=existing.id RETURNING * INTO existing;
  RETURN QUERY SELECT existing.id,existing.state,p_review_id;
END $function$;
