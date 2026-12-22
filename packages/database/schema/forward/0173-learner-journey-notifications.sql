-- Learner, family and registrar journeys (product owner directed, December 21:
-- "do c and d"). Closes the gaps recorded by the admissions, requirements and
-- assessments screens:
--
-- 1. Reads a learner or guardian needs without catalog or deployment access:
--    their applications across opportunities, their program enrollments with
--    or without a class placement (naming the learner), the requirements of an
--    enrollment with their titles, and the outcomes that can meet them.
-- 2. One application in the registrar queue by id, so a deep link opens past
--    the first page.
-- 3. Class role candidates for a teacher who cannot read the organization
--    directory: the people on the Class staff whose role assignments may
--    score or review its assessments.
-- 4. A learner or guardian may record a requirement as met only with an
--    outcome that actually meets it. Staff keep their wider choice.
-- 5. An information request no longer clears the submission time, and
--    cancelling the last open request returns the application to review.
-- 6. Notifications: admission decisions, offers, information requests and
--    submissions; requirement changes; scorer appointments; assessment
--    access. Each is a trigger on the table every writer goes through, so a
--    replayed command writes nothing new. Payloads carry identifiers and
--    states only, never names, reasons or message text.
--
-- No table or column changes; existing commands behave as before except the
-- two in item 5 and the outcome check in item 4.

-- ---------------------------------------------------------------------------
-- 1. Reads for learners and guardians.
-- ---------------------------------------------------------------------------

-- True for the person themselves or a guardian with current enrollment
-- authority. Unlike enrollment_actor_may_represent, staff are not included:
-- these are the person's own reads.
CREATE FUNCTION becomuna_auth.actor_is_self_or_enrollment_guardian(p_person uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT becomuna_auth.actor() IS NOT NULL AND p_person IS NOT NULL AND (
    p_person = becomuna_auth.actor()
    OR EXISTS (
      SELECT 1 FROM guardian_authorities g
      WHERE g.guardian_id = becomuna_auth.actor()
        AND g.dependent_id = p_person
        AND g.revoked_at IS NULL
        AND g.valid_from <= now()
        AND (g.valid_to IS NULL OR g.valid_to > now())
        AND g.scope @> '{"enrollment":true}'::jsonb
    )
  );
$$;
REVOKE ALL ON FUNCTION becomuna_auth.actor_is_self_or_enrollment_guardian(uuid) FROM PUBLIC;

-- Every application of the actor and of the dependents they hold enrollment
-- authority for, across opportunities. No decision reason or review notes.
CREATE FUNCTION becomuna_auth.my_admission_applications(p_limit integer, p_after uuid)
RETURNS TABLE (
  application_id uuid, deployment_id uuid, deployment_name text,
  person_id uuid, given_name text, family_name text, is_self boolean,
  application_state text, submitted_at timestamptz,
  decision text, decided_at timestamptz,
  offer_id uuid, offer_state text, offer_expires_at timestamptz,
  open_information_requests integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id, dep.id, dep.name, a.person_id, person.given_name,
         person.family_name, a.person_id = becomuna_auth.actor(),
         a.state, a.submitted_at,
         decision.decision, decision.decided_at,
         offer.id, offer.state, offer.expires_at,
         (SELECT count(*)::integer FROM admission_application_review_items i
           WHERE i.application_id = a.id AND i.item_kind = 'information_request'
             AND i.state = 'open')
  FROM applications a
  JOIN deployments dep ON dep.id = a.deployment_id
  JOIN persons person ON person.id = a.person_id
  LEFT JOIN LATERAL (
    SELECT d.id, d.decision, d.decided_at
    FROM admission_decisions d
    WHERE d.application_id = a.id
    ORDER BY d.decided_at DESC, d.id DESC LIMIT 1
  ) decision ON true
  LEFT JOIN LATERAL (
    SELECT o.id, o.state, o.expires_at
    FROM admission_offers o
    WHERE o.decision_id = decision.id AND decision.decision = 'admit'
    ORDER BY o.created_at DESC, o.id DESC LIMIT 1
  ) offer ON true
  WHERE becomuna_auth.actor_is_self_or_enrollment_guardian(a.person_id)
    AND (p_after IS NULL OR a.id > p_after)
  ORDER BY a.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_admission_applications(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_admission_applications(integer,uuid) TO becomuna_app;

-- Program enrollments of the actor and their dependents, with or without a
-- class placement, naming the learner and the opportunity.
CREATE FUNCTION becomuna_auth.my_program_enrollments(p_limit integer, p_after uuid)
RETURNS TABLE (
  enrollment_id uuid, person_id uuid, given_name text, family_name text,
  is_self boolean, deployment_id uuid, deployment_name text,
  offering_title text, offering_version_id uuid, state text,
  starts_at timestamptz, ends_at timestamptz, class_placements integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT en.id, en.person_id, person.given_name, person.family_name,
         en.person_id = becomuna_auth.actor(),
         dep.id, dep.name, off.title, dep.offering_version_id, en.state,
         en.starts_at, en.ends_at,
         (SELECT count(*)::integer FROM class_enrollments ce WHERE ce.enrollment_id = en.id)
  FROM enrollments en
  JOIN deployments dep ON dep.id = en.deployment_id
  JOIN offering_versions ov ON ov.id = dep.offering_version_id
  JOIN offerings off ON off.id = ov.offering_id
  JOIN persons person ON person.id = en.person_id
  WHERE becomuna_auth.actor_is_self_or_enrollment_guardian(en.person_id)
    AND (p_after IS NULL OR en.id > p_after)
  ORDER BY en.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_program_enrollments(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_program_enrollments(integer,uuid) TO becomuna_app;

-- Whether a current class outcome meets a requirement: the same match the
-- automatic reconciliation applies (apply_outcome_to_learner_requirements).
CREATE FUNCTION becomuna_auth.outcome_meets_learning_requirement(p_outcome uuid, p_requirement uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM class_outcomes co
    JOIN class_enrollments ce ON ce.id = co.class_enrollment_id
    JOIN classes c ON c.id = ce.class_id
    JOIN deployments dep ON dep.id = c.deployment_id
    JOIN learning_requirements r ON r.id = p_requirement
      AND r.offering_version_id = dep.offering_version_id
    LEFT JOIN LATERAL (
      SELECT ca.course_version_id
      FROM class_curriculum_adoptions cca
      JOIN course_adoptions ca ON ca.id = cca.adoption_id
      WHERE cca.class_id = ce.class_id
        AND cca.valid_from <= co.decided_at
        AND (cca.valid_to IS NULL OR cca.valid_to > co.decided_at)
      ORDER BY cca.valid_from DESC, cca.id DESC
      LIMIT 1
    ) adopted ON true
    WHERE co.id = p_outcome AND co.is_current
      AND (
        (r.required_course_version_id IS NOT NULL AND adopted.course_version_id IS NOT NULL
          AND r.required_course_version_id = adopted.course_version_id
          AND (r.course_version_id IS NULL OR r.course_version_id = adopted.course_version_id))
        OR (r.competency_version_id IS NOT NULL
          AND co.result ? 'competencyVersionId'
          AND (co.result->>'competencyVersionId')::uuid = r.competency_version_id)
      )
  );
$$;
REVOKE ALL ON FUNCTION becomuna_auth.outcome_meets_learning_requirement(uuid,uuid) FROM PUBLIC;

-- The requirements of one program enrollment with their titles, for the
-- learner, their guardians and enrollment staff. The rule carries the title
-- and description the program author wrote.
CREATE FUNCTION becomuna_auth.my_enrollment_requirements(
  p_enrollment uuid, p_limit integer, p_after uuid
) RETURNS TABLE (
  assignment_id uuid, enrollment_id uuid, requirement_id uuid,
  rule jsonb, course_version_id uuid, competency_version_id uuid,
  required_course_version_id uuid, refresh_after_days integer,
  due_at timestamptz, state text, outcome_id uuid, outcome_decided_at timestamptz,
  created_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id, a.enrollment_id, a.requirement_id, r.rule, r.course_version_id,
         r.competency_version_id, r.required_course_version_id, r.refresh_after_days,
         a.due_at, a.state, a.outcome_id, co.decided_at, a.created_at
  FROM learner_requirement_assignments a
  JOIN learning_requirements r ON r.id = a.requirement_id
  JOIN enrollments en ON en.id = a.enrollment_id
  JOIN deployments dep ON dep.id = en.deployment_id
  JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = dep.operation_id
  LEFT JOIN class_outcomes co ON co.id = a.outcome_id
  WHERE a.enrollment_id = p_enrollment
    AND (
      becomuna_auth.actor_is_self_or_enrollment_guardian(en.person_id)
      OR becomuna_auth.actor_covers(scope.id, 'write_enrollment')
    )
    AND (p_after IS NULL OR a.id > p_after)
  ORDER BY a.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_enrollment_requirements(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_enrollment_requirements(uuid,integer,uuid) TO becomuna_app;

-- Current class outcomes of the enrolled learner in classes of the
-- enrollment's deployment, with the open requirements each one meets. A
-- learner or guardian records a requirement as met from this list.
CREATE FUNCTION becomuna_auth.my_enrollment_outcome_options(p_enrollment uuid)
RETURNS TABLE (
  outcome_id uuid, class_id uuid, class_title text, kind text,
  decided_at timestamptz, meets_assignment_ids uuid[]
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT co.id, c.id, c.title, co.kind, co.decided_at,
         COALESCE(ARRAY(
           SELECT a.id FROM learner_requirement_assignments a
           WHERE a.enrollment_id = en.id AND a.state = 'assigned'
             AND becomuna_auth.outcome_meets_learning_requirement(co.id, a.requirement_id)
           ORDER BY a.id), '{}'::uuid[])
  FROM enrollments en
  JOIN class_enrollments ce ON ce.person_id = en.person_id
  JOIN classes c ON c.id = ce.class_id AND c.deployment_id = en.deployment_id
  JOIN class_outcomes co ON co.class_enrollment_id = ce.id AND co.is_current
  WHERE en.id = p_enrollment
    AND becomuna_auth.actor_is_self_or_enrollment_guardian(en.person_id)
  ORDER BY co.decided_at DESC, co.id
  LIMIT 100;
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_enrollment_outcome_options(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_enrollment_outcome_options(uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 2. One application in the registrar queue.
-- ---------------------------------------------------------------------------

-- The queue row for one application, under the same authority as the queue.
CREATE FUNCTION becomuna_auth.registrar_admission_application(
  p_operation uuid, p_application uuid
) RETURNS TABLE (
  application_id uuid, deployment_id uuid, deployment_name text,
  person_id uuid, given_name text, family_name text,
  application_state text, submitted_at timestamptz,
  decision text, decided_at timestamptz, decision_reason text,
  offer_id uuid, offer_state text, offer_expires_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id, dep.id, dep.name, a.person_id, person.given_name,
         person.family_name, a.state, a.submitted_at,
         decision.decision, decision.decided_at, decision.reason,
         offer.id, offer.state, offer.expires_at
  FROM public.applications a
  JOIN public.deployments dep ON dep.id = a.deployment_id
  JOIN public.operations op ON op.id = dep.operation_id
  JOIN public.persons person ON person.id = a.person_id
  JOIN public.entity_refs scope ON scope.kind = 'operation'
    AND scope.operation_id = op.id
  LEFT JOIN LATERAL (
    SELECT d.id, d.decision, d.decided_at, d.reason
    FROM public.admission_decisions d
    WHERE d.application_id = a.id
    ORDER BY d.decided_at DESC, d.id DESC LIMIT 1
  ) decision ON true
  LEFT JOIN LATERAL (
    SELECT o.id, o.state, o.expires_at
    FROM public.admission_offers o
    WHERE o.decision_id = decision.id AND decision.decision = 'admit'
    ORDER BY o.created_at DESC, o.id DESC LIMIT 1
  ) offer ON true
  WHERE op.id = p_operation AND op.status = 'active'
    AND a.id = p_application
    AND becomuna_auth.actor() IS NOT NULL
    AND becomuna_auth.actor_covers(scope.id, 'write_enrollment');
$$;
REVOKE ALL ON FUNCTION becomuna_auth.registrar_admission_application(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.registrar_admission_application(uuid,uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 3. Class role candidates for scorer appointment and result review.
-- ---------------------------------------------------------------------------

-- Current role assignments that apply to the Class (scope_matches, as the
-- appointment command checks) held by people on the Class staff, for a
-- teacher of the Class. No organization directory access is needed, and
-- people outside the Class staff are not listed.
CREATE FUNCTION becomuna_auth.list_class_role_candidates(
  p_session uuid, p_digest text, p_class uuid, p_limit integer, p_after uuid
) RETURNS TABLE (
  assignment_id uuid, person_id uuid, given_name text, family_name text,
  role_code text, scope_kind text, scope_id uuid, state text,
  valid_from timestamptz, valid_to timestamptz, revoked_at timestamptz,
  class_staff_role text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE c classes%ROWTYPE; d deployments%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_learning_staff(p_session, p_digest, p_class);
  SELECT * INTO c FROM classes WHERE id = p_class;
  SELECT * INTO d FROM deployments WHERE id = c.deployment_id;
  RETURN QUERY
  SELECT ra.id, person.id, person.given_name, person.family_name, role_row.code, scope.kind,
         COALESCE(scope.organization_id, scope.operation_id, scope.site_id, scope.network_id, scope.class_id),
         'active'::text, ra.valid_from, ra.valid_to, ra.revoked_at, staff.role
  FROM role_assignments ra
  JOIN persons person ON person.id = ra.person_id
  JOIN roles role_row ON role_row.id = ra.role_id
  JOIN entity_refs scope ON scope.id = ra.scope_id
  JOIN LATERAL (
    SELECT ca.role FROM class_staff_assignments ca
    WHERE ca.class_id = c.id AND ca.person_id = ra.person_id
      AND ca.valid_from <= now() AND (ca.valid_to IS NULL OR ca.valid_to > now())
    ORDER BY ca.valid_from DESC, ca.id DESC LIMIT 1
  ) staff ON true
  WHERE ra.revoked_at IS NULL
    AND ra.valid_from <> 'infinity'::timestamptz
    AND ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now())
    AND becomuna_auth.scope_matches(ra.scope_id, d.operation_id, d.id, c.id)
    AND (p_after IS NULL OR ra.id > p_after)
  ORDER BY ra.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.list_class_role_candidates(uuid,text,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_class_role_candidates(uuid,text,uuid,integer,uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 4. A learner or guardian meets a requirement only with a matching outcome.
-- ---------------------------------------------------------------------------

-- Meeting a requirement satisfies the open offer conditions linked to it
-- (admission_offer_conditions.learning_requirement_id). 0090 added the column
-- but its forward artifact never created this function, although
-- transition_learner_requirement_assignment and
-- apply_outcome_to_learner_requirements call it, so meeting a requirement
-- failed. As candidates/admission-offer-condition-learning-link.sql.
CREATE OR REPLACE FUNCTION becomuna_auth.satisfy_admission_offer_conditions_for_learning_requirement(
  p_person uuid, p_offering_version uuid, p_requirement uuid
) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
  UPDATE admission_offer_conditions AS c
  SET state = 'satisfied', satisfied_at = clock_timestamp()
  FROM admission_offers AS ao
  JOIN admission_decisions AS ad ON ad.id = ao.decision_id
  JOIN applications AS app ON app.id = ad.application_id
  JOIN deployments AS dep ON dep.id = app.deployment_id
  WHERE c.offer_id = ao.id
    AND c.learning_requirement_id = p_requirement
    AND c.state = 'open'
    AND ao.state = 'pending'
    AND app.person_id = p_person
    AND dep.offering_version_id = p_offering_version;
$$;
REVOKE ALL ON FUNCTION becomuna_auth.satisfy_admission_offer_conditions_for_learning_requirement(
  uuid,uuid,uuid) FROM PUBLIC;

-- As candidates/learning-requirements-lifecycle.sql, with one change: an
-- actor without write_enrollment may record a requirement as met only with an
-- outcome that meets it (outcome_meets_learning_requirement).
CREATE OR REPLACE FUNCTION becomuna_auth.transition_learner_requirement_assignment(
  p_session uuid, p_digest text, p_assignment uuid,
  p_expected_state text, p_next_state text, p_outcome uuid
) RETURNS TABLE (assignment_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  row_a learner_requirement_assignments%ROWTYPE;
  en enrollments%ROWTYPE;
  dep deployments%ROWTYPE;
  staff boolean;
BEGIN
  SELECT * INTO row_a FROM learner_requirement_assignments WHERE id = p_assignment FOR UPDATE;
  SELECT * INTO en FROM enrollments WHERE id = row_a.enrollment_id;
  SELECT * INTO dep FROM deployments WHERE id = en.deployment_id;
  IF row_a.id IS NULL OR row_a.state <> p_expected_state THEN
    RAISE EXCEPTION 'stale learner requirement state' USING ERRCODE = 'serialization_failure';
  END IF;
  IF p_expected_state <> 'assigned'
    OR p_next_state NOT IN ('satisfied', 'waived', 'cancelled')
    OR (p_next_state = 'satisfied' AND p_outcome IS NULL)
    OR (p_next_state <> 'satisfied' AND p_outcome IS NOT NULL)
  THEN
    RAISE EXCEPTION 'invalid learner requirement transition' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  staff := becomuna_auth.has_role_permission(
    dep.operation_id, dep.id, NULL, 'write_enrollment');
  IF p_next_state = 'satisfied' THEN
    IF NOT becomuna_auth.enrollment_actor_may_represent(
      actor_id, en.person_id, dep.operation_id, dep.id, NULL)
      AND NOT staff
    THEN
      RAISE EXCEPTION 'learner requirement transition unavailable'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM class_outcomes co
      JOIN class_enrollments ce ON ce.id = co.class_enrollment_id
      JOIN classes c ON c.id = ce.class_id
      WHERE co.id = p_outcome AND co.is_current
        AND ce.person_id = en.person_id
        AND c.deployment_id = dep.id
    ) OR (
      NOT staff
      AND NOT becomuna_auth.outcome_meets_learning_requirement(p_outcome, row_a.requirement_id)
    ) THEN
      RAISE EXCEPTION 'outcome evidence is unavailable' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE learner_requirement_assignments
    SET state = 'satisfied', outcome_id = p_outcome
    WHERE id = row_a.id AND state = p_expected_state;
    PERFORM becomuna_auth.satisfy_admission_offer_conditions_for_learning_requirement(
      en.person_id, dep.offering_version_id, row_a.requirement_id);
  ELSE
    IF NOT staff THEN
      RAISE EXCEPTION 'learner requirement transition unavailable'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    UPDATE learner_requirement_assignments
    SET state = p_next_state, outcome_id = NULL
    WHERE id = row_a.id AND state = p_expected_state;
  END IF;
  RETURN QUERY SELECT row_a.id, (SELECT state FROM learner_requirement_assignments WHERE id = row_a.id);
END $$;

-- ---------------------------------------------------------------------------
-- 5. Information requests keep the submission time; cancelling the last one
--    returns the application to review.
-- ---------------------------------------------------------------------------

-- As candidates/admission-application-review.sql, except submitted_at is kept
-- when the application returns to the applicant, so a cancellation can
-- restore it. A resubmission still sets a new submission time.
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
  UPDATE applications SET state = 'draft'
  WHERE id = app.id AND state = 'under_review';
  RETURN QUERY
  SELECT app.id, p_request_id, (SELECT state FROM applications WHERE id = app.id);
END $$;

-- As candidates/admission-information-request-cancel.sql, with the
-- application locked first and returned to under_review when no open request
-- is left and it is still a draft. An application whose submission time an
-- earlier request cleared takes the time of its latest information request.
CREATE OR REPLACE FUNCTION becomuna_auth.cancel_admission_application_information_request(
  p_session uuid, p_digest text, p_request uuid
) RETURNS TABLE (application_id uuid, request_id uuid, application_state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  row_i admission_application_review_items%ROWTYPE;
  app applications%ROWTYPE;
  dep deployments%ROWTYPE;
BEGIN
  SELECT * INTO row_i FROM admission_application_review_items WHERE id = p_request;
  SELECT * INTO app FROM applications WHERE id = row_i.application_id FOR UPDATE;
  SELECT * INTO row_i FROM admission_application_review_items WHERE id = p_request FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = app.deployment_id;
  IF row_i.id IS NULL OR row_i.item_kind <> 'information_request'
    OR row_i.state <> 'open' OR app.id IS NULL
  THEN
    RAISE EXCEPTION 'information request is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  UPDATE admission_application_review_items
  SET state = 'cancelled'
  WHERE id = row_i.id AND state = 'open';
  IF app.state = 'draft' AND NOT EXISTS (
    SELECT 1 FROM admission_application_review_items i
    WHERE i.application_id = app.id AND i.item_kind = 'information_request'
      AND i.state = 'open'
  ) THEN
    UPDATE applications
    SET state = 'under_review',
        submitted_at = COALESCE(submitted_at, (
          SELECT max(i.created_at) FROM admission_application_review_items i
          WHERE i.application_id = app.id AND i.item_kind = 'information_request'))
    WHERE id = app.id AND state = 'draft';
  END IF;
  RETURN QUERY SELECT app.id, row_i.id, (SELECT state FROM applications WHERE id = app.id);
END $$;

-- ---------------------------------------------------------------------------
-- 6. Notifications.
-- ---------------------------------------------------------------------------

-- People who hold write_enrollment over an operation: the registrars an
-- application or offer response is for.
CREATE FUNCTION becomuna_auth.notification_enrollment_staff(p_operation uuid)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT DISTINCT ra.person_id
  FROM public.entity_refs er
  JOIN public.role_assignments ra ON ra.revoked_at IS NULL
    AND ra.valid_from <= transaction_timestamp()
    AND (ra.valid_to IS NULL OR ra.valid_to > transaction_timestamp())
    AND becomuna_auth.scope_covers(ra.scope_id, er.id)
  JOIN public.role_permissions rp ON rp.role_id = ra.role_id
  JOIN public.permissions perm ON perm.id = rp.permission_id AND perm.code = 'write_enrollment'
  WHERE p_operation IS NOT NULL AND er.kind = 'operation' AND er.operation_id = p_operation
$$;
REVOKE ALL ON FUNCTION becomuna_auth.notification_enrollment_staff(uuid) FROM PUBLIC;

-- A learner and their guardians with enrollment authority in the operation.
CREATE FUNCTION becomuna_auth.notification_learner_and_guardians(p_person uuid, p_operation uuid)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT p_person WHERE p_person IS NOT NULL
  UNION
  SELECT becomuna_auth.notification_guardians(p_person, p_operation, 'enrollment')
$$;
REVOKE ALL ON FUNCTION becomuna_auth.notification_learner_and_guardians(uuid,uuid) FROM PUBLIC;

-- An application reaching submitted (first submission or a resubmission after
-- an information request) tells the registrars.
CREATE FUNCTION becomuna_auth.notify_admission_application_submitted()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_operation uuid; v_recipient uuid; v_key text;
BEGIN
  IF NEW.state <> 'submitted' OR (TG_OP = 'UPDATE' AND OLD.state = 'submitted') THEN
    RETURN NEW;
  END IF;
  -- A resubmission has a new submission time, so it notifies again.
  v_key := 'admission-submitted:'||NEW.id::text||':'||COALESCE(NEW.submitted_at, transaction_timestamp())::text;
  SELECT dep.operation_id INTO v_operation FROM public.deployments dep WHERE dep.id = NEW.deployment_id;
  FOR v_recipient IN
    SELECT s FROM becomuna_auth.notification_enrollment_staff(v_operation) s
    WHERE s IS DISTINCT FROM NEW.person_id
  LOOP
    INSERT INTO public.notifications(id, person_id, kind, payload, state)
    VALUES (md5(v_key||':'||v_recipient::text)::uuid, v_recipient, 'workflow',
      jsonb_build_object('event', 'admission.application.submitted',
        'applicationId', NEW.id::text, 'deploymentId', NEW.deployment_id::text,
        'operationId', v_operation::text), 'unread')
    ON CONFLICT (id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_admission_application_submitted
AFTER INSERT OR UPDATE OF state ON public.applications
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_admission_application_submitted();

-- A decision tells the applicant and their guardians. The reason is never
-- sent; the decision value is shown in the product only.
CREATE FUNCTION becomuna_auth.notify_admission_decision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE app public.applications%ROWTYPE; v_operation uuid; v_recipient uuid;
BEGIN
  SELECT * INTO app FROM public.applications WHERE id = NEW.application_id;
  SELECT dep.operation_id INTO v_operation FROM public.deployments dep WHERE dep.id = app.deployment_id;
  FOR v_recipient IN
    SELECT becomuna_auth.notification_learner_and_guardians(app.person_id, v_operation)
  LOOP
    INSERT INTO public.notifications(id, person_id, kind, payload, state)
    VALUES (md5('admission-decision:'||NEW.id::text||':'||v_recipient::text)::uuid, v_recipient, 'workflow',
      jsonb_build_object('event', 'admission.decided', 'applicationId', app.id::text,
        'deploymentId', app.deployment_id::text, 'decision', NEW.decision,
        'family', v_recipient <> app.person_id), 'unread')
    ON CONFLICT (id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_admission_decision AFTER INSERT ON public.admission_decisions
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_admission_decision();

-- An offer response tells the registrars; an offer that expires or is
-- withdrawn tells the applicant and their guardians.
CREATE FUNCTION becomuna_auth.notify_admission_offer_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE app public.applications%ROWTYPE; v_operation uuid; v_recipient uuid;
BEGIN
  IF OLD.state IS NOT DISTINCT FROM NEW.state THEN RETURN NEW; END IF;
  SELECT a.* INTO app FROM public.admission_decisions d
  JOIN public.applications a ON a.id = d.application_id
  WHERE d.id = NEW.decision_id;
  SELECT dep.operation_id INTO v_operation FROM public.deployments dep WHERE dep.id = app.deployment_id;
  IF NEW.state IN ('accepted', 'declined') THEN
    FOR v_recipient IN
      SELECT s FROM becomuna_auth.notification_enrollment_staff(v_operation) s
      WHERE s IS DISTINCT FROM app.person_id
    LOOP
      INSERT INTO public.notifications(id, person_id, kind, payload, state)
      VALUES (md5('admission-offer:'||NEW.id::text||':'||NEW.state||':'||v_recipient::text)::uuid, v_recipient, 'workflow',
        jsonb_build_object('event', 'admission.offer.responded', 'applicationId', app.id::text,
          'offerId', NEW.id::text, 'operationId', v_operation::text, 'state', NEW.state), 'unread')
      ON CONFLICT (id) DO NOTHING;
    END LOOP;
  ELSIF NEW.state IN ('expired', 'withdrawn') THEN
    FOR v_recipient IN
      SELECT becomuna_auth.notification_learner_and_guardians(app.person_id, v_operation)
    LOOP
      INSERT INTO public.notifications(id, person_id, kind, payload, state)
      VALUES (md5('admission-offer:'||NEW.id::text||':'||NEW.state||':'||v_recipient::text)::uuid, v_recipient, 'workflow',
        jsonb_build_object('event', 'admission.offer.changed', 'applicationId', app.id::text,
          'deploymentId', app.deployment_id::text, 'offerId', NEW.id::text, 'state', NEW.state,
          'family', v_recipient <> app.person_id), 'unread')
      ON CONFLICT (id) DO NOTHING;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_admission_offer_change AFTER UPDATE OF state ON public.admission_offers
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_admission_offer_change();

-- An information request tells the applicant and their guardians. The
-- request text stays in the product.
CREATE FUNCTION becomuna_auth.notify_admission_information_request()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE app public.applications%ROWTYPE; v_operation uuid; v_recipient uuid;
BEGIN
  IF NEW.item_kind <> 'information_request' THEN RETURN NEW; END IF;
  SELECT * INTO app FROM public.applications WHERE id = NEW.application_id;
  SELECT dep.operation_id INTO v_operation FROM public.deployments dep WHERE dep.id = app.deployment_id;
  FOR v_recipient IN
    SELECT becomuna_auth.notification_learner_and_guardians(app.person_id, v_operation)
  LOOP
    INSERT INTO public.notifications(id, person_id, kind, payload, state)
    VALUES (md5('admission-information:'||NEW.id::text||':'||v_recipient::text)::uuid, v_recipient, 'workflow',
      jsonb_build_object('event', 'admission.information.requested', 'applicationId', app.id::text,
        'deploymentId', app.deployment_id::text, 'requestId', NEW.id::text,
        'family', v_recipient <> app.person_id), 'unread')
    ON CONFLICT (id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_admission_information_request
AFTER INSERT ON public.admission_application_review_items
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_admission_information_request();

-- A requirement that is met, waived, cancelled or expired tells the learner
-- and their guardians, whichever command or reconciliation changed it.
CREATE FUNCTION becomuna_auth.notify_learner_requirement_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE en public.enrollments%ROWTYPE; v_operation uuid; v_recipient uuid;
BEGIN
  IF OLD.state IS NOT DISTINCT FROM NEW.state
     OR NEW.state NOT IN ('satisfied', 'waived', 'cancelled', 'expired') THEN
    RETURN NEW;
  END IF;
  SELECT * INTO en FROM public.enrollments WHERE id = NEW.enrollment_id;
  SELECT dep.operation_id INTO v_operation FROM public.deployments dep WHERE dep.id = en.deployment_id;
  FOR v_recipient IN
    SELECT becomuna_auth.notification_learner_and_guardians(en.person_id, v_operation)
  LOOP
    INSERT INTO public.notifications(id, person_id, kind, payload, state)
    VALUES (md5('requirement-notification:'||NEW.id::text||':'||NEW.state||':'||v_recipient::text)::uuid, v_recipient, 'workflow',
      jsonb_build_object('event', 'requirement.changed', 'assignmentId', NEW.id::text,
        'enrollmentId', NEW.enrollment_id::text, 'requirementId', NEW.requirement_id::text,
        'state', NEW.state, 'family', v_recipient <> en.person_id), 'unread')
    ON CONFLICT (id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_learner_requirement_change
AFTER UPDATE OF state ON public.learner_requirement_assignments
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_learner_requirement_change();

-- A scorer appointment tells the scorer, unless they appointed themself.
CREATE FUNCTION becomuna_auth.notify_assessment_scorer_appointed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_class uuid;
BEGIN
  IF NEW.scorer_id = NEW.appointed_by THEN RETURN NEW; END IF;
  SELECT ad.class_id INTO v_class FROM public.assessment_administrations ad WHERE ad.id = NEW.administration_id;
  INSERT INTO public.notifications(id, person_id, kind, payload, state)
  VALUES (md5('assessment-scorer:'||NEW.id::text||':'||NEW.scorer_id::text)::uuid, NEW.scorer_id,
    'workflow', jsonb_build_object('event', 'assessment.scorer.appointed',
      'scoringAssignmentId', NEW.id::text, 'administrationId', NEW.administration_id::text,
      'classId', v_class::text), 'unread')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_assessment_scorer_appointed AFTER INSERT ON public.assessment_scoring_assignments
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_assessment_scorer_appointed();

-- An access grant tells the learner that the assessment is open to them.
CREATE FUNCTION becomuna_auth.notify_assessment_access_granted()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_person uuid;
BEGIN
  SELECT ce.person_id INTO v_person FROM public.class_enrollments ce WHERE ce.id = NEW.class_enrollment_id;
  IF v_person IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.notifications(id, person_id, kind, payload, state)
  VALUES (md5('assessment-access:'||NEW.id::text||':'||v_person::text)::uuid, v_person,
    'workflow', jsonb_build_object('event', 'assessment.access.granted',
      'grantId', NEW.id::text, 'administrationId', NEW.administration_id::text,
      'classId', NEW.class_id::text), 'unread')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_assessment_access_granted AFTER INSERT ON public.assessment_access_grants
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_assessment_access_granted();

REVOKE ALL ON FUNCTION becomuna_auth.notify_admission_application_submitted(),
  becomuna_auth.notify_admission_decision(),
  becomuna_auth.notify_admission_offer_change(),
  becomuna_auth.notify_admission_information_request(),
  becomuna_auth.notify_learner_requirement_change(),
  becomuna_auth.notify_assessment_scorer_appointed(),
  becomuna_auth.notify_assessment_access_granted() FROM PUBLIC;

-- Notification vocabulary (the SDK vocabulary must agree). As 0159 with the
-- admission, requirement and assessment events added: what someone must act
-- on is action_required, a record of what happened is transactional, and all
-- of it is learning email.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event' IN (
      'account.sign_in.new_device','account.sessions.revoked_by_administrator')
      THEN 'security'
    WHEN p_kind='academic' AND p_payload->>'source'='grade' THEN
      CASE WHEN p_payload->>'event'='missing' THEN 'action_required' ELSE 'activity' END
    WHEN p_kind='academic' AND p_payload->>'source' IN ('report_card','learning_credential')
      THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'activity'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'activity'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      WHEN 'admission.application.submitted' THEN 'action_required'
      WHEN 'admission.decided' THEN 'transactional'
      WHEN 'admission.offer.responded' THEN 'action_required'
      WHEN 'admission.offer.changed' THEN 'transactional'
      WHEN 'admission.information.requested' THEN 'action_required'
      WHEN 'requirement.changed' THEN 'transactional'
      WHEN 'assessment.scorer.appointed' THEN 'action_required'
      WHEN 'assessment.access.granted' THEN 'action_required'
      END
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'schedule'
    WHEN p_kind='workflow' AND p_payload->>'event'='calendar.event.changed' THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'communications'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','enrollment.changed',
      'admission.application.submitted','admission.decided','admission.offer.responded',
      'admission.offer.changed','admission.information.requested','requirement.changed',
      'assessment.scorer.appointed','assessment.access.granted') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN CASE p_payload->>'stage'
      WHEN 'expiring' THEN 'Site document expiring soon'
      WHEN 'expired' THEN 'Site document expired' END
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'New message'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'New class announcement'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'Urgent notice'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.fulfilled' THEN 'Purchase complete'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.refunded' THEN 'Refund issued'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN CASE p_payload->>'context'||'.'||(p_payload->>'change')
        WHEN 'appointment.rescheduled' THEN 'Appointment rescheduled'
        WHEN 'appointment.cancelled' THEN 'Appointment cancelled'
        WHEN 'class_session.rescheduled' THEN 'Class session rescheduled'
        WHEN 'class_session.cancelled' THEN 'Class session cancelled'
        WHEN 'organization_event.rescheduled' THEN 'Event rescheduled'
        WHEN 'organization_event.cancelled' THEN 'Event cancelled'
        WHEN 'organization_event.invited' THEN 'Event invitation' END
      WHEN 'attendance.excuse.reviewed' THEN CASE p_payload->>'decision'
        WHEN 'approved' THEN 'Absence excuse approved'
        WHEN 'denied' THEN 'Absence excuse declined' END
      WHEN 'attendance.notice.acknowledged' THEN 'Absence notice acknowledged'
      WHEN 'attendance.absence.recorded' THEN 'Absence recorded'
      WHEN 'enrollment.changed' THEN CASE p_payload->>'state'
        WHEN 'active' THEN 'Enrollment confirmed'
        WHEN 'withdrawn' THEN 'Enrollment withdrawn'
        WHEN 'transferred' THEN 'Enrollment transferred'
        WHEN 'completed' THEN 'Enrollment completed'
        WHEN 'cancelled' THEN 'Enrollment cancelled' END
      WHEN 'admission.application.submitted' THEN 'New application to review'
      WHEN 'admission.decided' THEN 'Admission decision'
      WHEN 'admission.offer.responded' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Admission offer accepted'
        WHEN 'declined' THEN 'Admission offer declined' END
      WHEN 'admission.offer.changed' THEN CASE p_payload->>'state'
        WHEN 'expired' THEN 'Admission offer expired'
        WHEN 'withdrawn' THEN 'Admission offer withdrawn' END
      WHEN 'admission.information.requested' THEN 'More information needed for an application'
      WHEN 'requirement.changed' THEN CASE p_payload->>'state'
        WHEN 'satisfied' THEN 'Program requirement met'
        WHEN 'waived' THEN 'Program requirement waived'
        WHEN 'cancelled' THEN 'Program requirement removed'
        WHEN 'expired' THEN 'Program requirement expired' END
      WHEN 'assessment.scorer.appointed' THEN 'You were asked to score an assessment'
      WHEN 'assessment.access.granted' THEN 'An assessment is open to you'
      END
    WHEN p_kind='academic' THEN CASE p_payload->>'source'
      WHEN 'report_card' THEN CASE p_payload->>'event'
        WHEN 'published' THEN 'Report card published'
        WHEN 'corrected' THEN 'Report card corrected' END
      WHEN 'learning_credential' THEN CASE p_payload->>'event'
        WHEN 'issued' THEN 'Credential issued'
        WHEN 'reissued' THEN 'Credential replaced'
        WHEN 'revoked' THEN 'Credential revoked' END
      WHEN 'grade' THEN CASE p_payload->>'event'
        WHEN 'feedback' THEN 'New feedback'
        WHEN 'missing' THEN 'Missing work'
        WHEN 'corrected' THEN 'Grade updated'
        WHEN 'released' THEN CASE WHEN p_payload->>'hasFeedback'='true'
          THEN 'Grade and feedback released' ELSE 'Grade released' END
        END
      END
  END
$$;
