-- Conditional admission offer requirements and offer maintenance.
-- Allocate after 0082-classroom-learner-poll-aggregates.

CREATE TABLE IF NOT EXISTS public.admission_offer_conditions (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  offer_id uuid NOT NULL,
  description text NOT NULL,
  due_at timestamptz,
  state text NOT NULL,
  created_by uuid NOT NULL,
  satisfied_at timestamptz,
  learning_requirement_id uuid,
  CONSTRAINT admission_offer_conditions_pkey PRIMARY KEY (id),
  CONSTRAINT admission_offer_conditions_offer_id_fkey
    FOREIGN KEY (offer_id) REFERENCES public.admission_offers (id),
  CONSTRAINT admission_offer_conditions_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES public.persons (id),
  CONSTRAINT admission_offer_conditions_learning_requirement_id_fkey
    FOREIGN KEY (learning_requirement_id) REFERENCES public.learning_requirements (id),
  CONSTRAINT admission_offer_conditions_state_allowed
    CHECK (state IN ('open', 'satisfied', 'waived', 'expired', 'cancelled')),
  CONSTRAINT admission_offer_conditions_description_len
    CHECK (char_length(description) BETWEEN 1 AND 4000)
);
COMMENT ON TABLE public.admission_offer_conditions IS
  'Requirements that must be cleared before a pending offer is accepted';

CREATE INDEX IF NOT EXISTS admission_offer_conditions_offer_idx
  ON public.admission_offer_conditions (offer_id, created_at, id);

CREATE OR REPLACE FUNCTION becomuna_auth.admission_offer_actor_context(
  p_offer uuid
) RETURNS TABLE (
  application_id uuid, person_id uuid, operation_id uuid, deployment_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT app.id, app.person_id, dep.operation_id, dep.id
  FROM public.admission_offers ao
  JOIN public.admission_decisions ad ON ad.id = ao.decision_id
  JOIN public.applications app ON app.id = ad.application_id
  JOIN public.deployments dep ON dep.id = app.deployment_id
  WHERE ao.id = p_offer;
$$;
REVOKE ALL ON FUNCTION becomuna_auth.admission_offer_actor_context(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.admission_offer_conditions_may_read(
  p_offer uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM becomuna_auth.admission_offer_actor_context(p_offer) ctx
    JOIN public.entity_refs scope ON scope.kind = 'operation'
      AND scope.operation_id = ctx.operation_id
    WHERE becomuna_auth.actor() IS NOT NULL
      AND (
        becomuna_auth.enrollment_actor_may_represent(
          becomuna_auth.actor(), ctx.person_id, ctx.operation_id, ctx.deployment_id, NULL)
        OR becomuna_auth.actor_covers(scope.id, 'write_enrollment')
      )
  );
$$;
REVOKE ALL ON FUNCTION becomuna_auth.admission_offer_conditions_may_read(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.admission_offer_conditions_may_read(uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.admission_offer_conditions_readback(
  p_offer uuid, p_limit integer, p_after uuid
) RETURNS TABLE (
  condition_id uuid, offer_id uuid, description text, due_at timestamptz,
  state text, created_by uuid, created_at timestamptz, satisfied_at timestamptz,
  learning_requirement_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id, c.offer_id, c.description, c.due_at, c.state,
         c.created_by, c.created_at, c.satisfied_at, c.learning_requirement_id
  FROM public.admission_offer_conditions c
  WHERE c.offer_id = p_offer
    AND becomuna_auth.admission_offer_conditions_may_read(p_offer)
    AND (p_after IS NULL OR c.id > p_after)
  ORDER BY c.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
$$;
REVOKE ALL ON FUNCTION becomuna_auth.admission_offer_conditions_readback(
  uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.admission_offer_conditions_readback(
  uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.record_admission_offer_condition(
  p_session uuid, p_digest text, p_offer uuid, p_condition_id uuid,
  p_description text, p_due_at timestamptz, p_learning_requirement uuid
) RETURNS TABLE (offer_id uuid, condition_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  offer_row admission_offers%ROWTYPE;
  ctx_application uuid;
  ctx_person uuid;
  ctx_operation uuid;
  ctx_deployment uuid;
  dep deployments%ROWTYPE;
  trimmed text;
  prior admission_offer_conditions%ROWTYPE;
BEGIN
  trimmed := btrim(coalesce(p_description, ''));
  SELECT * INTO offer_row FROM admission_offers WHERE id = p_offer FOR UPDATE;
  SELECT application_id, person_id, operation_id, deployment_id
  INTO ctx_application, ctx_person, ctx_operation, ctx_deployment
  FROM becomuna_auth.admission_offer_actor_context(p_offer);
  SELECT * INTO dep FROM deployments WHERE id = ctx_deployment;
  IF offer_row.id IS NULL OR offer_row.state <> 'pending' OR ctx_application IS NULL
    OR char_length(trimmed) NOT BETWEEN 1 AND 4000
    OR (p_learning_requirement IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM learning_requirements lr
      WHERE lr.id = p_learning_requirement
        AND lr.offering_version_id = dep.offering_version_id
    ))
  THEN
    RAISE EXCEPTION 'admission offer condition is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, ctx_operation, ctx_deployment, NULL, 'write_enrollment');
  INSERT INTO admission_offer_conditions(
    id, offer_id, description, due_at, state, created_by, learning_requirement_id)
  VALUES (p_condition_id, p_offer, trimmed, p_due_at, 'open', actor_id, p_learning_requirement)
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO prior FROM admission_offer_conditions WHERE id = p_condition_id;
  IF prior.offer_id IS DISTINCT FROM p_offer
    OR prior.description IS DISTINCT FROM trimmed
    OR prior.due_at IS DISTINCT FROM p_due_at
    OR prior.created_by IS DISTINCT FROM actor_id
    OR prior.learning_requirement_id IS DISTINCT FROM p_learning_requirement
  THEN
    RAISE EXCEPTION 'admission offer condition replay mismatch' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT p_offer, p_condition_id, prior.state;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.transition_admission_offer_condition(
  p_session uuid, p_digest text, p_condition uuid,
  p_expected_state text, p_next_state text
) RETURNS TABLE (condition_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  row_c admission_offer_conditions%ROWTYPE;
  offer_row admission_offers%ROWTYPE;
  ctx_person uuid;
  ctx_operation uuid;
  ctx_deployment uuid;
  staff boolean;
BEGIN
  SELECT * INTO row_c FROM admission_offer_conditions WHERE id = p_condition FOR UPDATE;
  SELECT * INTO offer_row FROM admission_offers WHERE id = row_c.offer_id;
  SELECT person_id, operation_id, deployment_id
  INTO ctx_person, ctx_operation, ctx_deployment
  FROM becomuna_auth.admission_offer_actor_context(row_c.offer_id);
  IF row_c.id IS NULL OR offer_row.state <> 'pending' OR row_c.state <> p_expected_state
    OR ctx_operation IS NULL
  THEN
    RAISE EXCEPTION 'stale admission offer condition' USING ERRCODE = 'serialization_failure';
  END IF;
  IF p_expected_state <> 'open'
    OR p_next_state NOT IN ('satisfied', 'waived', 'cancelled', 'expired')
  THEN
    RAISE EXCEPTION 'invalid admission offer condition transition' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  staff := becomuna_auth.has_role_permission(
    ctx_operation, ctx_deployment, NULL, 'write_enrollment');
  IF p_next_state = 'satisfied' THEN
    IF NOT becomuna_auth.enrollment_actor_may_represent(
      actor_id, ctx_person, ctx_operation, ctx_deployment, NULL)
      AND NOT staff
    THEN
      RAISE EXCEPTION 'admission offer condition transition unavailable'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    UPDATE admission_offer_conditions
    SET state = 'satisfied', satisfied_at = clock_timestamp()
    WHERE id = row_c.id AND state = p_expected_state;
  ELSE
    IF NOT staff THEN
      RAISE EXCEPTION 'admission offer condition transition unavailable'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    UPDATE admission_offer_conditions
    SET state = p_next_state, satisfied_at = NULL
    WHERE id = row_c.id AND state = p_expected_state;
  END IF;
  RETURN QUERY SELECT row_c.id, (SELECT state FROM admission_offer_conditions WHERE id = row_c.id);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.extend_admission_offer_expiry(
  p_session uuid, p_digest text, p_offer uuid, p_expires_at timestamptz
) RETURNS TABLE (offer_id uuid, offer_state text, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  offer_row admission_offers%ROWTYPE;
  ctx_operation uuid;
  ctx_deployment uuid;
BEGIN
  SELECT * INTO offer_row FROM admission_offers WHERE id = p_offer FOR UPDATE;
  SELECT operation_id, deployment_id
  INTO ctx_operation, ctx_deployment
  FROM becomuna_auth.admission_offer_actor_context(p_offer);
  IF offer_row.id IS NULL OR offer_row.state <> 'pending' OR ctx_operation IS NULL
    OR p_expires_at IS NULL OR p_expires_at <= clock_timestamp()
  THEN
    RAISE EXCEPTION 'admission offer is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM becomuna_auth.require_operation_actor(
    p_session, p_digest, ctx_operation, ctx_deployment, NULL, 'write_enrollment');
  UPDATE admission_offers SET expires_at = p_expires_at
  WHERE id = p_offer AND state = 'pending';
  RETURN QUERY
  SELECT ao.id, ao.state, ao.expires_at
  FROM admission_offers ao WHERE ao.id = p_offer;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.respond_admission_offer(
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
  IF p_response = 'accept' AND EXISTS (
    SELECT 1 FROM admission_offer_conditions c
    WHERE c.offer_id = p_offer AND c.state = 'open'
  ) THEN
    RAISE EXCEPTION 'admission offer conditions are outstanding' USING ERRCODE = 'check_violation';
  END IF;
  next_state := CASE WHEN p_response = 'accept' THEN 'accepted' ELSE 'declined' END;
  UPDATE admission_offers SET state = next_state WHERE id = offer_row.id AND state = 'pending';
  RETURN QUERY SELECT offer_row.id, (SELECT state FROM admission_offers WHERE id = offer_row.id), app.id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.record_admission_offer_condition(
  uuid,text,uuid,uuid,text,timestamptz,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_admission_offer_condition(
  uuid,text,uuid,uuid,text,timestamptz,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.transition_admission_offer_condition(
  uuid,text,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.transition_admission_offer_condition(
  uuid,text,uuid,text,text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.extend_admission_offer_expiry(
  uuid,text,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.extend_admission_offer_expiry(
  uuid,text,uuid,timestamptz) TO becomuna_app;