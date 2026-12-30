-- The school office front desk: late arrivals, early departures, absence calls
-- and students who miss too much school. Product-owner directed, December 30.
--
-- 1. The office signs a student in late or out early, with the time and why.
--    The day's official attendance follows in the same transaction.
-- 2. A child leaves only with someone their guardian named, and with nobody
--    while a custody hold is in effect: the rules a classroom release follows.
-- 3. The office sees who is missing today, whom to call, and what each call found.
-- 4. Students who miss a tenth of their days are listed early in the year. A day
--    counts as missed when a student misses half of their class time or more.
-- 5. Official attendance says whether a late or partial day was excused.
-- 6. A school names its own attendance codes. Each stands for one of the states
--    attendance already has, so every record and report keeps its meaning.

-- 1. Records ---------------------------------------------------------------

-- A code is never edited, because past days carry it: retire it and add another.
CREATE TABLE public.attendance_codes (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  code text NOT NULL,
  name text NOT NULL,
  state text NOT NULL,
  excused boolean NOT NULL,
  created_by uuid NOT NULL REFERENCES public.persons(id),
  retired_at timestamptz,
  retired_by uuid REFERENCES public.persons(id),
  CONSTRAINT attendance_codes_code_format CHECK (code ~ '^[A-Z0-9]{1,4}$'),
  CONSTRAINT attendance_codes_name_length CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 60),
  CONSTRAINT attendance_codes_state_allowed CHECK (state IN ('absent', 'excused', 'late', 'partial')),
  CONSTRAINT attendance_codes_excused_matches CHECK (state IN ('late', 'partial') OR excused = (state = 'excused')),
  CONSTRAINT attendance_codes_retired CHECK (num_nonnulls(retired_at, retired_by) IN (0, 2))
);
CREATE UNIQUE INDEX attendance_codes_live ON public.attendance_codes(operation_id, code) WHERE retired_at IS NULL;

-- The code a decision was given; the id is the decision's own.
CREATE TABLE public.attendance_code_marks (
  id uuid PRIMARY KEY REFERENCES public.daily_attendance(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  code_id uuid NOT NULL REFERENCES public.attendance_codes(id)
);

CREATE TABLE public.school_office_entries (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  enrollment_id uuid NOT NULL REFERENCES public.enrollments(id),
  attendance_date date NOT NULL,
  kind text NOT NULL,
  occurred_at timestamptz NOT NULL,
  reason text NOT NULL,
  excused boolean NOT NULL,
  note text,
  pickup_authorization_id uuid REFERENCES public.pickup_authorizations(id),
  code_id uuid REFERENCES public.attendance_codes(id),
  -- The attendance decision this entry made, when it changed the day.
  attendance_id uuid REFERENCES public.daily_attendance(id),
  -- The student's class time that day, and how much of it they missed, as the
  -- timetable stood when this entry was made. Null without class time.
  scheduled_minutes integer,
  missed_minutes integer,
  recorded_by uuid NOT NULL REFERENCES public.persons(id),
  voided_at timestamptz,
  voided_by uuid REFERENCES public.persons(id),
  void_reason text,
  CONSTRAINT school_office_entries_kind_allowed CHECK (kind IN ('arrival', 'departure')),
  CONSTRAINT school_office_entries_reason_allowed CHECK (reason IN ('appointment', 'illness', 'family', 'transport', 'school_activity', 'none_given', 'other')),
  CONSTRAINT school_office_entries_note_length CHECK (note IS NULL OR char_length(btrim(note)) BETWEEN 1 AND 500),
  CONSTRAINT school_office_entries_collector CHECK (kind = 'departure' OR pickup_authorization_id IS NULL),
  CONSTRAINT school_office_entries_minutes CHECK (num_nonnulls(scheduled_minutes, missed_minutes) = 0
    OR (num_nonnulls(scheduled_minutes, missed_minutes) = 2 AND scheduled_minutes > 0
      AND missed_minutes BETWEEN 0 AND scheduled_minutes)),
  CONSTRAINT school_office_entries_void CHECK (num_nonnulls(voided_at, voided_by, void_reason) IN (0, 3))
);
CREATE INDEX school_office_entries_day ON public.school_office_entries(enrollment_id, attendance_date);

CREATE TABLE public.absence_contacts (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  enrollment_id uuid NOT NULL REFERENCES public.enrollments(id),
  attendance_date date NOT NULL,
  guardian_id uuid REFERENCES public.persons(id),
  method text NOT NULL,
  outcome text NOT NULL,
  note text,
  recorded_by uuid NOT NULL REFERENCES public.persons(id),
  CONSTRAINT absence_contacts_method_allowed CHECK (method IN ('phone', 'email', 'in_person')),
  CONSTRAINT absence_contacts_outcome_allowed CHECK (outcome IN ('reached', 'left_message', 'no_answer', 'wrong_details')),
  CONSTRAINT absence_contacts_note_length CHECK (note IS NULL OR char_length(btrim(note)) BETWEEN 1 AND 500)
);
CREATE INDEX absence_contacts_day ON public.absence_contacts(enrollment_id, attendance_date);

ALTER TABLE public.attendance_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_code_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_office_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.absence_contacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_codes, public.attendance_code_marks, public.school_office_entries,
  public.absence_contacts FROM PUBLIC, becomuna_app;

-- 2. Shared rules ----------------------------------------------------------

-- Where the office is: the program's first current physical site, then the
-- organization's own setting.
CREATE FUNCTION becomuna_auth.school_office_timezone(p_operation uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT coalesce(
    (SELECT s.timezone FROM operation_sites os JOIN sites s ON s.id = os.site_id
      WHERE os.operation_id = p_operation AND s.kind = 'physical'
        AND os.valid_from <= now() AND (os.valid_to IS NULL OR os.valid_to > now())
      ORDER BY os.valid_from, s.id LIMIT 1),
    (SELECT org.settings_timezone FROM operations o JOIN organizations org ON org.id = o.operator_id
      WHERE o.id = p_operation),
    'UTC')
$$;

-- The people a guardian named to collect this child who may do so now.
CREATE FUNCTION becomuna_auth.school_office_collectors(p_learner uuid)
RETURNS TABLE(authorization_id uuid, given_name text, family_name text, relationship text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT pa.id, c.given_name, c.family_name, pa.relationship
    FROM pickup_authorizations pa
    JOIN guardian_authorities ga ON ga.id = pa.guardian_authority_id
    JOIN persons c ON c.id = pa.collector_id
   WHERE pa.dependent_id = p_learner AND pa.revoked_at IS NULL
     AND pa.valid_from <= clock_timestamp() AND (pa.valid_to IS NULL OR pa.valid_to > clock_timestamp())
     AND ga.dependent_id = p_learner AND ga.guardian_id <> p_learner AND ga.revoked_at IS NULL
     AND ga.valid_from <= clock_timestamp() AND (ga.valid_to IS NULL OR ga.valid_to > clock_timestamp())
     AND NOT becomuna_auth.custody_hold_in_effect(p_learner)
   ORDER BY c.family_name, c.given_name, pa.id
$$;

-- Leaves alone only when this program's own profile shows an adult.
CREATE FUNCTION becomuna_auth.school_office_adult(p_learner uuid, p_operation uuid, p_on date)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM person_operation_profiles pop
    WHERE pop.person_id = p_learner AND pop.operation_id = p_operation
      AND pop.birth_date <= p_on - interval '18 years')
$$;

-- What the day's live entries say about the time a student was away: before a
-- first arrival, and from each departure until they are back. Away on a school
-- activity is not time missed. Overlapping classes count once.
CREATE FUNCTION becomuna_auth.school_office_class_time(p_operation uuid, p_enrollment uuid, p_date date)
RETURNS TABLE(scheduled integer, missed integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH classes AS (
    SELECT range_agg(tstzrange(ev.starts_at, ev.ends_at)) AS spans
      FROM becomuna_auth.expected_daily_attendance_rows(p_operation, p_date) x
      JOIN class_sessions cs ON cs.id = ANY (x.occurrence_ids)
      JOIN calendar_events ev ON ev.id = cs.event_id
     WHERE x.enrollment_id = p_enrollment
  ), entries AS (
    SELECT o.kind, o.reason, o.occurred_at, lag(o.id) OVER day IS NULL AS is_first,
      lead(o.occurred_at) OVER day AS next_at
      FROM school_office_entries o
     WHERE o.enrollment_id = p_enrollment AND o.attendance_date = p_date AND o.voided_at IS NULL
    WINDOW day AS (ORDER BY o.occurred_at, o.created_at)
  ), away AS (
    SELECT range_agg(CASE kind WHEN 'departure' THEN tstzrange(occurred_at, next_at)
        ELSE tstzrange(NULL, occurred_at) END) AS spans
      FROM entries WHERE reason <> 'school_activity' AND (kind = 'departure' OR is_first)
  ), total AS (
    SELECT (SELECT sum(extract(epoch FROM upper(r) - lower(r))) FROM classes c, unnest(c.spans) r) AS planned,
      (SELECT sum(extract(epoch FROM upper(r) - lower(r))) FROM classes c, away a, unnest(c.spans * a.spans) r) AS absent
  )
  SELECT round(planned / 60)::integer, round(coalesce(absent, 0) / 60)::integer FROM total WHERE planned >= 60
$$;

-- Whether the time away was excused: every late arrival and early departure of
-- the day has to be. Null when the office recorded neither, so nobody has said.
CREATE FUNCTION becomuna_auth.school_office_excused(p_enrollment uuid, p_date date)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT bool_and(d.excused) FROM (
    SELECT o.kind, o.excused, lag(o.id) OVER (ORDER BY o.occurred_at, o.created_at) IS NULL AS is_first
      FROM school_office_entries o
     WHERE o.enrollment_id = p_enrollment AND o.attendance_date = p_date AND o.voided_at IS NULL) d
   WHERE d.kind = 'departure' OR d.is_first
$$;

-- The code a day carries: the one its decision was given, else, for a late or
-- partial day, the one the desk gave the last time the student was away.
CREATE FUNCTION becomuna_auth.attendance_day_code(p_attendance uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT coalesce(
    (SELECT m.code_id FROM attendance_code_marks m WHERE m.id = p_attendance),
    (SELECT g.code_id FROM (
      SELECT o.kind, o.code_id, o.occurred_at, o.created_at, a.state,
        lag(o.id) OVER (ORDER BY o.occurred_at, o.created_at) IS NULL AS is_first
        FROM daily_attendance a JOIN school_office_entries o ON o.enrollment_id = a.enrollment_id
          AND o.attendance_date = a.attendance_date AND o.voided_at IS NULL
       WHERE a.id = p_attendance AND a.is_current AND a.state IN ('late', 'partial')) g
      JOIN attendance_codes c ON c.id = g.code_id AND c.state = g.state
     WHERE g.kind = 'departure' OR g.is_first
     ORDER BY g.occurred_at DESC, g.created_at DESC LIMIT 1))
$$;

-- Whether a current late or partial day was excused: its own code says, else
-- the desk's entries do.
CREATE FUNCTION becomuna_auth.attendance_day_excused(p_attendance uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT coalesce(
    (SELECT c.excused FROM attendance_code_marks m JOIN attendance_codes c ON c.id = m.code_id WHERE m.id = a.id),
    becomuna_auth.school_office_excused(a.enrollment_id, a.attendance_date))
    FROM daily_attendance a WHERE a.id = p_attendance AND a.is_current AND a.state IN ('late', 'partial')
$$;

-- Whoever sets up the school's programs and calendar sets up its codes.
CREATE FUNCTION becomuna_auth.create_attendance_code(
  p_session uuid, p_digest text, p_id uuid, p_operation uuid, p_code text, p_name text, p_state text, p_excused boolean
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  held attendance_codes%ROWTYPE; v_code text := upper(btrim(p_code)); v_name text := btrim(p_name);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('attendance-codes:' || p_operation::text, 0));
  SELECT * INTO held FROM attendance_codes WHERE id = p_id;
  IF FOUND THEN
    IF (held.operation_id, held.created_by, held.code, held.name, held.state, held.excused)
      IS DISTINCT FROM (p_operation, v_actor, v_code, v_name, p_state, p_excused) THEN
      RAISE EXCEPTION 'attendance code replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN held.id;
  END IF;
  IF EXISTS (SELECT 1 FROM attendance_codes c WHERE c.operation_id = p_operation AND c.code = v_code AND c.retired_at IS NULL) THEN
    RAISE EXCEPTION 'attendance code is already in use' USING ERRCODE='check_violation';
  END IF;
  IF (SELECT count(*) FROM attendance_codes c WHERE c.operation_id = p_operation AND c.retired_at IS NULL) >= 40 THEN
    RAISE EXCEPTION 'attendance code limit reached' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO attendance_codes(id, operation_id, code, name, state, excused, created_by)
  VALUES (p_id, p_operation, v_code, v_name, p_state, p_excused, v_actor);
  INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (md5('attendance-code:' || p_id::text)::uuid, v_actor, 'attendance_code.created', 'attendance_code', p_id,
    clock_timestamp(), jsonb_build_object('code', v_code, 'state', p_state, 'excused', p_excused), p_session);
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.retire_attendance_code(p_session uuid, p_digest text, p_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; v_operation uuid;
BEGIN
  SELECT c.operation_id INTO v_operation FROM attendance_codes c WHERE c.id = p_id;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, v_operation, NULL, NULL, 'write_catalog');
  UPDATE attendance_codes SET retired_at = clock_timestamp(), retired_by = v_actor WHERE id = p_id AND retired_at IS NULL;
  IF FOUND THEN
    INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
    VALUES (md5('attendance-code-retired:' || p_id::text)::uuid, v_actor, 'attendance_code.retired', 'attendance_code',
      p_id, clock_timestamp(), '{}', p_session);
  END IF;
  RETURN p_id;
END $$;

-- The codes in use, for staff who read attendance.
CREATE FUNCTION becomuna_auth.list_attendance_codes(p_operation uuid)
RETURNS TABLE(id uuid, code text, name text, state text, excused boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF NOT becomuna_auth.has_role_permission(p_operation, NULL, NULL, 'read_attendance') THEN
    RAISE EXCEPTION 'attendance code access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY SELECT c.id, c.code, c.name, c.state, c.excused FROM attendance_codes c
   WHERE c.operation_id = p_operation AND c.retired_at IS NULL ORDER BY c.code;
END $$;

-- Gives decisions their codes, in the transaction that made them. A repeat of
-- the same command finds the same codes there and changes nothing.
CREATE FUNCTION becomuna_auth.mark_attendance_codes(p_session uuid, p_digest text, p_attendances uuid[], p_codes uuid[])
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; mark record; decision record; held uuid; done integer := 0;
BEGIN
  IF cardinality(p_attendances) IS DISTINCT FROM cardinality(p_codes) OR coalesce(cardinality(p_codes), 0) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'attendance code is not available' USING ERRCODE='check_violation';
  END IF;
  FOR mark IN SELECT * FROM unnest(p_attendances, p_codes) AS m(attendance_id, code_id) LOOP
    SELECT a.state, a.recorded_by, a.created_at, d.operation_id, d.id AS deployment_id INTO decision
      FROM daily_attendance a JOIN enrollments e ON e.id = a.enrollment_id JOIN deployments d ON d.id = e.deployment_id
     WHERE a.id = mark.attendance_id;
    v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, decision.operation_id, decision.deployment_id, NULL, 'write_attendance');
    SELECT m.code_id INTO held FROM attendance_code_marks m WHERE m.id = mark.attendance_id;
    IF held IS NULL THEN
      IF decision.recorded_by <> v_actor OR decision.created_at <> now() THEN
        RAISE EXCEPTION 'attendance code replay conflict' USING ERRCODE='unique_violation';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM attendance_codes c WHERE c.id = mark.code_id AND c.operation_id = decision.operation_id
        AND c.retired_at IS NULL AND c.state = decision.state) THEN
        RAISE EXCEPTION 'attendance code is not available' USING ERRCODE='check_violation';
      END IF;
      INSERT INTO attendance_code_marks(id, code_id) VALUES (mark.attendance_id, mark.code_id);
    ELSIF held <> mark.code_id THEN
      RAISE EXCEPTION 'attendance code replay conflict' USING ERRCODE='unique_violation';
    END IF;
    done := done + 1;
  END LOOP;
  RETURN done;
END $$;

-- 3. Official attendance accepts the office record as evidence -------------

-- As 0178, except that a live office entry for the day also shows the student
-- was at school. Until now only a room arrival did, so a student who signed in
-- at the office could not be marked late.
CREATE OR REPLACE FUNCTION becomuna_auth.record_daily_attendance_decision(
  p_session uuid,
  p_digest text,
  p_attendance uuid,
  p_enrollment uuid,
  p_date date,
  p_state text,
  p_prior uuid,
  p_presence uuid[]
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  enrollment enrollments%ROWTYPE;
  deployment deployments%ROWTYPE;
  prior daily_attendance%ROWTYPE;
  existing daily_attendance%ROWTYPE;
BEGIN
  SELECT * INTO enrollment FROM enrollments WHERE id = p_enrollment;
  SELECT * INTO deployment FROM deployments WHERE id = enrollment.deployment_id;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, deployment.operation_id, deployment.id, NULL, 'write_attendance'
  );
  IF enrollment.id IS NULL OR enrollment.state <> 'active'
    OR p_attendance IS NULL OR p_date IS NULL OR p_state IS NULL
    OR p_state NOT IN ('present', 'absent', 'late', 'excused', 'partial')
    OR (p_state IN ('present', 'late', 'partial') AND coalesce(array_length(p_presence, 1), 0) = 0
      AND NOT EXISTS (SELECT 1 FROM school_office_entries office
        WHERE office.enrollment_id = p_enrollment AND office.attendance_date = p_date
          AND office.voided_at IS NULL))
    OR (p_state IN ('absent', 'excused') AND coalesce(array_length(p_presence, 1), 0) > 0)
  THEN
    RAISE EXCEPTION 'daily attendance is invalid' USING ERRCODE='check_violation';
  END IF;
  -- Serialize both identical command IDs and competing decisions for a day.
  -- Separate namespaces avoid relying on a unique-index exception for replay.
  PERFORM pg_advisory_xact_lock(hashtextextended('attendance-id:' || p_attendance::text,0));
  PERFORM pg_advisory_xact_lock(hashtextextended('attendance-day:' || p_enrollment::text || ':' || p_date::text,0));
  SELECT * INTO existing FROM daily_attendance WHERE id = p_attendance;
  IF FOUND THEN
    IF existing.recorded_by IS DISTINCT FROM actor_id
      OR existing.enrollment_id IS DISTINCT FROM p_enrollment
      OR existing.attendance_date IS DISTINCT FROM p_date
      OR existing.state IS DISTINCT FROM p_state
      OR existing.supersedes_id IS DISTINCT FROM p_prior
    THEN
      RAISE EXCEPTION 'attendance command payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    IF (
      SELECT coalesce(array_agg(pin.presence_id ORDER BY pin.presence_id), ARRAY[]::uuid[])
      FROM daily_attendance_presence_pins pin
      WHERE pin.attendance_id = p_attendance
    ) IS DISTINCT FROM (
      SELECT coalesce(array_agg(value ORDER BY value), ARRAY[]::uuid[])
      FROM unnest(coalesce(p_presence, ARRAY[]::uuid[])) AS value
    ) THEN
      RAISE EXCEPTION 'attendance evidence payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;

  IF p_prior IS NULL AND EXISTS (
    SELECT 1 FROM daily_attendance
    WHERE enrollment_id = p_enrollment AND attendance_date = p_date AND is_current
  ) THEN
    RAISE EXCEPTION 'current attendance already exists' USING ERRCODE='check_violation';
  END IF;
  IF p_prior IS NOT NULL THEN
    SELECT * INTO prior FROM daily_attendance
    WHERE id = p_prior AND enrollment_id = p_enrollment AND attendance_date = p_date
    FOR UPDATE;
    IF prior.id IS NULL OR NOT prior.is_current THEN
      RAISE EXCEPTION 'attendance correction source is unavailable'
        USING ERRCODE='check_violation';
    END IF;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM unnest(coalesce(p_presence, ARRAY[]::uuid[])) AS requested(value)
    WHERE NOT EXISTS (
      SELECT 1 FROM physical_presence presence
      WHERE presence.id = requested.value
        AND presence.enrollment_id = p_enrollment
        AND presence.person_id = enrollment.person_id
        AND (
          SELECT (presence.arrived_at AT TIME ZONE site.timezone)::date
          FROM supervision_blocks sb
          JOIN spaces sp ON sp.id = sb.space_id
          JOIN sites site ON site.id = sp.site_id
          WHERE sb.id = presence.block_id
        ) = p_date
    )
  ) THEN
    RAISE EXCEPTION 'attendance presence evidence mismatch'
      USING ERRCODE='check_violation';
  END IF;

  IF p_prior IS NOT NULL THEN
    UPDATE daily_attendance SET is_current = false WHERE id = p_prior;
  END IF;
  INSERT INTO daily_attendance(
    id, enrollment_id, attendance_date, state, recorded_by, supersedes_id, is_current
  ) VALUES (
    p_attendance, p_enrollment, p_date, p_state, actor_id, p_prior, true
  );
  INSERT INTO daily_attendance_presence_pins(
    id, attendance_id, presence_id, enrollment_id, person_id
  )
  SELECT md5('attendance-pin:' || p_attendance::text || ':' || value::text)::uuid,
    p_attendance, value, p_enrollment, enrollment.person_id
  FROM unnest(coalesce(p_presence, ARRAY[]::uuid[])) AS value;
  RETURN p_attendance;
END
$$;

-- 4. Signing in and out ----------------------------------------------------

CREATE FUNCTION becomuna_auth.record_school_office_entry(
  p_session uuid, p_digest text, p_entry uuid, p_attendance uuid, p_enrollment uuid,
  p_kind text, p_occurred_at timestamptz, p_reason text, p_excused boolean, p_note text,
  p_authorization uuid, p_code uuid
) RETURNS TABLE(entry_id uuid, attendance_state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid; e enrollments%ROWTYPE; d deployments%ROWTYPE;
  held school_office_entries%ROWTYPE; latest school_office_entries%ROWTYPE;
  current_row daily_attendance%ROWTYPE;
  zone text; day date; target text; evidence uuid[];
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  room physical_presence%ROWTYPE; v_collector uuid;
BEGIN
  SELECT * INTO e FROM enrollments WHERE id = p_enrollment;
  SELECT * INTO d FROM deployments WHERE id = e.deployment_id;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, d.operation_id, d.id, NULL, 'write_attendance');
  IF e.id IS NULL OR p_entry IS NULL OR p_attendance IS NULL OR p_occurred_at IS NULL OR p_excused IS NULL
    OR p_kind IS NULL OR p_kind NOT IN ('arrival', 'departure') OR p_reason IS NULL
    OR (p_kind = 'arrival' AND p_authorization IS NOT NULL) THEN
    RAISE EXCEPTION 'office entry is invalid' USING ERRCODE='check_violation';
  END IF;
  zone := becomuna_auth.school_office_timezone(d.operation_id);
  day := (p_occurred_at AT TIME ZONE zone)::date;
  -- The same day lock every attendance decision takes.
  PERFORM pg_advisory_xact_lock(hashtextextended('attendance-day:' || p_enrollment::text || ':' || day::text, 0));
  SELECT * INTO held FROM school_office_entries WHERE id = p_entry;
  IF FOUND THEN
    IF held.recorded_by <> v_actor OR held.enrollment_id <> p_enrollment OR held.kind <> p_kind
      OR held.occurred_at <> p_occurred_at OR held.reason <> p_reason OR held.excused <> p_excused
      OR held.note IS DISTINCT FROM v_note OR held.pickup_authorization_id IS DISTINCT FROM p_authorization
      OR held.code_id IS DISTINCT FROM p_code THEN
      RAISE EXCEPTION 'office entry replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT held.id, (SELECT a.state FROM daily_attendance a
      WHERE a.enrollment_id = p_enrollment AND a.attendance_date = day AND a.is_current);
    RETURN;
  END IF;
  IF e.state <> 'active' THEN
    RAISE EXCEPTION 'office student is not enrolled' USING ERRCODE='check_violation';
  END IF;
  -- A paper sign-in sheet can be entered later in the week.
  IF p_occurred_at > clock_timestamp() + interval '1 minute'
    OR day < (clock_timestamp() AT TIME ZONE zone)::date - 7 THEN
    RAISE EXCEPTION 'office entry time is out of range' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO latest FROM school_office_entries o
    WHERE o.enrollment_id = p_enrollment AND o.attendance_date = day AND o.voided_at IS NULL
    ORDER BY o.occurred_at DESC, o.created_at DESC LIMIT 1;
  IF latest.id IS NOT NULL AND latest.kind = p_kind THEN
    RAISE EXCEPTION 'office student already signed %', CASE p_kind WHEN 'arrival' THEN 'in' ELSE 'out' END
      USING ERRCODE='check_violation';
  END IF;
  IF latest.id IS NOT NULL AND p_occurred_at <= latest.occurred_at THEN
    RAISE EXCEPTION 'office entry is before the last one' USING ERRCODE='check_violation';
  END IF;

  -- A code decides whether the entry is excused.
  IF p_code IS NOT NULL AND NOT EXISTS (SELECT 1 FROM attendance_codes c WHERE c.id = p_code
    AND c.operation_id = d.operation_id AND c.retired_at IS NULL AND c.excused = p_excused
    AND c.state = CASE p_kind WHEN 'arrival' THEN 'late' ELSE 'partial' END) THEN
    RAISE EXCEPTION 'attendance code is not available' USING ERRCODE='check_violation';
  END IF;

  IF p_kind = 'departure' THEN
    IF p_authorization IS NULL THEN
      IF NOT becomuna_auth.school_office_adult(e.person_id, d.operation_id, day) THEN
        RAISE EXCEPTION 'office release needs an authorized collector' USING ERRCODE='check_violation';
      END IF;
    ELSE
      -- Waits for a guardian who is stopping this person right now.
      SELECT pa.collector_id INTO v_collector FROM pickup_authorizations pa WHERE pa.id = p_authorization FOR SHARE;
      IF NOT EXISTS (SELECT 1 FROM becomuna_auth.school_office_collectors(e.person_id) c
        WHERE c.authorization_id = p_authorization) THEN
        RAISE EXCEPTION 'office release is not authorized' USING ERRCODE='check_violation';
      END IF;
    END IF;
  END IF;

  INSERT INTO school_office_entries(id, enrollment_id, attendance_date, kind, occurred_at, reason, excused,
    note, pickup_authorization_id, code_id, recorded_by)
  VALUES (p_entry, p_enrollment, day, p_kind, p_occurred_at, p_reason, p_excused, v_note, p_authorization, p_code, v_actor);

  UPDATE school_office_entries o SET scheduled_minutes = t.scheduled, missed_minutes = t.missed
    FROM becomuna_auth.school_office_class_time(d.operation_id, p_enrollment, day) t WHERE o.id = p_entry;

  -- A student who left is no longer in the room they were signed in to.
  IF p_kind = 'departure' THEN
    FOR room IN SELECT pp.* FROM physical_presence pp
        JOIN supervision_blocks b ON b.id = pp.block_id JOIN spaces sp ON sp.id = b.space_id JOIN sites s ON s.id = sp.site_id
       WHERE pp.enrollment_id = p_enrollment AND pp.departed_at IS NULL AND pp.arrived_at < p_occurred_at
         AND (pp.arrived_at AT TIME ZONE s.timezone)::date = day
       ORDER BY pp.id FOR UPDATE OF pp LOOP
      IF p_authorization IS NOT NULL THEN
        INSERT INTO pickup_events(id, presence_id, dependent_person_id, collector_id, authorization_id, actor_id, decision, occurred_at)
        VALUES (md5('office-pickup:' || p_entry::text || ':' || room.id::text)::uuid, room.id, e.person_id,
          v_collector, p_authorization, v_actor, 'released', p_occurred_at);
      END IF;
      UPDATE physical_presence SET departed_at = p_occurred_at WHERE id = room.id;
    END LOOP;
  END IF;

  SELECT * INTO current_row FROM daily_attendance a
    WHERE a.enrollment_id = p_enrollment AND a.attendance_date = day AND a.is_current;
  target := CASE
    WHEN p_kind = 'departure' THEN 'partial'
    WHEN current_row.id IS NULL OR current_row.state IN ('absent', 'excused') THEN 'late'
    ELSE current_row.state END;
  IF target IS DISTINCT FROM current_row.state THEN
    SELECT coalesce(array_agg(pp.id), ARRAY[]::uuid[]) INTO evidence FROM physical_presence pp
      JOIN supervision_blocks b ON b.id = pp.block_id JOIN spaces sp ON sp.id = b.space_id JOIN sites s ON s.id = sp.site_id
     WHERE pp.enrollment_id = p_enrollment AND pp.person_id = e.person_id
       AND (pp.arrived_at AT TIME ZONE s.timezone)::date = day;
    PERFORM becomuna_auth.record_daily_attendance_decision(p_session, p_digest, p_attendance, p_enrollment,
      day, target, current_row.id, evidence);
    UPDATE school_office_entries SET attendance_id = p_attendance WHERE id = p_entry;
  END IF;
  INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (md5('school-office-entry:' || p_entry::text)::uuid, v_actor, 'school_office.' || p_kind, 'school_office_entry',
    p_entry, clock_timestamp(), jsonb_build_object('enrollmentId', p_enrollment, 'date', day), p_session);
  RETURN QUERY SELECT p_entry, target;
END $$;

-- Takes back the latest entry of a day. The attendance it replaced comes back,
-- as a correction, unless someone has decided the day since. A day the entry
-- marked first keeps that mark, and so does a room release.
CREATE FUNCTION becomuna_auth.void_school_office_entry(p_session uuid, p_digest text, p_entry uuid, p_reason text)
RETURNS TABLE(entry_id uuid, attendance_state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; o school_office_entries%ROWTYPE; v_operation uuid; v_deployment uuid;
  made daily_attendance%ROWTYPE; earlier text; evidence uuid[];
  v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  SELECT * INTO o FROM school_office_entries WHERE id = p_entry;
  SELECT d.operation_id, d.id INTO v_operation, v_deployment FROM enrollments e
    JOIN deployments d ON d.id = e.deployment_id WHERE e.id = o.enrollment_id;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, v_operation, v_deployment, NULL, 'write_attendance');
  IF char_length(v_reason) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'office entry is invalid' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('attendance-day:' || o.enrollment_id::text || ':' || o.attendance_date::text, 0));
  SELECT * INTO o FROM school_office_entries WHERE id = p_entry FOR UPDATE;
  IF o.voided_at IS NULL THEN
    IF EXISTS (SELECT 1 FROM school_office_entries later WHERE later.enrollment_id = o.enrollment_id
      AND later.attendance_date = o.attendance_date AND later.voided_at IS NULL AND later.occurred_at > o.occurred_at) THEN
      RAISE EXCEPTION 'office entry is not the last one' USING ERRCODE='check_violation';
    END IF;
    UPDATE school_office_entries SET voided_at = clock_timestamp(), voided_by = v_actor, void_reason = v_reason WHERE id = o.id;
    SELECT * INTO made FROM daily_attendance a WHERE a.id = o.attendance_id AND a.is_current;
    SELECT a.state INTO earlier FROM daily_attendance a WHERE a.id = made.supersedes_id;
    IF earlier IS NOT NULL THEN
      SELECT coalesce(array_agg(pp.id), ARRAY[]::uuid[]) INTO evidence FROM physical_presence pp
        JOIN supervision_blocks b ON b.id = pp.block_id JOIN spaces sp ON sp.id = b.space_id JOIN sites s ON s.id = sp.site_id
       WHERE pp.enrollment_id = o.enrollment_id AND earlier NOT IN ('absent', 'excused')
         AND (pp.arrived_at AT TIME ZONE s.timezone)::date = o.attendance_date;
      PERFORM becomuna_auth.record_daily_attendance_decision(p_session, p_digest,
        md5('school-office-restored:' || p_entry::text)::uuid, o.enrollment_id, o.attendance_date, earlier, made.id, evidence);
      INSERT INTO attendance_code_marks(id, code_id)
      SELECT md5('school-office-restored:' || p_entry::text)::uuid, m.code_id
        FROM attendance_code_marks m WHERE m.id = made.supersedes_id;
    END IF;
    INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
    VALUES (md5('school-office-void:' || p_entry::text)::uuid, v_actor, 'school_office.voided', 'school_office_entry',
      p_entry, clock_timestamp(), jsonb_build_object('enrollmentId', o.enrollment_id, 'date', o.attendance_date), p_session);
  ELSIF o.voided_by <> v_actor OR o.void_reason <> v_reason THEN
    RAISE EXCEPTION 'office entry already removed' USING ERRCODE='check_violation';
  END IF;
  RETURN QUERY SELECT o.id, (SELECT a.state FROM daily_attendance a
    WHERE a.enrollment_id = o.enrollment_id AND a.attendance_date = o.attendance_date AND a.is_current);
END $$;

CREATE FUNCTION becomuna_auth.record_absence_contact(
  p_session uuid, p_digest text, p_contact uuid, p_enrollment uuid, p_date date, p_guardian uuid,
  p_method text, p_outcome text, p_note text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; e enrollments%ROWTYPE; d deployments%ROWTYPE; held absence_contacts%ROWTYPE;
  today date; v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  SELECT * INTO e FROM enrollments WHERE id = p_enrollment;
  SELECT * INTO d FROM deployments WHERE id = e.deployment_id;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, d.operation_id, d.id, NULL, 'write_attendance');
  PERFORM pg_advisory_xact_lock(hashtextextended('absence-contact:' || p_contact::text, 0));
  SELECT * INTO held FROM absence_contacts WHERE id = p_contact;
  IF FOUND THEN
    IF held.recorded_by <> v_actor OR held.enrollment_id <> p_enrollment OR held.attendance_date <> p_date
      OR held.guardian_id IS DISTINCT FROM p_guardian OR held.method <> p_method OR held.outcome <> p_outcome
      OR held.note IS DISTINCT FROM v_note THEN
      RAISE EXCEPTION 'absence contact replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN held.id;
  END IF;
  today := (clock_timestamp() AT TIME ZONE becomuna_auth.school_office_timezone(d.operation_id))::date;
  IF e.id IS NULL OR p_contact IS NULL OR p_date IS NULL OR p_date > today OR p_date < today - 30
    -- Someone who is not a guardian on record is named in the note.
    OR (p_guardian IS NULL AND v_note IS NULL)
    OR (p_guardian IS NOT NULL AND NOT EXISTS (SELECT 1 FROM guardian_authorities ga
      WHERE ga.guardian_id = p_guardian AND ga.dependent_id = e.person_id AND ga.revoked_at IS NULL
        AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())
        AND ga.scope @> '{"attendance":true}'::jsonb)) THEN
    RAISE EXCEPTION 'absence contact is invalid' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO absence_contacts(id, enrollment_id, attendance_date, guardian_id, method, outcome, note, recorded_by)
  VALUES (p_contact, p_enrollment, p_date, p_guardian, p_method, p_outcome, v_note, v_actor);
  RETURN p_contact;
END $$;

-- As 0207, and says whether a current late or partial day was excused, and the
-- school's own code for the day.
DROP FUNCTION becomuna_auth.my_daily_attendance(uuid,integer,uuid);
CREATE FUNCTION becomuna_auth.my_daily_attendance(
  p_operation uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  attendance_id uuid,
  enrollment_id uuid,
  learner_id uuid,
  attendance_date date,
  state text,
  recorded_by uuid,
  is_current boolean,
  supersedes_id uuid,
  learner_name text,
  excused boolean,
  code text,
  code_name text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id, a.enrollment_id, e.person_id, a.attendance_date, a.state,
    a.recorded_by, a.is_current, a.supersedes_id,
    concat_ws(' ', learner.given_name, learner.family_name),
    becomuna_auth.attendance_day_excused(a.id), given.code, given.name
  FROM daily_attendance a
  LEFT JOIN attendance_codes given ON given.id = becomuna_auth.attendance_day_code(a.id)
  JOIN enrollments e ON e.id = a.enrollment_id
  JOIN deployments d ON d.id = e.deployment_id
  JOIN persons learner ON learner.id = e.person_id
  WHERE d.operation_id = p_operation
    AND becomuna_auth.require_workspace_operation(p_operation) = p_operation
    AND (
      e.person_id = becomuna_auth.actor()
      OR becomuna_auth.has_role_permission(
        p_operation, d.id, NULL, 'read_attendance'
      )
      OR becomuna_auth.effective_grant(
        e.person_id, p_operation, d.id, NULL, 'read_attendance'
      )
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor()
          AND ga.dependent_id = e.person_id
          AND ga.valid_from <= now()
          AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.revoked_at IS NULL
          AND ga.scope @> '{"attendance":true}'::jsonb
      )
    )
    AND (p_after IS NULL OR a.id > p_after)
  ORDER BY a.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

-- As 0055, with the same excusal and code for the student and their family.
DROP FUNCTION becomuna_auth.personal_daily_attendance(uuid,uuid,integer,uuid);
CREATE FUNCTION becomuna_auth.personal_daily_attendance(
  p_subject uuid,
  p_operation uuid DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE(
  attendance_id uuid,
  enrollment_id uuid,
  learner_id uuid,
  operation_id uuid,
  operation_name text,
  attendance_date date,
  state text,
  recorded_by uuid,
  is_current boolean,
  supersedes_id uuid,
  excused boolean,
  code text,
  code_name text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id,e.id,e.person_id,o.id,o.name,a.attendance_date,
    a.state,a.recorded_by,a.is_current,a.supersedes_id,
    becomuna_auth.attendance_day_excused(a.id),given.code,given.name
  FROM daily_attendance a
  JOIN enrollments e ON e.id=a.enrollment_id
  JOIN deployments d ON d.id=e.deployment_id
  JOIN operations o ON o.id=d.operation_id
  LEFT JOIN attendance_codes given ON given.id=becomuna_auth.attendance_day_code(a.id)
  WHERE e.person_id=p_subject
    AND (p_operation IS NULL OR o.id=p_operation)
    AND (
      p_subject=becomuna_auth.actor()
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id=becomuna_auth.actor()
          AND ga.dependent_id=p_subject AND ga.revoked_at IS NULL
          AND ga.valid_from<=now()
          AND (ga.valid_to IS NULL OR ga.valid_to>now())
          AND ga.scope @> '{"attendance":true}'::jsonb
      )
    )
    AND (p_after IS NULL OR a.id>p_after)
  ORDER BY a.id
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

-- 5. The office's day ------------------------------------------------------

-- One row for each active enrollment the reader may see. A student is missing
-- only once a class they are expected in has started: a day nobody has marked
-- yet is not an absence.
CREATE FUNCTION becomuna_auth.school_office_rows(p_operation uuid, p_date date)
RETURNS TABLE(enrollment_id uuid, learner_id uuid, given_name text, family_name text, student_number text,
  grade_level text, program_name text, attendance_state text, status text, needs_follow_up boolean,
  last_entry_kind text, last_entry_at timestamptz, contact_attempts integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH expected AS MATERIALIZED (
    SELECT x.enrollment_id,
      (SELECT min(ev.starts_at) FROM class_sessions cs JOIN calendar_events ev ON ev.id = cs.event_id
        WHERE cs.id = ANY (x.occurrence_ids)) AS first_start
      FROM becomuna_auth.expected_daily_attendance_rows(p_operation, p_date) x
  ), base AS (
    SELECT e.id, e.person_id, p.given_name, p.family_name, d.name AS program_name, sr.student_number, pl.grade_level,
      a.state AS attendance_state, x.enrollment_id IS NOT NULL AS is_expected, x.first_start,
      o.kind AS entry_kind, o.occurred_at AS entry_at, room.present AS in_room,
      EXISTS (SELECT 1 FROM attendance_absence_notices n WHERE n.enrollment_id = e.id
        AND n.attendance_date = p_date AND n.state IN ('submitted', 'acknowledged')) AS reported,
      coalesce(calls.attempts, 0) AS attempts, coalesce(calls.reached, false) AS reached
    FROM enrollments e
    JOIN deployments d ON d.id = e.deployment_id AND d.operation_id = p_operation
    JOIN operations op ON op.id = d.operation_id
    JOIN persons p ON p.id = e.person_id
    LEFT JOIN expected x ON x.enrollment_id = e.id
    LEFT JOIN LATERAL (SELECT r.id, r.student_number FROM academic_student_records r
      WHERE r.person_id = e.person_id AND r.institution_id = op.operator_id
      ORDER BY (r.status = 'active') DESC, r.created_at DESC, r.id LIMIT 1) sr ON true
    LEFT JOIN LATERAL (SELECT ap.grade_level FROM academic_placements ap
      WHERE ap.enrollment_id = e.id AND ap.valid_from < (p_date + 1)::timestamptz + interval '12 hours'
        AND (ap.valid_to IS NULL OR ap.valid_to > p_date::timestamptz - interval '14 hours')
      ORDER BY ap.valid_from DESC, ap.id LIMIT 1) pl ON true
    LEFT JOIN daily_attendance a ON a.enrollment_id = e.id AND a.attendance_date = p_date AND a.is_current
    LEFT JOIN LATERAL (SELECT oe.kind, oe.occurred_at FROM school_office_entries oe
      WHERE oe.enrollment_id = e.id AND oe.attendance_date = p_date AND oe.voided_at IS NULL
      ORDER BY oe.occurred_at DESC LIMIT 1) o ON true
    LEFT JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM physical_presence pp
      JOIN supervision_blocks b ON b.id = pp.block_id JOIN spaces sp ON sp.id = b.space_id JOIN sites s ON s.id = sp.site_id
      WHERE pp.enrollment_id = e.id AND (pp.arrived_at AT TIME ZONE s.timezone)::date = p_date) AS present) room ON true
    LEFT JOIN LATERAL (SELECT count(*)::integer AS attempts, bool_or(c.outcome = 'reached') AS reached
      FROM absence_contacts c WHERE c.enrollment_id = e.id AND c.attendance_date = p_date) calls ON true
    WHERE e.state = 'active'
      AND e.starts_at < ((p_date + 1)::timestamp AT TIME ZONE 'Etc/GMT+12')
      AND (e.ends_at IS NULL OR e.ends_at >= (p_date::timestamp AT TIME ZONE 'Etc/GMT-14'))
      AND becomuna_auth.require_workspace_operation(p_operation) = p_operation
      AND becomuna_auth.has_role_permission(p_operation, d.id, NULL, 'read_attendance')
  ), placed AS (
    SELECT b.*, CASE
      WHEN b.entry_kind = 'departure' THEN 'left'
      WHEN b.entry_kind = 'arrival' OR b.attendance_state IN ('present', 'late', 'partial') THEN 'here'
      WHEN b.attendance_state = 'excused' THEN 'excused'
      WHEN b.attendance_state = 'absent' THEN 'absent'
      WHEN b.in_room THEN 'here'
      WHEN NOT b.is_expected THEN 'not_expected'
      WHEN b.reported THEN 'reported'
      WHEN b.first_start <= clock_timestamp() THEN 'missing'
      ELSE 'not_started' END AS status
    FROM base b
  )
  SELECT q.id, q.person_id, q.given_name, q.family_name, q.student_number, q.grade_level, q.program_name,
    q.attendance_state, q.status, q.status IN ('absent', 'missing') AND NOT q.reported AND NOT q.reached,
    q.entry_kind, q.entry_at, q.attempts
  FROM placed q
$$;

-- The day a reader asked for, or today at the school. Later days are refused.
CREATE FUNCTION becomuna_auth.school_office_date(p_operation uuid, p_date date)
RETURNS date
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE today date;
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF NOT becomuna_auth.has_role_permission(p_operation, NULL, NULL, 'read_attendance') THEN
    RAISE EXCEPTION 'school office access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  today := (clock_timestamp() AT TIME ZONE becomuna_auth.school_office_timezone(p_operation))::date;
  IF p_date > today THEN
    RAISE EXCEPTION 'school office day has not come' USING ERRCODE='check_violation';
  END IF;
  RETURN coalesce(p_date, today);
END $$;

CREATE FUNCTION becomuna_auth.school_office_summary(p_operation uuid, p_date date)
RETURNS TABLE(day date, timezone text, enrolled bigint, here bigint, left_early bigint, away bigint, follow_up bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_day date := becomuna_auth.school_office_date(p_operation, p_date);
BEGIN
  RETURN QUERY SELECT v_day, becomuna_auth.school_office_timezone(p_operation), count(*),
    count(*) FILTER (WHERE r.status = 'here'), count(*) FILTER (WHERE r.status = 'left'),
    count(*) FILTER (WHERE r.status IN ('absent', 'excused', 'reported', 'missing')),
    count(*) FILTER (WHERE r.needs_follow_up)
  FROM becomuna_auth.school_office_rows(p_operation, v_day) r;
END $$;

-- The view and the search run here, so a page never hides a match. Names are in
-- order; a page continues after the student it ended with.
CREATE FUNCTION becomuna_auth.school_office_students(
  p_operation uuid, p_date date, p_view text, p_search text, p_limit integer, p_after uuid,
  p_enrollment uuid DEFAULT NULL
) RETURNS TABLE(enrollment_id uuid, learner_id uuid, given_name text, family_name text, student_number text,
  grade_level text, program_name text, attendance_state text, status text, needs_follow_up boolean,
  last_entry_kind text, last_entry_at timestamptz, contact_attempts integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_day date := becomuna_auth.school_office_date(p_operation, p_date);
  term text := lower(regexp_replace(btrim(coalesce(p_search, '')), '\s+', ' ', 'g'));
  after_family text; after_given text;
BEGIN
  SELECT lower(p.family_name), lower(p.given_name) INTO after_family, after_given
    FROM enrollments e JOIN persons p ON p.id = e.person_id JOIN deployments d ON d.id = e.deployment_id
   WHERE e.id = p_after AND d.operation_id = p_operation;
  RETURN QUERY SELECT r.* FROM becomuna_auth.school_office_rows(p_operation, v_day) r
   WHERE (p_after IS NULL OR (lower(r.family_name), lower(r.given_name), r.enrollment_id) > (after_family, after_given, p_after))
     AND (p_enrollment IS NULL OR r.enrollment_id = p_enrollment)
     AND CASE p_view WHEN 'follow_up' THEN r.needs_follow_up WHEN 'here' THEN r.status = 'here'
       WHEN 'left' THEN r.status = 'left' WHEN 'away' THEN r.status IN ('absent', 'excused', 'reported', 'missing')
       ELSE true END
     AND (term = '' OR strpos(lower(r.given_name || ' ' || r.family_name), term) > 0
       OR strpos(lower(r.family_name || ', ' || r.given_name), term) > 0
       OR lower(r.student_number) = term)
   ORDER BY lower(r.family_name), lower(r.given_name), r.enrollment_id LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

-- What the office needs in front of it for one student: whom to call, who may
-- collect them, and what has been recorded today. Only staff who record
-- attendance read it. A hold shows as "do not release", never why.
CREATE FUNCTION becomuna_auth.school_office_student(p_operation uuid, p_enrollment uuid, p_date date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_day date := becomuna_auth.school_office_date(p_operation, p_date);
  v_learner uuid; v_deployment uuid;
BEGIN
  SELECT e.person_id, d.id INTO v_learner, v_deployment FROM enrollments e
    JOIN deployments d ON d.id = e.deployment_id WHERE e.id = p_enrollment AND d.operation_id = p_operation;
  IF v_learner IS NULL OR NOT becomuna_auth.has_role_permission(p_operation, v_deployment, NULL, 'write_attendance') THEN
    RAISE EXCEPTION 'school office access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN jsonb_build_object(
    'leavesAlone', becomuna_auth.school_office_adult(v_learner, p_operation, v_day),
    'releaseStopped', becomuna_auth.custody_hold_in_effect(v_learner),
    'classTime', (SELECT jsonb_build_object('scheduledMinutes', o.scheduled_minutes, 'missedMinutes', o.missed_minutes)
      FROM school_office_entries o WHERE o.enrollment_id = p_enrollment AND o.attendance_date = v_day
        AND o.voided_at IS NULL AND o.scheduled_minutes IS NOT NULL
      ORDER BY o.occurred_at DESC, o.created_at DESC LIMIT 1),
    'collectors', coalesce((SELECT jsonb_agg(jsonb_build_object('authorizationId', c.authorization_id,
        'givenName', c.given_name, 'familyName', c.family_name, 'relationship', c.relationship))
      FROM becomuna_auth.school_office_collectors(v_learner) c), '[]'::jsonb),
    'guardians', coalesce((SELECT jsonb_agg(jsonb_build_object('personId', g.id, 'givenName', g.given_name,
        'familyName', g.family_name,
        'phone', (SELECT pc.value FROM person_contacts pc WHERE pc.person_id = g.id AND pc.kind = 'phone'
          ORDER BY pc.verified_at DESC NULLS LAST, pc.created_at DESC, pc.id LIMIT 1),
        'email', (SELECT pc.value FROM person_contacts pc WHERE pc.person_id = g.id AND pc.kind = 'email'
          ORDER BY pc.verified_at DESC NULLS LAST, pc.created_at DESC, pc.id LIMIT 1))
        ORDER BY g.family_name, g.given_name, g.id)
      FROM persons g WHERE g.id IN (SELECT ga.guardian_id FROM guardian_authorities ga
        WHERE ga.dependent_id = v_learner AND ga.guardian_id <> v_learner AND ga.revoked_at IS NULL
          AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.scope @> '{"attendance":true}'::jsonb)), '[]'::jsonb),
    'entries', coalesce((SELECT jsonb_agg(jsonb_build_object('entryId', o.id, 'kind', o.kind, 'occurredAt', o.occurred_at,
        'reason', o.reason, 'excused', o.excused, 'note', o.note,
        'code', (SELECT k.code || ' · ' || k.name FROM attendance_codes k WHERE k.id = o.code_id),
        'collectorName', (SELECT c.given_name || ' ' || c.family_name FROM pickup_authorizations pa
          JOIN persons c ON c.id = pa.collector_id WHERE pa.id = o.pickup_authorization_id),
        'recordedByName', r.given_name || ' ' || r.family_name) ORDER BY o.occurred_at, o.created_at)
      FROM school_office_entries o JOIN persons r ON r.id = o.recorded_by
      WHERE o.enrollment_id = p_enrollment AND o.attendance_date = v_day AND o.voided_at IS NULL), '[]'::jsonb),
    'contacts', coalesce((SELECT jsonb_agg(jsonb_build_object('contactId', c.id, 'recordedAt', c.created_at,
        'guardianName', (SELECT g.given_name || ' ' || g.family_name FROM persons g WHERE g.id = c.guardian_id),
        'method', c.method, 'outcome', c.outcome, 'note', c.note,
        'recordedByName', r.given_name || ' ' || r.family_name) ORDER BY c.created_at, c.id)
      FROM absence_contacts c JOIN persons r ON r.id = c.recorded_by
      WHERE c.enrollment_id = p_enrollment AND c.attendance_date = v_day), '[]'::jsonb));
END $$;

-- 6. Attendance concerns ---------------------------------------------------

-- Chronic absence is missing a tenth of the days for any reason, excused or
-- not; a twentieth is the early warning and a fifth is severe. A late or partial
-- day is missed when the office's entries show half the class time or more gone,
-- the federal reporting measure. Out of the days the student was enrolled and
-- school was held, in the current school year or the last 180 days without one,
-- once there are ten. A day nobody marked is not an absence, so it is reported
-- beside the result, which it can only understate.

-- The days each student had an onsite class, as expected_daily_attendance_rows
-- decides them for one day, read once for a whole school year.
CREATE FUNCTION becomuna_auth.school_office_enrolled_days(p_operation uuid, p_from date, p_to date)
RETURNS TABLE(enrollment_id uuid, school_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH programs AS MATERIALIZED (
    SELECT d.id, o.id AS operation, o.kind, o.operator_id FROM deployments d JOIN operations o ON o.id = d.operation_id
     WHERE d.operation_id = p_operation AND becomuna_auth.require_workspace_operation(p_operation) = p_operation
       AND becomuna_auth.has_role_permission(p_operation, d.id, NULL, 'read_attendance')
  ), held AS MATERIALIZED (
    SELECT cs.class_id, d.id AS program, d.kind, d.operation, d.operator_id, ev.starts_at, ev.ends_at,
      (ev.starts_at AT TIME ZONE site.timezone)::date AS day
      FROM class_sessions cs JOIN classes c ON c.id = cs.class_id AND c.state IN ('active', 'completed')
      JOIN programs d ON d.id = c.deployment_id
      JOIN calendar_events ev ON ev.id = cs.event_id AND ev.kind = 'instruction' AND ev.state IN ('scheduled', 'completed')
      JOIN calendars cal ON cal.id = ev.calendar_id AND cal.operation_id = p_operation
      JOIN LATERAL (SELECT min(s.id::text)::uuid AS site_id FROM resource_reservations rr
          JOIN spaces sp ON sp.id = rr.space_id AND sp.kind <> 'virtual' JOIN sites s ON s.id = sp.site_id AND s.kind = 'physical'
         WHERE rr.event_id = ev.id AND rr.state IN ('confirmed', 'released')
        HAVING count(DISTINCT s.id) = 1) place ON true
      JOIN sites site ON site.id = place.site_id
     WHERE cs.state IN ('scheduled', 'in_progress', 'completed') AND cs.delivery_mode IN ('onsite', 'facilitated')
       AND ev.starts_at >= p_from - 1 AND ev.starts_at < p_to + 2
       AND (ev.starts_at AT TIME ZONE site.timezone)::date BETWEEN p_from AND p_to
       AND EXISTS (SELECT 1 FROM operation_sites os WHERE os.operation_id = p_operation AND os.site_id = site.id
         AND os.valid_from <= ev.starts_at AND (os.valid_to IS NULL OR os.valid_to > ev.starts_at))
       AND EXISTS (SELECT 1 FROM deployment_sites ds WHERE ds.deployment_id = d.id AND ds.site_id = site.id)
  )
  SELECT DISTINCT e.id, h.day FROM held h
    JOIN class_enrollments ce ON ce.class_id = h.class_id AND ce.state IN ('active', 'completed', 'transferred', 'withdrawn')
     AND (ce.state = 'active' OR ce.ends_at IS NOT NULL)
     AND ce.starts_at < h.ends_at AND (ce.ends_at IS NULL OR ce.ends_at > h.starts_at)
    JOIN enrollments e ON e.id = ce.enrollment_id AND e.person_id = ce.person_id AND e.deployment_id = h.program
     AND e.state IN ('active', 'completed', 'transferred', 'withdrawn') AND (e.state = 'active' OR e.ends_at IS NOT NULL)
     AND e.starts_at < h.ends_at AND (e.ends_at IS NULL OR e.ends_at > h.starts_at)
   WHERE h.kind <> 'school' OR EXISTS (SELECT 1 FROM academic_placements ap JOIN academic_years ay ON ay.id = ap.year_id
       JOIN academic_student_records sr ON sr.id = ap.student_record_id
      WHERE ap.enrollment_id = e.id AND sr.person_id = e.person_id AND sr.institution_id = h.operator_id
        AND ay.operation_id = h.operation AND h.day BETWEEN ay.starts_on AND ay.ends_on
        AND (ap.valid_from IS NULL OR ap.valid_from < h.ends_at) AND (ap.valid_to IS NULL OR ap.valid_to > h.starts_at))
$$;

CREATE FUNCTION becomuna_auth.school_attendance_concerns(p_operation uuid, p_limit integer)
RETURNS TABLE(enrollment_id uuid, learner_id uuid, given_name text, family_name text, grade_level text,
  enrolled_days bigint, unmarked_days bigint, missed_days bigint, excused_days bigint, late_days bigint,
  unexcused_late_days bigint, level text,
  from_date date, to_date date, total bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_to date := becomuna_auth.school_office_date(p_operation, NULL); v_from date;
BEGIN
  SELECT max(y.starts_on) INTO v_from FROM academic_years y
   WHERE y.operation_id = p_operation AND y.state IN ('ready', 'active') AND v_to BETWEEN y.starts_on AND y.ends_on;
  v_from := coalesce(v_from, v_to - 180);
  RETURN QUERY
  WITH decided AS (
    SELECT e.id, e.person_id, a.state, a.attendance_date,
      a.state IN ('absent', 'excused') OR (a.state IN ('late', 'partial') AND coalesce((
        SELECT o.missed_minutes * 2 >= o.scheduled_minutes FROM school_office_entries o
         WHERE o.enrollment_id = e.id AND o.attendance_date = a.attendance_date AND o.voided_at IS NULL
         ORDER BY o.occurred_at DESC, o.created_at DESC LIMIT 1), false)) AS missed,
      CASE WHEN a.state IN ('late', 'partial')
        THEN becomuna_auth.attendance_day_excused(a.id) END AS day_excused
    FROM daily_attendance a JOIN enrollments e ON e.id = a.enrollment_id AND e.state = 'active'
    JOIN deployments d ON d.id = e.deployment_id AND d.operation_id = p_operation
    WHERE a.is_current AND a.attendance_date BETWEEN v_from AND v_to
      AND becomuna_auth.has_role_permission(p_operation, d.id, NULL, 'read_attendance')
  ), unmarked AS (
    -- Today is still being marked, so it counts once it is.
    SELECT s.enrollment_id AS id, count(*) AS days
      FROM becomuna_auth.school_office_enrolled_days(p_operation, v_from, v_to - 1) s
     WHERE NOT EXISTS (SELECT 1 FROM decided q WHERE q.id = s.enrollment_id AND q.attendance_date = s.school_date)
     GROUP BY s.enrollment_id
  ), counted AS (
    SELECT q.id, q.person_id, count(*) + coalesce(max(u.days), 0) AS enrolled, coalesce(max(u.days), 0) AS unmarked, count(*) FILTER (WHERE q.missed) AS missed,
      count(*) FILTER (WHERE q.missed AND (q.state = 'excused' OR q.day_excused)) AS excused,
      count(*) FILTER (WHERE NOT q.missed AND q.state IN ('late', 'partial')) AS late,
      count(*) FILTER (WHERE NOT q.missed AND NOT q.day_excused) AS late_unexcused
    FROM decided q LEFT JOIN unmarked u ON u.id = q.id GROUP BY q.id, q.person_id
  )
  SELECT c.id, c.person_id, p.given_name, p.family_name,
    (SELECT ap.grade_level FROM academic_placements ap WHERE ap.enrollment_id = c.id
      AND ap.valid_from <= now() AND (ap.valid_to IS NULL OR ap.valid_to > now()) ORDER BY ap.valid_from DESC, ap.id LIMIT 1),
    c.enrolled, c.unmarked, c.missed, c.excused, c.late, c.late_unexcused,
    CASE WHEN c.missed * 5 >= c.enrolled THEN 'severe' WHEN c.missed * 10 >= c.enrolled THEN 'chronic' ELSE 'at_risk' END,
    v_from, v_to, count(*) OVER ()
  FROM counted c JOIN persons p ON p.id = c.person_id
  WHERE c.enrolled >= 10 AND c.missed * 20 >= c.enrolled
  ORDER BY c.missed::numeric / c.enrolled DESC, c.missed DESC, c.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.school_office_timezone(uuid),
  becomuna_auth.school_office_enrolled_days(uuid, date, date),
  becomuna_auth.school_office_class_time(uuid, uuid, date), becomuna_auth.school_office_excused(uuid, date),
  becomuna_auth.attendance_day_code(uuid), becomuna_auth.attendance_day_excused(uuid),
  becomuna_auth.create_attendance_code(uuid, text, uuid, uuid, text, text, text, boolean),
  becomuna_auth.retire_attendance_code(uuid, text, uuid), becomuna_auth.list_attendance_codes(uuid),
  becomuna_auth.mark_attendance_codes(uuid, text, uuid[], uuid[]),
  becomuna_auth.my_daily_attendance(uuid, integer, uuid),
  becomuna_auth.personal_daily_attendance(uuid, uuid, integer, uuid),
  becomuna_auth.school_office_collectors(uuid), becomuna_auth.school_office_adult(uuid, uuid, date),
  becomuna_auth.school_office_rows(uuid, date), becomuna_auth.school_office_date(uuid, date),
  becomuna_auth.record_school_office_entry(uuid, text, uuid, uuid, uuid, text, timestamptz, text, boolean, text, uuid, uuid),
  becomuna_auth.void_school_office_entry(uuid, text, uuid, text),
  becomuna_auth.record_absence_contact(uuid, text, uuid, uuid, date, uuid, text, text, text),
  becomuna_auth.school_office_summary(uuid, date),
  becomuna_auth.school_office_students(uuid, date, text, text, integer, uuid, uuid),
  becomuna_auth.school_office_student(uuid, uuid, date),
  becomuna_auth.school_attendance_concerns(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.personal_daily_attendance(uuid, uuid, integer, uuid),
  becomuna_auth.create_attendance_code(uuid, text, uuid, uuid, text, text, text, boolean),
  becomuna_auth.retire_attendance_code(uuid, text, uuid), becomuna_auth.list_attendance_codes(uuid),
  becomuna_auth.mark_attendance_codes(uuid, text, uuid[], uuid[]),
  becomuna_auth.my_daily_attendance(uuid, integer, uuid),
  becomuna_auth.record_school_office_entry(uuid, text, uuid, uuid, uuid, text, timestamptz, text, boolean, text, uuid, uuid),
  becomuna_auth.void_school_office_entry(uuid, text, uuid, text),
  becomuna_auth.record_absence_contact(uuid, text, uuid, uuid, date, uuid, text, text, text),
  becomuna_auth.school_office_summary(uuid, date),
  becomuna_auth.school_office_students(uuid, date, text, text, integer, uuid, uuid),
  becomuna_auth.school_office_student(uuid, uuid, date),
  becomuna_auth.school_attendance_concerns(uuid, integer) TO becomuna_app;
