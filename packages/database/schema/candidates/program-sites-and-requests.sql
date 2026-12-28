-- Program sites that can change, files on reopened work, seat limits by grade,
-- an application checklist, requests about a learner, and lesson content.

-- ---------------------------------------------------------------------------
-- 1. Where an offered program runs.
-- ---------------------------------------------------------------------------

-- Sites with a class session that is on record or still to come. The daily
-- attendance of those sessions is read through the recorded sites, so a site
-- in use here stays on the list.
CREATE FUNCTION becomuna_auth.deployment_sites_in_use(p_deployment uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT DISTINCT sp.site_id
    FROM classes c
    JOIN class_sessions cs ON cs.class_id = c.id AND cs.state <> 'cancelled'
    JOIN resource_reservations rr ON rr.event_id = cs.event_id
     AND (rr.state = 'confirmed' OR (rr.state = 'released' AND cs.state = 'completed'))
    JOIN spaces sp ON sp.id = rr.space_id
   WHERE c.deployment_id = p_deployment
$$;
REVOKE ALL ON FUNCTION becomuna_auth.deployment_sites_in_use(uuid) FROM PUBLIC, becomuna_app;

-- Every site the operation runs, and whether it delivers this program. For
-- whoever may offer the program.
CREATE FUNCTION becomuna_auth.deployment_site_choices(p_deployment uuid)
RETURNS TABLE (site_id uuid, name text, delivers boolean, recorded boolean, in_use boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT s.id, s.name,
         s.id IN (SELECT becomuna_auth.delivery_sites(d.id)),
         EXISTS (SELECT 1 FROM deployment_sites ds WHERE ds.deployment_id = d.id AND ds.site_id = s.id),
         s.id IN (SELECT becomuna_auth.deployment_sites_in_use(d.id))
    FROM deployments d
    JOIN sites s ON EXISTS (
        SELECT 1 FROM deployment_sites ds WHERE ds.deployment_id = d.id AND ds.site_id = s.id)
      OR (s.status = 'active' AND EXISTS (
        SELECT 1 FROM operation_sites os WHERE os.operation_id = d.operation_id AND os.site_id = s.id
           AND os.valid_from <= now() AND (os.valid_to IS NULL OR os.valid_to > now())))
   WHERE d.id = p_deployment
     AND becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'write_catalog')
   ORDER BY s.name, s.id
$$;

-- Replaces the recorded sites of a program that is already offered.
CREATE FUNCTION becomuna_auth.replace_delivery_sites(
  p_session uuid, p_digest text, p_deployment uuid, p_sites uuid[]
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_operation uuid; v_state text; v_sites uuid[];
BEGIN
  SELECT d.operation_id, d.state INTO v_operation, v_state FROM deployments d WHERE d.id = p_deployment FOR UPDATE;
  IF v_operation IS NULL THEN
    RAISE EXCEPTION 'offering is not available' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_operation_actor(p_session, p_digest, v_operation, p_deployment, NULL, 'write_catalog');
  IF v_state NOT IN ('planned', 'active') THEN
    RAISE EXCEPTION 'this program has ended' USING ERRCODE = 'check_violation';
  END IF;
  SELECT array_agg(DISTINCT x ORDER BY x) INTO v_sites FROM unnest(p_sites) x WHERE x IS NOT NULL;
  IF v_sites IS NULL OR cardinality(v_sites) > 50 OR EXISTS (
    SELECT 1 FROM unnest(v_sites) x
     WHERE NOT EXISTS (SELECT 1 FROM deployment_sites ds WHERE ds.deployment_id = p_deployment AND ds.site_id = x)
       AND NOT EXISTS (
         SELECT 1 FROM operation_sites os JOIN sites s ON s.id = os.site_id AND s.status = 'active'
          WHERE os.operation_id = v_operation AND os.site_id = x
            AND os.valid_from <= now() AND (os.valid_to IS NULL OR os.valid_to > now()))
  ) THEN
    RAISE EXCEPTION 'choose sites this operation runs' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM becomuna_auth.deployment_sites_in_use(p_deployment) used(site_id)
              WHERE used.site_id <> ALL (v_sites)) THEN
    RAISE EXCEPTION 'classes of this program meet at a site you left out' USING ERRCODE = 'check_violation';
  END IF;
  DELETE FROM deployment_sites ds WHERE ds.deployment_id = p_deployment AND ds.site_id <> ALL (v_sites);
  INSERT INTO deployment_sites (id, deployment_id, site_id)
  SELECT gen_random_uuid(), p_deployment, x FROM unnest(v_sites) x
  ON CONFLICT (deployment_id, site_id) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.deployment_site_choices(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.replace_delivery_sites(uuid, text, uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.deployment_site_choices(uuid),
  becomuna_auth.replace_delivery_sites(uuid, text, uuid, uuid[]) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 2. A file with work the teacher asked for again. As before, and also past
-- the due time while the teacher holds the assignment open for this learner.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.require_file_upload_actor(
  p_session uuid, p_digest text, p_operation uuid, p_recipient uuid,
  p_assignment_revision uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_class uuid;
BEGIN
  IF p_assignment_revision IS NOT NULL THEN
    IF p_recipient IS NOT NULL THEN
      RAISE EXCEPTION 'ambiguous upload purpose' USING ERRCODE='check_violation';
    END IF;
    SELECT a.class_id INTO v_class
      FROM assignment_revisions av JOIN assignments a ON a.id=av.assignment_id
      JOIN classes c ON c.id=a.class_id JOIN deployments d ON d.id=c.deployment_id
      JOIN operations op ON op.id=d.operation_id
      WHERE av.id=p_assignment_revision AND d.operation_id=p_operation
        AND op.status='active' AND a.state='draft' AND av.published_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM assignment_revisions newer
          WHERE newer.assignment_id=a.id AND newer.revision>av.revision);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'assignment upload not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    RETURN becomuna_auth.require_learning_staff(p_session,p_digest,v_class);
  END IF;
  IF p_recipient IS NULL THEN
    RETURN becomuna_auth.require_operation_actor(
      p_session,p_digest,p_operation,NULL,NULL,'write_catalog'
    );
  END IF;
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  IF NOT EXISTS (
    SELECT 1 FROM assignment_recipients ar
    JOIN class_enrollments ce ON ce.id=ar.class_enrollment_id
    JOIN assignment_revisions av ON av.id=ar.assignment_revision_id
    JOIN assignments a ON a.id=av.assignment_id
    JOIN operations op ON op.id=ce.operation_id
    WHERE ar.id=p_recipient AND ce.person_id=v_actor
      AND ce.operation_id=p_operation AND op.status='active'
      AND ce.state='active' AND ce.starts_at<=now()
      AND (ce.ends_at IS NULL OR ce.ends_at>now())
      AND a.class_id=ce.class_id AND a.state='published'
      AND av.published_at<=now()
      AND (av.due_at IS NULL OR av.due_at>=now()
        OR becomuna_auth.open_reopening(ar.id) IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'submission upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN v_actor;
END $$;

-- The operation that keeps the files of an assignment, for a learner in it.
CREATE FUNCTION becomuna_auth.my_assignment_operation(p_assignment uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT ce.operation_id FROM assignments a
    JOIN class_enrollments ce ON ce.class_id = a.class_id AND ce.person_id = becomuna_auth.actor()
   WHERE a.id = p_assignment AND ce.state = 'active' ORDER BY ce.starts_at DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_assignment_operation(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_assignment_operation(uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 3. Seats by grade or level. An offer uses a seat until it is declined,
-- withdrawn or expires, or the learner leaves the program.
-- ---------------------------------------------------------------------------

CREATE TABLE public.admission_level_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deployment_id uuid NOT NULL REFERENCES public.deployments(id),
  position integer NOT NULL,
  level text NOT NULL,
  seats integer NOT NULL,
  set_by uuid NOT NULL REFERENCES public.persons(id),
  set_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT admission_level_limits_position_key UNIQUE (deployment_id, position),
  CONSTRAINT admission_level_limits_level_check CHECK (level = btrim(level) AND length(level) BETWEEN 1 AND 80),
  CONSTRAINT admission_level_limits_seats_check CHECK (seats BETWEEN 0 AND 100000)
);
CREATE UNIQUE INDEX admission_level_limits_level_key ON public.admission_level_limits (deployment_id, lower(level));
CREATE INDEX admission_level_limits_set_by_idx ON public.admission_level_limits(set_by);
ALTER TABLE public.admission_level_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admission_level_limits FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.admission_level_seats_taken(p_deployment uuid, p_level text) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT count(DISTINCT a.person_id)::integer
    FROM applications a
    JOIN application_details x ON x.application_id = a.id AND lower(btrim(x.year_level)) = lower(btrim(p_level))
    JOIN admission_decisions ad ON ad.application_id = a.id AND ad.decision = 'admit'
    JOIN admission_offers o ON o.decision_id = ad.id
   WHERE a.deployment_id = p_deployment
     AND (o.state = 'accepted' OR (o.state = 'pending' AND (o.expires_at IS NULL OR o.expires_at > now())))
     AND NOT EXISTS (
       SELECT 1 FROM enrollments e WHERE e.admission_offer_id = o.id
          AND e.state IN ('withdrawn', 'transferred', 'cancelled'))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.admission_level_seats_taken(uuid, text) FROM PUBLIC, becomuna_app;

-- For enrollment staff: each limit, the seats used, and who still waits.
CREATE FUNCTION becomuna_auth.admission_level_limits_readback(p_deployment uuid)
RETURNS TABLE (level text, seats integer, taken integer, waiting integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT l.level, l.seats, becomuna_auth.admission_level_seats_taken(l.deployment_id, l.level),
         (SELECT count(*)::integer FROM applications a
            JOIN application_details x ON x.application_id = a.id AND lower(btrim(x.year_level)) = lower(l.level)
           WHERE a.deployment_id = l.deployment_id AND a.state IN ('submitted', 'under_review'))
    FROM admission_level_limits l JOIN deployments d ON d.id = l.deployment_id
   WHERE l.deployment_id = p_deployment
     AND becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'write_enrollment')
   ORDER BY l.position
$$;

CREATE FUNCTION becomuna_auth.may_set_admission_levels(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT COALESCE((SELECT becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'write_enrollment')
                     FROM deployments d WHERE d.id = p_deployment), false)
$$;

-- The levels an applicant can choose, without the numbers.
CREATE FUNCTION becomuna_auth.application_levels(p_application uuid) RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT l.level FROM becomuna_auth.application_access(p_application) acc
    JOIN admission_level_limits l ON l.deployment_id = acc.deployment_id ORDER BY l.position
$$;

-- Replaces the whole list. A lower number never takes back an offer: it only
-- stops new ones.
CREATE FUNCTION becomuna_auth.set_admission_level_limits(
  p_session uuid, p_digest text, p_deployment uuid, p_levels text[], p_seats integer[]
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_operation uuid; v_actor uuid;
BEGIN
  SELECT d.operation_id INTO v_operation FROM deployments d WHERE d.id = p_deployment;
  IF v_operation IS NULL THEN
    RAISE EXCEPTION 'program access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, v_operation, p_deployment, NULL, 'write_enrollment');
  IF p_levels IS NULL OR p_seats IS NULL OR cardinality(p_levels) <> cardinality(p_seats) OR cardinality(p_levels) > 60
     OR (SELECT count(DISTINCT lower(btrim(x))) FROM unnest(p_levels) x) <> cardinality(p_levels) THEN
    RAISE EXCEPTION 'list each grade or level once' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('admission-levels:' || p_deployment::text, 0));
  DELETE FROM admission_level_limits WHERE deployment_id = p_deployment;
  INSERT INTO admission_level_limits (deployment_id, position, level, seats, set_by)
  SELECT p_deployment, x.n, btrim(x.level), x.seats, v_actor
    FROM unnest(p_levels, p_seats) WITH ORDINALITY x(level, seats, n);
END $$;

CREATE FUNCTION becomuna_auth.enforce_admission_level_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_deployment uuid; v_level text; v_seats integer;
BEGIN
  SELECT a.deployment_id, l.level, l.seats INTO v_deployment, v_level, v_seats
    FROM admission_decisions ad
    JOIN applications a ON a.id = ad.application_id
    JOIN application_details x ON x.application_id = a.id
    JOIN admission_level_limits l ON l.deployment_id = a.deployment_id AND lower(l.level) = lower(btrim(x.year_level))
   WHERE ad.id = NEW.decision_id;
  IF v_seats IS NULL THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('admission-levels:' || v_deployment::text, 0));
  -- A repeated command finds its own offer and takes no second seat.
  IF EXISTS (SELECT 1 FROM admission_offers o WHERE o.id = NEW.id) THEN RETURN NEW; END IF;
  SELECT l.seats INTO v_seats FROM admission_level_limits l
   WHERE l.deployment_id = v_deployment AND lower(l.level) = lower(v_level);
  IF v_seats IS NOT NULL AND becomuna_auth.admission_level_seats_taken(v_deployment, v_level) >= v_seats THEN
    RAISE EXCEPTION 'no seats are left for this grade or level' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.enforce_admission_level_limit() FROM PUBLIC, becomuna_app;
CREATE TRIGGER admission_offer_level_limit BEFORE INSERT ON public.admission_offers
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.enforce_admission_level_limit();

REVOKE ALL ON FUNCTION becomuna_auth.admission_level_limits_readback(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.may_set_admission_levels(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.application_levels(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_admission_level_limits(uuid, text, uuid, text[], integer[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.admission_level_limits_readback(uuid),
  becomuna_auth.may_set_admission_levels(uuid),
  becomuna_auth.application_levels(uuid),
  becomuna_auth.set_admission_level_limits(uuid, text, uuid, text[], integer[]) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 4. What is left before the learner starts, read from the records themselves.
-- 'todo' is for the family, 'waiting' for the school, 'done' for neither.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.application_checklist(p_application uuid)
RETURNS TABLE (item text, status text, open_count integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH app AS (
    SELECT acc.*, offer.id AS offer_id, offer.state AS offer_state, offer.expires_at, latest.decision
      FROM becomuna_auth.application_access(p_application) acc
      LEFT JOIN LATERAL (
        SELECT ad.id, ad.decision FROM admission_decisions ad WHERE ad.application_id = acc.application_id
         ORDER BY ad.decided_at DESC, ad.id DESC LIMIT 1) latest ON true
      LEFT JOIN LATERAL (
        SELECT o.* FROM admission_offers o WHERE o.decision_id = latest.id ORDER BY o.created_at DESC LIMIT 1) offer ON true
  ), facts AS (
    SELECT app.*,
      EXISTS (SELECT 1 FROM person_operation_profiles f WHERE f.person_id = app.person_id
                 AND f.operation_id = app.operation_id AND f.birth_date IS NOT NULL) AS has_birth_date,
      EXISTS (SELECT 1 FROM application_details x WHERE x.application_id = app.application_id
                 AND x.signed_at IS NOT NULL) AS signed,
      (SELECT count(*)::integer FROM application_documents x WHERE x.application_id = app.application_id
          AND x.removed_at IS NULL AND x.review_state = 'rejected') AS rejected,
      (SELECT count(*)::integer FROM application_documents x WHERE x.application_id = app.application_id
          AND x.removed_at IS NULL AND x.scanned_at IS NOT NULL AND x.review_state = 'pending') AS unreviewed,
      (SELECT count(*)::integer FROM admission_application_review_items i WHERE i.application_id = app.application_id
          AND i.item_kind = 'information_request' AND i.state = 'open') AS questions,
      (SELECT count(*)::integer FROM admission_offer_conditions c WHERE c.offer_id = app.offer_id AND c.state = 'open') AS conditions,
      EXISTS (SELECT 1 FROM class_enrollments ce WHERE ce.person_id = app.person_id
                 AND ce.deployment_id = app.deployment_id AND ce.state IN ('pending', 'active')) AS has_class
      FROM app
  )
  SELECT line.item, line.status, line.open_count
    FROM facts f CROSS JOIN LATERAL (VALUES
      (1, 'birth_date', CASE WHEN f.has_birth_date THEN 'done' ELSE 'todo' END, 0),
      (2, 'signature', CASE WHEN f.signed THEN 'done' WHEN f.state = 'draft' THEN 'todo' ELSE 'waiting' END, 0),
      (3, 'documents', CASE WHEN f.rejected > 0 THEN 'todo' WHEN f.unreviewed > 0 THEN 'waiting' ELSE 'done' END,
        CASE WHEN f.rejected > 0 THEN f.rejected ELSE f.unreviewed END),
      (4, 'submission', CASE WHEN f.state = 'draft' THEN 'todo' ELSE 'done' END, 0),
      (5, 'information', CASE WHEN f.questions > 0 THEN 'todo' ELSE 'done' END, f.questions),
      (6, 'decision', CASE WHEN f.decision IN ('admit', 'deny') THEN 'done' ELSE 'waiting' END, 0),
      (7, 'conditions', CASE WHEN f.conditions > 0 THEN 'todo' WHEN f.offer_id IS NULL THEN 'waiting' ELSE 'done' END, f.conditions),
      (8, 'offer', CASE WHEN f.offer_state = 'accepted' THEN 'done'
          WHEN f.offer_state = 'pending' AND (f.expires_at IS NULL OR f.expires_at > now()) THEN 'todo' ELSE 'waiting' END, 0),
      (9, 'class', CASE WHEN f.has_class THEN 'done' WHEN f.offer_state = 'accepted' THEN 'todo' ELSE 'waiting' END, 0)
    ) line(n, item, status, open_count)
   WHERE f.state <> 'withdrawn' AND f.decision IS DISTINCT FROM 'deny'
   ORDER BY line.n
$$;
REVOKE ALL ON FUNCTION becomuna_auth.application_checklist(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.application_checklist(uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 5. Requests about a learner: look at a grade again, or correct a record.
-- An answer changes no grade and no record by itself. Staff make the change
-- where that record is kept, with its own history, and then answer.
-- ---------------------------------------------------------------------------

CREATE TABLE public.learner_requests (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL,
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  class_id uuid REFERENCES public.classes(id),
  gradebook_item_id uuid REFERENCES public.gradebook_items(id),
  record_field text,
  learner_id uuid NOT NULL REFERENCES public.persons(id),
  requested_by uuid NOT NULL REFERENCES public.persons(id),
  message text NOT NULL,
  state text NOT NULL DEFAULT 'open',
  reply text,
  answered_by uuid REFERENCES public.persons(id),
  answered_at timestamptz,
  withdrawn_at timestamptz,
  CONSTRAINT learner_requests_shape_check CHECK (
    (kind = 'grade_review' AND class_id IS NOT NULL AND record_field IS NULL)
    OR (kind = 'record_correction' AND class_id IS NULL AND gradebook_item_id IS NULL
        AND record_field IN ('name', 'birth_date', 'contact', 'address', 'guardian', 'other'))),
  CONSTRAINT learner_requests_lengths CHECK (length(message) BETWEEN 1 AND 2000 AND length(reply) BETWEEN 1 AND 2000),
  CONSTRAINT learner_requests_state_check CHECK (
    state IN ('open', 'changed', 'unchanged', 'withdrawn')
    AND (state IN ('changed', 'unchanged')) = (answered_at IS NOT NULL)
    AND num_nonnulls(reply, answered_by, answered_at) IN (0, 3)
    AND (state = 'withdrawn') = (withdrawn_at IS NOT NULL))
);
CREATE INDEX learner_requests_class_idx ON public.learner_requests(class_id);
CREATE INDEX learner_requests_operation_idx ON public.learner_requests(operation_id, kind, state);
CREATE INDEX learner_requests_item_idx ON public.learner_requests(gradebook_item_id);
CREATE INDEX learner_requests_learner_idx ON public.learner_requests(learner_id);
CREATE INDEX learner_requests_requested_by_idx ON public.learner_requests(requested_by);
CREATE INDEX learner_requests_answered_by_idx ON public.learner_requests(answered_by);
ALTER TABLE public.learner_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.learner_requests FROM PUBLIC, becomuna_app;

-- The learner, or a guardian who may see their grades or act on their
-- enrollment. Never staff access on its own.
CREATE FUNCTION becomuna_auth.may_request_for_learner(p_kind text, p_learner uuid, p_operation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT COALESCE(becomuna_auth.actor() IS NOT NULL AND CASE p_kind
    WHEN 'grade_review' THEN p_learner = becomuna_auth.actor()
      OR becomuna_auth.can_guardian_read_gradebook(p_learner, p_operation)
    WHEN 'record_correction' THEN becomuna_auth.actor_is_self_or_enrollment_guardian(p_learner)
    ELSE false END, false)
$$;

CREATE FUNCTION becomuna_auth.may_answer_learner_request(p_kind text, p_operation uuid, p_class uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT COALESCE(CASE p_kind
    WHEN 'grade_review' THEN becomuna_auth.is_class_grader(p_class)
      AND (SELECT becomuna_auth.has_role_permission(d.operation_id, d.id, c.id, 'write_gradebook')
             FROM classes c JOIN deployments d ON d.id = c.deployment_id WHERE c.id = p_class)
    WHEN 'record_correction' THEN becomuna_auth.has_role_permission(p_operation, NULL, NULL, 'write_enrollment')
    ELSE false END, false)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.may_request_for_learner(text, uuid, uuid) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.may_answer_learner_request(text, uuid, uuid) FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.send_learner_request(
  p_session uuid, p_digest text, p_request uuid, p_kind text, p_learner uuid,
  p_class uuid, p_item uuid, p_operation uuid, p_field text, p_message text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_operation uuid := p_operation;
  v_message text := btrim(p_message);
  existing learner_requests%ROWTYPE;
BEGIN
  IF p_kind = 'grade_review' THEN
    SELECT ce.operation_id INTO v_operation FROM class_enrollments ce
     WHERE ce.class_id = p_class AND ce.person_id = p_learner AND ce.state IN ('active', 'completed')
     ORDER BY ce.starts_at DESC LIMIT 1;
  ELSIF NOT EXISTS (
    SELECT 1 FROM person_operation_profiles f WHERE f.person_id = p_learner AND f.operation_id = p_operation) THEN
    v_operation := NULL;
  END IF;
  IF v_operation IS NULL OR NOT becomuna_auth.may_request_for_learner(p_kind, p_learner, v_operation) THEN
    RAISE EXCEPTION 'request not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Only an item whose result was released to this learner can be named.
  IF p_request IS NULL OR v_message IS NULL OR length(v_message) NOT BETWEEN 1 AND 2000
     OR (p_item IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM gradebook_items gi
         JOIN evaluations e ON e.item_id = gi.id
         JOIN class_enrollments ce ON ce.id = e.class_enrollment_id AND ce.person_id = p_learner
         JOIN evaluation_revisions v ON v.evaluation_id = e.id AND v.released_at <= now()
        WHERE gi.id = p_item AND gi.class_id = p_class)) THEN
    RAISE EXCEPTION 'request is not valid' USING ERRCODE = 'check_violation';
  END IF;
  -- One open request for each grade or kind of detail.
  PERFORM pg_advisory_xact_lock(hashtextextended('learner-requests:' || p_learner::text, 0));
  IF EXISTS (
    SELECT 1 FROM learner_requests r
     WHERE r.id <> p_request AND r.state = 'open' AND r.learner_id = p_learner AND r.operation_id = v_operation
       AND r.kind = p_kind AND r.class_id IS NOT DISTINCT FROM p_class
       AND r.gradebook_item_id IS NOT DISTINCT FROM p_item AND r.record_field IS NOT DISTINCT FROM p_field) THEN
    RAISE EXCEPTION 'a request about this is already open' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO learner_requests (id, kind, operation_id, class_id, gradebook_item_id, record_field, learner_id, requested_by, message)
  VALUES (p_request, p_kind, v_operation, p_class, p_item, p_field, p_learner, v_actor, v_message)
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO existing FROM learner_requests r WHERE r.id = p_request;
  IF existing.kind IS DISTINCT FROM p_kind OR existing.learner_id IS DISTINCT FROM p_learner
     OR existing.class_id IS DISTINCT FROM p_class OR existing.gradebook_item_id IS DISTINCT FROM p_item
     OR existing.operation_id IS DISTINCT FROM v_operation OR existing.record_field IS DISTINCT FROM p_field
     OR existing.requested_by IS DISTINCT FROM v_actor OR existing.message IS DISTINCT FROM v_message THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN p_request;
END $$;

CREATE FUNCTION becomuna_auth.withdraw_learner_request(p_session uuid, p_digest text, p_request uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  r learner_requests%ROWTYPE;
BEGIN
  SELECT * INTO r FROM learner_requests x WHERE x.id = p_request FOR UPDATE;
  IF r.id IS NULL OR r.requested_by <> v_actor THEN
    RAISE EXCEPTION 'request not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF r.state IN ('changed', 'unchanged') THEN
    RAISE EXCEPTION 'this request was already answered' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE learner_requests x SET state = 'withdrawn', withdrawn_at = clock_timestamp()
   WHERE x.id = p_request AND x.state = 'open';
  RETURN p_request;
END $$;

-- Nobody answers a request they sent or could have sent.
CREATE FUNCTION becomuna_auth.answer_learner_request(
  p_session uuid, p_digest text, p_request uuid, p_state text, p_reply text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_reply text := btrim(p_reply);
  r learner_requests%ROWTYPE;
BEGIN
  SELECT * INTO r FROM learner_requests x WHERE x.id = p_request FOR UPDATE;
  IF r.id IS NULL OR r.requested_by = v_actor OR r.learner_id = v_actor
     OR NOT becomuna_auth.may_answer_learner_request(r.kind, r.operation_id, r.class_id)
     OR becomuna_auth.may_request_for_learner(r.kind, r.learner_id, r.operation_id) THEN
    RAISE EXCEPTION 'request not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_state IS NULL OR p_state NOT IN ('changed', 'unchanged')
     OR v_reply IS NULL OR length(v_reply) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'answer is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF r.state = p_state AND r.reply = v_reply AND r.answered_by = v_actor THEN RETURN p_request; END IF;
  IF r.state <> 'open' THEN
    RAISE EXCEPTION 'this request is closed' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE learner_requests x SET state = p_state, reply = v_reply, answered_by = v_actor, answered_at = clock_timestamp()
   WHERE x.id = p_request;
  RETURN p_request;
END $$;

-- One class or operation for staff, one learner for the family. Open first.
CREATE FUNCTION becomuna_auth.learner_requests_readback(
  p_class uuid, p_operation uuid, p_learner uuid, p_limit integer
) RETURNS TABLE (
  request_id uuid, kind text, class_id uuid, class_title text, item_id uuid, item_title text, record_field text,
  learner_id uuid, learner_name text, requested_by_name text, message text, state text, reply text,
  created_at timestamptz, answered_at timestamptz, may_answer boolean, may_withdraw boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT r.id, r.kind, r.class_id, c.title, r.gradebook_item_id, gi.title, r.record_field,
         r.learner_id, l.given_name || ' ' || l.family_name, q.given_name || ' ' || q.family_name,
         r.message, r.state, r.reply, r.created_at, r.answered_at,
         r.state = 'open' AND a.answers AND NOT a.asks AND r.requested_by <> becomuna_auth.actor(),
         r.state = 'open' AND r.requested_by = becomuna_auth.actor()
    FROM learner_requests r
    JOIN persons l ON l.id = r.learner_id
    JOIN persons q ON q.id = r.requested_by
    LEFT JOIN classes c ON c.id = r.class_id
    LEFT JOIN gradebook_items gi ON gi.id = r.gradebook_item_id
    CROSS JOIN LATERAL (SELECT
      becomuna_auth.may_answer_learner_request(r.kind, r.operation_id, r.class_id) AS answers,
      becomuna_auth.may_request_for_learner(r.kind, r.learner_id, r.operation_id) AS asks) a
   WHERE num_nonnulls(p_class, p_operation, p_learner) >= 1
     AND (p_class IS NULL OR r.class_id = p_class)
     AND (p_operation IS NULL OR (r.operation_id = p_operation AND r.kind = 'record_correction'))
     AND (p_learner IS NULL OR r.learner_id = p_learner)
     AND (a.answers OR a.asks)
   ORDER BY (r.state = 'open') DESC, r.created_at DESC, r.id
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200)
$$;

-- The schools that hold a record of this learner, so a request reaches one.
CREATE FUNCTION becomuna_auth.learner_record_holders(p_learner uuid)
RETURNS TABLE (operation_id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT DISTINCT op.id, op.name FROM person_operation_profiles f
    JOIN operations op ON op.id = f.operation_id AND op.status = 'active'
   WHERE f.person_id = p_learner AND becomuna_auth.may_request_for_learner('record_correction', p_learner, op.id)
   ORDER BY op.name, op.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.learner_record_holders(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.learner_record_holders(uuid) TO becomuna_app;

REVOKE ALL ON FUNCTION becomuna_auth.send_learner_request(uuid, text, uuid, text, uuid, uuid, uuid, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.withdraw_learner_request(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.answer_learner_request(uuid, text, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.learner_requests_readback(uuid, uuid, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.send_learner_request(uuid, text, uuid, text, uuid, uuid, uuid, uuid, text, text),
  becomuna_auth.withdraw_learner_request(uuid, text, uuid),
  becomuna_auth.answer_learner_request(uuid, text, uuid, text, text),
  becomuna_auth.learner_requests_readback(uuid, uuid, uuid, integer) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 6. What a lesson says: instructions the learner reads, and a guide only
-- teachers read. Written while the course version is a draft that nobody has
-- approved, so what was approved is what is published.
-- ---------------------------------------------------------------------------

CREATE TABLE public.lesson_teacher_guides (
  lesson_id uuid PRIMARY KEY REFERENCES public.lessons(id),
  body text NOT NULL,
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lesson_teacher_guides_body_check CHECK (length(body) BETWEEN 1 AND 20000)
);
CREATE INDEX lesson_teacher_guides_updated_by_idx ON public.lesson_teacher_guides(updated_by);
ALTER TABLE public.lesson_teacher_guides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lesson_teacher_guides FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.may_write_course(p_course_version uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM course_versions cv JOIN courses c ON c.id = cv.course_id
      JOIN operations op ON op.operator_id = c.publisher_id AND op.status = 'active'
     WHERE cv.id = p_course_version AND becomuna_auth.has_role_permission(op.id, NULL, NULL, 'write_catalog'))
$$;
CREATE FUNCTION becomuna_auth.course_version_editable(p_course_version uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM course_versions cv WHERE cv.id = p_course_version AND cv.state = 'draft')
     AND COALESCE((SELECT r.decision FROM publication_review_decisions r WHERE r.course_version_id = p_course_version
                    ORDER BY r.decided_at DESC, r.id DESC LIMIT 1), 'none') <> 'approved'
$$;
REVOKE ALL ON FUNCTION becomuna_auth.may_write_course(uuid) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.course_version_editable(uuid) FROM PUBLIC, becomuna_app;

-- For whoever writes the course, and for current staff of a class that uses it.
CREATE FUNCTION becomuna_auth.course_lesson_content(p_course_version uuid)
RETURNS TABLE (
  unit_title text, lesson_id uuid, lesson_title text, teacher_guide text,
  activity_id uuid, activity_title text, activity_kind text, instructions text, editable boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT u.title, l.id, l.title, g.body, a.id, a.title, a.kind,
         CASE WHEN jsonb_typeof(a.configuration) = 'object' THEN a.configuration->>'instructions' END,
         access.writes AND becomuna_auth.course_version_editable(p_course_version)
    FROM (SELECT becomuna_auth.may_write_course(p_course_version) AS writes) access
    JOIN course_units u ON u.course_version_id = p_course_version
    JOIN lessons l ON l.unit_id = u.id
    LEFT JOIN lesson_teacher_guides g ON g.lesson_id = l.id
    LEFT JOIN activities a ON a.lesson_id = l.id
   WHERE access.writes OR EXISTS (
     SELECT 1 FROM course_adoptions ca
       JOIN class_curriculum_adoptions cca ON cca.adoption_id = ca.id
        AND cca.valid_from <= now() AND (cca.valid_to IS NULL OR cca.valid_to > now())
       JOIN class_staff_assignments s ON s.class_id = cca.class_id AND s.person_id = becomuna_auth.actor()
        AND s.valid_from <= now() AND (s.valid_to IS NULL OR s.valid_to > now())
      WHERE ca.course_version_id = p_course_version
        AND ca.valid_from <= now() AND (ca.valid_to IS NULL OR ca.valid_to > now()))
   ORDER BY u.position, l.position, a.position
$$;

CREATE FUNCTION becomuna_auth.write_lesson_content(
  p_session uuid, p_digest text, p_lesson uuid, p_guide text, p_activities uuid[], p_instructions text[]
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_version uuid;
  v_guide text := NULLIF(btrim(p_guide), '');
BEGIN
  SELECT u.course_version_id INTO v_version FROM lessons l JOIN course_units u ON u.id = l.unit_id WHERE l.id = p_lesson;
  IF v_version IS NULL OR NOT becomuna_auth.may_write_course(v_version) THEN
    RAISE EXCEPTION 'course access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM course_versions cv WHERE cv.id = v_version FOR UPDATE;
  IF NOT becomuna_auth.course_version_editable(v_version) THEN
    RAISE EXCEPTION 'an approved or published course cannot change' USING ERRCODE = 'check_violation';
  END IF;
  IF p_activities IS NULL OR p_instructions IS NULL OR cardinality(p_activities) <> cardinality(p_instructions)
     OR EXISTS (SELECT 1 FROM unnest(p_instructions) x WHERE length(x) > 20000)
     OR EXISTS (SELECT 1 FROM unnest(p_activities) x
                 WHERE NOT EXISTS (SELECT 1 FROM activities a WHERE a.id = x AND a.lesson_id = p_lesson)) THEN
    RAISE EXCEPTION 'lesson content is not valid' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE activities a
     SET configuration = CASE WHEN NULLIF(btrim(x.body), '') IS NULL THEN a.configuration - 'instructions'
                              ELSE a.configuration || jsonb_build_object('instructions', btrim(x.body)) END
    FROM unnest(p_activities, p_instructions) x(id, body)
   WHERE a.id = x.id AND a.lesson_id = p_lesson AND jsonb_typeof(a.configuration) = 'object';
  IF v_guide IS NULL THEN
    DELETE FROM lesson_teacher_guides g WHERE g.lesson_id = p_lesson;
  ELSE
    INSERT INTO lesson_teacher_guides (lesson_id, body, updated_by) VALUES (p_lesson, v_guide, v_actor)
    ON CONFLICT (lesson_id) DO UPDATE SET body = EXCLUDED.body, updated_by = EXCLUDED.updated_by, updated_at = now();
  END IF;
  RETURN p_lesson;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.course_lesson_content(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.write_lesson_content(uuid, text, uuid, text, uuid[], text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.course_lesson_content(uuid),
  becomuna_auth.write_lesson_content(uuid, text, uuid, text, uuid[], text[]) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 7. Captions for the video a class is watching: the WebVTT file of the same
-- activity or, when the lesson has one video, of the same lesson. Whoever may
-- play the video may read its captions, and nothing else.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.instruction_video_captions(p_activity uuid, p_video uuid)
RETURNS TABLE (upload_id uuid, organization_id uuid, content_type text, byte_size integer, sha256 text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT f.id, f.organization_id, f.content_type, f.byte_size, f.sha256
    FROM activities a
    JOIN activities near ON near.lesson_id = a.lesson_id
    JOIN activity_assets aa ON aa.activity_id = near.id
    JOIN assets caption ON caption.id = aa.asset_id AND caption.mime_type = 'text/vtt'
    JOIN assets video ON video.id = p_video AND video.owner_id = caption.owner_id
    JOIN file_upload_intents f ON f.activated_asset_id = caption.id AND f.state = 'verified'
     AND f.organization_id = caption.owner_id AND f.sha256 = caption.digest AND f.content_type = 'text/vtt'
     AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL
   WHERE a.id = p_activity
     AND EXISTS (
       SELECT 1 FROM content_manifest_items vi
         JOIN content_manifest_items ci ON ci.manifest_id = vi.manifest_id AND ci.asset_id = caption.id
          AND ci.digest = caption.digest
         JOIN asset_rights_grants r ON r.id = ci.rights_grant_id AND r.revoked_at IS NULL
          AND r.valid_from <= now() AND (r.valid_to IS NULL OR r.valid_to > now())
        WHERE vi.asset_id = p_video
          AND NOT EXISTS (SELECT 1 FROM content_withdrawals w WHERE w.manifest_id = vi.manifest_id
             AND w.effective_at <= now() AND (w.item_id IS NULL OR w.item_id = ci.id)))
     AND (near.id = a.id OR 1 = (
       SELECT count(DISTINCT va.asset_id) FROM activities x
         JOIN activity_assets va ON va.activity_id = x.id
         JOIN assets v ON v.id = va.asset_id AND v.mime_type LIKE 'video/%'
        WHERE x.lesson_id = a.lesson_id))
   ORDER BY (near.id = a.id) DESC, aa.position, f.id LIMIT 1
$$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_video_captions(uuid, uuid) FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.instruction_classroom_captions(p_run uuid, p_video uuid)
RETURNS TABLE (upload_id uuid, organization_id uuid, content_type text, byte_size integer, sha256 text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT c.* FROM becomuna_auth.instruction_classroom_media(p_run, p_video) m
    CROSS JOIN LATERAL becomuna_auth.instruction_video_captions(m.activity_id, m.asset_id) c
$$;
CREATE FUNCTION becomuna_auth.instruction_presentation_captions(p_run uuid, p_pairing_digest text, p_video uuid)
RETURNS TABLE (upload_id uuid, organization_id uuid, content_type text, byte_size integer, sha256 text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT c.* FROM becomuna_auth.instruction_classroom_presentation_media(p_run, p_pairing_digest, p_video) m
    CROSS JOIN LATERAL becomuna_auth.instruction_video_captions(m.activity_id, m.asset_id) c
$$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_classroom_captions(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_presentation_captions(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_classroom_captions(uuid, uuid),
  becomuna_auth.instruction_presentation_captions(uuid, text, uuid) TO becomuna_app;
