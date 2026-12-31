-- 0285-program-pathways: a program's requirements arranged as a pathway.
-- 1. Requirements may sit in a named section, where a learner completes all of
--    them or chooses some, and may wait for earlier ones. The requirement
--    engine is unchanged: learning_requirements and their assignments.
-- 2. One evaluator says where a learner stands. The learner, their family,
--    staff and the program's certificate all read it.
-- 3. A program certificate may follow the pathway, so electives count. It is
--    approved, issued, checked and withdrawn by the existing award functions.
-- Four new tables. Changes no existing row.

CREATE TABLE public.learning_requirement_sections (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  offering_version_id uuid NOT NULL REFERENCES public.offering_versions(id),
  title text NOT NULL,
  choose_count integer,
  position integer NOT NULL,
  created_by uuid NOT NULL REFERENCES public.persons(id),
  CONSTRAINT learning_requirement_sections_title_check CHECK (title = btrim(title) AND char_length(title) BETWEEN 1 AND 120),
  CONSTRAINT learning_requirement_sections_choose_check CHECK (choose_count IS NULL OR choose_count BETWEEN 1 AND 100),
  CONSTRAINT learning_requirement_sections_position_check CHECK (position BETWEEN 0 AND 1000)
);
CREATE INDEX learning_requirement_sections_offering_idx ON public.learning_requirement_sections(offering_version_id);

CREATE TABLE public.learning_requirement_placements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  requirement_id uuid NOT NULL REFERENCES public.learning_requirements(id),
  section_id uuid REFERENCES public.learning_requirement_sections(id),
  position integer NOT NULL,
  CONSTRAINT learning_requirement_placements_requirement_id_key UNIQUE (requirement_id),
  CONSTRAINT learning_requirement_placements_position_check CHECK (position BETWEEN 0 AND 1000)
);
CREATE INDEX learning_requirement_placements_section_idx ON public.learning_requirement_placements(section_id);

CREATE TABLE public.learning_requirement_prerequisites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  requirement_id uuid NOT NULL REFERENCES public.learning_requirements(id),
  prerequisite_id uuid NOT NULL REFERENCES public.learning_requirements(id),
  CONSTRAINT learning_requirement_prerequisites_requirement_id_prerequisite_id_key UNIQUE (requirement_id, prerequisite_id),
  CONSTRAINT learning_requirement_prerequisites_distinct_check CHECK (requirement_id <> prerequisite_id)
);
CREATE INDEX learning_requirement_prerequisites_prerequisite_idx ON public.learning_requirement_prerequisites(prerequisite_id);

CREATE TABLE public.credential_version_pathways (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  credential_version_id uuid NOT NULL REFERENCES public.credential_versions(id),
  CONSTRAINT credential_version_pathways_credential_version_id_key UNIQUE (credential_version_id)
);

ALTER TABLE public.learning_requirement_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_requirement_placements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_requirement_prerequisites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credential_version_pathways ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.learning_requirement_sections, public.learning_requirement_placements,
  public.learning_requirement_prerequisites, public.credential_version_pathways FROM PUBLIC, becomuna_app;

-- 1. Setting up the pathway ---------------------------------------------------

-- The offering version, for someone who may write its publisher's catalog.
CREATE FUNCTION becomuna_auth.require_pathway_author(
  p_session uuid, p_digest text, p_operation uuid, p_offering_version uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid;
BEGIN
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  IF NOT EXISTS (
    SELECT 1 FROM offering_versions ov JOIN offerings off ON off.id = ov.offering_id
    JOIN programs prog ON prog.id = off.program_id JOIN operations op ON op.id = p_operation
    WHERE ov.id = p_offering_version AND prog.publisher_id = op.operator_id
  ) THEN
    RAISE EXCEPTION 'offering version is unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/pathway/' || p_offering_version::text, 0));
  RETURN v_actor;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_pathway_author(uuid,text,uuid,uuid) FROM PUBLIC;

-- Adds a section or changes it. How many to choose is settled once a learner
-- has been given one of its requirements; its name is not.
CREATE FUNCTION becomuna_auth.save_requirement_section(
  p_session uuid, p_digest text, p_operation uuid, p_offering_version uuid, p_section uuid,
  p_title text, p_choose integer, p_position integer
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_prior learning_requirement_sections%ROWTYPE;
BEGIN
  v_actor := becomuna_auth.require_pathway_author(p_session, p_digest, p_operation, p_offering_version);
  SELECT * INTO v_prior FROM learning_requirement_sections WHERE id = p_section FOR UPDATE;
  IF v_prior.id IS NOT NULL AND v_prior.offering_version_id <> p_offering_version THEN
    RAISE EXCEPTION 'requirement section is unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_prior.id IS NULL THEN
    IF (SELECT count(*) FROM learning_requirement_sections WHERE offering_version_id = p_offering_version) >= 50 THEN
      RAISE EXCEPTION 'too many requirement sections' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO learning_requirement_sections(id, offering_version_id, title, choose_count, position, created_by)
    VALUES (p_section, p_offering_version, btrim(p_title), p_choose, p_position, v_actor);
  ELSE
    IF v_prior.choose_count IS DISTINCT FROM p_choose AND EXISTS (
      SELECT 1 FROM learning_requirement_placements pl JOIN learner_requirement_assignments a ON a.requirement_id = pl.requirement_id
      WHERE pl.section_id = p_section) THEN
      RAISE EXCEPTION 'requirement is already in use' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE learning_requirement_sections SET title = btrim(p_title), choose_count = p_choose, position = p_position
    WHERE id = p_section;
  END IF;
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'program_pathway.section_saved', 'offering_version', p_offering_version,
    jsonb_build_object('sectionId', p_section));
  RETURN p_section;
END $$;

CREATE FUNCTION becomuna_auth.remove_requirement_section(
  p_session uuid, p_digest text, p_operation uuid, p_section uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_offering uuid;
BEGIN
  SELECT offering_version_id INTO v_offering FROM learning_requirement_sections WHERE id = p_section;
  v_actor := becomuna_auth.require_pathway_author(p_session, p_digest, p_operation, v_offering);
  IF EXISTS (SELECT 1 FROM learning_requirement_placements WHERE section_id = p_section) THEN
    RAISE EXCEPTION 'requirement section is not empty' USING ERRCODE = 'check_violation';
  END IF;
  DELETE FROM learning_requirement_sections WHERE id = p_section;
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'program_pathway.section_removed', 'offering_version', v_offering,
    jsonb_build_object('sectionId', p_section));
  RETURN true;
END $$;

-- Puts a requirement in a section, or among those everyone completes, and
-- names what has to be finished first. Settled once a learner has been given
-- the requirement: what they were asked to do does not change under them.
CREATE FUNCTION becomuna_auth.arrange_learning_requirement(
  p_session uuid, p_digest text, p_operation uuid, p_requirement uuid,
  p_section uuid, p_position integer, p_prerequisites uuid[]
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_offering uuid; v_before uuid[] := coalesce(p_prerequisites, '{}');
BEGIN
  SELECT offering_version_id INTO v_offering FROM learning_requirements WHERE id = p_requirement;
  v_actor := becomuna_auth.require_pathway_author(p_session, p_digest, p_operation, v_offering);
  IF EXISTS (SELECT 1 FROM learner_requirement_assignments WHERE requirement_id = p_requirement) THEN
    RAISE EXCEPTION 'requirement is already in use' USING ERRCODE = 'check_violation';
  END IF;
  IF (p_section IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM learning_requirement_sections WHERE id = p_section AND offering_version_id = v_offering))
     OR cardinality(v_before) > 20
     OR EXISTS (SELECT 1 FROM unnest(v_before) x(id) WHERE NOT EXISTS (
        SELECT 1 FROM learning_requirements lr WHERE lr.id = x.id AND lr.offering_version_id = v_offering)) THEN
    RAISE EXCEPTION 'requirement arrangement is invalid' USING ERRCODE = 'check_violation';
  END IF;
  DELETE FROM learning_requirement_prerequisites WHERE requirement_id = p_requirement;
  IF EXISTS (
    WITH RECURSIVE earlier(id) AS (
      SELECT unnest(v_before)
      UNION
      SELECT p.prerequisite_id FROM learning_requirement_prerequisites p JOIN earlier e ON e.id = p.requirement_id
    ) SELECT 1 FROM earlier WHERE id = p_requirement
  ) THEN
    RAISE EXCEPTION 'requirements wait for each other' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO learning_requirement_prerequisites(requirement_id, prerequisite_id)
  SELECT DISTINCT p_requirement, x FROM unnest(v_before) x;
  INSERT INTO learning_requirement_placements(requirement_id, section_id, position)
  VALUES (p_requirement, p_section, p_position)
  ON CONFLICT (requirement_id) DO UPDATE SET section_id = excluded.section_id, position = excluded.position;
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'program_pathway.requirement_arranged', 'learning_requirement', p_requirement,
    jsonb_build_object('sectionId', p_section, 'after', to_jsonb(v_before)));
  RETURN p_requirement;
END $$;

-- Takes back a requirement added by mistake, while no learner has it.
CREATE FUNCTION becomuna_auth.remove_learning_requirement(
  p_session uuid, p_digest text, p_operation uuid, p_requirement uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_offering uuid;
BEGIN
  SELECT offering_version_id INTO v_offering FROM learning_requirements WHERE id = p_requirement;
  v_actor := becomuna_auth.require_pathway_author(p_session, p_digest, p_operation, v_offering);
  IF EXISTS (SELECT 1 FROM learner_requirement_assignments WHERE requirement_id = p_requirement)
     OR EXISTS (SELECT 1 FROM admission_offer_conditions WHERE learning_requirement_id = p_requirement)
     OR EXISTS (SELECT 1 FROM learning_requirement_prerequisites WHERE prerequisite_id = p_requirement) THEN
    RAISE EXCEPTION 'requirement is already in use' USING ERRCODE = 'check_violation';
  END IF;
  DELETE FROM learning_requirement_prerequisites WHERE requirement_id = p_requirement;
  DELETE FROM learning_requirement_placements WHERE requirement_id = p_requirement;
  DELETE FROM learning_requirements WHERE id = p_requirement;
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'program_pathway.requirement_removed', 'offering_version', v_offering,
    jsonb_build_object('requirementId', p_requirement));
  RETURN true;
END $$;

-- As 0147, and a learner who already completed a class before the requirement
-- reached them starts with it met.
CREATE OR REPLACE FUNCTION becomuna_auth.provision_learning_requirements_for_enrollment(
  p_enrollment uuid, p_assigned_by uuid
) RETURNS TABLE (assignment_id uuid, requirement_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE en enrollments%ROWTYPE; dep deployments%ROWTYPE; v_outcome uuid;
BEGIN
  SELECT * INTO en FROM enrollments WHERE id = p_enrollment FOR UPDATE;
  IF en.id IS NULL OR en.state NOT IN ('pending', 'active') THEN
    RETURN;
  END IF;
  SELECT * INTO dep FROM deployments WHERE id = en.deployment_id;
  INSERT INTO learner_requirement_assignments(id, enrollment_id, requirement_id, assigned_by, due_at, state)
  SELECT gen_random_uuid(), en.id, lr.id, p_assigned_by, NULL, 'assigned'
  FROM learning_requirements lr
  WHERE lr.offering_version_id = dep.offering_version_id
    AND NOT EXISTS (SELECT 1 FROM learner_requirement_assignments a
      WHERE a.enrollment_id = en.id AND a.requirement_id = lr.id AND a.state NOT IN ('cancelled', 'expired'))
  ORDER BY lr.id;
  IF FOUND THEN
    FOR v_outcome IN
      SELECT o.id FROM class_outcomes o JOIN class_enrollments ce ON ce.id = o.class_enrollment_id
      WHERE ce.person_id = en.person_id AND ce.deployment_id = en.deployment_id AND o.is_current
      ORDER BY (o.kind = 'completion') DESC, o.decided_at, o.id
    LOOP
      PERFORM becomuna_auth.apply_outcome_to_learner_requirements(v_outcome);
    END LOOP;
  END IF;
  RETURN QUERY
  SELECT a.id, a.requirement_id, a.state FROM learner_requirement_assignments a
  JOIN learning_requirements lr ON lr.id = a.requirement_id AND lr.offering_version_id = dep.offering_version_id
  WHERE a.enrollment_id = en.id AND a.state NOT IN ('cancelled', 'expired')
  ORDER BY a.requirement_id;
END $$;

-- Learners who enrolled before a requirement was added do not have it. A
-- requirement staff cancelled for one learner stays cancelled.
CREATE FUNCTION becomuna_auth.enrollments_missing_requirements(p_deployment uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT en.id FROM enrollments en JOIN deployments dep ON dep.id = en.deployment_id
  WHERE en.deployment_id = p_deployment AND en.state IN ('pending', 'active') AND EXISTS (
    SELECT 1 FROM learning_requirements lr WHERE lr.offering_version_id = dep.offering_version_id
      AND NOT EXISTS (SELECT 1 FROM learner_requirement_assignments a WHERE a.enrollment_id = en.id AND a.requirement_id = lr.id))
  ORDER BY en.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.enrollments_missing_requirements(uuid) FROM PUBLIC;

-- Gives everyone enrolled the requirements they are missing, 200 at a time.
CREATE FUNCTION becomuna_auth.give_program_requirements(
  p_session uuid, p_digest text, p_deployment uuid
) RETURNS TABLE (updated integer, remaining integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_operation uuid; v_enrollment uuid; v_done integer := 0;
BEGIN
  SELECT dep.operation_id INTO v_operation FROM deployments dep WHERE dep.id = p_deployment;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, v_operation, p_deployment, NULL, 'write_enrollment');
  FOR v_enrollment IN SELECT x FROM becomuna_auth.enrollments_missing_requirements(p_deployment) x LIMIT 200 LOOP
    INSERT INTO learner_requirement_assignments(id, enrollment_id, requirement_id, assigned_by, due_at, state)
    SELECT gen_random_uuid(), v_enrollment, lr.id, v_actor, NULL, 'assigned'
    FROM deployments dep JOIN learning_requirements lr ON lr.offering_version_id = dep.offering_version_id
    WHERE dep.id = p_deployment AND NOT EXISTS (
      SELECT 1 FROM learner_requirement_assignments a WHERE a.enrollment_id = v_enrollment AND a.requirement_id = lr.id);
    PERFORM becomuna_auth.apply_outcome_to_learner_requirements(o.id)
    FROM enrollments en JOIN class_enrollments ce ON ce.person_id = en.person_id AND ce.deployment_id = en.deployment_id
    JOIN class_outcomes o ON o.class_enrollment_id = ce.id AND o.is_current
    WHERE en.id = v_enrollment;
    v_done := v_done + 1;
  END LOOP;
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'program_pathway.requirements_given', 'deployment', p_deployment,
    jsonb_build_object('learners', v_done));
  RETURN QUERY SELECT v_done, (SELECT count(*)::integer FROM becomuna_auth.enrollments_missing_requirements(p_deployment));
END $$;

-- 2. Where a learner stands ---------------------------------------------------

-- What each class of the programs teaches now.
CREATE FUNCTION becomuna_auth.program_class_courses(p_deployments uuid[])
RETURNS TABLE (class_id uuid, deployment_id uuid, title text, state text, starts_at timestamptz, ends_at timestamptz, course_version_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT DISTINCT ON (c.id) c.id, c.deployment_id, c.title, c.state, c.starts_at, c.ends_at, ca.course_version_id
  FROM classes c
  JOIN class_curriculum_adoptions cca ON cca.class_id = c.id AND (cca.valid_to IS NULL OR cca.valid_to > now())
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  WHERE c.deployment_id = ANY(p_deployments) AND c.state <> 'cancelled'
  ORDER BY c.id, (cca.valid_from <= now()) DESC, cca.valid_from DESC, cca.id DESC
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_class_courses(uuid[]) FROM PUBLIC;

-- The one evaluator. A requirement is met when staff waived it or the class
-- that met it is completed; a grade in an unfinished class is not enough.
-- Dates are days where the program runs.
CREATE FUNCTION becomuna_auth.program_pathway_items(p_enrollments uuid[])
RETURNS TABLE (
  enrollment_id uuid, assignment_id uuid, requirement_id uuid, section_id uuid, item_order bigint,
  title text, description text, state text, met boolean, status text, waiting_for text[], late boolean,
  class_id uuid, class_title text, class_starts_on date, class_ends_on date, registration_open boolean,
  due_on date, completed_on date
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH scope AS MATERIALIZED (
    SELECT en.id, en.deployment_id, z.tz, (now() AT TIME ZONE z.tz)::date AS today
    FROM enrollments en JOIN deployments dep ON dep.id = en.deployment_id
    CROSS JOIN LATERAL (SELECT becomuna_auth.school_office_timezone(dep.operation_id) AS tz) z
    WHERE en.id = ANY(p_enrollments)
  ), teaches AS MATERIALIZED (
    SELECT t.*, EXISTS (SELECT 1 FROM registration_windows w WHERE w.class_id = t.class_id AND w.state = 'open'
        AND w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now()))
      AND t.state = 'active' AND (t.ends_at IS NULL OR t.ends_at > now()) AS is_open
    FROM becomuna_auth.program_class_courses(ARRAY(SELECT DISTINCT deployment_id FROM scope)) t
  ), item AS MATERIALIZED (
    SELECT s.id AS enrollment_id, s.tz, s.today, a.id AS assignment_id, r.id AS requirement_id, a.state, a.due_at,
      pl.section_id, sec.choose_count,
      row_number() OVER (PARTITION BY s.id ORDER BY sec.position NULLS FIRST, sec.created_at, sec.id,
        pl.position NULLS FIRST, r.created_at, r.id) AS item_order,
      coalesce(nullif(btrim(r.rule->>'title'), ''), cv.title, 'Program requirement') AS title,
      nullif(btrim(r.rule->>'description'), '') AS description,
      a.state = 'waived' AS waived,
      a.state = 'waived' OR (a.state = 'satisfied' AND proof.decided_at IS NOT NULL) AS met,
      proof.decided_at, proof.class_id AS proof_class_id, proof.title AS proof_title,
      doing.class_id AS doing_id, doing.title AS doing_title, doing.starts_at AS doing_starts, doing.ends_at AS doing_ends,
      offered.class_id AS offered_id, offered.title AS offered_title, offered.starts_at AS offered_starts, offered.ends_at AS offered_ends
    FROM scope s
    JOIN learner_requirement_assignments a ON a.enrollment_id = s.id AND a.state NOT IN ('cancelled', 'expired')
    JOIN learning_requirements r ON r.id = a.requirement_id
    LEFT JOIN course_versions cv ON cv.id = r.required_course_version_id
    LEFT JOIN learning_requirement_placements pl ON pl.requirement_id = r.id
    LEFT JOIN learning_requirement_sections sec ON sec.id = pl.section_id
    LEFT JOIN LATERAL (
      SELECT o.decided_at, c.id AS class_id, c.title FROM class_outcomes cited
      JOIN class_outcomes o ON o.class_enrollment_id = cited.class_enrollment_id AND o.is_current
        AND (o.kind = 'completion' OR (o.id = cited.id AND o.kind <> 'grade'))
      JOIN classes c ON c.id = o.class_id
      WHERE cited.id = a.outcome_id ORDER BY (o.kind = 'completion') DESC, o.decided_at DESC LIMIT 1
    ) proof ON true
    LEFT JOIN LATERAL (
      SELECT t.* FROM class_enrollments ce JOIN teaches t ON t.class_id = ce.class_id
      WHERE ce.enrollment_id = s.id AND ce.state IN ('pending', 'active') AND t.course_version_id = r.required_course_version_id
      ORDER BY t.starts_at NULLS FIRST, t.class_id LIMIT 1
    ) doing ON true
    LEFT JOIN LATERAL (
      SELECT t.* FROM teaches t WHERE t.deployment_id = s.deployment_id AND t.is_open
        AND t.course_version_id = r.required_course_version_id
      ORDER BY t.starts_at NULLS LAST, t.class_id LIMIT 1
    ) offered ON true
  ), placed AS (
    SELECT i.*, i.choose_count IS NOT NULL
        AND count(*) FILTER (WHERE i.met) OVER section >= least(i.choose_count, count(*) OVER section) AS enough,
      coalesce(before.titles, '{}'::text[]) AS waiting_for, coalesce(before.blocked, false) AS blocked
    FROM item i
    LEFT JOIN LATERAL (
      SELECT array_agg(p.title ORDER BY p.item_order) AS titles, bool_or(p.doing_id IS NULL) AS blocked
      FROM learning_requirement_prerequisites q
      JOIN item p ON p.requirement_id = q.prerequisite_id AND p.enrollment_id = i.enrollment_id AND NOT p.met
      WHERE q.requirement_id = i.requirement_id AND NOT i.met
    ) before ON true
    WINDOW section AS (PARTITION BY i.enrollment_id, i.section_id)
  ), told AS (
    SELECT p.*, CASE WHEN p.waived THEN 'waived' WHEN p.met THEN 'completed'
        WHEN p.doing_id IS NOT NULL THEN CASE WHEN (p.doing_starts AT TIME ZONE p.tz)::date > p.today THEN 'registered' ELSE 'in_progress' END
        WHEN p.enough THEN 'not_needed' WHEN p.blocked THEN 'waiting' ELSE 'available' END AS status
    FROM placed p
  )
  SELECT t.enrollment_id, t.assignment_id, t.requirement_id, t.section_id, t.item_order, t.title, t.description, t.state, t.met, t.status,
    CASE WHEN t.status = 'not_needed' THEN '{}'::text[] ELSE t.waiting_for END,
    NOT t.met AND NOT t.enough AND (coalesce((t.due_at AT TIME ZONE t.tz)::date < t.today, false)
      OR coalesce((t.doing_ends AT TIME ZONE t.tz)::date < t.today, false)),
    CASE WHEN t.met THEN t.proof_class_id ELSE coalesce(t.doing_id, t.offered_id) END,
    CASE WHEN t.met THEN t.proof_title WHEN t.doing_id IS NOT NULL THEN t.doing_title ELSE t.offered_title END,
    CASE WHEN NOT t.met THEN (CASE WHEN t.doing_id IS NOT NULL THEN t.doing_starts ELSE t.offered_starts END AT TIME ZONE t.tz)::date END,
    CASE WHEN NOT t.met THEN (CASE WHEN t.doing_id IS NOT NULL THEN t.doing_ends ELSE t.offered_ends END AT TIME ZONE t.tz)::date END,
    t.status = 'available' AND t.offered_id IS NOT NULL,
    (t.due_at AT TIME ZONE t.tz)::date,
    CASE WHEN t.met THEN (t.decided_at AT TIME ZONE t.tz)::date END
  FROM told t
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_pathway_items(uuid[]) FROM PUBLIC;

-- How many are met of how many it takes: all of the required ones, and as many
-- as each section asks for.
CREATE FUNCTION becomuna_auth.program_pathway_totals(p_enrollments uuid[])
RETURNS TABLE (enrollment_id uuid, met integer, needed integer, complete boolean, sections jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH part AS (
    SELECT i.enrollment_id, i.section_id, sec.title, sec.choose_count, min(i.item_order) AS first,
      count(*) FILTER (WHERE i.met) AS met, least(coalesce(sec.choose_count, count(*)), count(*)) AS needed
    FROM becomuna_auth.program_pathway_items(p_enrollments) i
    LEFT JOIN learning_requirement_sections sec ON sec.id = i.section_id
    GROUP BY i.enrollment_id, i.section_id, sec.title, sec.choose_count
  )
  SELECT p.enrollment_id, sum(least(p.met, p.needed))::integer, sum(p.needed)::integer, bool_and(p.met >= p.needed),
    coalesce(jsonb_agg(jsonb_build_object('sectionId', p.section_id, 'title', p.title, 'choose', p.choose_count,
      'met', least(p.met, p.needed), 'needed', p.needed) ORDER BY p.first) FILTER (WHERE p.section_id IS NOT NULL), '[]'::jsonb)
  FROM part p GROUP BY p.enrollment_id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_pathway_totals(uuid[]) FROM PUBLIC;

-- What finishing the program earns, and the day it was earned.
CREATE FUNCTION becomuna_auth.program_pathway_credentials(p_enrollment uuid)
RETURNS TABLE (title text, kind text, follows_pathway boolean, automatic boolean, earned_on date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT x.title, x.award_kind, x.follows, x.automatic, x.earned_on FROM (
    SELECT DISTINCT ON (d.id) d.id, d.title, v.award_kind,
      EXISTS (SELECT 1 FROM credential_version_pathways w WHERE w.credential_version_id = v.id) AS follows,
      v.issues_automatically AND v.requires_completion AS automatic,
      (got.issued_at AT TIME ZONE becomuna_auth.school_office_timezone(dep.operation_id))::date AS earned_on
    FROM enrollments en JOIN deployments dep ON dep.id = en.deployment_id
    JOIN credential_versions v ON v.award_deployment_id = dep.id AND v.award_kind IS NOT NULL
    JOIN credential_definitions d ON d.id = v.definition_id
    LEFT JOIN LATERAL (SELECT i.issued_at FROM credential_issuances i WHERE i.credential_version_id = v.id
      AND i.award_enrollment_id = en.id AND becomuna_auth.credential_status(i.id) = 'current' ORDER BY i.issued_at DESC LIMIT 1) got ON true
    WHERE en.id = p_enrollment AND (v.state = 'published' OR got.issued_at IS NOT NULL)
    ORDER BY d.id, (got.issued_at IS NOT NULL) DESC, v.revision DESC
  ) x ORDER BY x.title, x.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_pathway_credentials(uuid) FROM PUBLIC;

-- The whole pathway of each enrollment. Callers decide who may read which.
CREATE FUNCTION becomuna_auth.program_pathways(p_enrollments uuid[])
RETURNS TABLE (
  enrollment_id uuid, person_id uuid, given_name text, family_name text, is_self boolean,
  deployment_id uuid, deployment_name text, state text, met integer, needed integer, complete boolean,
  sections jsonb, steps jsonb, credentials jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH steps AS MATERIALIZED (
    SELECT i.enrollment_id, jsonb_agg(jsonb_build_object(
      'assignmentId', i.assignment_id, 'requirementId', i.requirement_id, 'sectionId', i.section_id,
      'title', i.title, 'description', i.description, 'state', i.state, 'status', i.status, 'waitingFor', to_jsonb(i.waiting_for), 'late', i.late,
      'classId', i.class_id, 'classTitle', i.class_title, 'classStartsOn', i.class_starts_on, 'classEndsOn', i.class_ends_on,
      'registrationOpen', i.registration_open, 'dueOn', i.due_on, 'completedOn', i.completed_on) ORDER BY i.item_order) AS list
    FROM becomuna_auth.program_pathway_items(p_enrollments) i GROUP BY i.enrollment_id
  ), totals AS MATERIALIZED (SELECT * FROM becomuna_auth.program_pathway_totals(p_enrollments))
  SELECT en.id, en.person_id, person.given_name, person.family_name, en.person_id = becomuna_auth.actor(),
    dep.id, dep.name, en.state, coalesce(t.met, 0), coalesce(t.needed, 0), coalesce(t.complete, false),
    coalesce(t.sections, '[]'::jsonb), coalesce(s.list, '[]'::jsonb),
    CASE WHEN en.person_id = becomuna_auth.actor()
      OR becomuna_auth.can_guardian_read_achievement(en.person_id, dep.operation_id, 'credentials')
      OR becomuna_auth.has_role_permission(dep.operation_id, dep.id, NULL, 'issue_learning_credential')
      OR becomuna_auth.actor_covers(scope.id, 'issue_learning_credential')
    THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('title', c.title, 'kind', c.kind, 'followsPathway', c.follows_pathway,
        'automatic', c.automatic, 'earnedOn', c.earned_on)), '[]'::jsonb)
      FROM becomuna_auth.program_pathway_credentials(en.id) c)
    ELSE '[]'::jsonb END
  FROM enrollments en JOIN deployments dep ON dep.id = en.deployment_id
  JOIN persons person ON person.id = en.person_id
  LEFT JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = dep.operation_id
  LEFT JOIN totals t ON t.enrollment_id = en.id
  LEFT JOIN steps s ON s.enrollment_id = en.id
  WHERE en.id = ANY(p_enrollments)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_pathways(uuid[]) FROM PUBLIC;

-- The programs of the actor and of those they enroll for, as
-- my_program_enrollments, each with its whole pathway.
CREATE FUNCTION becomuna_auth.my_program_pathways(p_limit integer, p_after uuid)
RETURNS TABLE (
  enrollment_id uuid, person_id uuid, given_name text, family_name text, is_self boolean,
  deployment_id uuid, deployment_name text, state text, met integer, needed integer, complete boolean,
  sections jsonb, steps jsonb, credentials jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT * FROM becomuna_auth.program_pathways(ARRAY(
    SELECT m.enrollment_id FROM becomuna_auth.my_program_enrollments(p_limit, p_after) m)) p ORDER BY p.enrollment_id
$$;

-- One pathway: for the learner, whoever enrolls for them, and enrollment staff.
CREATE FUNCTION becomuna_auth.enrollment_pathway(p_enrollment uuid)
RETURNS TABLE (
  enrollment_id uuid, person_id uuid, given_name text, family_name text, is_self boolean,
  deployment_id uuid, deployment_name text, state text, met integer, needed integer, complete boolean,
  sections jsonb, steps jsonb, credentials jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH allowed AS MATERIALIZED (
    SELECT en.id FROM enrollments en JOIN deployments dep ON dep.id = en.deployment_id
    JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = dep.operation_id
    WHERE en.id = p_enrollment AND (becomuna_auth.actor_is_self_or_enrollment_guardian(en.person_id)
      OR becomuna_auth.actor_covers(scope.id, 'write_enrollment'))
  )
  SELECT * FROM becomuna_auth.program_pathways(ARRAY(SELECT id FROM allowed))
$$;

-- What the author sees: the requirements in order, the classes that teach
-- them, what finishing earns, and learners who are missing a requirement.
CREATE FUNCTION becomuna_auth.deployment_pathway_setup(p_deployment uuid)
RETURNS TABLE (offering_version_id uuid, sections jsonb, requirements jsonb, credentials jsonb, learners_missing integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH allowed AS MATERIALIZED (
    SELECT dep.id, dep.offering_version_id, dep.operation_id, scope.id AS scope_id FROM deployments dep
    JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = dep.operation_id
    WHERE dep.id = p_deployment AND becomuna_auth.offering_version_catalog_visible(dep.offering_version_id, 'read_catalog')
  ), teaches AS MATERIALIZED (
    SELECT * FROM becomuna_auth.program_class_courses(ARRAY(SELECT id FROM allowed)))
  SELECT d.offering_version_id,
    (SELECT coalesce(jsonb_agg(jsonb_build_object('sectionId', s.id, 'title', s.title, 'choose', s.choose_count, 'position', s.position)
        ORDER BY s.position, s.created_at, s.id), '[]'::jsonb)
      FROM learning_requirement_sections s WHERE s.offering_version_id = d.offering_version_id),
    (SELECT coalesce(jsonb_agg(jsonb_build_object('requirementId', r.id,
        'title', coalesce(nullif(btrim(r.rule->>'title'), ''), cv.title, 'Program requirement'),
        'description', nullif(btrim(r.rule->>'description'), ''), 'courseTitle', cv.title,
        'metBy', CASE WHEN r.required_course_version_id IS NULL THEN 'competency' ELSE 'course' END, 'renewAfterDays', r.refresh_after_days,
        'sectionId', pl.section_id, 'position', coalesce(pl.position, 0),
        'after', (SELECT coalesce(jsonb_agg(p.prerequisite_id ORDER BY p.prerequisite_id), '[]'::jsonb)
          FROM learning_requirement_prerequisites p WHERE p.requirement_id = r.id),
        'classes', (SELECT count(*) FROM teaches t WHERE t.course_version_id = r.required_course_version_id),
        'inUse', EXISTS (SELECT 1 FROM learner_requirement_assignments a WHERE a.requirement_id = r.id))
        ORDER BY sec.position NULLS FIRST, sec.created_at, sec.id, pl.position NULLS FIRST, r.created_at, r.id), '[]'::jsonb)
      FROM learning_requirements r
      LEFT JOIN course_versions cv ON cv.id = r.required_course_version_id
      LEFT JOIN learning_requirement_placements pl ON pl.requirement_id = r.id
      LEFT JOIN learning_requirement_sections sec ON sec.id = pl.section_id
      WHERE r.offering_version_id = d.offering_version_id),
    (SELECT coalesce(jsonb_agg(jsonb_build_object('title', cd.title, 'kind', v.award_kind, 'state', v.state)
        ORDER BY cd.title, v.revision), '[]'::jsonb)
      FROM credential_versions v JOIN credential_definitions cd ON cd.id = v.definition_id
      JOIN credential_version_pathways w ON w.credential_version_id = v.id
      WHERE v.award_deployment_id = d.id AND (v.state = 'published' OR (v.state = 'draft' AND (
        becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'author_learning_credential')
        OR becomuna_auth.actor_covers(d.scope_id, 'author_learning_credential')
        OR becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'approve_learning_credential')
        OR becomuna_auth.actor_covers(d.scope_id, 'approve_learning_credential'))))),
    CASE WHEN becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'write_enrollment')
      OR becomuna_auth.actor_covers(d.scope_id, 'write_enrollment')
    THEN (SELECT count(*)::integer FROM becomuna_auth.enrollments_missing_requirements(d.id)) ELSE 0 END
  FROM allowed d
$$;

-- Everyone in the program once, by their latest enrollment, and whether they
-- are on track. Late means a day has passed: a due date, or the end of a class
-- they are still in. Stalled means nothing under way and nothing finished for
-- 30 days.
CREATE FUNCTION becomuna_auth.program_learner_progress(p_deployment uuid)
RETURNS TABLE (enrollment_id uuid, person_id uuid, given_name text, family_name text, status text,
  met integer, needed integer, last_completed_on date, enrolled_on date, current_title text, late_title text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH latest AS MATERIALIZED (
    SELECT DISTINCT ON (en.person_id) en.id, en.person_id, en.state, en.starts_at
    FROM enrollments en WHERE en.deployment_id = p_deployment
    ORDER BY en.person_id, (en.state IN ('pending', 'active')) DESC, en.starts_at DESC, en.id DESC
  ), place AS MATERIALIZED (
    SELECT z.tz, (now() AT TIME ZONE z.tz)::date AS today FROM deployments dep
    CROSS JOIN LATERAL (SELECT becomuna_auth.school_office_timezone(dep.operation_id) AS tz) z WHERE dep.id = p_deployment
  ), items AS MATERIALIZED (
    SELECT i.enrollment_id, max(i.completed_on) AS last_completed_on,
      bool_or(i.status IN ('in_progress', 'registered')) AS under_way,
      bool_or(i.met) AS any_met,
      (array_agg(i.title ORDER BY i.item_order) FILTER (WHERE i.status IN ('in_progress', 'registered')))[1] AS current_title,
      (array_agg(i.title ORDER BY i.item_order) FILTER (WHERE i.late))[1] AS late_title
    FROM becomuna_auth.program_pathway_items(ARRAY(SELECT id FROM latest)) i GROUP BY i.enrollment_id
  ), totals AS MATERIALIZED (SELECT * FROM becomuna_auth.program_pathway_totals(ARRAY(SELECT id FROM latest)))
  SELECT l.id, l.person_id, p.given_name, p.family_name,
    CASE WHEN l.state IN ('withdrawn', 'transferred', 'cancelled') THEN 'left'
      WHEN t.needed IS NULL THEN 'no_requirements'
      WHEN t.complete THEN 'completed'
      WHEN i.late_title IS NOT NULL THEN 'late'
      WHEN i.under_way THEN 'on_track'
      WHEN NOT i.any_met THEN 'not_started'
      WHEN coalesce(i.last_completed_on, (l.starts_at AT TIME ZONE place.tz)::date) < place.today - 30 THEN 'stalled'
      ELSE 'on_track' END,
    coalesce(t.met, 0), coalesce(t.needed, 0), i.last_completed_on, (l.starts_at AT TIME ZONE place.tz)::date,
    i.current_title, i.late_title
  FROM latest l CROSS JOIN place JOIN persons p ON p.id = l.person_id
  LEFT JOIN items i ON i.enrollment_id = l.id LEFT JOIN totals t ON t.enrollment_id = l.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_learner_progress(uuid) FROM PUBLIC;

-- For enrollment staff. One row more than asked for says there is another page.
CREATE FUNCTION becomuna_auth.deployment_program_progress(
  p_deployment uuid, p_status text, p_limit integer, p_after uuid
) RETURNS TABLE (enrollment_id uuid, person_id uuid, given_name text, family_name text, status text,
  met integer, needed integer, last_completed_on date, enrolled_on date, current_title text, late_title text, counts jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH allowed AS MATERIALIZED (
    SELECT dep.id FROM deployments dep
    JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = dep.operation_id
    WHERE dep.id = p_deployment AND (becomuna_auth.actor_covers(scope.id, 'write_enrollment')
      OR becomuna_auth.has_role_permission(dep.operation_id, dep.id, NULL, 'write_enrollment'))
  ), everyone AS MATERIALIZED (
    SELECT p.* FROM allowed a CROSS JOIN LATERAL becomuna_auth.program_learner_progress(a.id) p
  ), page AS (
    SELECT e.* FROM everyone e
    WHERE (p_status IS NULL OR e.status = p_status) AND (p_after IS NULL OR
      (lower(coalesce(e.family_name, '')), lower(coalesce(e.given_name, '')), e.enrollment_id) > (
        SELECT lower(coalesce(x.family_name, '')), lower(coalesce(x.given_name, '')), x.enrollment_id FROM everyone x WHERE x.enrollment_id = p_after))
    ORDER BY lower(coalesce(e.family_name, '')), lower(coalesce(e.given_name, '')), e.enrollment_id
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 101)
  )
  -- A row without an enrollment carries the counts when the page is empty.
  SELECT page.*, (SELECT coalesce(jsonb_object_agg(c.status, c.n), '{}'::jsonb)
      FROM (SELECT e.status, count(*) AS n FROM everyone e GROUP BY e.status) c)
  FROM allowed LEFT JOIN page ON true
  ORDER BY lower(coalesce(page.family_name, '')), lower(coalesce(page.given_name, '')), page.enrollment_id
$$;

-- 3. Earlier classes first ----------------------------------------------------

-- Whether a class teaches a requirement that waits for one this person has
-- neither met nor taken a place for. Staff let someone go ahead by waiving the
-- earlier requirement.
CREATE FUNCTION becomuna_auth.class_waits_for_earlier(p_person uuid, p_class uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH target AS MATERIALIZED (
    SELECT q.prerequisite_id, c.deployment_id FROM classes c JOIN deployments dep ON dep.id = c.deployment_id
    JOIN learning_requirements r ON r.offering_version_id = dep.offering_version_id
    JOIN learning_requirement_prerequisites q ON q.requirement_id = r.id
    WHERE c.id = p_class AND r.required_course_version_id = (
      SELECT ca.course_version_id FROM class_curriculum_adoptions cca JOIN course_adoptions ca ON ca.id = cca.adoption_id
      WHERE cca.class_id = c.id AND (cca.valid_to IS NULL OR cca.valid_to > now())
      ORDER BY (cca.valid_from <= now()) DESC, cca.valid_from DESC, cca.id DESC LIMIT 1)
  ), mine AS MATERIALIZED (
    SELECT en.id, en.state FROM enrollments en WHERE en.person_id = p_person
      AND en.deployment_id = (SELECT deployment_id FROM target LIMIT 1)
  )
  SELECT EXISTS (
    SELECT 1 FROM target t
    WHERE (NOT EXISTS (SELECT 1 FROM mine WHERE state IN ('pending', 'active'))
        OR EXISTS (SELECT 1 FROM mine m JOIN learner_requirement_assignments a ON a.enrollment_id = m.id
          WHERE m.state IN ('pending', 'active') AND a.requirement_id = t.prerequisite_id AND a.state NOT IN ('cancelled', 'expired')))
      AND NOT EXISTS (SELECT 1 FROM becomuna_auth.program_pathway_items(ARRAY(SELECT id FROM mine)) i
        WHERE i.requirement_id = t.prerequisite_id AND (i.met OR i.status IN ('in_progress', 'registered')))
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_waits_for_earlier(uuid,uuid) FROM PUBLIC;

-- Every enrollment path. A move between classes keeps the place already held.
CREATE FUNCTION becomuna_auth.enforce_class_prerequisites() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_class uuid;
BEGIN
  IF TG_TABLE_NAME = 'waitlist_entries' THEN
    SELECT w.class_id INTO v_class FROM registration_windows w WHERE w.id = NEW.window_id;
  ELSE
    v_class := NEW.class_id;
  END IF;
  IF v_class IS NOT NULL AND becomuna_auth.class_waits_for_earlier(NEW.person_id, v_class) THEN
    RAISE EXCEPTION 'earlier program classes come first' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.enforce_class_prerequisites() FROM PUBLIC;
CREATE TRIGGER class_enrollments_prerequisites BEFORE INSERT ON public.class_enrollments
FOR EACH ROW WHEN (NEW.state IN ('pending', 'active') AND NEW.previous_id IS NULL)
EXECUTE FUNCTION becomuna_auth.enforce_class_prerequisites();
CREATE TRIGGER waitlist_entries_prerequisites BEFORE INSERT ON public.waitlist_entries
FOR EACH ROW WHEN (NEW.state IN ('waiting', 'offered'))
EXECUTE FUNCTION becomuna_auth.enforce_class_prerequisites();

-- 4. The certificate that follows the pathway ----------------------------------

-- The completions a finished pathway rests on, or nothing while it is
-- unfinished or a class behind it has no completion decision.
CREATE FUNCTION becomuna_auth.pathway_award_outcomes(p_enrollment uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE WHEN bool_and(done.id IS NOT NULL) THEN array_agg(DISTINCT done.id ORDER BY done.id) END
  FROM becomuna_auth.program_pathway_totals(ARRAY[p_enrollment]) t
  JOIN public.enrollments en ON en.id=t.enrollment_id
  JOIN becomuna_auth.program_pathway_items(ARRAY[p_enrollment]) i ON i.enrollment_id=en.id AND i.met
  JOIN public.learner_requirement_assignments a ON a.id=i.assignment_id AND a.state='satisfied'
  JOIN public.class_outcomes cited ON cited.id=a.outcome_id
  LEFT JOIN LATERAL (
    SELECT o.id FROM public.class_outcomes o JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
    WHERE o.class_enrollment_id=cited.class_enrollment_id AND o.kind='completion' AND o.is_current
      AND o.completion_policy_version_id IS NOT NULL AND ce.state='completed'
      AND ce.person_id=en.person_id AND ce.deployment_id=en.deployment_id
    LIMIT 1) done ON true
  WHERE t.complete
$$;
REVOKE ALL ON FUNCTION becomuna_auth.pathway_award_outcomes(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.award_follows_pathway(p_version uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.credential_version_pathways w WHERE w.credential_version_id=p_version)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.award_follows_pathway(uuid) FROM PUBLIC;

-- As create_deployment_award_draft, which writes it. The classes it lists are
-- those that teach the program's requirements today; finishing the pathway,
-- not the list, earns the award.
CREATE FUNCTION becomuna_auth.create_pathway_award_draft(
 p_session uuid,p_digest text,p_deployment uuid,p_definition uuid,p_version uuid,p_revision integer,
 p_title text,p_kind text,
 p_summary text,p_criteria text,p_skills text[],p_valid_months integer,p_expires_on date,p_signatory_name text,p_signatory_title text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_classes uuid[];
BEGIN
  PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'author_learning_credential');
  IF EXISTS (SELECT 1 FROM public.credential_versions v WHERE v.id=p_version) THEN
    IF NOT becomuna_auth.award_follows_pathway(p_version) THEN
      RAISE EXCEPTION 'award draft replay conflict' USING ERRCODE='unique_violation';
    END IF;
    SELECT array_agg(r.class_id ORDER BY r.class_id) INTO v_classes
      FROM public.credential_version_class_requirements r WHERE r.credential_version_id=p_version;
  ELSE
    SELECT array_agg(DISTINCT t.class_id) INTO v_classes
    FROM becomuna_auth.program_class_courses(ARRAY[p_deployment]) t
    JOIN public.deployments dep ON dep.id=p_deployment
    JOIN public.learning_requirements r ON r.offering_version_id=dep.offering_version_id
      AND r.required_course_version_id=t.course_version_id;
  END IF;
  IF v_classes IS NULL THEN
    RAISE EXCEPTION 'program pathway has no classes' USING ERRCODE='check_violation';
  END IF;
  PERFORM becomuna_auth.create_deployment_award_draft(p_session,p_digest,p_deployment,p_definition,p_version,p_revision,
    p_title,p_kind,v_classes,NULL::numeric,p_summary,p_criteria,p_skills,p_valid_months,p_expires_on,p_signatory_name,p_signatory_title);
  INSERT INTO public.credential_version_pathways(credential_version_id) VALUES (p_version) ON CONFLICT DO NOTHING;
  RETURN p_version;
END $$;

CREATE FUNCTION becomuna_auth.deployment_pathway_award_versions(
 p_session uuid,p_digest text,p_deployment uuid,p_permission text
) RETURNS SETOF uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,p_permission);
  RETURN QUERY SELECT w.credential_version_id FROM public.credential_version_pathways w
    JOIN public.credential_versions v ON v.id=w.credential_version_id WHERE v.award_deployment_id=p_deployment;
END $$;

-- As 0057. For an award that follows the pathway the issuer needs authority for
-- the classes the learner completed, not for electives they did not take.
CREATE OR REPLACE FUNCTION becomuna_auth.deployment_award_recipient_allowed(p_version uuid,p_enrollment uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce(EXISTS (
  SELECT 1 FROM public.credential_versions v JOIN public.enrollments e ON e.id=p_enrollment AND e.deployment_id=v.award_deployment_id
  JOIN public.deployments d ON d.id=e.deployment_id
  WHERE v.id=p_version AND v.award_deployment_id IS NOT NULL AND e.person_id<>becomuna_auth.actor()
  AND EXISTS(SELECT 1 FROM public.credential_version_class_requirements r WHERE r.credential_version_id=v.id)
  AND CASE WHEN becomuna_auth.award_follows_pathway(v.id) THEN coalesce((
    SELECT bool_and(becomuna_auth.effective_grant(e.person_id,d.operation_id,d.id,ce.class_id,p_permission))
    FROM public.class_enrollments ce WHERE ce.enrollment_id=e.id AND ce.state='completed'),false)
  ELSE NOT EXISTS(SELECT 1 FROM public.credential_version_class_requirements r
    WHERE r.credential_version_id=v.id AND NOT becomuna_auth.effective_grant(e.person_id,d.operation_id,d.id,r.class_id,p_permission)) END
 ),false)
$$;


-- As 0057; an award that follows the pathway is open to those who finished it.
CREATE OR REPLACE FUNCTION becomuna_auth.deployment_award_eligible_enrollments(
 p_session uuid,p_digest text,p_deployment uuid,p_version uuid,p_limit integer,p_after uuid
) RETURNS TABLE(enrollment_id uuid,learner_id uuid,learner_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ver public.credential_versions%ROWTYPE; actor_id uuid;
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'issue_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version AND award_deployment_id=p_deployment AND state='published';
 IF ver.id IS NULL THEN RAISE EXCEPTION 'award unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN QUERY SELECT e.id,e.person_id,concat_ws(' ',p.given_name,p.family_name)
 FROM public.enrollments e JOIN public.persons p ON p.id=e.person_id
 WHERE e.deployment_id=p_deployment AND e.state IN ('active','completed')
 AND becomuna_auth.deployment_award_recipient_allowed(p_version,e.id,'issue_learning_credential')
 AND (CASE WHEN becomuna_auth.award_follows_pathway(ver.id) THEN becomuna_auth.pathway_award_outcomes(e.id) IS NOT NULL
 WHEN ver.requires_completion THEN NOT EXISTS(
  SELECT 1 FROM public.credential_version_class_requirements r WHERE r.credential_version_id=ver.id
  AND NOT EXISTS(SELECT 1 FROM public.class_enrollments ce JOIN public.class_outcomes o ON o.class_enrollment_id=ce.id
    WHERE ce.enrollment_id=e.id AND ce.class_id=r.class_id AND ce.state='completed' AND o.kind='completion'
    AND o.is_current AND o.completion_policy_version_id IS NOT NULL AND o.decided_at<=transaction_timestamp()))
 ELSE (
  SELECT coalesce(sum(vt.minutes),0) FROM public.verified_learning_time vt
  JOIN public.class_enrollments ce ON ce.id=vt.class_enrollment_id
  JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id AND r.credential_version_id=ver.id
  WHERE vt.enrollment_id=e.id AND ce.enrollment_id=e.id AND vt.is_current AND vt.decision='verified'
    AND vt.verified_at<=transaction_timestamp() AND vt.verified_by NOT IN (actor_id,e.person_id)
 )>=ver.minimum_verified_minutes END)
 AND (p_after IS NULL OR e.id>p_after)
 ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;


-- As 0057, and an award that follows the pathway rests on the completions that
-- finished it.
CREATE OR REPLACE FUNCTION becomuna_auth.issue_deployment_award(
 p_session uuid,p_digest text,p_deployment uuid,p_version uuid,p_enrollment uuid,p_issuance uuid,p_prior uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; dep public.deployments%ROWTYPE; ver public.credential_versions%ROWTYPE;
 def public.credential_definitions%ROWTYPE; enr public.enrollments%ROWTYPE;
 prior public.credential_issuances%ROWTYPE; existing public.credential_issuances%ROWTYPE;
 required_count integer; outcomes uuid[]; times uuid[]; minutes numeric;
 issued timestamptz:=transaction_timestamp();
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'issue_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT * INTO dep FROM public.deployments WHERE id=p_deployment;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version AND award_deployment_id=p_deployment;
 IF ver.id IS NULL THEN RAISE EXCEPTION 'award unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version FOR SHARE;
 SELECT * INTO enr FROM public.enrollments WHERE id=p_enrollment AND deployment_id=p_deployment FOR UPDATE;
 IF enr.id IS NULL OR def.issuer_id IS DISTINCT FROM (SELECT operator_id FROM public.operations WHERE id=dep.operation_id)
 OR NOT becomuna_auth.deployment_award_recipient_allowed(p_version,p_enrollment,'issue_learning_credential') THEN
  RAISE EXCEPTION 'award recipient unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO existing FROM public.credential_issuances WHERE id=p_issuance;
 IF FOUND THEN
  IF existing.credential_version_id IS DISTINCT FROM p_version OR existing.award_enrollment_id IS DISTINCT FROM p_enrollment
  OR existing.issued_by IS DISTINCT FROM actor_id OR existing.supersedes_id IS DISTINCT FROM p_prior THEN
   RAISE EXCEPTION 'award issuance replay conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN p_issuance;
 END IF;
 IF p_issuance IS NULL OR ver.state<>'published' OR enr.state NOT IN ('active','completed') THEN
  RAISE EXCEPTION 'award source unavailable' USING ERRCODE='check_violation';
 END IF;
 -- Lock the relevant evidence heads before reading or pinning them. A later
 -- source correction invalidates the award rather than mutating the snapshot.
 PERFORM ce.id FROM public.class_enrollments ce JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
 WHERE ce.enrollment_id=enr.id AND r.credential_version_id=ver.id ORDER BY ce.id FOR UPDATE OF ce;
 SELECT count(*) INTO required_count FROM public.credential_version_class_requirements r WHERE r.credential_version_id=ver.id;
 IF becomuna_auth.award_follows_pathway(ver.id) THEN
  outcomes:=becomuna_auth.pathway_award_outcomes(enr.id);
  IF outcomes IS NULL THEN
   RAISE EXCEPTION 'program pathway is unfinished' USING ERRCODE='check_violation';
  END IF;
  PERFORM o.id FROM public.class_outcomes o WHERE o.id=ANY(outcomes) ORDER BY o.id FOR SHARE OF o;
 ELSIF ver.requires_completion THEN
  PERFORM o.id FROM public.class_outcomes o JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
   JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
   WHERE r.credential_version_id=ver.id AND ce.enrollment_id=enr.id AND o.kind='completion' AND o.is_current
   ORDER BY o.id FOR SHARE OF o;
  -- Select exactly one completed placement per required native Class.
  SELECT array_agg(selected.id ORDER BY selected.id) INTO outcomes FROM (
   SELECT DISTINCT ON (ce.class_id) o.id FROM public.class_outcomes o
   JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
   JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
   WHERE r.credential_version_id=ver.id AND ce.enrollment_id=enr.id AND ce.person_id=enr.person_id
    AND ce.state='completed' AND o.kind='completion' AND o.is_current
    AND o.completion_policy_version_id IS NOT NULL AND o.decided_at<=issued
   ORDER BY ce.class_id,o.decided_at DESC,o.id
  ) selected;
  IF coalesce(cardinality(outcomes),0)<>required_count OR required_count=0 THEN
   RAISE EXCEPTION 'all required Class completion decisions must be current' USING ERRCODE='check_violation';
  END IF;
 ELSE
  PERFORM vt.id FROM public.verified_learning_time vt JOIN public.class_enrollments ce ON ce.id=vt.class_enrollment_id
    JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
    WHERE r.credential_version_id=ver.id AND vt.enrollment_id=enr.id AND vt.is_current
    ORDER BY vt.id FOR SHARE OF vt;
  SELECT array_agg(vt.id ORDER BY vt.id),coalesce(sum(vt.minutes),0) INTO times,minutes
  FROM public.verified_learning_time vt JOIN public.class_enrollments ce ON ce.id=vt.class_enrollment_id
  JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
  WHERE r.credential_version_id=ver.id AND vt.enrollment_id=enr.id AND ce.enrollment_id=enr.id
    AND ce.person_id=enr.person_id AND vt.is_current AND vt.decision='verified'
    AND vt.verified_at<=issued AND vt.verified_by NOT IN (actor_id,enr.person_id);
  IF coalesce(cardinality(times),0)=0 OR minutes<ver.minimum_verified_minutes THEN
   RAISE EXCEPTION 'independently verified activity time requirement unmet' USING ERRCODE='check_violation';
  END IF;
 END IF;
 IF p_prior IS NOT NULL THEN
  SELECT * INTO prior FROM public.credential_issuances WHERE id=p_prior FOR UPDATE;
  IF prior.id IS NULL OR prior.person_id<>enr.person_id OR prior.issuer_id<>def.issuer_id
   OR prior.award_enrollment_id IS DISTINCT FROM enr.id
   OR NOT EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.id=prior.credential_version_id AND v.definition_id=def.id)
   OR EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=prior.id) THEN
    RAISE EXCEPTION 'award predecessor mismatch' USING ERRCODE='check_violation';
  END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.credential_issuances i JOIN public.credential_versions v ON v.id=i.credential_version_id
  WHERE v.definition_id=def.id AND i.award_enrollment_id=enr.id
   AND i.id IS DISTINCT FROM p_prior AND NOT EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=i.id)) THEN
   RAISE EXCEPTION 'award head exists; explicit replacement required' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO public.credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,
 issuer_id,verification_code,supersedes_id,award_enrollment_id)
 VALUES(p_issuance,ver.id,enr.person_id,actor_id,issued,
 jsonb_build_object('kind',ver.award_kind,'title',def.title,'deploymentId',dep.id,
  'source',CASE WHEN ver.requires_completion THEN 'program_completion' ELSE 'verified_activity_time' END,
  'issuerName',(SELECT name FROM public.organizations WHERE id=def.issuer_id),'classTitle',dep.name,
  'recipientName',(SELECT concat_ws(' ',given_name,family_name) FROM public.persons WHERE id=enr.person_id),
  'verifiedMinutes',minutes),
 def.issuer_id,gen_random_uuid()::text,p_prior,enr.id);
 INSERT INTO public.credential_outcome_evidence(id,issuance_id,outcome_id)
 SELECT gen_random_uuid(),p_issuance,x FROM unnest(outcomes) AS t(x);
 INSERT INTO public.credential_time_pins(id,issuance_id,verified_time_id)
 SELECT gen_random_uuid(),p_issuance,x FROM unnest(times) AS t(x);
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'credential.issue','credential_issuance',p_issuance,issued,'{}',p_session);
 RETURN p_issuance;
END $$;


-- As 0261. An award that follows the pathway stands on the completions it was
-- issued from, whichever classes of the program those were.
CREATE OR REPLACE FUNCTION becomuna_auth.credential_status(p_issuance uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT
    CASE
      WHEN i.revoked_at IS NOT NULL THEN 'revoked'
      WHEN EXISTS (SELECT 1 FROM public.credential_issuances n
                   WHERE n.supersedes_id=i.id) THEN 'superseded'
      WHEN i.expires_at IS NOT NULL AND i.expires_at<=transaction_timestamp()
        THEN 'expired'
      WHEN v.state NOT IN ('published','retired') OR d.issuer_id<>i.issuer_id
        THEN 'source_invalid'
      WHEN v.requires_completion AND NOT EXISTS (
        SELECT 1 FROM public.credential_outcome_evidence pin
        JOIN public.class_outcomes o ON o.id=pin.outcome_id
        JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
        JOIN public.operations op ON op.id=ce.operation_id
        WHERE pin.issuance_id=i.id AND ce.person_id=i.person_id
          AND op.operator_id=i.issuer_id AND o.kind='completion'
          AND (v.award_class_id IS NULL OR ce.class_id=v.award_class_id)
          AND o.is_current AND o.completion_policy_version_id IS NOT NULL
          AND ce.state='completed' AND o.decided_at<=i.issued_at
      ) THEN 'source_invalid'
      WHEN v.award_deployment_id IS NOT NULL AND (
        NOT EXISTS (SELECT 1 FROM public.enrollments e WHERE e.id=i.award_enrollment_id
          AND e.person_id=i.person_id AND e.deployment_id=v.award_deployment_id
          AND e.state IN ('active','completed'))
        OR NOT EXISTS(SELECT 1 FROM public.credential_version_class_requirements r WHERE r.credential_version_id=v.id)
        OR (v.requires_completion AND NOT becomuna_auth.award_follows_pathway(v.id) AND EXISTS (
          SELECT 1 FROM public.credential_version_class_requirements r
          WHERE r.credential_version_id=v.id AND NOT EXISTS (
            SELECT 1 FROM public.credential_outcome_evidence pin
            JOIN public.class_outcomes o ON o.id=pin.outcome_id
            JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
            WHERE pin.issuance_id=i.id AND ce.enrollment_id=i.award_enrollment_id
              AND ce.class_id=r.class_id AND ce.state='completed' AND o.kind='completion'
              AND o.is_current AND o.completion_policy_version_id IS NOT NULL
              AND o.decided_at<=i.issued_at
          )
        ))
        OR EXISTS (SELECT 1 FROM public.credential_outcome_evidence pin
          JOIN public.class_outcomes o ON o.id=pin.outcome_id
          JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
          WHERE pin.issuance_id=i.id AND (
            NOT v.requires_completion OR (NOT becomuna_auth.award_follows_pathway(v.id) AND (
              ce.enrollment_id IS DISTINCT FROM i.award_enrollment_id
              OR NOT EXISTS (SELECT 1 FROM public.credential_version_class_requirements r
                WHERE r.credential_version_id=v.id AND r.class_id=ce.class_id)))
            OR ce.deployment_id<>v.award_deployment_id
          ))
        OR EXISTS (SELECT 1 FROM public.credential_time_pins pin
          JOIN public.verified_learning_time vt ON vt.id=pin.verified_time_id
          WHERE pin.issuance_id=i.id AND (
            v.requires_completion OR vt.enrollment_id IS DISTINCT FROM i.award_enrollment_id
            OR vt.verified_by IN (i.issued_by,i.person_id)
            OR NOT EXISTS (SELECT 1 FROM public.class_enrollments ce
              JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
              WHERE ce.id=vt.class_enrollment_id AND r.credential_version_id=v.id
                AND ce.enrollment_id=i.award_enrollment_id)
          ))
      ) THEN 'source_invalid'
      WHEN v.award_kind IS NOT NULL AND (i.snapshot->>'kind' IS DISTINCT FROM v.award_kind
        OR nullif(i.snapshot->>'title','') IS NULL OR nullif(i.snapshot->>'issuerName','') IS NULL
        OR nullif(i.snapshot->>'recipientName','') IS NULL OR nullif(i.snapshot->>'classTitle','') IS NULL)
        THEN 'source_invalid'
      WHEN EXISTS (
        SELECT 1 FROM public.credential_outcome_evidence pin
        JOIN public.class_outcomes o ON o.id=pin.outcome_id
        JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
        JOIN public.operations op ON op.id=ce.operation_id
        WHERE pin.issuance_id=i.id AND (
          NOT o.is_current OR ce.person_id<>i.person_id
          OR op.operator_id<>i.issuer_id OR o.decided_at>i.issued_at
        )
      ) THEN 'source_invalid'
      WHEN EXISTS (
        SELECT 1 FROM public.credential_time_pins pin
        JOIN public.verified_learning_time vt ON vt.id=pin.verified_time_id
        JOIN public.enrollments e ON e.id=vt.enrollment_id
        JOIN public.deployments dep ON dep.id=e.deployment_id
        JOIN public.operations op ON op.id=dep.operation_id
        WHERE pin.issuance_id=i.id AND (
          NOT vt.is_current OR vt.decision<>'verified'
          OR e.person_id<>i.person_id OR op.operator_id<>i.issuer_id
          OR vt.verified_at>i.issued_at
        )
      ) THEN 'source_invalid'
      WHEN NOT v.requires_completion AND NOT EXISTS (
        SELECT 1 FROM public.credential_time_pins pin WHERE pin.issuance_id=i.id
      ) THEN 'source_invalid'
      WHEN v.minimum_verified_minutes IS NOT NULL AND (
        SELECT coalesce(sum(vt.minutes),0)
        FROM public.verified_learning_time vt
        WHERE vt.id IN (SELECT pin.verified_time_id FROM public.credential_time_pins pin
                        WHERE pin.issuance_id=i.id)
      )<v.minimum_verified_minutes THEN 'source_invalid'
      ELSE 'current'
    END
  FROM public.credential_issuances i
  JOIN public.credential_versions v ON v.id=i.credential_version_id
  JOIN public.credential_definitions d ON d.id=v.definition_id
  WHERE i.id=p_issuance
$$;


-- As 0261, for an award that follows the pathway too.
CREATE OR REPLACE FUNCTION becomuna_auth.issue_earned_award(p_version uuid,p_class_enrollment uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ver public.credential_versions%ROWTYPE; def public.credential_definitions%ROWTYPE;
  ce public.class_enrollments%ROWTYPE; head record; outcomes uuid[]; decided timestamptz; required integer;
  program uuid; times uuid[]; minutes numeric; issued timestamptz; award uuid:=gen_random_uuid();
BEGIN
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version;
  -- Serializes with staff issuing the same award and with the completion of
  -- another class the same program award needs.
  SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version FOR SHARE;
  SELECT * INTO ce FROM public.class_enrollments WHERE id=p_class_enrollment;
  IF ver.state<>'published' OR ver.award_approver_id IS NULL OR ver.award_approver_id=ce.person_id
     OR def.issuer_id IS DISTINCT FROM (SELECT operator_id FROM public.operations WHERE id=ce.operation_id) THEN
    RETURN NULL;
  END IF;
  IF ver.award_deployment_id IS NOT NULL THEN
    SELECT e.id INTO program FROM public.enrollments e WHERE e.id=ce.enrollment_id AND e.person_id=ce.person_id
      AND e.deployment_id=ver.award_deployment_id AND e.state IN ('active','completed');
    IF program IS NULL THEN RETURN NULL; END IF;
  END IF;
  IF NOT ver.requires_completion THEN
    SELECT array_agg(vt.id ORDER BY vt.id),sum(vt.minutes),max(vt.verified_at) INTO times,minutes,decided
    FROM public.verified_learning_time vt JOIN public.class_enrollments c ON c.id=vt.class_enrollment_id
    JOIN public.credential_version_class_requirements r ON r.class_id=c.class_id AND r.credential_version_id=ver.id
    WHERE vt.enrollment_id=program AND c.enrollment_id=program AND c.person_id=ce.person_id
      AND vt.is_current AND vt.decision='verified' AND vt.verified_by NOT IN (ver.award_approver_id,ce.person_id);
    IF minutes IS NULL OR ver.minimum_verified_minutes IS NULL OR minutes<ver.minimum_verified_minutes THEN RETURN NULL; END IF;
  ELSIF becomuna_auth.award_follows_pathway(ver.id) THEN
    outcomes:=becomuna_auth.pathway_award_outcomes(program);
    IF outcomes IS NULL THEN RETURN NULL; END IF;
    SELECT max(o.decided_at) INTO decided FROM public.class_outcomes o WHERE o.id=ANY(outcomes);
  ELSE
  SELECT array_agg(x.id ORDER BY x.id),max(x.decided_at) INTO outcomes,decided FROM (
    SELECT DISTINCT ON (c.class_id) o.id,o.decided_at FROM public.class_enrollments c
    JOIN public.class_outcomes o ON o.class_enrollment_id=c.id
    WHERE c.person_id=ce.person_id AND c.state='completed' AND o.kind='completion' AND o.is_current
      AND o.completion_policy_version_id IS NOT NULL
      AND CASE WHEN program IS NULL THEN c.id=ce.id ELSE c.enrollment_id=program AND EXISTS (
        SELECT 1 FROM public.credential_version_class_requirements r WHERE r.credential_version_id=ver.id AND r.class_id=c.class_id) END
    ORDER BY c.class_id,o.decided_at DESC,o.id
  ) x;
  SELECT CASE WHEN program IS NULL THEN 1 ELSE count(*) END INTO required
    FROM public.credential_version_class_requirements r WHERE r.credential_version_id=ver.id;
  IF required=0 OR coalesce(cardinality(outcomes),0)<>required THEN RETURN NULL; END IF;
  END IF;
  SELECT i.id,becomuna_auth.credential_status(i.id) AS status INTO head FROM public.credential_issuances i
    JOIN public.credential_versions v ON v.id=i.credential_version_id
    WHERE v.definition_id=def.id AND i.person_id=ce.person_id
      AND CASE WHEN program IS NULL THEN EXISTS (SELECT 1 FROM public.credential_outcome_evidence e
          JOIN public.class_outcomes o ON o.id=e.outcome_id WHERE e.issuance_id=i.id AND o.class_enrollment_id=ce.id)
        ELSE i.award_enrollment_id=program END
      AND NOT EXISTS (SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=i.id);
  IF FOUND AND head.status<>'source_invalid' THEN RETURN NULL; END IF;
  issued:=greatest(transaction_timestamp(),decided);
  INSERT INTO public.credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,
    issuer_id,verification_code,supersedes_id,award_enrollment_id)
  VALUES(award,ver.id,ce.person_id,ver.award_approver_id,issued,
    jsonb_build_object('kind',ver.award_kind,'title',def.title,'automatic',true,
      'issuerName',(SELECT name FROM public.organizations WHERE id=def.issuer_id),
      'recipientName',(SELECT concat_ws(' ',given_name,family_name) FROM public.persons WHERE id=ce.person_id))
    ||CASE WHEN program IS NULL THEN jsonb_build_object('classId',ce.class_id,'outcomeId',outcomes[1],
        'classTitle',(SELECT title FROM public.classes WHERE id=ce.class_id))
      ELSE jsonb_build_object('deploymentId',ver.award_deployment_id,'verifiedMinutes',minutes,
        'source',CASE WHEN ver.requires_completion THEN 'program_completion' ELSE 'verified_activity_time' END,
        'classTitle',(SELECT name FROM public.deployments WHERE id=ver.award_deployment_id)) END,
    def.issuer_id,gen_random_uuid()::text,head.id,program);
  INSERT INTO public.credential_outcome_evidence(id,issuance_id,outcome_id)
  SELECT gen_random_uuid(),award,x FROM unnest(outcomes) x;
  INSERT INTO public.credential_time_pins(id,issuance_id,verified_time_id)
  SELECT gen_random_uuid(),award,x FROM unnest(times) x;
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),ver.award_approver_id,'credential.issue','credential_issuance',award,issued,'{"automatic":true}');
  RETURN award;
END $$;


-- As 0261. A class opened after the award was approved counts when it teaches a
-- requirement of the pathway.
CREATE OR REPLACE FUNCTION becomuna_auth.issue_awards_when_earned() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE version uuid; recorder uuid;
BEGIN
  IF TG_TABLE_NAME='class_outcomes' THEN recorder:=NEW.actor_id; ELSE recorder:=NEW.verified_by; END IF;
  FOR version IN
    SELECT v.id FROM public.credential_versions v
    JOIN public.class_enrollments ce ON ce.id=NEW.class_enrollment_id
    WHERE v.state='published' AND v.award_kind IS NOT NULL AND v.issues_automatically
      AND v.requires_completion=(TG_TABLE_NAME='class_outcomes')
      AND (v.award_class_id=ce.class_id OR EXISTS (SELECT 1 FROM public.credential_version_class_requirements r
        WHERE r.credential_version_id=v.id AND r.class_id=ce.class_id AND v.award_deployment_id=ce.deployment_id)
        OR (v.award_deployment_id=ce.deployment_id AND becomuna_auth.award_follows_pathway(v.id)))
    ORDER BY v.definition_id
  LOOP
    BEGIN
      PERFORM becomuna_auth.issue_earned_award(version,NEW.class_enrollment_id);
    EXCEPTION WHEN check_violation THEN
      -- The award's end date has passed or its named issuer is gone.
      INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),recorder,'credential.issue_skipped','credential_version',version,now(),
        jsonb_build_object('reason',SQLERRM,CASE TG_TABLE_NAME WHEN 'class_outcomes' THEN 'outcomeId' ELSE 'verifiedTimeId' END,NEW.id));
    END;
  END LOOP;
  RETURN NULL;
END $$;


-- A requirement met without a new completion, such as one staff waived, may be
-- the last one: the award does not wait for another class.
CREATE FUNCTION becomuna_auth.issue_pathway_awards() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE version uuid; placement uuid; outcomes uuid[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.enrollments e JOIN public.credential_versions v ON v.award_deployment_id=e.deployment_id
      AND v.state='published' AND v.issues_automatically
      JOIN public.credential_version_pathways w ON w.credential_version_id=v.id WHERE e.id=NEW.enrollment_id) THEN
    RETURN NULL;
  END IF;
  outcomes:=becomuna_auth.pathway_award_outcomes(NEW.enrollment_id);
  IF outcomes IS NULL THEN RETURN NULL; END IF;
  SELECT ce.id INTO placement FROM public.class_enrollments ce JOIN public.class_outcomes o ON o.class_enrollment_id=ce.id
    WHERE o.id=ANY(outcomes) AND ce.enrollment_id=NEW.enrollment_id ORDER BY ce.id LIMIT 1;
  IF placement IS NULL THEN RETURN NULL; END IF;
  FOR version IN SELECT v.id FROM public.enrollments e JOIN public.credential_versions v ON v.award_deployment_id=e.deployment_id
      JOIN public.credential_version_pathways w ON w.credential_version_id=v.id
      WHERE e.id=NEW.enrollment_id AND v.state='published' AND v.issues_automatically ORDER BY v.definition_id LOOP
    BEGIN
      PERFORM becomuna_auth.issue_earned_award(version,placement);
    EXCEPTION WHEN check_violation THEN
      -- The award's end date has passed or its named issuer is gone. Staff see
      -- the learner as finished and without the award.
      INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details)
      SELECT gen_random_uuid(),v.award_approver_id,'credential.issue_skipped','credential_version',version,now(),
        jsonb_build_object('reason',SQLERRM,'assignmentId',NEW.id) FROM public.credential_versions v WHERE v.id=version;
    END;
  END LOOP;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.issue_pathway_awards() FROM PUBLIC,becomuna_app;
CREATE CONSTRAINT TRIGGER requirement_change_issues_awards AFTER UPDATE ON public.learner_requirement_assignments
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
WHEN (OLD.state IS DISTINCT FROM NEW.state AND NEW.state IN ('satisfied','waived','cancelled'))
EXECUTE FUNCTION becomuna_auth.issue_pathway_awards();

REVOKE ALL ON FUNCTION
  becomuna_auth.save_requirement_section(uuid,text,uuid,uuid,uuid,text,integer,integer),
  becomuna_auth.remove_requirement_section(uuid,text,uuid,uuid),
  becomuna_auth.arrange_learning_requirement(uuid,text,uuid,uuid,uuid,integer,uuid[]),
  becomuna_auth.remove_learning_requirement(uuid,text,uuid,uuid),
  becomuna_auth.give_program_requirements(uuid,text,uuid),
  becomuna_auth.my_program_pathways(integer,uuid),
  becomuna_auth.enrollment_pathway(uuid),
  becomuna_auth.deployment_pathway_setup(uuid),
  becomuna_auth.deployment_program_progress(uuid,text,integer,uuid),
  becomuna_auth.create_pathway_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text,text,text,text[],integer,date,text,text),
  becomuna_auth.deployment_pathway_award_versions(uuid,text,uuid,text)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.save_requirement_section(uuid,text,uuid,uuid,uuid,text,integer,integer),
  becomuna_auth.remove_requirement_section(uuid,text,uuid,uuid),
  becomuna_auth.arrange_learning_requirement(uuid,text,uuid,uuid,uuid,integer,uuid[]),
  becomuna_auth.remove_learning_requirement(uuid,text,uuid,uuid),
  becomuna_auth.give_program_requirements(uuid,text,uuid),
  becomuna_auth.my_program_pathways(integer,uuid),
  becomuna_auth.enrollment_pathway(uuid),
  becomuna_auth.deployment_pathway_setup(uuid),
  becomuna_auth.deployment_program_progress(uuid,text,integer,uuid),
  becomuna_auth.create_pathway_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text,text,text,text[],integer,date,text,text),
  becomuna_auth.deployment_pathway_award_versions(uuid,text,uuid,text)
TO becomuna_app;
