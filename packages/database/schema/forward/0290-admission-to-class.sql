-- 0290-admission-to-class: what stood between an adult applicant and the first
-- day of class.
-- 1. A program that takes applications can be found and applied to, also when
--    it carries no credit and its classes are open to admitted people only.
-- 2. Admissions staff and an applicant can write to each other. An applicant
--    under 18 is written to through a guardian.
-- 3. An offer or an enrollment can be deferred to a later date.
-- 4. A free seat goes to the next person waiting, who is told. A seat nobody
--    takes in time goes to the person after them.
-- 5. How far applicants come, counted from the records.
-- One new table. Existing functions keep their signatures. No row is changed
-- when this is applied.

CREATE TABLE public.enrollment_deferrals (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  offer_id uuid REFERENCES public.admission_offers(id),
  enrollment_id uuid REFERENCES public.enrollments(id),
  return_on date NOT NULL,
  reason text NOT NULL,
  recorded_by uuid NOT NULL REFERENCES public.persons(id),
  classes_ended integer NOT NULL DEFAULT 0,
  ended_at timestamptz,
  ended_by uuid REFERENCES public.persons(id),
  CONSTRAINT enrollment_deferrals_one_subject CHECK (num_nonnulls(offer_id, enrollment_id) = 1),
  CONSTRAINT enrollment_deferrals_reason_check CHECK (reason = btrim(reason) AND char_length(reason) BETWEEN 1 AND 2000),
  CONSTRAINT enrollment_deferrals_classes_check CHECK (classes_ended >= 0),
  CONSTRAINT enrollment_deferrals_end_check CHECK (ended_at IS NOT NULL OR ended_by IS NULL)
);
COMMENT ON TABLE public.enrollment_deferrals IS 'An offer or enrollment put off to a later date';
CREATE UNIQUE INDEX enrollment_deferrals_open_offer ON public.enrollment_deferrals (offer_id) WHERE (ended_at IS NULL);
CREATE UNIQUE INDEX enrollment_deferrals_open_enrollment ON public.enrollment_deferrals (enrollment_id) WHERE (ended_at IS NULL);
CREATE INDEX enrollment_deferrals_offer_idx ON public.enrollment_deferrals (offer_id);
CREATE INDEX enrollment_deferrals_enrollment_idx ON public.enrollment_deferrals (enrollment_id);
CREATE INDEX enrollment_deferrals_recorded_by_idx ON public.enrollment_deferrals (recorded_by);
CREATE INDEX enrollment_deferrals_ended_by_idx ON public.enrollment_deferrals (ended_by);
ALTER TABLE public.enrollment_deferrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enrollment_deferrals FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 1. Finding and applying to a program
-- ---------------------------------------------------------------------------

-- The organization chose applications for this program, put its page live and
-- opened registration. Its classes may still be for admitted people only.
CREATE FUNCTION becomuna_auth.deployment_applications_open(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM deployments d
    JOIN operations op ON op.id = d.operation_id AND op.status = 'active'
    JOIN offering_versions ov ON ov.id = d.offering_version_id AND ov.state = 'published'
    JOIN offerings f ON f.id = ov.offering_id AND f.status = 'available'
    JOIN program_version_settings s ON s.program_version_id = ov.program_version_id AND s.admission = 'application'
    JOIN program_version_releases r ON r.program_version_id = ov.program_version_id
      AND r.page_live AND r.registration_open
    WHERE d.id = p_deployment AND d.state = 'active' AND (d.ends_at IS NULL OR d.ends_at > now()))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.can_see_deployment(p_deployment uuid) RETURNS boolean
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
      OR becomuna_auth.deployment_applications_open(d.id)
    )
  );
$$;

-- Whether people apply to this program: always for credit, otherwise when the
-- organization chose it. No row for someone who may not see the program.
-- Staff have not opened this published program, or closed it again. A program
-- that was never published through Program Studio has no such switch.
CREATE FUNCTION becomuna_auth.deployment_applications_closed(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM deployments d JOIN offering_versions ov ON ov.id = d.offering_version_id
    JOIN program_version_releases r ON r.program_version_id = ov.program_version_id AND NOT r.registration_open
    WHERE d.id = p_deployment)
$$;

-- What the program page tells a reader who can open it. An application sent
-- back with a question is answered at any time.
CREATE FUNCTION becomuna_auth.deployment_admission(p_deployment uuid)
RETURNS TABLE(takes_applications boolean, applications_open boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT rules.credit OR rules.chosen,
    d.state = 'active' AND (
      EXISTS (SELECT 1 FROM applications a WHERE a.deployment_id = d.id AND a.state = 'draft'
        AND a.submitted_at IS NOT NULL AND becomuna_auth.actor_is_self_or_enrollment_guardian(a.person_id))
      OR (NOT becomuna_auth.deployment_applications_closed(d.id) AND (rules.credit
        OR becomuna_auth.deployment_applications_open(d.id)
        OR (rules.chosen AND becomuna_auth.follows_application(d.id)))))
  FROM deployments d
  JOIN offering_versions ov ON ov.id = d.offering_version_id
  CROSS JOIN LATERAL (SELECT
    COALESCE((ov.configuration->>'creditEligible')::boolean, false) AS credit,
    EXISTS (SELECT 1 FROM program_version_settings s
      WHERE s.program_version_id = ov.program_version_id AND s.admission = 'application') AS chosen) rules
  WHERE d.id = p_deployment
    AND (becomuna_auth.can_see_deployment(d.id) OR becomuna_auth.follows_application(d.id))
$$;

-- Closed means closed: neither a new application nor a draft is accepted from
-- the applicant or their guardian. Enrollment staff may still send one for
-- somebody, and that is recorded.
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
    IF becomuna_auth.deployment_applications_closed(dep.id) THEN
      IF becomuna_auth.actor_is_self_or_enrollment_guardian(p_person) THEN
        RAISE EXCEPTION 'applications are closed' USING ERRCODE = 'check_violation';
      END IF;
      PERFORM becomuna_auth.office_audit(p_session, actor_id, 'application.started_after_closing', 'application', p_application, '{}'::jsonb);
    END IF;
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
  was_draft boolean;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO dep FROM deployments WHERE id = p_deployment AND state = 'active';
  IF dep.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id, p_person, dep.operation_id, dep.id, NULL) THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM applications WHERE id = p_application FOR UPDATE;
  IF NOT FOUND THEN
    IF becomuna_auth.deployment_applications_closed(dep.id) THEN
      IF becomuna_auth.actor_is_self_or_enrollment_guardian(p_person) THEN
        RAISE EXCEPTION 'applications are closed' USING ERRCODE = 'check_violation';
      END IF;
      PERFORM becomuna_auth.office_audit(p_session, actor_id, 'application.sent_after_closing', 'application', p_application, '{}'::jsonb);
    END IF;
    INSERT INTO applications (id, deployment_id, person_id, submitted_at, state)
    VALUES (p_application, dep.id, p_person, now(), 'submitted');
  ELSIF existing.deployment_id <> dep.id OR existing.person_id <> p_person THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  ELSIF existing.state = 'draft' THEN
    was_draft := true;
    IF existing.submitted_at IS NULL AND becomuna_auth.deployment_applications_closed(dep.id) THEN
      IF becomuna_auth.actor_is_self_or_enrollment_guardian(p_person) THEN
        RAISE EXCEPTION 'applications are closed' USING ERRCODE = 'check_violation';
      END IF;
      PERFORM becomuna_auth.office_audit(p_session, actor_id, 'application.sent_after_closing', 'application', p_application, '{}'::jsonb);
    END IF;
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

-- For registering in a class: whether its program takes applications, and the
-- offer this person accepted there. No row unless the reader may register them.
CREATE FUNCTION becomuna_auth.class_admission(p_class uuid, p_person uuid)
RETURNS TABLE(deployment_id uuid, takes_applications boolean, accepted_offer_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT d.id, a.takes_applications, (SELECT f.id FROM applications x
    JOIN admission_decisions y ON y.application_id = x.id JOIN admission_offers f ON f.decision_id = y.id
    WHERE x.person_id = p_person AND x.deployment_id = d.id AND f.state = 'accepted'
    ORDER BY f.created_at DESC, f.id DESC LIMIT 1)
  FROM classes c JOIN deployments d ON d.id = c.deployment_id
  CROSS JOIN LATERAL becomuna_auth.deployment_admission(d.id) a
  WHERE c.id = p_class AND becomuna_auth.actor() IS NOT NULL
    AND becomuna_auth.actor_is_self_or_enrollment_guardian(p_person)
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.class_registration(p_class uuid)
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
    -- Someone admitted chooses a class after applications close, too.
    OR becomuna_auth.follows_application(d.id)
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

CREATE OR REPLACE FUNCTION becomuna_auth.public_program_page(p_program uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object(
    'programId', p.id, 'title', p.title,
    'organizationName', o.name,
    'registrationOpen', r.registration_open,
    'offerings', CASE WHEN r.registration_open THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
          'deploymentId', x.id, 'organizationName', x.organization_name,
          'siteNames', x.site_names, 'startsAt', x.starts_at, 'endsAt', x.ends_at,
          'registrationClosesAt', x.closes_at,
          'takesApplications', x.takes_applications) ORDER BY x.starts_at NULLS LAST, x.organization_name, x.id)
        FROM (
          SELECT d.id, org.name AS organization_name, d.starts_at, d.ends_at, w.closes_at,
                 becomuna_auth.deployment_applications_open(d.id) AS takes_applications,
                 COALESCE((SELECT jsonb_agg(s.name ORDER BY s.name) FROM becomuna_auth.delivery_sites(d.id) ds(site_id)
                             JOIN sites s ON s.id = ds.site_id AND s.status = 'active'), '[]'::jsonb) AS site_names
            FROM offering_versions ov
            JOIN offerings f ON f.id = ov.offering_id AND f.status = 'available'
            JOIN deployments d ON d.offering_version_id = ov.id AND d.state = 'active'
             AND (d.ends_at IS NULL OR d.ends_at > now())
            JOIN operations op ON op.id = d.operation_id AND op.status = 'active'
            JOIN organizations org ON org.id = op.operator_id AND org.status = 'active'
            LEFT JOIN LATERAL (
              SELECT count(*) AS open_windows, CASE WHEN bool_or(c.closes_at IS NULL) THEN NULL ELSE max(c.closes_at) END AS closes_at
                FROM registration_windows c
               WHERE c.deployment_id = d.id AND c.state = 'open' AND c.audience = 'open'
                 AND c.opens_at <= now() AND (c.closes_at IS NULL OR c.closes_at > now())
              HAVING count(*) > 0
            ) w ON true
           WHERE ov.program_version_id = v.id AND ov.state = 'published'
             AND (w.open_windows > 0 OR becomuna_auth.deployment_applications_open(d.id))
           ORDER BY d.starts_at NULLS LAST, org.name, d.id LIMIT 50
        ) x), '[]'::jsonb) ELSE '[]'::jsonb END,
    'settings', becomuna_auth.program_settings_json(v.id) - 'review' - 'blueprintVersionId' - 'revision')
  FROM programs p
  JOIN program_versions v ON v.program_id = p.id AND v.state = 'published'
  JOIN program_version_releases r ON r.program_version_id = v.id AND r.page_live
  JOIN organizations o ON o.id = p.publisher_id
  WHERE p.id = p_program AND p.status = 'active'
  ORDER BY v.revision DESC LIMIT 1
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.website_open_offerings(
  p_organization uuid, p_operation uuid, p_site uuid, p_limit integer
) RETURNS TABLE(
  deployment_id uuid, title text, description text, credit_eligible boolean,
  starts_at timestamptz, ends_at timestamptz, registration_closes_at timestamptz,
  prices jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT d.id,o.title,pv.description,COALESCE((ov.configuration->>'creditEligible')::boolean,false),
  d.starts_at,d.ends_at,rw.closes_at,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('amount',pr.amount::text,'currency',pr.currency,'validTo',pr.valid_to)
     ORDER BY pr.amount,pr.id)
   FROM prices pr WHERE pr.offering_version_id=ov.id
     AND pr.valid_from<=now() AND (pr.valid_to IS NULL OR pr.valid_to>now())),'[]'::jsonb)
 FROM organizations org
 JOIN operations op ON op.operator_id=org.id AND op.status='active'
 JOIN deployments d ON d.operation_id=op.id AND d.state='active'
 JOIN offering_versions ov ON ov.id=d.offering_version_id AND ov.state='published'
 JOIN offerings o ON o.id=ov.offering_id AND o.status='available'
 JOIN programs pg ON pg.id=o.program_id AND pg.status='active'
 JOIN program_versions pv ON pv.id=ov.program_version_id
 LEFT JOIN LATERAL (
  SELECT count(*) AS open_windows, CASE WHEN bool_or(x.closes_at IS NULL) THEN NULL ELSE max(x.closes_at) END AS closes_at
  FROM registration_windows x
  WHERE x.deployment_id=d.id AND x.state='open' AND x.audience='open'
    AND x.opens_at<=now() AND (x.closes_at IS NULL OR x.closes_at>now())
  HAVING count(*)>0
 ) rw ON true
 WHERE org.id=p_organization AND org.status='active'
   AND (rw.open_windows>0 OR becomuna_auth.deployment_applications_open(d.id))
   AND (
     (p_operation IS NOT NULL AND op.id=p_operation)
     OR (p_operation IS NULL AND p_site IS NOT NULL AND EXISTS (
       SELECT 1 FROM operation_sites os
       WHERE os.site_id=p_site AND os.operation_id=op.id
         AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())
     ))
   )
 ORDER BY d.starts_at NULLS LAST,o.title,d.id
 LIMIT least(greatest(coalesce(p_limit,24),1),48)
$$;

-- The birth date an adult gave when creating their account counts here too.
CREATE OR REPLACE FUNCTION becomuna_auth.application_checklist(p_application uuid)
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
                 AND f.operation_id = app.operation_id AND f.birth_date IS NOT NULL)
        OR EXISTS (SELECT 1 FROM declared_birth_dates b WHERE b.person_id = app.person_id) AS has_birth_date,
      EXISTS (SELECT 1 FROM application_details x WHERE x.application_id = app.application_id
                 AND x.signed_at IS NOT NULL) AS signed,
      (SELECT count(*)::integer FROM application_documents x WHERE x.application_id = app.application_id
          AND x.removed_at IS NULL AND x.review_state = 'rejected') AS rejected,
      (SELECT count(*)::integer FROM application_documents x WHERE x.application_id = app.application_id
          AND x.removed_at IS NULL AND x.scanned_at IS NOT NULL AND x.review_state = 'pending') AS unreviewed,
      (SELECT count(*)::integer FROM admission_application_review_items i WHERE i.application_id = app.application_id
          AND i.item_kind = 'information_request' AND i.state = 'open') AS questions,
      (SELECT count(*)::integer FROM admission_offer_conditions c WHERE c.offer_id = app.offer_id AND c.state = 'open') AS conditions,
      COALESCE((SELECT x.references_required FROM admission_requirements x
          WHERE x.deployment_id = app.deployment_id), 0) AS refs_required,
      (SELECT count(*)::integer FROM application_references x WHERE x.application_id = app.application_id
          AND x.state = 'received') AS refs_received,
      (SELECT count(*)::integer FROM application_references x WHERE x.application_id = app.application_id
          AND x.state = 'requested') AS refs_asked,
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
      (10, 'references', CASE WHEN f.refs_received >= f.refs_required THEN 'done'
          WHEN f.refs_received + f.refs_asked >= f.refs_required THEN 'waiting' ELSE 'todo' END,
        greatest(0, f.refs_required - f.refs_received)),
      (4, 'submission', CASE WHEN f.state = 'draft' THEN 'todo' ELSE 'done' END, 0),
      (5, 'information', CASE WHEN f.questions > 0 THEN 'todo' ELSE 'done' END, f.questions),
      (6, 'decision', CASE WHEN f.decision IN ('admit', 'deny') THEN 'done' ELSE 'waiting' END, 0),
      (7, 'conditions', CASE WHEN f.conditions > 0 THEN 'todo' WHEN f.offer_id IS NULL THEN 'waiting' ELSE 'done' END, f.conditions),
      (8, 'offer', CASE WHEN f.offer_state = 'accepted' THEN 'done'
          WHEN f.offer_state = 'pending' AND (f.expires_at IS NULL OR f.expires_at > now()) THEN 'todo' ELSE 'waiting' END, 0),
      (9, 'class', CASE WHEN f.has_class THEN 'done' WHEN f.offer_state = 'accepted' THEN 'todo' ELSE 'waiting' END, 0)
    ) line(n, item, status, open_count)
   WHERE f.state <> 'withdrawn' AND f.decision IS DISTINCT FROM 'deny'
     AND (line.item <> 'references' OR f.refs_required > 0)
   ORDER BY CASE line.n WHEN 10 THEN 3.5 ELSE line.n END
$$;

-- An offer with open conditions is not accepted, whichever command accepts it.
CREATE FUNCTION becomuna_auth.require_offer_conditions_met() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM admission_offer_conditions c WHERE c.offer_id = NEW.id AND c.state = 'open') THEN
    RAISE EXCEPTION 'admission offer conditions are outstanding' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER admission_offers_conditions_met BEFORE UPDATE OF state ON public.admission_offers
  FOR EACH ROW WHEN (NEW.state = 'accepted' AND OLD.state IS DISTINCT FROM 'accepted')
  EXECUTE FUNCTION becomuna_auth.require_offer_conditions_met();

-- ---------------------------------------------------------------------------
-- 2. Admissions staff and applicants
-- ---------------------------------------------------------------------------

-- Staff who work on enrollment for a program, and whom they write to about an
-- application there: the applicant, or the guardians who handle enrollment
-- when the applicant is under 18 or has given no birth date and has guardians.
-- It lasts while the application is being considered, for 90 days after the
-- last decision, and while a place there is still to come.
CREATE FUNCTION becomuna_auth.private_message_applicants(p_organization uuid, p_staff uuid, p_contact uuid)
RETURNS TABLE(staff_id uuid, staff_role text, contact_id uuid, applicant_id uuid, applicant_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH current_applications AS (
    SELECT DISTINCT a.person_id, d.id AS deployment_id, o.id AS operation_id
    FROM operations o
    JOIN deployments d ON d.operation_id = o.id AND d.state = 'active'
    JOIN applications a ON a.deployment_id = d.id
    JOIN persons person ON person.id = a.person_id AND person.status = 'active'
    WHERE o.operator_id = p_organization AND o.status = 'active'
      AND (p_contact IS NULL OR a.person_id = p_contact OR EXISTS (SELECT 1 FROM guardian_authorities ga
        WHERE ga.dependent_id = a.person_id AND ga.guardian_id = p_contact))
      AND (a.state IN ('submitted', 'under_review') OR (a.state = 'decided' AND (
        EXISTS (SELECT 1 FROM admission_decisions x WHERE x.application_id = a.id AND x.decided_at > now() - interval '90 days')
        OR EXISTS (SELECT 1 FROM enrollments e WHERE e.person_id = a.person_id AND e.deployment_id = d.id AND e.state = 'pending')
        OR EXISTS (SELECT 1 FROM admission_decisions x JOIN admission_offers f ON f.decision_id = x.id
          JOIN enrollment_deferrals later ON later.offer_id = f.id AND later.ended_at IS NULL
          WHERE x.application_id = a.id AND f.state IN ('pending', 'accepted')))))
  ), ages AS (
    SELECT DISTINCT c.person_id,
      (SELECT bool_and(b.birth_date <= current_date - interval '18 years') FROM (
        SELECT birth_date FROM declared_birth_dates WHERE person_id = c.person_id
        UNION ALL SELECT birth_date FROM guardian_declarations WHERE dependent_id = c.person_id
        UNION ALL SELECT birth_date FROM person_operation_profiles
          WHERE person_id = c.person_id AND birth_date IS NOT NULL) b) AS adult
    FROM current_applications c
  ), guardians AS (
    SELECT ga.guardian_id, ga.dependent_id FROM guardian_authorities ga
    JOIN persons guardian ON guardian.id = ga.guardian_id AND guardian.status = 'active'
    WHERE ga.dependent_id IN (SELECT person_id FROM current_applications)
      AND ga.revoked_at IS NULL AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())
      AND ga.scope @> '{"enrollment":true}'::jsonb
  ), contacts AS (
    SELECT ages.person_id AS applicant_id, ages.person_id AS contact_id FROM ages
    WHERE coalesce(ages.adult, NOT EXISTS (SELECT 1 FROM guardians g WHERE g.dependent_id = ages.person_id))
    UNION
    SELECT g.dependent_id, g.guardian_id FROM guardians g JOIN ages ON ages.person_id = g.dependent_id
    WHERE ages.adult IS NOT TRUE
  )
  SELECT s.person_id, min(s.code), who.contact_id, who.applicant_id,
    becomuna_auth.private_message_name(p_organization, who.applicant_id)
  FROM becomuna_auth.private_message_staff(p_organization, p_staff) s
  JOIN roles r ON r.code = s.code
  JOIN role_permissions rp ON rp.role_id = r.id
  JOIN permissions perm ON perm.id = rp.permission_id AND perm.code = 'write_enrollment'
  JOIN entity_refs scope ON scope.id = s.scope_id
  JOIN current_applications a ON scope.kind = 'organization' OR scope.operation_id = a.operation_id
    OR scope.deployment_id = a.deployment_id
    OR (scope.kind = 'site' AND EXISTS (SELECT 1 FROM deployment_sites ds
      WHERE ds.deployment_id = a.deployment_id AND ds.site_id = scope.site_id))
  JOIN contacts who ON who.applicant_id = a.person_id
  WHERE s.person_id NOT IN (who.contact_id, who.applicant_id)
    AND (p_contact IS NULL OR who.contact_id = p_contact)
  GROUP BY s.person_id, who.contact_id, who.applicant_id
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.private_message_peers(p_organization uuid, p_person uuid, p_peer uuid)
RETURNS TABLE(peer_id uuid, relationship text, about text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH found AS (
    -- Staff and staff.
    SELECT s.person_id AS peer_id, s.code AS relationship, NULL::text AS about
    FROM becomuna_auth.private_message_staff(p_organization, p_peer) s
    WHERE EXISTS (SELECT 1 FROM becomuna_auth.private_message_staff(p_organization, p_person))
    UNION ALL
    -- Staff and the learners they work with, each way.
    SELECT r.learner_id, 'learner', NULL FROM becomuna_auth.private_message_reach(p_organization, p_person, p_peer) r
    UNION ALL
    SELECT r.staff_id, r.staff_role, NULL FROM becomuna_auth.private_message_reach(p_organization, p_peer, p_person) r
    UNION ALL
    -- Staff and those learners' guardians, each way.
    SELECT g.guardian_id, 'guardian', g.child_name
    FROM becomuna_auth.private_message_reach(p_organization, p_person, NULL) r
    JOIN becomuna_auth.private_message_guardians(p_organization, p_peer, NULL) g ON g.child_id = r.learner_id
    UNION ALL
    SELECT r.staff_id, r.staff_role, g.child_name
    FROM becomuna_auth.private_message_guardians(p_organization, p_person, NULL) g
    CROSS JOIN LATERAL becomuna_auth.private_message_reach(p_organization, p_peer, g.child_id) r
    UNION ALL
    -- A guardian and their child, each way.
    SELECT g.child_id, 'child', NULL FROM becomuna_auth.private_message_guardians(p_organization, p_person, p_peer) g
    UNION ALL
    SELECT g.guardian_id, 'guardian', NULL FROM becomuna_auth.private_message_guardians(p_organization, p_peer, p_person) g
    UNION ALL
    -- Adult learners of one active class. A study group is always inside one.
    SELECT theirs.person_id, 'classmate', NULL
    FROM becomuna_auth.private_message_learning(p_organization, p_person) mine
    JOIN class_enrollments theirs ON theirs.class_id = mine.class_id
    WHERE (p_peer IS NULL OR theirs.person_id = p_peer) AND theirs.person_id <> p_person
      AND becomuna_auth.private_message_adult(p_organization, p_person)
      AND becomuna_auth.private_message_adult(p_organization, theirs.person_id)
      AND EXISTS (SELECT 1 FROM becomuna_auth.private_message_learning(p_organization, theirs.person_id) l
        WHERE l.class_id = mine.class_id)
    UNION ALL
    -- Admissions staff and the people behind an application, each way.
    SELECT a.contact_id, CASE WHEN a.contact_id = a.applicant_id THEN 'applicant' ELSE 'guardian' END,
      CASE WHEN a.contact_id <> a.applicant_id THEN a.applicant_name END
    FROM becomuna_auth.private_message_applicants(p_organization, p_person, p_peer) a
    UNION ALL
    SELECT a.staff_id, a.staff_role, CASE WHEN a.contact_id <> a.applicant_id THEN a.applicant_name END
    FROM becomuna_auth.private_message_applicants(p_organization, p_peer, p_person) a
  )
  SELECT f.peer_id, min(f.relationship), string_agg(DISTINCT f.about, ', ')
  FROM found f WHERE f.peer_id <> p_person
  GROUP BY f.peer_id
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.private_message_contacts(
  p_session uuid, p_digest text, p_organization uuid, p_search text, p_person uuid, p_limit integer, p_after uuid
) RETURNS TABLE(person_id uuid, display_name text, relationship text, about text, organization_id uuid, organization_name text,
  guardians_can_read boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; v_organizations uuid[];
BEGIN
  IF p_organization IS NOT NULL THEN
    v_actor := becomuna_auth.require_private_message_actor(p_session, p_digest, p_organization);
    v_organizations := ARRAY[p_organization];
  ELSE
    -- A learner or guardian without a staff role selects no organization:
    -- the ones where they or their children learn apply.
    v_actor := becomuna_auth.require_command_actor(p_session, p_digest);
    IF nullif(current_setting('becomuna.workspace_organization_id', true), '') IS NOT NULL THEN
      RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT array_agg(DISTINCT o.operator_id) INTO v_organizations
    FROM enrollments e JOIN deployments d ON d.id = e.deployment_id JOIN operations o ON o.id = d.operation_id
    WHERE e.state = 'active' AND (e.person_id = v_actor OR e.person_id IN (
      SELECT ga.dependent_id FROM guardian_authorities ga WHERE ga.guardian_id = v_actor));
    -- An applicant is not enrolled anywhere yet.
    SELECT array_agg(DISTINCT found.id) INTO v_organizations FROM (
      SELECT unnest(v_organizations) AS id
      UNION
      SELECT o.operator_id FROM applications a JOIN deployments d ON d.id = a.deployment_id
        JOIN operations o ON o.id = d.operation_id
      WHERE a.person_id = v_actor OR a.person_id IN (
        SELECT ga.dependent_id FROM guardian_authorities ga WHERE ga.guardian_id = v_actor)) found
    WHERE found.id IS NOT NULL;
  END IF;
  RETURN QUERY
  -- Someone known in two organizations is listed once.
  WITH named AS (
    SELECT DISTINCT ON (peers.peer_id) peers.peer_id,
      becomuna_auth.private_message_name(org.id, peers.peer_id) AS name,
      peers.relationship, peers.about, org.id AS org, org.name AS org_name
    FROM organizations org
    CROSS JOIN LATERAL becomuna_auth.private_message_peers(org.id, v_actor, p_person) peers
    WHERE org.id = ANY(v_organizations) AND org.status = 'active'
      AND NOT becomuna_auth.private_message_blocked(org.id, v_actor, peers.peer_id)
    ORDER BY peers.peer_id, org.name, org.id
  )
  SELECT n.peer_id, n.name, n.relationship, n.about, n.org, n.org_name,
    becomuna_auth.private_message_shared_child(n.org, v_actor, n.peer_id) IS NOT NULL
  FROM named n
  WHERE (nullif(btrim(p_search), '') IS NULL OR position(lower(btrim(p_search)) IN lower(n.name)) > 0)
    AND (p_after IS NULL OR (lower(n.name), n.peer_id) >
      (SELECT lower(prior.name), prior.peer_id FROM named prior WHERE prior.peer_id = p_after))
  ORDER BY lower(n.name), n.peer_id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

-- The conversations about one record that the signed-in person takes part in.
CREATE FUNCTION becomuna_auth.list_record_conversations(p_session uuid, p_digest text, p_kind text, p_record uuid)
RETURNS TABLE(thread_id uuid, subject text, peer_name text, started_at timestamptz, message_count integer,
  last_author_name text, last_is_own boolean, last_body text, last_message_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_selected text := nullif(current_setting('becomuna.workspace_organization_id', true), '');
  v_organization uuid;
BEGIN
  SELECT m.organization_id INTO v_organization FROM becomuna_auth.message_record(p_kind, p_record) m;
  IF v_organization IS NULL OR (v_selected IS NOT NULL AND v_selected <> v_organization::text) THEN
    RAISE EXCEPTION 'record unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT t.id, t.subject, becomuna_auth.thread_person_name(t.id, peer.person_id), t.created_at, counted.total,
    becomuna_auth.thread_person_name(t.id, latest.sender_id), latest.sender_id = v_actor, latest.body, latest.sent_at
  FROM communication_thread_records r
  JOIN communication_threads t ON t.id = r.thread_id
  JOIN communication_participants own ON own.thread_id = t.id AND own.person_id = v_actor AND own.revoked_at IS NULL
  JOIN communication_participants peer ON peer.thread_id = t.id AND peer.person_id <> v_actor
  CROSS JOIN LATERAL (SELECT count(*)::integer AS total FROM communication_messages m
    WHERE m.thread_id = t.id AND m.hidden_at IS NULL) counted
  LEFT JOIN LATERAL (SELECT m.sender_id, m.body, m.sent_at FROM communication_messages m
    WHERE m.thread_id = t.id AND m.hidden_at IS NULL ORDER BY m.sent_at DESC, m.id DESC LIMIT 1) latest ON true
  WHERE CASE p_kind WHEN 'assignment' THEN r.assignment_id WHEN 'application' THEN r.application_id
    WHEN 'invoice' THEN r.invoice_id WHEN 'conference' THEN r.conference_booking_id END = p_record
  ORDER BY latest.sent_at DESC NULLS LAST, t.id LIMIT 101;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Waiting for a seat
-- ---------------------------------------------------------------------------

-- Tells the person, and the guardians who handle enrollment, that a seat is
-- being held. Class name and deadline are read when the notice is shown.
CREATE FUNCTION becomuna_auth.notify_seat_offered(p_reservation uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=public, pg_temp AS $$
  INSERT INTO notifications(id, person_id, kind, payload, state)
  SELECT md5('class-seat-offered:' || p_reservation::text || ':' || recipient::text)::uuid, recipient, 'workflow',
    jsonb_build_object('event', 'class.seat.offered', 'reservationId', p_reservation::text,
      'classId', w.class_id::text, 'family', recipient <> e.person_id), 'unread'
  FROM seat_reservations r JOIN waitlist_entries e ON e.id = r.waitlist_id
  JOIN registration_windows w ON w.id = e.window_id JOIN deployments d ON d.id = w.deployment_id
  CROSS JOIN LATERAL becomuna_auth.notification_learner_and_guardians(e.person_id, d.operation_id) recipient
  WHERE r.id = p_reservation AND w.class_id IS NOT NULL
  ON CONFLICT (id) DO NOTHING
$$;

-- Holds a free seat for the person who has waited longest. Nothing happens
-- while registration is closed, the class is full or nobody waits.
CREATE FUNCTION becomuna_auth.offer_next_seat(p_window uuid, p_reservation uuid, p_hold interval) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE win registration_windows%ROWTYPE; cls classes%ROWTYPE; v_entry uuid;
BEGIN
  IF p_window IS NULL OR p_reservation IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO win FROM registration_windows w WHERE w.id = p_window;
  SELECT * INTO cls FROM classes c WHERE c.id = win.class_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM seat_reservations r WHERE r.id = p_reservation) THEN RETURN p_reservation; END IF;
  IF cls.id IS NULL OR cls.state <> 'active' OR (cls.ends_at IS NOT NULL AND cls.ends_at <= now())
     OR win.state <> 'open' OR win.opens_at > now() OR (win.closes_at IS NOT NULL AND win.closes_at <= now()) THEN
    RETURN NULL;
  END IF;
  -- A hold that ran out is over, and so is that place in line.
  WITH lapsed AS (
    UPDATE seat_reservations r SET state = 'expired' FROM waitlist_entries e
    WHERE e.id = r.waitlist_id AND e.window_id = p_window AND r.state = 'held' AND r.expires_at <= now()
    RETURNING r.waitlist_id)
  UPDATE waitlist_entries e SET state = 'expired' FROM lapsed WHERE e.id = lapsed.waitlist_id AND e.state = 'offered';
  IF cls.capacity IS NOT NULL AND cls.capacity <= held_seats(cls.id, transaction_timestamp())
      + (SELECT count(*) FROM class_enrollments ce WHERE ce.class_id = cls.id AND ce.state IN ('pending', 'active')) THEN
    RETURN NULL;
  END IF;
  SELECT e.id INTO v_entry FROM waitlist_entries e
  WHERE e.window_id = p_window AND e.state = 'waiting'
    AND NOT EXISTS (SELECT 1 FROM class_enrollments ce
      WHERE ce.class_id = cls.id AND ce.person_id = e.person_id AND ce.state IN ('pending', 'active'))
    -- They could not take the seat. They keep their place in line.
    AND NOT becomuna_auth.class_waits_for_earlier(e.person_id, cls.id)
  ORDER BY e.queued_at, e.id LIMIT 1 FOR UPDATE;
  IF v_entry IS NULL THEN RETURN NULL; END IF;
  UPDATE waitlist_entries e SET state = 'offered' WHERE e.id = v_entry;
  INSERT INTO seat_reservations(id, waitlist_id, expires_at, state) VALUES (p_reservation, v_entry, now() + p_hold, 'held');
  PERFORM becomuna_auth.notify_seat_offered(p_reservation);
  RETURN p_reservation;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.promote_waitlist(p_window uuid, p_reservation uuid) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.offer_next_seat(p_window, p_reservation, interval '1 day')
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.transfer_class(
  p_session uuid, p_digest text, p_prior uuid, p_target uuid, p_new uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  prior class_enrollments%ROWTYPE;
  target classes%ROWTYPE;
  parent enrollments%ROWTYPE;
  operator uuid;
  operation_ref uuid;
  covered boolean := false;
  bound_consent_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM c.id FROM classes c
  WHERE c.id IN (p_target, (SELECT class_id FROM class_enrollments WHERE id = p_prior))
  ORDER BY c.id FOR UPDATE;
  SELECT * INTO prior FROM class_enrollments WHERE id = p_prior FOR UPDATE;
  SELECT * INTO target FROM classes WHERE id = p_target;
  IF prior.id IS NULL OR target.id IS NULL OR target.deployment_id <> prior.deployment_id THEN
    RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE = 'insufficient_privilege';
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
     AND NOT becomuna_auth.has_role_permission(
       prior.operation_id, prior.deployment_id, target.id, 'write_enrollment'
     )
     AND NOT becomuna_auth.effective_grant(
       prior.person_id, prior.operation_id, prior.deployment_id, target.id, 'write_enrollment'
     ) THEN
    RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (
    SELECT 1 FROM class_enrollments
    WHERE id = p_new AND previous_id = prior.id AND class_id = target.id AND person_id = prior.person_id
  ) THEN
    RETURN p_new;
  END IF;
  SELECT * INTO parent FROM enrollments WHERE id = prior.enrollment_id FOR SHARE;
  PERFORM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, prior.person_id, target.id, prior.credit_mode, parent.admission_offer_id, NULL, NULL, 'transfer'
  );
  PERFORM id FROM classes WHERE id IN (prior.class_id, target.id) ORDER BY id FOR UPDATE;
  SELECT * INTO target FROM classes WHERE id = p_target;
  SELECT * INTO parent FROM enrollments WHERE id = prior.enrollment_id FOR SHARE;
  IF prior.state <> 'active' OR prior.class_id = target.id OR target.state <> 'active'
     OR (target.ends_at IS NOT NULL AND target.ends_at <= now())
     OR parent.state <> 'active'
     OR (parent.ends_at IS NOT NULL AND parent.ends_at <= now())
     OR prior.starts_at >= now() THEN
    RAISE EXCEPTION 'class transfer is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  bound_consent_id := becomuna_auth.require_enrollment_consent(
    actor_id, prior.person_id, target.id, 'transfer'
  );
  UPDATE class_enrollments SET state = 'transferred', ends_at = now() WHERE id = prior.id;
  INSERT INTO class_enrollments(
    id, class_id, enrollment_id, person_id, state, credit_mode, starts_at,
    previous_id, deployment_id, operation_id, consent_id
  ) VALUES (
    p_new, target.id, parent.id, prior.person_id, 'active', prior.credit_mode, now(),
    prior.id, prior.deployment_id, prior.operation_id, bound_consent_id
  );
  -- The seat left behind goes to the next person waiting for that class.
  PERFORM becomuna_auth.promote_waitlist((SELECT w.id FROM registration_windows w
    WHERE w.class_id = prior.class_id AND w.state = 'open' ORDER BY w.opens_at DESC LIMIT 1), gen_random_uuid());
  RETURN p_new;
END $$;

-- Seats whose hold ran out in the last week go to the next person. Older ones
-- are left for staff to offer, so nobody hears about a long forgotten list.
CREATE FUNCTION becomuna_auth.pass_on_unclaimed_seats(p_limit integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE place record; v_windows integer := 0; v_seat integer;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN
    RAISE EXCEPTION 'invalid batch' USING ERRCODE='22023';
  END IF;
  FOR place IN
    SELECT e.window_id, w.class_id, count(*)::integer AS seats
    FROM seat_reservations r JOIN waitlist_entries e ON e.id = r.waitlist_id
    JOIN registration_windows w ON w.id = e.window_id
    JOIN classes c ON c.id = w.class_id AND c.state = 'active' AND (c.ends_at IS NULL OR c.ends_at > now())
    WHERE r.state = 'held' AND r.expires_at <= now() AND r.expires_at > now() - interval '7 days'
      AND w.state = 'open' AND w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now())
    GROUP BY e.window_id, w.class_id ORDER BY w.class_id, e.window_id LIMIT p_limit
  LOOP
    FOR v_seat IN 1..place.seats LOOP
      EXIT WHEN becomuna_auth.offer_next_seat(place.window_id, gen_random_uuid(), interval '1 day') IS NULL;
    END LOOP;
    v_windows := v_windows + 1;
  END LOOP;
  RETURN v_windows;
END $$;

-- Everyone waiting for a class, or holding a seat they have not taken yet, in
-- the order they joined.
CREATE FUNCTION becomuna_auth.list_class_waitlists(
  p_operation uuid, p_class uuid, p_limit integer, p_after uuid
) RETURNS TABLE(waitlist_id uuid, class_id uuid, class_title text, deployment_id uuid, deployment_name text,
  person_id uuid, person_name text, place integer, state text, queued_at timestamptz, hold_expires_at timestamptz,
  open_seats integer, registration_open boolean, waits_for_earlier boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_organization uuid := (SELECT operator_id FROM operations WHERE id = p_operation);
BEGIN
  PERFORM becomuna_auth.require_exit_reader(p_operation);
  RETURN QUERY
  WITH line AS (
    SELECT e.id, c.id AS class, c.title, d.id AS deployment, d.name, e.person_id AS person, e.queued_at AS queued,
      (row_number() OVER (PARTITION BY c.id ORDER BY e.queued_at, e.id))::integer AS place,
      CASE WHEN hold.expires_at IS NULL THEN 'waiting' ELSE 'offered' END AS state, hold.expires_at AS hold_ends,
      c.capacity, w.state = 'open' AND w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now()) AS open
    FROM deployments d
    JOIN registration_windows w ON w.deployment_id = d.id
    JOIN classes c ON c.id = w.class_id AND c.state = 'active' AND (c.ends_at IS NULL OR c.ends_at > now())
    JOIN waitlist_entries e ON e.window_id = w.id AND e.state IN ('waiting', 'offered')
    LEFT JOIN LATERAL (SELECT r.expires_at FROM seat_reservations r
      WHERE r.waitlist_id = e.id AND r.state = 'held' AND r.expires_at > now() LIMIT 1) hold ON true
    WHERE d.operation_id = p_operation AND (p_class IS NULL OR c.id = p_class)
      AND (e.state = 'waiting' OR hold.expires_at IS NOT NULL)
  )
  SELECT l.id, l.class, l.title, l.deployment, l.name, l.person,
    becomuna_auth.private_message_name(v_organization, l.person), l.place, l.state, l.queued, l.hold_ends,
    CASE WHEN l.capacity IS NOT NULL THEN greatest(0, l.capacity - held_seats(l.class, now())
      - (SELECT count(*)::integer FROM class_enrollments ce WHERE ce.class_id = l.class AND ce.state IN ('pending', 'active'))) END,
    l.open, becomuna_auth.class_waits_for_earlier(l.person, l.class)
  FROM line l
  WHERE p_after IS NULL OR (l.title, l.class, l.place) >
    (SELECT prior.title, prior.class, prior.place FROM line prior WHERE prior.id = p_after)
  ORDER BY l.title, l.class, l.place LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
END $$;

-- Staff offer the next free seat of a class, for as many days as they choose.
CREATE FUNCTION becomuna_auth.offer_waitlist_seat(
  p_session uuid, p_digest text, p_class uuid, p_reservation uuid, p_days integer
) RETURNS TABLE(reservation_id uuid, person_id uuid, person_name text, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; v_window uuid; dep deployments%ROWTYPE; v_repeated boolean;
BEGIN
  SELECT d.* INTO dep FROM classes c JOIN deployments d ON d.id = c.deployment_id WHERE c.id = p_class;
  IF dep.id IS NULL THEN RAISE EXCEPTION 'enrollment access denied' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, p_class, 'write_enrollment');
  IF p_reservation IS NULL OR p_days IS NULL OR p_days NOT BETWEEN 1 AND 14 THEN
    RAISE EXCEPTION 'seat offer is not valid' USING ERRCODE='check_violation';
  END IF;
  PERFORM 1 FROM classes c WHERE c.id = p_class FOR UPDATE;
  v_repeated := EXISTS (SELECT 1 FROM seat_reservations r WHERE r.id = p_reservation);
  IF NOT v_repeated THEN
    SELECT w.id INTO v_window FROM registration_windows w WHERE w.class_id = p_class AND w.state = 'open'
      AND w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now()) ORDER BY w.opens_at DESC LIMIT 1;
    IF v_window IS NULL THEN RAISE EXCEPTION 'registration is closed' USING ERRCODE='check_violation'; END IF;
    IF becomuna_auth.offer_next_seat(v_window, p_reservation, make_interval(days => p_days)) IS NULL THEN
      RAISE EXCEPTION 'no seat can be offered' USING ERRCODE='check_violation';
    END IF;
    PERFORM becomuna_auth.office_audit(p_session, v_actor, 'waitlist.seat_offered', 'class', p_class,
      jsonb_build_object('reservationId', p_reservation, 'days', p_days));
  END IF;
  RETURN QUERY
  SELECT r.id, e.person_id, becomuna_auth.private_message_name(o.operator_id, e.person_id), r.expires_at
  FROM seat_reservations r JOIN waitlist_entries e ON e.id = r.waitlist_id
  JOIN registration_windows w ON w.id = e.window_id AND w.class_id = p_class
  JOIN operations o ON o.id = dep.operation_id WHERE r.id = p_reservation;
  IF NOT FOUND THEN RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation'; END IF;
END $$;

-- What a seat notice says, for the person offered it or their guardian.
CREATE FUNCTION becomuna_auth.my_seat_offers(p_reservations uuid[])
RETURNS TABLE(reservation_id uuid, class_title text, learner_id uuid, learner_name text, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT r.id, c.title, CASE WHEN p.id <> becomuna_auth.actor() THEN p.id END,
    CASE WHEN p.id <> becomuna_auth.actor() THEN p.given_name END, r.expires_at
  FROM seat_reservations r JOIN waitlist_entries e ON e.id = r.waitlist_id
  JOIN registration_windows w ON w.id = e.window_id JOIN classes c ON c.id = w.class_id
  JOIN persons p ON p.id = e.person_id
  WHERE r.id = ANY(p_reservations) AND becomuna_auth.actor_is_self_or_enrollment_guardian(e.person_id)
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'study_group' THEN 'Upcoming study group session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'Your teacher reopened an assignment'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN CASE p_payload->>'stage'
      WHEN 'ending' THEN 'Launch approval ending soon'
      WHEN 'ended' THEN 'Launch approval ended'
      WHEN 'withdrawn' THEN 'Launch approval withdrawn' END
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN CASE p_payload->>'stage'
      WHEN 'expiring' THEN 'Site document expiring soon'
      WHEN 'expired' THEN 'Site document expired' END
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'New message'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'Message reported'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'New class announcement'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' AND p_payload->>'stage'='overdue' THEN 'Safety alert still waiting'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' AND p_payload->>'stage'='unattended' THEN 'Safety alert not answered'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' THEN 'Safety alert needs attention'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'Urgent notice'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' AND p_payload->>'stage'='overdue' THEN 'Safety report still waiting'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' AND p_payload->>'stage'='unattended' THEN 'Safety report not taken up'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' THEN 'New safety report to review'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.fulfilled' THEN 'Purchase complete'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.refunded' THEN 'Refund issued'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN CASE p_payload->>'context'||'.'||(p_payload->>'change')
        WHEN 'appointment.rescheduled' THEN 'Appointment rescheduled'
        WHEN 'appointment.cancelled' THEN 'Appointment cancelled'
        WHEN 'class_session.rescheduled' THEN 'Class session rescheduled'
        WHEN 'class_session.cancelled' THEN 'Class session cancelled'
        WHEN 'study_group.scheduled' THEN 'Study group session scheduled'
        WHEN 'study_group.rescheduled' THEN 'Study group session rescheduled'
        WHEN 'study_group.cancelled' THEN 'Study group session cancelled'
        WHEN 'organization_event.rescheduled' THEN 'Event rescheduled'
        WHEN 'organization_event.cancelled' THEN 'Event cancelled'
        WHEN 'organization_event.invited' THEN 'Event invitation' END
      WHEN 'conference.class.clash' THEN 'Class clashes with your conference'
      WHEN 'study_group.invited' THEN 'Study group invitation'
      WHEN 'study_group.permission.requested' THEN 'Your permission is needed for a study group'
      WHEN 'study_group.permission.granted' THEN 'You can take part in a study group'
      WHEN 'attendance.excuse.reviewed' THEN CASE p_payload->>'decision'
        WHEN 'approved' THEN 'Absence excuse approved'
        WHEN 'denied' THEN 'Absence excuse declined' END
      WHEN 'attendance.notice.acknowledged' THEN 'Absence notice acknowledged'
      WHEN 'attendance.absence.recorded' THEN 'Absence recorded'
      WHEN 'attendance.letter.sent' THEN 'Attendance letter'
      WHEN 'enrollment.changed' THEN CASE p_payload->>'state'
        WHEN 'active' THEN 'Enrollment confirmed'
        WHEN 'withdrawn' THEN 'Enrollment withdrawn'
        WHEN 'transferred' THEN 'Enrollment transferred'
        WHEN 'completed' THEN 'Enrollment completed'
        WHEN 'cancelled' THEN 'Enrollment cancelled' END
      WHEN 'class.seat.offered' THEN 'A class seat is being held'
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
      WHEN 'health.update.submitted' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Health update still waiting'
        WHEN 'unattended' THEN 'Health update not reviewed'
        ELSE 'Health update to review' END
      WHEN 'health.update.reviewed' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Health update accepted'
        WHEN 'returned' THEN 'Health update returned' END
      WHEN 'health.visit.recorded' THEN 'Health visit recorded'
      WHEN 'support.referral.submitted' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Support referral still waiting'
        WHEN 'unattended' THEN 'Support referral not taken up'
        ELSE 'New support referral' END
      WHEN 'support.referral.answered' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Support referral accepted'
        WHEN 'declined' THEN 'Support referral declined'
        WHEN 'completed' THEN 'Support referral completed' END
      WHEN 'custody.release.requested' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Custody hold request still waiting'
        WHEN 'unattended' THEN 'Custody hold request not reviewed'
        ELSE 'Custody hold request to review' END
      WHEN 'custody.release.decided' THEN CASE p_payload->>'state'
        WHEN 'approved' THEN 'Custody hold lifted'
        WHEN 'declined' THEN 'Custody hold kept' END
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
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'activity'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'action_required'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'activity'
    WHEN p_kind='safety' AND p_payload->>'source' IN ('organization_alert','safety_alert','safeguarding_report') THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'conference.class.clash' THEN 'action_required'
      WHEN 'study_group.invited' THEN 'action_required'
      WHEN 'study_group.permission.requested' THEN 'action_required'
      WHEN 'study_group.permission.granted' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.letter.sent' THEN 'transactional'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      WHEN 'class.seat.offered' THEN 'action_required'
      WHEN 'admission.application.submitted' THEN 'action_required'
      WHEN 'admission.decided' THEN 'transactional'
      WHEN 'admission.offer.responded' THEN 'action_required'
      WHEN 'admission.offer.changed' THEN 'transactional'
      WHEN 'admission.information.requested' THEN 'action_required'
      WHEN 'requirement.changed' THEN 'transactional'
      WHEN 'assessment.scorer.appointed' THEN 'action_required'
      WHEN 'assessment.access.granted' THEN 'action_required'
      WHEN 'health.update.submitted' THEN 'action_required'
      WHEN 'health.visit.recorded' THEN 'action_required'
      WHEN 'support.referral.submitted' THEN 'action_required'
      WHEN 'custody.release.requested' THEN 'action_required'
      WHEN 'health.update.reviewed' THEN 'transactional'
      WHEN 'support.referral.answered' THEN 'transactional'
      WHEN 'custody.release.decided' THEN 'transactional'
      END
  END
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'learning'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'schedule'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('calendar.event.changed','conference.class.clash') THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'communications'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','attendance.letter.sent','enrollment.changed',
      'class.seat.offered','admission.application.submitted','admission.decided','admission.offer.responded',
      'admission.offer.changed','admission.information.requested','requirement.changed',
      'assessment.scorer.appointed','assessment.access.granted',
      'health.update.submitted','health.update.reviewed','health.visit.recorded',
      'support.referral.submitted','support.referral.answered',
      'custody.release.requested','custody.release.decided',
      'study_group.invited','study_group.permission.requested','study_group.permission.granted') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$function$;

-- ---------------------------------------------------------------------------
-- 4. Deferring
-- ---------------------------------------------------------------------------

-- Ends every class place and place in line one enrollment has. Freed seats go
-- to the next person. The caller holds the locks on the classes.
CREATE FUNCTION becomuna_auth.leave_program_classes(
  p_enrollment uuid, p_deployment uuid, p_person uuid, p_at timestamptz
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE place record; ended integer := 0; win_id uuid;
BEGIN
  -- Nobody who has left keeps a place in line. A seat offered to them is
  -- released for the next person.
  FOR place IN
    SELECT w.id, w.window_id, w.state, r.id AS hold_id
      FROM waitlist_entries w
      JOIN registration_windows rw ON rw.id = w.window_id
      LEFT JOIN seat_reservations r ON r.waitlist_id = w.id AND r.state = 'held'
     WHERE rw.deployment_id = p_deployment AND w.person_id = p_person
       AND w.state IN ('waiting', 'offered')
     ORDER BY w.id
  LOOP
    UPDATE waitlist_entries w SET state = 'cancelled' WHERE w.id = place.id;
    IF place.hold_id IS NOT NULL THEN
      UPDATE seat_reservations r SET state = 'released' WHERE r.id = place.hold_id;
      PERFORM becomuna_auth.promote_waitlist(place.window_id, gen_random_uuid());
    END IF;
  END LOOP;
  FOR place IN
    SELECT ce.id, ce.class_id FROM class_enrollments ce
     WHERE ce.enrollment_id = p_enrollment AND ce.state IN ('pending', 'active')
     ORDER BY ce.class_id, ce.id FOR UPDATE
  LOOP
    UPDATE class_enrollments ce SET state = 'withdrawn', ends_at = p_at
     WHERE ce.id = place.id;
    ended := ended + 1;
    SELECT w.id INTO win_id FROM registration_windows w
     WHERE w.class_id = place.class_id AND w.state = 'open' ORDER BY w.opens_at DESC LIMIT 1;
    PERFORM becomuna_auth.promote_waitlist(win_id, gen_random_uuid());
  END LOOP;
  RETURN ended;
END $$;

-- The same as before, through the shared function above.
CREATE OR REPLACE FUNCTION becomuna_auth.end_program_enrollment(
  p_session uuid, p_digest text, p_enrollment uuid, p_exit uuid,
  p_kind text, p_reason text, p_destination text
) RETURNS TABLE (exit_id uuid, enrollment_id uuid, state text, classes_ended integer, ended_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  enr enrollments%ROWTYPE;
  dep deployments%ROWTYPE;
  prior enrollment_exits%ROWTYPE;
  ended integer := 0;
  stamp timestamptz;
  why text := btrim(p_reason);
  destination_name text := NULLIF(btrim(p_destination), '');
BEGIN
  SELECT * INTO enr FROM enrollments e WHERE e.id = p_enrollment;
  SELECT * INTO dep FROM deployments d WHERE d.id = enr.deployment_id;
  IF dep.id IS NULL THEN
    RAISE EXCEPTION 'enrollment access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  IF p_exit IS NULL OR p_kind IS NULL OR p_kind NOT IN ('withdrawn', 'transferred')
     OR why IS NULL OR length(why) NOT BETWEEN 1 AND 2000
     OR (p_kind = 'transferred') <> (destination_name IS NOT NULL)
     OR length(destination_name) > 200 THEN
    RAISE EXCEPTION 'enrollment exit is not valid' USING ERRCODE = 'check_violation';
  END IF;
  -- Classes first, as every enrollment command locks them.
  PERFORM c.id FROM classes c
   WHERE c.id IN (SELECT ce.class_id FROM class_enrollments ce WHERE ce.enrollment_id = p_enrollment)
   ORDER BY c.id FOR UPDATE;
  SELECT * INTO enr FROM enrollments e WHERE e.id = p_enrollment FOR UPDATE;
  SELECT * INTO prior FROM enrollment_exits x WHERE x.enrollment_id = p_enrollment;
  IF FOUND THEN
    IF prior.id IS DISTINCT FROM p_exit OR prior.kind <> p_kind OR prior.reason <> why
       OR prior.destination IS DISTINCT FROM destination_name THEN
      RAISE EXCEPTION 'enrollment already ended' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT prior.id, enr.id, enr.state, prior.classes_ended, enr.ends_at;
    RETURN;
  END IF;
  IF enr.state NOT IN ('pending', 'active') THEN
    RAISE EXCEPTION 'enrollment is not current' USING ERRCODE = 'check_violation';
  END IF;
  stamp := clock_timestamp();
  ended := becomuna_auth.leave_program_classes(p_enrollment, dep.id, enr.person_id, stamp);
  -- A membership or placement that has not begun ends as it begins.
  UPDATE cohort_members m SET valid_to = GREATEST(stamp, m.valid_from + interval '1 microsecond')
   WHERE m.enrollment_id = p_enrollment AND (m.valid_to IS NULL OR m.valid_to > stamp);
  UPDATE academic_placements p SET valid_to = GREATEST(stamp, p.valid_from + interval '1 microsecond')
   WHERE p.enrollment_id = p_enrollment AND (p.valid_to IS NULL OR p.valid_to > stamp);
  UPDATE enrollments e SET state = p_kind, ends_at = stamp WHERE e.id = p_enrollment;
  INSERT INTO enrollment_exits (id, enrollment_id, kind, reason, destination, recorded_by, classes_ended)
  VALUES (p_exit, p_enrollment, p_kind, why, destination_name, actor_id, ended);
  RETURN QUERY SELECT p_exit, p_enrollment, p_kind, ended, stamp;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ensure_program_enrollment(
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
  -- Someone whose place was deferred is back once they join a class.
  UPDATE enrollments SET state = 'active' WHERE id = v_id AND state = 'pending'
    AND EXISTS (SELECT 1 FROM enrollment_deferrals f WHERE f.enrollment_id = v_id AND f.ended_at IS NULL);
  IF p_offer IS NOT NULL THEN
    UPDATE enrollments SET admission_offer_id = COALESCE(admission_offer_id,p_offer) WHERE id=v_id;
  END IF;
  RETURN v_id;
END $$;

-- A deferral is over once the person enrolls from the offer, or the deferred
-- enrollment becomes active or ends.
CREATE FUNCTION becomuna_auth.close_enrollment_deferral() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  UPDATE enrollment_deferrals f SET ended_at = clock_timestamp(), ended_by = becomuna_auth.actor()
  WHERE f.ended_at IS NULL AND ((f.enrollment_id = NEW.id AND NEW.state <> 'pending')
    OR (f.offer_id = NEW.admission_offer_id AND NEW.state IN ('pending', 'active')));
  RETURN NEW;
END $$;
CREATE TRIGGER enrollments_close_deferral AFTER INSERT OR UPDATE OF state, admission_offer_id ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.close_enrollment_deferral();

-- Recording again with another date replaces the deferral that is open. An
-- unanswered offer stays open until the end of the return date, in the
-- school's time zone. A deferred enrollment gives up its class places now.
CREATE FUNCTION becomuna_auth.defer_enrollment(
  p_session uuid, p_digest text, p_deferral uuid, p_offer uuid, p_enrollment uuid, p_return_on date, p_reason text
) RETURNS TABLE(deferral_id uuid, return_on date, classes_ended integer, offer_expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; dep deployments%ROWTYPE; v_person uuid; saved enrollment_deferrals%ROWTYPE;
  v_reason text := btrim(p_reason); v_zone text; v_state text; v_ended integer := 0;
BEGIN
  IF num_nonnulls(p_offer, p_enrollment) <> 1 OR p_deferral IS NULL OR p_return_on IS NULL
     OR coalesce(char_length(v_reason), 0) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'deferral is not valid' USING ERRCODE='check_violation';
  END IF;
  IF p_offer IS NOT NULL THEN
    SELECT a.deployment_id, a.person_id INTO dep.id, v_person FROM admission_offers f
      JOIN admission_decisions x ON x.id = f.decision_id JOIN applications a ON a.id = x.application_id WHERE f.id = p_offer;
  ELSE
    SELECT e.deployment_id, e.person_id INTO dep.id, v_person FROM enrollments e WHERE e.id = p_enrollment;
  END IF;
  SELECT * INTO dep FROM deployments d WHERE d.id = dep.id;
  IF dep.id IS NULL THEN RAISE EXCEPTION 'enrollment access denied' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  -- Classes first, as every enrollment command locks them.
  PERFORM c.id FROM classes c WHERE c.id IN (SELECT ce.class_id FROM class_enrollments ce WHERE ce.enrollment_id = p_enrollment)
    ORDER BY c.id FOR UPDATE;
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/enrollment/' || v_person::text || '/' || dep.id::text, 0));
  SELECT * INTO saved FROM enrollment_deferrals f WHERE f.id = p_deferral;
  IF FOUND THEN
    IF saved.offer_id IS DISTINCT FROM p_offer OR saved.enrollment_id IS DISTINCT FROM p_enrollment
       OR saved.return_on <> p_return_on OR saved.reason <> v_reason THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
    END IF;
  ELSE
    v_zone := becomuna_auth.school_office_timezone(dep.operation_id);
    IF p_return_on <= (now() AT TIME ZONE v_zone)::date OR p_return_on > (now() AT TIME ZONE v_zone)::date + 1096 THEN
      RAISE EXCEPTION 'return date must be later than today' USING ERRCODE='check_violation';
    END IF;
    IF p_offer IS NOT NULL THEN
      SELECT f.state INTO v_state FROM admission_offers f WHERE f.id = p_offer FOR UPDATE;
      IF v_state NOT IN ('pending', 'accepted') THEN
        RAISE EXCEPTION 'only a current offer can be deferred' USING ERRCODE='check_violation';
      END IF;
      IF EXISTS (SELECT 1 FROM enrollments e WHERE e.person_id = v_person AND e.deployment_id = dep.id
          AND e.state IN ('pending', 'active')) THEN
        RAISE EXCEPTION 'defer the enrollment instead' USING ERRCODE='check_violation';
      END IF;
      UPDATE admission_offers f SET expires_at = (p_return_on + 1)::timestamp AT TIME ZONE v_zone
        WHERE f.id = p_offer AND f.state = 'pending';
    ELSE
      SELECT e.state INTO v_state FROM enrollments e WHERE e.id = p_enrollment FOR UPDATE;
      IF v_state NOT IN ('pending', 'active') THEN
        RAISE EXCEPTION 'enrollment is not current' USING ERRCODE='check_violation';
      END IF;
      v_ended := becomuna_auth.leave_program_classes(p_enrollment, dep.id, v_person, clock_timestamp());
    END IF;
    UPDATE enrollment_deferrals f SET ended_at = clock_timestamp(), ended_by = v_actor
      WHERE f.ended_at IS NULL AND (f.offer_id = p_offer OR f.enrollment_id = p_enrollment);
    IF p_enrollment IS NOT NULL THEN
      UPDATE enrollments e SET state = 'pending' WHERE e.id = p_enrollment AND e.state = 'active';
    END IF;
    INSERT INTO enrollment_deferrals(id, offer_id, enrollment_id, return_on, reason, recorded_by, classes_ended)
    VALUES (p_deferral, p_offer, p_enrollment, p_return_on, v_reason, v_actor, v_ended) RETURNING * INTO saved;
    PERFORM becomuna_auth.office_audit(p_session, v_actor, 'enrollment.deferred',
      CASE WHEN p_offer IS NULL THEN 'enrollment' ELSE 'admission_offer' END, coalesce(p_offer, p_enrollment),
      jsonb_build_object('deferralId', p_deferral, 'returnOn', p_return_on, 'classesEnded', v_ended));
  END IF;
  RETURN QUERY SELECT saved.id, saved.return_on, saved.classes_ended,
    (SELECT f.expires_at FROM admission_offers f WHERE f.id = saved.offer_id AND f.state = 'pending');
END $$;

-- Back early, or recorded by mistake. The enrollment is active again; class
-- places given up are chosen anew.
CREATE FUNCTION becomuna_auth.end_enrollment_deferral(p_session uuid, p_digest text, p_deferral uuid)
RETURNS TABLE(deferral_id uuid, ended_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; saved enrollment_deferrals%ROWTYPE; dep deployments%ROWTYPE;
BEGIN
  SELECT * INTO saved FROM enrollment_deferrals f WHERE f.id = p_deferral;
  SELECT d.* INTO dep FROM deployments d WHERE d.id = coalesce(
    (SELECT e.deployment_id FROM enrollments e WHERE e.id = saved.enrollment_id),
    (SELECT a.deployment_id FROM admission_offers f JOIN admission_decisions x ON x.id = f.decision_id
      JOIN applications a ON a.id = x.application_id WHERE f.id = saved.offer_id));
  IF dep.id IS NULL THEN RAISE EXCEPTION 'enrollment access denied' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  SELECT * INTO saved FROM enrollment_deferrals f WHERE f.id = p_deferral FOR UPDATE;
  IF saved.ended_at IS NULL THEN
    UPDATE enrollment_deferrals f SET ended_at = clock_timestamp(), ended_by = v_actor WHERE f.id = p_deferral RETURNING * INTO saved;
    UPDATE enrollments e SET state = 'active' WHERE e.id = saved.enrollment_id AND e.state = 'pending';
    PERFORM becomuna_auth.office_audit(p_session, v_actor, 'enrollment.deferral_ended', 'enrollment_deferral', p_deferral, '{}'::jsonb);
  END IF;
  RETURN QUERY SELECT saved.id, saved.ended_at;
END $$;

-- Open deferrals with the person and program they belong to. One whose offer
-- was since declined or withdrawn, or whose person enrolled, is over.
CREATE FUNCTION becomuna_auth.open_enrollment_deferrals()
RETURNS TABLE(id uuid, offer_id uuid, enrollment_id uuid, application_id uuid, person_id uuid, deployment_id uuid,
  return_on date, reason text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT f.id, f.offer_id, NULL::uuid, a.id, a.person_id, a.deployment_id, f.return_on, f.reason, f.created_at
  FROM enrollment_deferrals f JOIN admission_offers o ON o.id = f.offer_id AND o.state IN ('pending', 'accepted')
  JOIN admission_decisions x ON x.id = o.decision_id JOIN applications a ON a.id = x.application_id
  WHERE f.ended_at IS NULL AND NOT EXISTS (SELECT 1 FROM enrollments e WHERE e.person_id = a.person_id
    AND e.deployment_id = a.deployment_id AND e.state IN ('pending', 'active'))
  UNION ALL
  SELECT f.id, NULL, e.id, (SELECT x.application_id FROM admission_offers o JOIN admission_decisions x ON x.id = o.decision_id
      WHERE o.id = e.admission_offer_id), e.person_id, e.deployment_id, f.return_on, f.reason, f.created_at
  FROM enrollment_deferrals f JOIN enrollments e ON e.id = f.enrollment_id AND e.state = 'pending'
  WHERE f.ended_at IS NULL
$$;

-- For admissions staff, the earliest return date first.
CREATE FUNCTION becomuna_auth.list_enrollment_deferrals(p_operation uuid, p_offer uuid, p_enrollment uuid, p_limit integer, p_after uuid)
RETURNS TABLE(deferral_id uuid, offer_id uuid, enrollment_id uuid, application_id uuid, person_id uuid, person_name text,
  deployment_id uuid, deployment_name text, return_on date, due boolean, reason text, recorded_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_organization uuid := (SELECT operator_id FROM operations WHERE id = p_operation);
  v_today date := (now() AT TIME ZONE becomuna_auth.school_office_timezone(p_operation))::date;
BEGIN
  PERFORM becomuna_auth.require_exit_reader(p_operation);
  RETURN QUERY
  SELECT f.id, f.offer_id, f.enrollment_id, f.application_id, f.person_id,
    becomuna_auth.private_message_name(v_organization, f.person_id), d.id, d.name, f.return_on, f.return_on <= v_today,
    f.reason, f.created_at
  FROM becomuna_auth.open_enrollment_deferrals() f JOIN deployments d ON d.id = f.deployment_id AND d.operation_id = p_operation
  WHERE (p_offer IS NULL OR f.offer_id = p_offer) AND (p_enrollment IS NULL OR f.enrollment_id = p_enrollment)
    AND (p_after IS NULL OR (f.return_on, f.id) > (SELECT x.return_on, x.id FROM enrollment_deferrals x WHERE x.id = p_after))
  ORDER BY f.return_on, f.id LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
END $$;

-- For the learner or the guardian who handles enrollment: the date, not the
-- reason staff wrote down.
CREATE FUNCTION becomuna_auth.my_enrollment_deferrals(p_limit integer, p_after uuid)
RETURNS TABLE(deferral_id uuid, offer_id uuid, enrollment_id uuid, person_id uuid, deployment_id uuid, deployment_name text, return_on date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT f.id, f.offer_id, f.enrollment_id, f.person_id, d.id, d.name, f.return_on
  FROM becomuna_auth.open_enrollment_deferrals() f JOIN deployments d ON d.id = f.deployment_id
  WHERE becomuna_auth.actor() IS NOT NULL AND becomuna_auth.actor_is_self_or_enrollment_guardian(f.person_id)
    AND (p_after IS NULL OR f.id > p_after)
  ORDER BY f.id LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101)
$$;

-- ---------------------------------------------------------------------------
-- 5. From application to class
-- ---------------------------------------------------------------------------

-- One row for each person whose application was started in these days, at the
-- furthest step any of those applications reached. Steps: 1 started, 2 sent,
-- 3 admitted, 4 offer accepted, 5 has or had a class, 6 took part once. The
-- reason says what a person who has not reached the next step waits for.
CREATE FUNCTION becomuna_auth.application_progress(p_operation uuid, p_deployment uuid, p_from date, p_to date)
RETURNS TABLE(person_id uuid, application_id uuid, deployment_id uuid, step integer, reason text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH zone AS (SELECT becomuna_auth.school_office_timezone(p_operation) AS name),
  found AS (
    SELECT a.id, a.person_id, a.deployment_id, a.created_at, a.state, a.submitted_at,
      latest.decision, offer.id AS offer_id, offer.state AS offer_state, offer.expires_at,
      place.has_class, place.now_in_class, place.took_part, place.has_met
    FROM zone CROSS JOIN deployments d JOIN applications a ON a.deployment_id = d.id
    LEFT JOIN LATERAL (SELECT x.id, x.decision FROM admission_decisions x WHERE x.application_id = a.id
      ORDER BY x.decided_at DESC, x.id DESC LIMIT 1) latest ON true
    LEFT JOIN LATERAL (SELECT f.id, f.state, f.expires_at FROM admission_offers f WHERE f.decision_id = latest.id
      ORDER BY f.created_at DESC, f.id DESC LIMIT 1) offer ON true
    CROSS JOIN LATERAL (
      SELECT count(*) > 0 AS has_class, coalesce(bool_or(ce.state IN ('pending', 'active', 'completed')), false) AS now_in_class,
        coalesce(bool_or(EXISTS (SELECT 1 FROM session_participants sp JOIN session_attendance t ON t.participant_id = sp.id
            WHERE sp.class_enrollment_id = ce.id AND t.is_current AND t.state IN ('present', 'late', 'partial'))
          OR EXISTS (SELECT 1 FROM daily_attendance t WHERE t.enrollment_id = ce.enrollment_id
            AND t.is_current AND t.state IN ('present', 'late', 'partial'))
          OR EXISTS (SELECT 1 FROM learner_study_sessions t WHERE t.class_enrollment_id = ce.id)), false) AS took_part,
        coalesce(bool_or(EXISTS (SELECT 1 FROM class_sessions s JOIN calendar_events v ON v.id = s.event_id
            WHERE s.class_id = ce.class_id AND s.state <> 'cancelled' AND v.starts_at <= now() AND v.ends_at > ce.starts_at)), false) AS has_met
      FROM class_enrollments ce WHERE ce.person_id = a.person_id AND ce.deployment_id = a.deployment_id
        AND ce.created_at >= a.created_at) place
    WHERE d.operation_id = p_operation AND (p_deployment IS NULL OR d.id = p_deployment)
      AND a.created_at >= p_from::timestamp AT TIME ZONE zone.name
      AND a.created_at < (p_to + 1)::timestamp AT TIME ZONE zone.name
  ), ranked AS (
    SELECT f.*, CASE WHEN f.took_part THEN 6 WHEN f.has_class THEN 5 WHEN f.offer_state = 'accepted' THEN 4
      WHEN f.decision = 'admit' THEN 3 WHEN f.submitted_at IS NOT NULL THEN 2 ELSE 1 END AS step FROM found f
  ), furthest AS (
    SELECT DISTINCT ON (r.person_id) r.* FROM ranked r ORDER BY r.person_id, r.step DESC, r.created_at DESC, r.id
  )
  SELECT f.person_id, f.id, f.deployment_id, f.step, CASE
    WHEN f.step = 6 THEN NULL
    WHEN f.state = 'withdrawn' AND f.step < 5 THEN 'withdrew'
    WHEN f.step = 1 THEN 'not_sent'
    WHEN f.step = 2 THEN CASE
      WHEN f.decision = 'deny' THEN 'not_admitted' WHEN f.decision = 'waitlist' THEN 'admission_waitlist'
      WHEN f.decision = 'defer' THEN 'decision_postponed'
      WHEN EXISTS (SELECT 1 FROM admission_application_review_items i WHERE i.application_id = f.id
        AND i.item_kind = 'information_request' AND i.state = 'open') THEN 'question_open'
      ELSE 'decision_waiting' END
    WHEN f.step IN (3, 4) AND EXISTS (SELECT 1 FROM enrollment_deferrals x
      WHERE x.offer_id = f.offer_id AND x.ended_at IS NULL) THEN 'deferred'
    WHEN f.step = 3 THEN CASE
      WHEN f.offer_state = 'declined' THEN 'offer_declined' WHEN f.offer_state = 'withdrawn' THEN 'offer_withdrawn'
      WHEN f.offer_state = 'expired' OR f.expires_at <= now() THEN 'offer_expired'
      WHEN EXISTS (SELECT 1 FROM admission_offer_conditions c WHERE c.offer_id = f.offer_id AND c.state = 'open') THEN 'condition_open'
      ELSE 'offer_waiting' END
    WHEN f.step = 4 THEN CASE
      WHEN EXISTS (SELECT 1 FROM waitlist_entries e JOIN registration_windows w ON w.id = e.window_id
        WHERE w.deployment_id = f.deployment_id AND e.person_id = f.person_id AND e.state IN ('waiting', 'offered')) THEN 'seat_waiting'
      ELSE 'no_class' END
    WHEN EXISTS (SELECT 1 FROM enrollment_deferrals x JOIN enrollments e ON e.id = x.enrollment_id
      WHERE x.ended_at IS NULL AND e.person_id = f.person_id AND e.deployment_id = f.deployment_id) THEN 'deferred'
    WHEN NOT f.now_in_class THEN 'left_before_start'
    WHEN f.has_met THEN 'not_attended' ELSE 'class_not_met' END
  FROM furthest f
$$;

CREATE FUNCTION becomuna_auth.require_progress_reader(p_operation uuid, p_from date, p_to date) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_exit_reader(p_operation);
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 1096 THEN
    RAISE EXCEPTION 'choose up to three years' USING ERRCODE='check_violation';
  END IF;
END $$;

-- The number who reached each step, and why the others stopped where they did.
-- Without days it covers the year up to today, in the time zone of the school.
CREATE FUNCTION becomuna_auth.application_progress_summary(p_operation uuid, p_deployment uuid, p_from date, p_to date)
RETURNS TABLE(from_day date, to_day date, steps integer[], stopped jsonb, without_application integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_zone text := becomuna_auth.school_office_timezone(p_operation);
  v_to date := coalesce(p_to, (now() AT TIME ZONE v_zone)::date);
  v_from date := coalesce(p_from, v_to - 364);
BEGIN
  PERFORM becomuna_auth.require_progress_reader(p_operation, v_from, v_to);
  RETURN QUERY
  WITH people AS MATERIALIZED (SELECT * FROM becomuna_auth.application_progress(p_operation, p_deployment, v_from, v_to))
  SELECT v_from, v_to, ARRAY(SELECT (SELECT count(*)::integer FROM people p WHERE p.step >= n) FROM generate_series(1, 6) n ORDER BY n),
    coalesce((SELECT jsonb_agg(jsonb_build_object('step', g.step, 'reason', g.reason, 'people', g.total) ORDER BY g.step, g.total DESC, g.reason)
      FROM (SELECT p.step, p.reason, count(*)::integer AS total FROM people p WHERE p.reason IS NOT NULL GROUP BY p.step, p.reason) g), '[]'::jsonb),
    (SELECT count(DISTINCT ce.person_id)::integer FROM class_enrollments ce
      WHERE ce.operation_id = p_operation AND (p_deployment IS NULL OR ce.deployment_id = p_deployment)
        AND ce.created_at >= v_from::timestamp AT TIME ZONE v_zone AND ce.created_at < (v_to + 1)::timestamp AT TIME ZONE v_zone
        AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.person_id = ce.person_id AND a.deployment_id = ce.deployment_id));
END $$;

-- The people behind one number, by name.
CREATE FUNCTION becomuna_auth.application_progress_people(
  p_operation uuid, p_deployment uuid, p_from date, p_to date, p_step integer, p_reason text, p_limit integer, p_after uuid
) RETURNS TABLE(person_id uuid, person_name text, application_id uuid, deployment_id uuid, deployment_name text, step integer, reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_organization uuid := (SELECT operator_id FROM operations WHERE id = p_operation);
BEGIN
  PERFORM becomuna_auth.require_progress_reader(p_operation, p_from, p_to);
  RETURN QUERY
  WITH named AS MATERIALIZED (
    SELECT p.*, becomuna_auth.private_message_name(v_organization, p.person_id) AS name
    FROM becomuna_auth.application_progress(p_operation, p_deployment, p_from, p_to) p
    WHERE p.step = p_step AND p.reason IS NOT DISTINCT FROM p_reason)
  SELECT n.person_id, n.name, n.application_id, d.id, d.name, n.step, n.reason
  FROM named n JOIN deployments d ON d.id = n.deployment_id
  WHERE p_after IS NULL OR (lower(n.name), n.person_id) > (SELECT lower(x.name), x.person_id FROM named x WHERE x.person_id = p_after)
  ORDER BY lower(n.name), n.person_id LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.deployment_applications_open(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.deployment_applications_closed(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.deployment_admission(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_admission(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_offer_conditions_met() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_message_applicants(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_record_conversations(uuid, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.notify_seat_offered(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.offer_next_seat(uuid, uuid, interval) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.pass_on_unclaimed_seats(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_class_waitlists(uuid, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.offer_waitlist_seat(uuid, text, uuid, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_seat_offers(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.leave_program_classes(uuid, uuid, uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.close_enrollment_deferral() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.defer_enrollment(uuid, text, uuid, uuid, uuid, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.end_enrollment_deferral(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.open_enrollment_deferrals() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_enrollment_deferrals(uuid, uuid, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_enrollment_deferrals(integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.application_progress(uuid, uuid, date, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_progress_reader(uuid, date, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.application_progress_summary(uuid, uuid, date, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.application_progress_people(uuid, uuid, date, date, integer, text, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.deployment_admission(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_admission(uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_record_conversations(uuid, text, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_class_waitlists(uuid, uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.offer_waitlist_seat(uuid, text, uuid, uuid, integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_seat_offers(uuid[]) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.defer_enrollment(uuid, text, uuid, uuid, uuid, date, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.end_enrollment_deferral(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_enrollment_deferrals(uuid, uuid, uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_enrollment_deferrals(integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.application_progress_summary(uuid, uuid, date, date) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.application_progress_people(uuid, uuid, date, date, integer, text, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.pass_on_unclaimed_seats(integer) TO becomuna_communications_worker, becomuna_api_email;
