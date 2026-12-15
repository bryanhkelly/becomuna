-- Admission application review: registrar information requests, scoped review notes,
-- and applicant resubmission after requested changes. Allocate after 0079.

CREATE TABLE IF NOT EXISTS public.admission_application_review_items (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  application_id uuid NOT NULL,
  item_kind text NOT NULL,
  audience text NOT NULL,
  body text NOT NULL,
  state text NOT NULL,
  created_by uuid NOT NULL,
  satisfied_at timestamptz,
  CONSTRAINT admission_application_review_items_pkey PRIMARY KEY (id),
  CONSTRAINT admission_application_review_items_application_id_fkey
    FOREIGN KEY (application_id) REFERENCES public.applications (id),
  CONSTRAINT admission_application_review_items_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES public.persons (id),
  CONSTRAINT admission_application_review_items_kind_allowed
    CHECK (item_kind IN ('information_request', 'review_note')),
  CONSTRAINT admission_application_review_items_audience_allowed
    CHECK (audience IN ('applicant', 'registrar_internal')),
  CONSTRAINT admission_application_review_items_state_allowed
    CHECK (state IN ('open', 'satisfied', 'cancelled', 'recorded')),
  CONSTRAINT admission_application_review_items_body_len
    CHECK (char_length(body) BETWEEN 1 AND 4000),
  CONSTRAINT admission_application_review_items_kind_audience
    CHECK (
      (item_kind = 'information_request' AND audience = 'applicant')
      OR (item_kind = 'review_note' AND audience IN ('applicant', 'registrar_internal'))
    ),
  CONSTRAINT admission_application_review_items_kind_state
    CHECK (
      (item_kind = 'information_request' AND state IN ('open', 'satisfied', 'cancelled'))
      OR (item_kind = 'review_note' AND state = 'recorded')
    )
);
COMMENT ON TABLE public.admission_application_review_items IS
  'Admission review requests and notes scoped by audience';

CREATE INDEX IF NOT EXISTS admission_application_review_items_application_idx
  ON public.admission_application_review_items (application_id, created_at, id);

CREATE OR REPLACE FUNCTION becomuna_auth.admission_application_review_may_read(
  p_application uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.applications a
    JOIN public.deployments dep ON dep.id = a.deployment_id
    JOIN public.entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = dep.operation_id
    WHERE a.id = p_application
      AND becomuna_auth.actor() IS NOT NULL
      AND (
        becomuna_auth.enrollment_actor_may_represent(
          becomuna_auth.actor(), a.person_id, dep.operation_id, dep.id, NULL)
        OR becomuna_auth.actor_covers(scope.id, 'write_enrollment')
      )
  );
$$;
REVOKE ALL ON FUNCTION becomuna_auth.admission_application_review_may_read(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.admission_application_review_may_read(uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.admission_application_review_readback(
  p_application uuid, p_limit integer, p_after uuid
) RETURNS TABLE (
  item_id uuid, item_kind text, audience text, body text, state text,
  created_at timestamptz, created_by uuid, satisfied_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT i.id, i.item_kind, i.audience, i.body, i.state,
         i.created_at, i.created_by, i.satisfied_at
  FROM public.admission_application_review_items i
  JOIN public.applications a ON a.id = i.application_id
  JOIN public.deployments dep ON dep.id = a.deployment_id
  JOIN public.entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = dep.operation_id
  WHERE i.application_id = p_application
    AND becomuna_auth.actor() IS NOT NULL
    AND (
      becomuna_auth.actor_covers(scope.id, 'write_enrollment')
      OR (
        becomuna_auth.enrollment_actor_may_represent(
          becomuna_auth.actor(), a.person_id, dep.operation_id, dep.id, NULL)
        AND i.audience = 'applicant'
      )
    )
    AND (p_after IS NULL OR i.id > p_after)
  ORDER BY i.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
$$;
REVOKE ALL ON FUNCTION becomuna_auth.admission_application_review_readback(
  uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.admission_application_review_readback(
  uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.request_admission_application_information(
  p_session uuid, p_digest text, p_application uuid, p_request_id uuid, p_message text
) RETURNS TABLE (application_id uuid, request_id uuid, application_state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  app applications%ROWTYPE;
  dep deployments%ROWTYPE;
  prior admission_application_review_items%ROWTYPE;
  trimmed text;
BEGIN
  trimmed := btrim(coalesce(p_message, ''));
  SELECT * INTO app FROM applications WHERE id = p_application FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = app.deployment_id;
  IF app.id IS NULL OR app.state <> 'under_review' OR char_length(trimmed) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  INSERT INTO admission_application_review_items(
    id, application_id, item_kind, audience, body, state, created_by)
  VALUES (p_request_id, app.id, 'information_request', 'applicant', trimmed, 'open', actor_id)
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO prior FROM admission_application_review_items WHERE id = p_request_id;
  IF prior.application_id IS DISTINCT FROM app.id
    OR prior.item_kind <> 'information_request'
    OR prior.audience <> 'applicant'
    OR prior.body IS DISTINCT FROM trimmed
    OR prior.created_by IS DISTINCT FROM actor_id
  THEN
    RAISE EXCEPTION 'information request replay mismatch' USING ERRCODE = 'unique_violation';
  END IF;
  UPDATE applications SET state = 'draft', submitted_at = NULL
  WHERE id = app.id AND state = 'under_review';
  RETURN QUERY
  SELECT app.id, p_request_id, (SELECT state FROM applications WHERE id = app.id);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.record_admission_application_review_note(
  p_session uuid, p_digest text, p_application uuid, p_note_id uuid,
  p_audience text, p_body text
) RETURNS TABLE (application_id uuid, note_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  app applications%ROWTYPE;
  dep deployments%ROWTYPE;
  prior admission_application_review_items%ROWTYPE;
  trimmed text;
BEGIN
  trimmed := btrim(coalesce(p_body, ''));
  IF p_audience NOT IN ('applicant', 'registrar_internal') THEN
    RAISE EXCEPTION 'review note audience is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO app FROM applications WHERE id = p_application;
  SELECT * INTO dep FROM deployments WHERE id = app.deployment_id;
  IF app.id IS NULL OR app.state NOT IN ('submitted', 'under_review', 'decided')
    OR char_length(trimmed) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  INSERT INTO admission_application_review_items(
    id, application_id, item_kind, audience, body, state, created_by)
  VALUES (p_note_id, app.id, 'review_note', p_audience, trimmed, 'recorded', actor_id)
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO prior FROM admission_application_review_items WHERE id = p_note_id;
  IF prior.application_id IS DISTINCT FROM app.id
    OR prior.item_kind <> 'review_note'
    OR prior.audience IS DISTINCT FROM p_audience
    OR prior.body IS DISTINCT FROM trimmed
    OR prior.created_by IS DISTINCT FROM actor_id
  THEN
    RAISE EXCEPTION 'review note replay mismatch' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT app.id, p_note_id;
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
    INSERT INTO applications (id, deployment_id, person_id, submitted_at, state)
    VALUES (p_application, dep.id, p_person, now(), 'submitted');
  ELSIF existing.deployment_id <> dep.id OR existing.person_id <> p_person THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  ELSIF existing.state = 'draft' THEN
    was_draft := true;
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

REVOKE ALL ON FUNCTION becomuna_auth.request_admission_application_information(
  uuid,text,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.request_admission_application_information(
  uuid,text,uuid,uuid,text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.record_admission_application_review_note(
  uuid,text,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_admission_application_review_note(
  uuid,text,uuid,uuid,text,text) TO becomuna_app;