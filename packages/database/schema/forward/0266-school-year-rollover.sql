-- Year-end rollover: whole grades move to next year's grade, stay in theirs or
-- graduate, in one step that can be undone until next year has records.
--
-- Each student keeps a progression decision, made before their placement
-- changes. Promoting and retaining place the student in the next year on the
-- same enrollment. Graduating completes the enrollment once the year is over;
-- it does not decide graduation requirements or issue a diploma.

CREATE TABLE public.school_year_rollovers (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  from_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  to_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  request_digest text NOT NULL,
  recorded_by uuid NOT NULL REFERENCES public.persons(id),
  undone_at timestamptz,
  undone_by uuid REFERENCES public.persons(id),
  CONSTRAINT school_year_rollovers_years CHECK (from_year_id <> to_year_id),
  CONSTRAINT school_year_rollovers_undone CHECK (num_nonnulls(undone_at, undone_by) IN (0, 2))
);
CREATE INDEX school_year_rollovers_operation ON public.school_year_rollovers(operation_id, created_at);

ALTER TABLE public.academic_progression_decisions DROP CONSTRAINT IF EXISTS academic_progression_decisions_decision_allowed;
ALTER TABLE public.academic_progression_decisions
  ADD CONSTRAINT academic_progression_decisions_decision_allowed CHECK (decision IN ('promote', 'retain', 'advance', 'defer', 'graduate')),
  ADD COLUMN IF NOT EXISTS rollover_id uuid,
  ADD COLUMN IF NOT EXISTS next_grade_level text,
  ADD COLUMN IF NOT EXISTS prior_placement_end timestamptz,
  ADD COLUMN IF NOT EXISTS prior_enrollment_end timestamptz,
  ADD CONSTRAINT academic_progression_decisions_rollover_id_fkey FOREIGN KEY (rollover_id) REFERENCES public.school_year_rollovers(id);
CREATE INDEX IF NOT EXISTS ix_academic_progression_decisions_rollover_id ON public.academic_progression_decisions(rollover_id);

ALTER TABLE public.school_year_rollovers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.school_year_rollovers, public.academic_progression_decisions FROM PUBLIC, becomuna_app;

-- The students a rollover starts from: enrolled now, with their latest
-- placement in the year that is ending.
CREATE FUNCTION becomuna_auth.school_rollover_rows(p_operation uuid, p_from uuid, p_to uuid)
RETURNS TABLE(enrollment_id uuid, learner_id uuid, given_name text, family_name text, student_number text,
  student_record_id uuid, placement_id uuid, program_name text, grade_level text, already_placed boolean,
  open_classes integer, graduation_approved boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT e.id, e.person_id, p.given_name, p.family_name, sr.student_number, sr.id, pl.id, d.name, pl.grade_level,
    EXISTS (SELECT 1 FROM academic_placements n WHERE n.enrollment_id = e.id AND n.year_id = p_to
      AND (n.valid_to IS NULL OR n.valid_to > n.valid_from + interval '1 second')),
    (SELECT count(*)::integer FROM class_enrollments ce WHERE ce.enrollment_id = e.id AND ce.state IN ('pending', 'active')),
    EXISTS (SELECT 1 FROM graduation_decisions g WHERE g.student_record_id = sr.id AND g.decision = 'approved' AND g.is_current)
    FROM enrollments e
    JOIN deployments d ON d.id = e.deployment_id AND d.operation_id = p_operation
    JOIN persons p ON p.id = e.person_id
    JOIN LATERAL (SELECT ap.id, ap.grade_level, ap.student_record_id FROM academic_placements ap
      WHERE ap.enrollment_id = e.id AND ap.year_id = p_from
        AND (ap.valid_to IS NULL OR ap.valid_to > ap.valid_from + interval '1 second')
      ORDER BY ap.valid_from DESC, ap.id LIMIT 1) pl ON true
    JOIN academic_student_records sr ON sr.id = pl.student_record_id
   WHERE e.state = 'active'
$$;

CREATE FUNCTION becomuna_auth.school_rollover_preview(p_operation uuid, p_from uuid, p_to uuid)
RETURNS TABLE(enrollment_id uuid, learner_id uuid, given_name text, family_name text, student_number text,
  program_name text, grade_level text, already_placed boolean, open_classes integer, graduation_approved boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF NOT becomuna_auth.has_role_permission(p_operation, NULL, NULL, 'write_enrollment') THEN
    RAISE EXCEPTION 'rollover access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  IF (SELECT count(*) FROM academic_years y WHERE y.id IN (p_from, p_to) AND y.operation_id = p_operation) <> 2 THEN
    RAISE EXCEPTION 'rollover years are not valid' USING ERRCODE='check_violation';
  END IF;
  RETURN QUERY SELECT r.enrollment_id, r.learner_id, r.given_name, r.family_name, r.student_number, r.program_name,
      r.grade_level, r.already_placed, r.open_classes, r.graduation_approved
    FROM becomuna_auth.school_rollover_rows(p_operation, p_from, p_to) r
   ORDER BY r.grade_level, r.family_name, r.given_name, r.enrollment_id;
END $$;

-- Entries name every student and what happens to each, so nothing is done that
-- the person did not see. If anyone has changed since, nothing is done at all.
CREATE FUNCTION becomuna_auth.record_school_rollover(
  p_session uuid, p_digest text, p_id uuid, p_operation uuid, p_from uuid, p_to uuid, p_entries jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_enrollment');
  held school_year_rollovers%ROWTYPE; y_from academic_years%ROWTYPE; y_to academic_years%ROWTYPE;
  v_zone text := becomuna_auth.school_office_timezone(p_operation); v_today date; v_start timestamptz;
  v_now timestamptz := clock_timestamp(); v_request text := md5(p_entries::text); v_count integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('school-rollover:' || p_operation::text, 0));
  SELECT * INTO held FROM school_year_rollovers WHERE id = p_id;
  IF FOUND THEN
    IF held.recorded_by <> v_actor OR held.operation_id <> p_operation OR held.from_year_id <> p_from
      OR held.to_year_id <> p_to OR held.request_digest <> v_request THEN
      RAISE EXCEPTION 'rollover replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN held.id;
  END IF;
  SELECT * INTO y_from FROM academic_years WHERE id = p_from AND operation_id = p_operation FOR SHARE;
  SELECT * INTO y_to FROM academic_years WHERE id = p_to AND operation_id = p_operation FOR SHARE;
  IF y_from.id IS NULL OR y_to.id IS NULL OR y_to.starts_on <= y_from.ends_on OR y_to.state = 'closed' THEN
    RAISE EXCEPTION 'rollover years are not valid' USING ERRCODE='check_violation';
  END IF;
  v_today := (v_now AT TIME ZONE v_zone)::date;
  v_start := y_to.starts_on::timestamp AT TIME ZONE v_zone;

  CREATE TEMP TABLE rollover_entries ON COMMIT DROP AS
    SELECT x."enrollmentId" AS enrollment_id, x."gradeLevel" AS seen_grade, x.action, nullif(btrim(coalesce(x."toGradeLevel", '')), '') AS grade
      FROM jsonb_to_recordset(p_entries) x("enrollmentId" uuid, "gradeLevel" text, action text, "toGradeLevel" text);
  SELECT count(*) INTO v_count FROM rollover_entries;
  IF p_id IS NULL OR v_count NOT BETWEEN 1 AND 5000
    OR v_count <> (SELECT count(DISTINCT enrollment_id) FROM rollover_entries)
    OR EXISTS (SELECT 1 FROM rollover_entries WHERE action IS NULL OR action NOT IN ('promote', 'retain', 'graduate')
      OR (action = 'promote' AND (grade IS NULL OR char_length(grade) > 40))) THEN
    RAISE EXCEPTION 'rollover is not valid' USING ERRCODE='check_violation';
  END IF;
  -- Held first, so nobody withdraws or finishes a class while this runs.
  PERFORM e.id FROM enrollments e WHERE e.id IN (SELECT enrollment_id FROM rollover_entries) ORDER BY e.id FOR UPDATE;
  CREATE TEMP TABLE rollover_students ON COMMIT DROP AS
    SELECT r.*, x.action, x.grade, x.seen_grade FROM rollover_entries x
      JOIN becomuna_auth.school_rollover_rows(p_operation, p_from, p_to) r ON r.enrollment_id = x.enrollment_id;
  IF v_count <> (SELECT count(*) FROM rollover_students)
    OR EXISTS (SELECT 1 FROM rollover_students WHERE already_placed OR seen_grade IS DISTINCT FROM grade_level OR (action = 'promote' AND grade = grade_level)) THEN
    RAISE EXCEPTION 'rollover students have changed' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM rollover_students WHERE action = 'graduate') THEN
    IF v_today < y_from.ends_on THEN
      RAISE EXCEPTION 'the school year has not ended' USING ERRCODE='check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM rollover_students WHERE action = 'graduate' AND open_classes > 0) THEN
      RAISE EXCEPTION 'graduates still have open classes' USING ERRCODE='check_violation';
    END IF;
  END IF;

  INSERT INTO school_year_rollovers(id, operation_id, from_year_id, to_year_id, request_digest, recorded_by)
  VALUES (p_id, p_operation, p_from, p_to, v_request, v_actor);
  INSERT INTO academic_progression_decisions(id, student_record_id, placement_id, decided_by, decision, decided_at,
    rollover_id, next_grade_level, prior_placement_end, prior_enrollment_end)
  SELECT gen_random_uuid(), s.student_record_id, s.placement_id, v_actor, s.action, v_now, p_id,
    CASE s.action WHEN 'promote' THEN s.grade WHEN 'retain' THEN s.grade_level END, pl.valid_to, e.ends_at
    FROM rollover_students s JOIN academic_placements pl ON pl.id = s.placement_id JOIN enrollments e ON e.id = s.enrollment_id;
  -- This year's placement ends where next year's begins, or now for a graduate.
  UPDATE academic_placements pl
     SET valid_to = GREATEST(CASE s.action WHEN 'graduate' THEN v_now ELSE v_start END, pl.valid_from + interval '1 microsecond')
    FROM rollover_students s
   WHERE pl.id = s.placement_id AND (pl.valid_to IS NULL OR pl.valid_to > CASE s.action WHEN 'graduate' THEN v_now ELSE v_start END);
  INSERT INTO academic_placements(id, student_record_id, enrollment_id, year_id, grade_level, valid_from)
  SELECT gen_random_uuid(), s.student_record_id, s.enrollment_id, p_to, CASE s.action WHEN 'promote' THEN s.grade ELSE s.grade_level END, v_start
    FROM rollover_students s WHERE s.action <> 'graduate';
  UPDATE enrollments e SET state = 'completed', ends_at = v_now
    FROM rollover_students s WHERE s.action = 'graduate' AND e.id = s.enrollment_id;
  INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (md5('school-rollover:' || p_id::text)::uuid, v_actor, 'school_rollover.recorded', 'school_year_rollover', p_id, v_now,
    jsonb_build_object('operationId', p_operation, 'students', v_count), p_session);
  DROP TABLE rollover_students, rollover_entries;
  RETURN p_id;
END $$;

-- Why a rollover cannot be undone now; null when it can.
CREATE FUNCTION becomuna_auth.school_rollover_undo_problem(p_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE
    WHEN r.undone_at IS NOT NULL THEN 'undone'
    WHEN EXISTS (SELECT 1 FROM academic_progression_decisions x JOIN academic_placements pl ON pl.id = x.placement_id
        JOIN daily_attendance a ON a.enrollment_id = pl.enrollment_id AND a.attendance_date >= y.starts_on
        WHERE x.rollover_id = r.id) THEN 'started'
    WHEN EXISTS (SELECT 1 FROM academic_progression_decisions x JOIN academic_placements pl ON pl.id = x.placement_id
        JOIN enrollments e ON e.id = pl.enrollment_id
        WHERE x.rollover_id = r.id AND CASE WHEN x.decision = 'graduate' THEN e.state <> 'completed'
          ELSE e.state <> 'active' OR 1 <> (SELECT count(*) FROM academic_placements n WHERE n.enrollment_id = e.id
              AND n.year_id = r.to_year_id AND n.valid_to IS NULL AND n.grade_level = x.next_grade_level
              AND NOT EXISTS (SELECT 1 FROM academic_progression_decisions later WHERE later.placement_id = n.id))
            OR 1 <> (SELECT count(*) FROM academic_placements n WHERE n.enrollment_id = e.id AND n.year_id = r.to_year_id) END)
      THEN 'changed' END
    FROM school_year_rollovers r JOIN academic_years y ON y.id = r.to_year_id WHERE r.id = p_id
$$;

-- Puts every student back as they were. Next year's placements never took
-- effect, so they go; the decisions stay with the undone rollover.
CREATE FUNCTION becomuna_auth.undo_school_rollover(p_session uuid, p_digest text, p_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; held school_year_rollovers%ROWTYPE; v_problem text;
BEGIN
  SELECT * INTO held FROM school_year_rollovers WHERE id = p_id;
  IF held.id IS NULL THEN RAISE EXCEPTION 'rollover access denied' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, held.operation_id, NULL, NULL, 'write_enrollment');
  PERFORM pg_advisory_xact_lock(hashtextextended('school-rollover:' || held.operation_id::text, 0));
  PERFORM e.id FROM enrollments e WHERE e.id IN (SELECT pl.enrollment_id FROM academic_progression_decisions x
    JOIN academic_placements pl ON pl.id = x.placement_id WHERE x.rollover_id = p_id) ORDER BY e.id FOR UPDATE;
  v_problem := becomuna_auth.school_rollover_undo_problem(p_id);
  IF v_problem = 'undone' THEN RETURN p_id;
  ELSIF v_problem = 'started' THEN RAISE EXCEPTION 'the next school year has records' USING ERRCODE='check_violation';
  ELSIF v_problem = 'changed' THEN RAISE EXCEPTION 'rolled over students have changed' USING ERRCODE='check_violation';
  END IF;
  DELETE FROM academic_placements n USING academic_progression_decisions x, academic_placements pl
   WHERE x.rollover_id = p_id AND x.decision <> 'graduate' AND pl.id = x.placement_id
     AND n.enrollment_id = pl.enrollment_id AND n.year_id = held.to_year_id;
  UPDATE academic_placements pl SET valid_to = x.prior_placement_end
    FROM academic_progression_decisions x WHERE x.rollover_id = p_id AND pl.id = x.placement_id;
  UPDATE enrollments e SET state = 'active', ends_at = x.prior_enrollment_end
    FROM academic_progression_decisions x JOIN academic_placements pl ON pl.id = x.placement_id
   WHERE x.rollover_id = p_id AND x.decision = 'graduate' AND e.id = pl.enrollment_id;
  UPDATE school_year_rollovers SET undone_at = clock_timestamp(), undone_by = v_actor WHERE id = p_id;
  INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (md5('school-rollover-undone:' || p_id::text)::uuid, v_actor, 'school_rollover.undone', 'school_year_rollover', p_id,
    clock_timestamp(), jsonb_build_object('operationId', held.operation_id), p_session);
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.school_rollovers(p_operation uuid)
RETURNS TABLE(id uuid, recorded_at timestamptz, recorded_by_name text, from_year text, to_year text,
  promoted integer, retained integer, graduated integer, undone_at timestamptz, undo_problem text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF NOT becomuna_auth.has_role_permission(p_operation, NULL, NULL, 'write_enrollment') THEN
    RAISE EXCEPTION 'rollover access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY SELECT r.id, r.created_at, p.given_name || ' ' || p.family_name, f.name, t.name,
      n.promoted, n.retained, n.graduated, r.undone_at, becomuna_auth.school_rollover_undo_problem(r.id)
    FROM school_year_rollovers r JOIN persons p ON p.id = r.recorded_by
    JOIN academic_years f ON f.id = r.from_year_id JOIN academic_years t ON t.id = r.to_year_id
    CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE x.decision = 'promote')::integer AS promoted,
      count(*) FILTER (WHERE x.decision = 'retain')::integer AS retained,
      count(*) FILTER (WHERE x.decision = 'graduate')::integer AS graduated
      FROM academic_progression_decisions x WHERE x.rollover_id = r.id) n
   WHERE r.operation_id = p_operation ORDER BY r.created_at DESC, r.id LIMIT 20;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.school_rollover_rows(uuid, uuid, uuid), becomuna_auth.school_rollover_preview(uuid, uuid, uuid),
  becomuna_auth.record_school_rollover(uuid, text, uuid, uuid, uuid, uuid, jsonb), becomuna_auth.school_rollover_undo_problem(uuid),
  becomuna_auth.undo_school_rollover(uuid, text, uuid), becomuna_auth.school_rollovers(uuid) FROM PUBLIC, becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.school_rollover_preview(uuid, uuid, uuid),
  becomuna_auth.record_school_rollover(uuid, text, uuid, uuid, uuid, uuid, jsonb),
  becomuna_auth.undo_school_rollover(uuid, text, uuid), becomuna_auth.school_rollovers(uuid) TO becomuna_app;
