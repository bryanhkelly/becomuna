-- Admission application lifecycle candidate; allocate after 0077-admission-offer-integrity.
-- Draft save/resume, withdraw, offer response, registrar review, and detail readback.

CREATE FUNCTION becomuna_auth.admission_application_detail(p_application uuid)
RETURNS TABLE (
  application_id uuid, deployment_id uuid, person_id uuid,
  application_state text, submitted_at timestamptz,
  decision text, decided_at timestamptz,
  offer_id uuid, offer_state text, offer_expires_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id, a.deployment_id, a.person_id, a.state, a.submitted_at,
         decision.decision, decision.decided_at,
         offer.id, offer.state, offer.expires_at
  FROM public.applications a
  JOIN public.deployments dep ON dep.id = a.deployment_id
  JOIN public.entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = dep.operation_id
  LEFT JOIN LATERAL (
    SELECT d.decision, d.decided_at
    FROM public.admission_decisions d
    WHERE d.application_id = a.id
    ORDER BY d.decided_at DESC, d.id DESC
    LIMIT 1
  ) decision ON true
  LEFT JOIN LATERAL (
    SELECT o.id, o.state, o.expires_at
    FROM public.admission_offers o
    WHERE o.decision_id = (
      SELECT d.id FROM public.admission_decisions d
      WHERE d.application_id = a.id AND d.decision = 'admit'
      ORDER BY d.decided_at DESC, d.id DESC
      LIMIT 1
    )
    ORDER BY o.created_at DESC, o.id DESC
    LIMIT 1
  ) offer ON true
  WHERE a.id = p_application
    AND becomuna_auth.actor() IS NOT NULL
    AND (
      becomuna_auth.enrollment_actor_may_represent(
        becomuna_auth.actor(), a.person_id, dep.operation_id, dep.id, NULL)
      OR becomuna_auth.actor_covers(scope.id, 'write_enrollment')
    );
$$;
REVOKE ALL ON FUNCTION becomuna_auth.admission_application_detail(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.admission_application_detail(uuid) TO becomuna_app;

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
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO dep FROM deployments WHERE id = p_deployment AND state = 'active';
  IF dep.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id, p_person, dep.operation_id, dep.id, NULL) THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM applications WHERE id = p_application FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO applications (id, deployment_id, person_id, submitted_at, state)
    VALUES (p_application, dep.id, p_person, now(), 'submitted');
  ELSIF existing.deployment_id <> dep.id OR existing.person_id <> p_person THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  ELSIF existing.state = 'draft' THEN
    UPDATE applications SET state = 'submitted', submitted_at = now()
    WHERE id = p_application AND state = 'draft';
  ELSIF existing.state NOT IN ('submitted', 'under_review', 'decided') THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN QUERY SELECT p_application, dep.id, p_person, (SELECT state FROM applications WHERE id = p_application);
END $$;

CREATE FUNCTION becomuna_auth.withdraw_application(
  p_session uuid, p_digest text, p_application uuid
) RETURNS TABLE (application_id uuid, deployment_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE actor_id uuid; app applications%ROWTYPE; dep deployments%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO app FROM applications WHERE id = p_application FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = app.deployment_id;
  IF app.id IS NULL OR dep.id IS NULL
     OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id, app.person_id, dep.operation_id, dep.id, NULL) THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF app.state NOT IN ('draft', 'submitted', 'under_review') THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE applications SET state = 'withdrawn' WHERE id = app.id AND state IN ('draft', 'submitted', 'under_review');
  RETURN QUERY SELECT app.id, app.deployment_id, app.person_id, (SELECT state FROM applications WHERE id = app.id);
END $$;

CREATE FUNCTION becomuna_auth.mark_application_under_review(
  p_session uuid, p_digest text, p_application uuid
) RETURNS TABLE (application_id uuid, deployment_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE actor_id uuid; app applications%ROWTYPE; dep deployments%ROWTYPE;
BEGIN
  SELECT * INTO app FROM applications WHERE id = p_application FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = app.deployment_id;
  IF app.id IS NULL OR app.state <> 'submitted' THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  UPDATE applications SET state = 'under_review' WHERE id = app.id AND state = 'submitted';
  RETURN QUERY SELECT app.id, app.deployment_id, app.person_id, (SELECT state FROM applications WHERE id = app.id);
END $$;

CREATE FUNCTION becomuna_auth.respond_admission_offer(
  p_session uuid, p_digest text, p_offer uuid, p_response text
) RETURNS TABLE (offer_id uuid, offer_state text, application_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  offer_row admission_offers%ROWTYPE;
  decision_row admission_decisions%ROWTYPE;
  app applications%ROWTYPE;
  dep deployments%ROWTYPE;
  next_state text;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_response NOT IN ('accept', 'decline') THEN
    RAISE EXCEPTION 'admission offer response is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO offer_row FROM admission_offers WHERE id = p_offer FOR UPDATE;
  SELECT * INTO decision_row FROM admission_decisions WHERE id = offer_row.decision_id;
  SELECT * INTO app FROM applications WHERE id = decision_row.application_id;
  SELECT * INTO dep FROM deployments WHERE id = app.deployment_id;
  IF offer_row.id IS NULL OR decision_row.decision <> 'admit' OR offer_row.state <> 'pending'
     OR (offer_row.expires_at IS NOT NULL AND offer_row.expires_at <= now())
     OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id, app.person_id, dep.operation_id, dep.id, NULL) THEN
    RAISE EXCEPTION 'admission offer is not available' USING ERRCODE = 'check_violation';
  END IF;
  next_state := CASE WHEN p_response = 'accept' THEN 'accepted' ELSE 'declined' END;
  UPDATE admission_offers SET state = next_state WHERE id = offer_row.id AND state = 'pending';
  RETURN QUERY SELECT offer_row.id, (SELECT state FROM admission_offers WHERE id = offer_row.id), app.id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.save_application_draft(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.save_application_draft(uuid,text,uuid,uuid,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.withdraw_application(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.withdraw_application(uuid,text,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.mark_application_under_review(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.mark_application_under_review(uuid,text,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.respond_admission_offer(uuid,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.respond_admission_offer(uuid,text,uuid,text) TO becomuna_app;