-- Attendance letters a school sends when a student misses a set number of days,
-- with what was sent and to whom; and why a student left, in standard reasons
-- and the school's own state codes.

CREATE TABLE public.attendance_letter_levels (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  name text NOT NULL,
  counts text NOT NULL,
  days integer NOT NULL,
  body text NOT NULL,
  created_by uuid NOT NULL REFERENCES public.persons(id),
  retired_at timestamptz,
  retired_by uuid REFERENCES public.persons(id),
  CONSTRAINT attendance_letter_levels_name_length CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT attendance_letter_levels_counts_allowed CHECK (counts IN ('missed', 'unexcused')),
  CONSTRAINT attendance_letter_levels_days_range CHECK (days BETWEEN 1 AND 180),
  CONSTRAINT attendance_letter_levels_body_length CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
  CONSTRAINT attendance_letter_levels_retired CHECK (num_nonnulls(retired_at, retired_by) IN (0, 2))
);
CREATE UNIQUE INDEX attendance_letter_levels_in_use ON public.attendance_letter_levels(operation_id, counts, days) WHERE retired_at IS NULL;

CREATE TABLE public.attendance_letters (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  enrollment_id uuid NOT NULL REFERENCES public.enrollments(id),
  level_id uuid NOT NULL REFERENCES public.attendance_letter_levels(id),
  letter_date date NOT NULL,
  from_date date NOT NULL,
  missed_days integer NOT NULL,
  excused_days integer NOT NULL,
  body text NOT NULL,
  recorded_by uuid NOT NULL REFERENCES public.persons(id),
  removed_at timestamptz,
  removed_by uuid REFERENCES public.persons(id),
  removal_reason text,
  CONSTRAINT attendance_letters_removed CHECK (num_nonnulls(removed_at, removed_by, removal_reason) IN (0, 3)),
  CONSTRAINT attendance_letters_reason_length CHECK (removal_reason IS NULL OR char_length(removal_reason) BETWEEN 1 AND 500)
);
CREATE INDEX attendance_letters_operation ON public.attendance_letters(operation_id, created_at);
CREATE INDEX attendance_letters_enrollment ON public.attendance_letters(enrollment_id);

CREATE TABLE public.attendance_letter_deliveries (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  letter_id uuid NOT NULL REFERENCES public.attendance_letters(id),
  method text NOT NULL,
  recipient_id uuid REFERENCES public.persons(id),
  recipient_name text NOT NULL,
  sent_on date NOT NULL,
  recorded_by uuid NOT NULL REFERENCES public.persons(id),
  CONSTRAINT attendance_letter_deliveries_method_allowed CHECK (method IN ('account', 'mail', 'email', 'in_person')),
  CONSTRAINT attendance_letter_deliveries_account CHECK ((method = 'account') = (recipient_id IS NOT NULL)),
  CONSTRAINT attendance_letter_deliveries_name_length CHECK (char_length(btrim(recipient_name)) BETWEEN 1 AND 200)
);
CREATE INDEX attendance_letter_deliveries_letter ON public.attendance_letter_deliveries(letter_id);

CREATE TABLE public.exit_codes (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  code text NOT NULL,
  name text NOT NULL,
  standard_reason text NOT NULL,
  created_by uuid NOT NULL REFERENCES public.persons(id),
  retired_at timestamptz,
  retired_by uuid REFERENCES public.persons(id),
  CONSTRAINT exit_codes_code_shape CHECK (code ~ '^[A-Z0-9][A-Z0-9.-]{0,9}$'),
  CONSTRAINT exit_codes_name_length CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  CONSTRAINT exit_codes_reason_allowed CHECK (standard_reason IN ('transfer_district', 'transfer_state', 'transfer_other_state', 'transfer_private', 'home_school', 'left_country', 'dropped_out', 'illness', 'expelled', 'aged_out', 'deceased', 'other', 'unknown')),
  CONSTRAINT exit_codes_retired CHECK (num_nonnulls(retired_at, retired_by) IN (0, 2))
);
CREATE UNIQUE INDEX exit_codes_in_use ON public.exit_codes(operation_id, code) WHERE retired_at IS NULL;

ALTER TABLE public.enrollment_exits DROP CONSTRAINT IF EXISTS enrollment_exits_reason_allowed;
ALTER TABLE public.enrollment_exits
  ADD COLUMN IF NOT EXISTS standard_reason text,
  ADD COLUMN IF NOT EXISTS exit_code_id uuid REFERENCES public.exit_codes(id),
  ADD CONSTRAINT enrollment_exits_reason_allowed CHECK (standard_reason IS NULL OR standard_reason IN ('transfer_district', 'transfer_state', 'transfer_other_state', 'transfer_private', 'home_school', 'left_country', 'dropped_out', 'illness', 'expelled', 'aged_out', 'deceased', 'other', 'unknown'));

ALTER TABLE public.attendance_letter_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_letter_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exit_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_letter_levels, public.attendance_letters, public.attendance_letter_deliveries, public.exit_codes
  FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.office_audit(p_session uuid, p_actor uuid, p_action text, p_type text, p_id uuid, p_details jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public, pg_temp AS $$
  INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (gen_random_uuid(), p_actor, p_action, p_type, p_id, clock_timestamp(), p_details, p_session);
$$;

-- One count of days missed, shared by the concerns list and the letters.
CREATE FUNCTION becomuna_auth.school_attendance_counts(p_operation uuid)
 RETURNS TABLE(id uuid, person_id uuid, enrolled bigint, unmarked bigint, missed bigint, excused bigint, late bigint, late_unexcused bigint, from_date date, to_date date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  SELECT c.*, v_from, v_to FROM counted c;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.school_attendance_concerns(p_operation uuid, p_limit integer)
 RETURNS TABLE(enrollment_id uuid, learner_id uuid, given_name text, family_name text, grade_level text, enrolled_days bigint, unmarked_days bigint, missed_days bigint, excused_days bigint, late_days bigint, unexcused_late_days bigint, level text, from_date date, to_date date, total bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
BEGIN
  RETURN QUERY
  SELECT c.id, c.person_id, p.given_name, p.family_name,
    (SELECT ap.grade_level FROM academic_placements ap WHERE ap.enrollment_id = c.id
      AND ap.valid_from <= now() AND (ap.valid_to IS NULL OR ap.valid_to > now()) ORDER BY ap.valid_from DESC, ap.id LIMIT 1),
    c.enrolled, c.unmarked, c.missed, c.excused, c.late, c.late_unexcused,
    CASE WHEN c.missed * 5 >= c.enrolled THEN 'severe' WHEN c.missed * 10 >= c.enrolled THEN 'chronic' ELSE 'at_risk' END,
    c.from_date, c.to_date, count(*) OVER ()
  FROM becomuna_auth.school_attendance_counts(p_operation) c JOIN persons p ON p.id = c.person_id
  WHERE c.enrolled >= 10 AND c.missed * 20 >= c.enrolled
  ORDER BY c.missed::numeric / c.enrolled DESC, c.missed DESC, c.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $function$;

CREATE FUNCTION becomuna_auth.attendance_letter_levels(p_operation uuid)
RETURNS TABLE(id uuid, name text, counts text, days integer, body text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM becomuna_auth.school_office_date(p_operation, NULL);
  RETURN QUERY SELECT l.id, l.name, l.counts, l.days, l.body FROM attendance_letter_levels l
    WHERE l.operation_id = p_operation AND l.retired_at IS NULL ORDER BY l.days, l.counts, l.id;
END $$;

CREATE FUNCTION becomuna_auth.create_attendance_letter_level(p_session uuid, p_digest text, p_id uuid, p_operation uuid, p_name text, p_counts text, p_days integer, p_body text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  held attendance_letter_levels%ROWTYPE; v_name text := btrim(p_name); v_body text := btrim(p_body);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('attendance-letters:' || p_operation::text, 0));
  SELECT * INTO held FROM attendance_letter_levels WHERE id = p_id;
  IF FOUND THEN
    IF (held.operation_id, held.name, held.counts, held.days, held.body) IS DISTINCT FROM (p_operation, v_name, p_counts, p_days, v_body) THEN
      RAISE EXCEPTION 'attendance letter replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN held.id;
  END IF;
  IF EXISTS (SELECT 1 FROM attendance_letter_levels l WHERE l.operation_id = p_operation AND l.retired_at IS NULL AND l.counts = p_counts AND l.days = p_days) THEN
    RAISE EXCEPTION 'attendance letter level is already in use' USING ERRCODE='check_violation';
  END IF;
  IF (SELECT count(*) FROM attendance_letter_levels l WHERE l.operation_id = p_operation AND l.retired_at IS NULL) >= 20 THEN
    RAISE EXCEPTION 'attendance letter level limit reached' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO attendance_letter_levels(id, operation_id, name, counts, days, body, created_by)
  VALUES (p_id, p_operation, v_name, p_counts, p_days, v_body, v_actor);
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'attendance_letter_level.created', 'attendance_letter_level', p_id,
    jsonb_build_object('counts', p_counts, 'days', p_days));
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.retire_attendance_letter_level(p_session uuid, p_digest text, p_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; v_operation uuid;
BEGIN
  SELECT l.operation_id INTO v_operation FROM attendance_letter_levels l WHERE l.id = p_id;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, v_operation, NULL, NULL, 'write_catalog');
  UPDATE attendance_letter_levels SET retired_at = clock_timestamp(), retired_by = v_actor WHERE id = p_id AND retired_at IS NULL;
  IF FOUND THEN
    PERFORM becomuna_auth.office_audit(p_session, v_actor, 'attendance_letter_level.retired', 'attendance_letter_level', p_id, '{}');
  END IF;
  RETURN p_id;
END $$;

-- Each student's highest level reached this year that no letter answers yet.
-- A letter for a higher level answers the lower ones too.
CREATE FUNCTION becomuna_auth.attendance_letters_due_rows(p_operation uuid)
RETURNS TABLE(enrollment_id uuid, learner_id uuid, level_id uuid, level_name text, counts text, level_days integer,
  missed bigint, excused bigint, from_date date, to_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT DISTINCT ON (c.id, l.counts) c.id, c.person_id, l.id, l.name, l.counts, l.days, c.missed, c.excused, c.from_date, c.to_date
    FROM becomuna_auth.school_attendance_counts(p_operation) c
    JOIN attendance_letter_levels l ON l.operation_id = p_operation AND l.retired_at IS NULL
      AND CASE l.counts WHEN 'unexcused' THEN c.missed - c.excused ELSE c.missed END >= l.days
   WHERE NOT EXISTS (SELECT 1 FROM attendance_letters s JOIN attendance_letter_levels sl ON sl.id = s.level_id
      WHERE s.enrollment_id = c.id AND s.removed_at IS NULL AND s.letter_date >= c.from_date
        AND sl.counts = l.counts AND sl.days >= l.days)
   ORDER BY c.id, l.counts, l.days DESC
$$;

CREATE FUNCTION becomuna_auth.attendance_letters_due(p_operation uuid, p_limit integer, p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.school_office_date(p_operation, NULL);
  RETURN (WITH due AS (
      SELECT r.*, p.given_name, p.family_name FROM becomuna_auth.attendance_letters_due_rows(p_operation) r JOIN persons p ON p.id = r.learner_id
    ), page AS (
      SELECT * FROM due ORDER BY level_days DESC, family_name, given_name, enrollment_id, counts
       LIMIT greatest(1, least(p_limit, 100)) OFFSET greatest(0, p_offset))
    SELECT jsonb_build_object('total', (SELECT count(*) FROM due), 'items', coalesce(jsonb_agg(jsonb_build_object(
      'enrollmentId', d.enrollment_id, 'learnerId', d.learner_id, 'givenName', d.given_name, 'familyName', d.family_name,
      'gradeLevel', (SELECT ap.grade_level FROM academic_placements ap WHERE ap.enrollment_id = d.enrollment_id AND ap.valid_from <= now()
        AND (ap.valid_to IS NULL OR ap.valid_to > now()) ORDER BY ap.valid_from DESC, ap.id LIMIT 1),
      'levelId', d.level_id, 'levelName', d.level_name, 'missedDays', d.missed, 'excusedDays', d.excused)
      ORDER BY d.level_days DESC, d.family_name, d.given_name, d.enrollment_id, d.counts), '[]'::jsonb)) FROM page d);
END $$;

CREATE FUNCTION becomuna_auth.send_attendance_letters(p_session uuid, p_digest text, p_operation uuid, p_ids uuid[], p_enrollments uuid[], p_levels uuid[])
RETURNS TABLE(letter_id uuid, enrollment_id uuid, guardians_told integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_attendance');
  v_today date := becomuna_auth.school_office_date(p_operation, NULL); v_school text; item record; adult uuid; told integer;
BEGIN
  IF cardinality(p_ids) IS NULL OR cardinality(p_ids) NOT BETWEEN 1 AND 100 OR cardinality(p_ids) <> cardinality(p_enrollments)
     OR cardinality(p_ids) <> cardinality(p_levels) THEN
    RAISE EXCEPTION 'attendance letters are not valid' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('attendance-letters:' || p_operation::text, 0));
  IF EXISTS (SELECT 1 FROM unnest(p_ids, p_enrollments, p_levels) w(id, enrollment, level) JOIN attendance_letters s ON s.id = w.id
      WHERE (s.operation_id, s.enrollment_id, s.level_id) IS DISTINCT FROM (p_operation, w.enrollment, w.level)) THEN
    RAISE EXCEPTION 'attendance letter replay conflict' USING ERRCODE='unique_violation';
  END IF;
  SELECT o.name INTO v_school FROM operations o WHERE o.id = p_operation;
  FOR item IN
    SELECT w.id, r.*, l.body, p.given_name || ' ' || p.family_name AS learner
      FROM unnest(p_ids, p_enrollments, p_levels) w(id, enrollment, level)
      JOIN becomuna_auth.attendance_letters_due_rows(p_operation) r ON r.enrollment_id = w.enrollment AND r.level_id = w.level
      JOIN attendance_letter_levels l ON l.id = r.level_id JOIN persons p ON p.id = r.learner_id
     WHERE NOT EXISTS (SELECT 1 FROM attendance_letters s WHERE s.id = w.id)
     ORDER BY w.id
  LOOP
    INSERT INTO attendance_letters(id, operation_id, enrollment_id, level_id, letter_date, from_date, missed_days, excused_days, body, recorded_by)
    VALUES (item.id, p_operation, item.enrollment_id, item.level_id, v_today, item.from_date, item.missed, item.excused,
      replace(replace(replace(replace(item.body, '{days}', CASE item.counts WHEN 'unexcused' THEN item.missed - item.excused ELSE item.missed END::text),
        '{date}', to_char(v_today, 'FMMonth FMDD, YYYY')), '{school}', v_school), '{student}', item.learner), v_actor);
    FOR adult IN SELECT becomuna_auth.notification_guardians(item.learner_id, p_operation, 'attendance') LOOP
      INSERT INTO attendance_letter_deliveries(id, letter_id, method, recipient_id, recipient_name, sent_on, recorded_by)
      SELECT gen_random_uuid(), item.id, 'account', p.id, p.given_name || ' ' || p.family_name, v_today, v_actor FROM persons p WHERE p.id = adult;
      INSERT INTO notifications(id, person_id, kind, payload, state)
      VALUES (md5('attendance-letter:' || item.id::text || ':' || adult::text)::uuid, adult, 'workflow', jsonb_build_object(
        'event', 'attendance.letter.sent', 'letterId', item.id::text, 'learnerId', item.learner_id::text, 'family', true), 'unread');
    END LOOP;
    PERFORM becomuna_auth.office_audit(p_session, v_actor, 'attendance_letter.sent', 'attendance_letter', item.id,
      jsonb_build_object('enrollmentId', item.enrollment_id, 'levelId', item.level_id));
  END LOOP;
  -- What is missing here was no longer due.
  RETURN QUERY SELECT s.id, s.enrollment_id, (SELECT count(*)::integer FROM attendance_letter_deliveries d WHERE d.letter_id = s.id AND d.method = 'account')
    FROM attendance_letters s WHERE s.id = ANY(p_ids) ORDER BY s.id;
END $$;

CREATE FUNCTION becomuna_auth.attendance_letters(p_operation uuid, p_view text, p_search text, p_limit integer, p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_like text := '%' || replace(replace(replace(btrim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
BEGIN
  PERFORM becomuna_auth.school_office_date(p_operation, NULL);
  RETURN (WITH kept AS (
      SELECT s.*, l.name AS level_name, p.id AS learner_id, p.given_name, p.family_name,
        EXISTS (SELECT 1 FROM attendance_letter_deliveries d WHERE d.letter_id = s.id) AS reached
        FROM attendance_letters s JOIN attendance_letter_levels l ON l.id = s.level_id JOIN enrollments e ON e.id = s.enrollment_id JOIN persons p ON p.id = e.person_id
       WHERE s.operation_id = p_operation AND s.removed_at IS NULL
    ), shown AS (
      SELECT * FROM kept WHERE (p_view <> 'not_sent' OR NOT reached) AND given_name || ' ' || family_name ILIKE v_like
    ), page AS (SELECT * FROM shown ORDER BY created_at DESC, id LIMIT greatest(1, least(p_limit, 100)) OFFSET greatest(0, p_offset))
    SELECT jsonb_build_object('total', (SELECT count(*) FROM shown), 'notSent', (SELECT count(*) FROM kept WHERE NOT reached),
      'items', coalesce(jsonb_agg(jsonb_build_object('letterId', s.id, 'enrollmentId', s.enrollment_id, 'learnerId', s.learner_id,
        'givenName', s.given_name, 'familyName', s.family_name, 'levelName', s.level_name, 'letterDate', s.letter_date,
        'missedDays', s.missed_days, 'excusedDays', s.excused_days, 'body', s.body,
        'deliveries', (SELECT coalesce(jsonb_agg(jsonb_build_object('deliveryId', d.id, 'method', d.method, 'recipientName', d.recipient_name,
          'sentOn', d.sent_on) ORDER BY d.sent_on, d.created_at, d.id), '[]'::jsonb) FROM attendance_letter_deliveries d WHERE d.letter_id = s.id))
        ORDER BY s.created_at DESC, s.id), '[]'::jsonb)) FROM page s);
END $$;

CREATE FUNCTION becomuna_auth.attendance_letter_writer(p_session uuid, p_digest text, p_id uuid)
RETURNS attendance_letters LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_letter attendance_letters%ROWTYPE;
BEGIN
  SELECT * INTO v_letter FROM attendance_letters s WHERE s.id = p_id;
  v_letter.recorded_by := becomuna_auth.require_operation_actor(p_session, p_digest, v_letter.operation_id, NULL, NULL, 'write_attendance');
  SELECT s.removed_at INTO v_letter.removed_at FROM attendance_letters s WHERE s.id = p_id FOR UPDATE;
  -- recorded_by carries the person acting now.
  RETURN v_letter;
END $$;

CREATE FUNCTION becomuna_auth.record_attendance_letter_delivery(p_session uuid, p_digest text, p_id uuid, p_letter uuid, p_method text, p_name text, p_on date)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_letter attendance_letters%ROWTYPE := becomuna_auth.attendance_letter_writer(p_session, p_digest, p_letter);
  held attendance_letter_deliveries%ROWTYPE; v_name text := btrim(p_name);
BEGIN
  SELECT * INTO held FROM attendance_letter_deliveries d WHERE d.id = p_id;
  IF FOUND THEN
    IF (held.letter_id, held.method, held.recipient_name, held.sent_on) IS DISTINCT FROM (p_letter, p_method, v_name, p_on) THEN
      RAISE EXCEPTION 'attendance letter replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN held.id;
  END IF;
  IF v_letter.removed_at IS NOT NULL OR p_method IS NULL OR p_method NOT IN ('mail', 'email', 'in_person') OR p_on IS NULL
     OR p_on < v_letter.letter_date OR p_on > becomuna_auth.school_office_date(v_letter.operation_id, NULL) THEN
    RAISE EXCEPTION 'attendance letter delivery is not valid' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO attendance_letter_deliveries(id, letter_id, method, recipient_name, sent_on, recorded_by)
  VALUES (p_id, p_letter, p_method, v_name, p_on, v_letter.recorded_by);
  PERFORM becomuna_auth.office_audit(p_session, v_letter.recorded_by, 'attendance_letter.delivered', 'attendance_letter', p_letter, jsonb_build_object('method', p_method));
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.remove_attendance_letter(p_session uuid, p_digest text, p_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_letter attendance_letters%ROWTYPE := becomuna_auth.attendance_letter_writer(p_session, p_digest, p_id);
BEGIN
  IF v_letter.removed_at IS NOT NULL THEN RETURN p_id; END IF;
  UPDATE attendance_letters SET removed_at = clock_timestamp(), removed_by = v_letter.recorded_by, removal_reason = btrim(p_reason) WHERE id = p_id;
  UPDATE notifications n SET state = 'archived' WHERE n.kind = 'workflow' AND n.state IN ('unread', 'read')
    AND n.id IN (SELECT md5('attendance-letter:' || p_id::text || ':' || d.recipient_id::text)::uuid FROM attendance_letter_deliveries d WHERE d.letter_id = p_id);
  PERFORM becomuna_auth.office_audit(p_session, v_letter.recorded_by, 'attendance_letter.removed', 'attendance_letter', p_id, '{}');
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.my_attendance_letters(p_session uuid, p_digest text, p_learner uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM guardian_authorities g WHERE g.guardian_id = v_actor AND g.dependent_id = p_learner AND g.revoked_at IS NULL
      AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now()) AND g.scope @> '{"attendance":true}'::jsonb) THEN
    RAISE EXCEPTION 'school office access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('letterId', s.id, 'schoolName', s.school, 'title', s.title, 'letterDate', s.letter_date, 'body', s.body)
      ORDER BY s.created_at DESC, s.id), '[]'::jsonb)
    FROM (SELECT l.*, o.name AS school, v.name AS title FROM attendance_letters l JOIN enrollments e ON e.id = l.enrollment_id
      JOIN operations o ON o.id = l.operation_id JOIN attendance_letter_levels v ON v.id = l.level_id
      WHERE e.person_id = p_learner AND l.removed_at IS NULL ORDER BY l.created_at DESC, l.id LIMIT 50) s);
END $$;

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
      'admission.application.submitted','admission.decided','admission.offer.responded',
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

CREATE FUNCTION becomuna_auth.exit_reason_kind(p_reason text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog, pg_temp AS $$
  SELECT CASE WHEN p_reason IN ('transfer_district', 'transfer_state', 'transfer_other_state', 'transfer_private') THEN 'transferred'
    WHEN p_reason IN ('home_school', 'left_country', 'dropped_out', 'illness', 'expelled', 'aged_out', 'deceased', 'other', 'unknown') THEN 'withdrawn' END
$$;

CREATE FUNCTION becomuna_auth.require_exit_reader(p_operation uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF NOT becomuna_auth.has_role_permission(p_operation, NULL, NULL, 'write_enrollment') THEN
    RAISE EXCEPTION 'enrollment access denied' USING ERRCODE='insufficient_privilege';
  END IF;
END $$;

CREATE FUNCTION becomuna_auth.exit_codes(p_operation uuid)
RETURNS TABLE(id uuid, code text, name text, standard_reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF NOT becomuna_auth.has_role_permission(p_operation, NULL, NULL, 'write_catalog') THEN
    PERFORM becomuna_auth.require_exit_reader(p_operation);
  END IF;
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  RETURN QUERY SELECT c.id, c.code, c.name, c.standard_reason FROM exit_codes c
    WHERE c.operation_id = p_operation AND c.retired_at IS NULL ORDER BY c.code, c.id;
END $$;

CREATE FUNCTION becomuna_auth.create_exit_code(p_session uuid, p_digest text, p_id uuid, p_operation uuid, p_code text, p_name text, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  held exit_codes%ROWTYPE; v_code text := upper(btrim(p_code)); v_name text := btrim(p_name);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('exit-codes:' || p_operation::text, 0));
  SELECT * INTO held FROM exit_codes WHERE id = p_id;
  IF FOUND THEN
    IF (held.operation_id, held.code, held.name, held.standard_reason) IS DISTINCT FROM (p_operation, v_code, v_name, p_reason) THEN
      RAISE EXCEPTION 'exit code replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN held.id;
  END IF;
  IF EXISTS (SELECT 1 FROM exit_codes c WHERE c.operation_id = p_operation AND c.code = v_code AND c.retired_at IS NULL) THEN
    RAISE EXCEPTION 'exit code is already in use' USING ERRCODE='check_violation';
  END IF;
  IF (SELECT count(*) FROM exit_codes c WHERE c.operation_id = p_operation AND c.retired_at IS NULL) >= 100 THEN
    RAISE EXCEPTION 'exit code limit reached' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO exit_codes(id, operation_id, code, name, standard_reason, created_by) VALUES (p_id, p_operation, v_code, v_name, p_reason, v_actor);
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'exit_code.created', 'exit_code', p_id, jsonb_build_object('code', v_code, 'reason', p_reason));
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.retire_exit_code(p_session uuid, p_digest text, p_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; v_operation uuid;
BEGIN
  SELECT c.operation_id INTO v_operation FROM exit_codes c WHERE c.id = p_id;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, v_operation, NULL, NULL, 'write_catalog');
  UPDATE exit_codes SET retired_at = clock_timestamp(), retired_by = v_actor WHERE id = p_id AND retired_at IS NULL;
  IF FOUND THEN
    PERFORM becomuna_auth.office_audit(p_session, v_actor, 'exit_code.retired', 'exit_code', p_id, '{}');
  END IF;
  RETURN p_id;
END $$;

-- Sets or corrects why someone left. A code brings its own standard reason.
CREATE FUNCTION becomuna_auth.set_enrollment_exit_reason(p_session uuid, p_digest text, p_enrollment uuid, p_reason text, p_code uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; dep deployments%ROWTYPE; held enrollment_exits%ROWTYPE; v_code exit_codes%ROWTYPE; v_reason text := p_reason;
BEGIN
  SELECT d.* INTO dep FROM enrollments e JOIN deployments d ON d.id = e.deployment_id WHERE e.id = p_enrollment;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  SELECT * INTO held FROM enrollment_exits x WHERE x.enrollment_id = p_enrollment FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'enrollment access denied' USING ERRCODE='insufficient_privilege'; END IF;
  IF p_code IS NOT NULL THEN
    SELECT * INTO v_code FROM exit_codes c WHERE c.id = p_code AND c.operation_id = dep.operation_id;
    v_reason := v_code.standard_reason;
  END IF;
  IF v_reason IS NOT NULL AND (held.standard_reason, held.exit_code_id) IS NOT DISTINCT FROM (v_reason, p_code) THEN RETURN held.id; END IF;
  IF v_reason IS NULL OR v_code.retired_at IS NOT NULL OR becomuna_auth.exit_reason_kind(v_reason) IS DISTINCT FROM held.kind THEN
    RAISE EXCEPTION 'exit reason is not valid' USING ERRCODE='check_violation';
  END IF;
  UPDATE enrollment_exits x SET standard_reason = v_reason, exit_code_id = p_code WHERE x.id = held.id;
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'enrollment_exit.reason_set', 'enrollment_exit', held.id, jsonb_build_object(
    'from', held.standard_reason, 'fromCodeId', held.exit_code_id, 'to', v_reason, 'toCodeId', p_code));
  RETURN held.id;
END $$;

CREATE FUNCTION becomuna_auth.end_program_enrollment_with_reason(p_session uuid, p_digest text, p_enrollment uuid, p_exit uuid, p_reason text, p_code uuid, p_note text, p_destination text)
RETURNS TABLE(exit_id uuid, enrollment_id uuid, state text, classes_ended integer, ended_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE done record; held enrollment_exits%ROWTYPE; v_reason text := p_reason; v_operation uuid; before boolean;
BEGIN
  IF p_code IS NOT NULL THEN
    SELECT d.operation_id INTO v_operation FROM enrollments e JOIN deployments d ON d.id = e.deployment_id WHERE e.id = p_enrollment;
    SELECT c.standard_reason INTO v_reason FROM exit_codes c WHERE c.id = p_code AND c.operation_id = v_operation;
  END IF;
  before := EXISTS (SELECT 1 FROM enrollment_exits x WHERE x.id = p_exit);
  -- Refuses anyone who may not end it, before saying anything about the reason.
  PERFORM becomuna_auth.require_operation_actor(p_session, p_digest, d.operation_id, d.id, NULL, 'write_enrollment')
    FROM enrollments e JOIN deployments d ON d.id = e.deployment_id WHERE e.id = p_enrollment;
  IF becomuna_auth.exit_reason_kind(v_reason) IS NULL THEN
    RAISE EXCEPTION 'exit reason is not valid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO done FROM becomuna_auth.end_program_enrollment(p_session, p_digest, p_enrollment, p_exit,
    becomuna_auth.exit_reason_kind(v_reason), p_note, p_destination);
  -- A retry never undoes a later correction.
  SELECT * INTO held FROM enrollment_exits x WHERE x.id = p_exit;
  IF NOT before AND held.standard_reason IS NULL THEN
    PERFORM becomuna_auth.set_enrollment_exit_reason(p_session, p_digest, p_enrollment, v_reason, p_code);
  END IF;
  RETURN QUERY SELECT done.exit_id, done.enrollment_id, done.state, done.classes_ended, done.ended_at;
END $$;

CREATE FUNCTION becomuna_auth.enrollment_exit_reason(p_enrollment uuid)
RETURNS TABLE(standard_reason text, exit_code_id uuid, code text, code_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT x.standard_reason, c.id, c.code, c.name FROM becomuna_auth.enrollment_exit_readback(p_enrollment) r
    JOIN enrollment_exits x ON x.enrollment_id = r.enrollment_id LEFT JOIN exit_codes c ON c.id = x.exit_code_id
$$;

CREATE FUNCTION becomuna_auth.school_exits(p_operation uuid, p_from date, p_to date, p_view text, p_limit integer, p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_zone text := becomuna_auth.school_office_timezone(p_operation); v_coded boolean;
BEGIN
  PERFORM becomuna_auth.require_exit_reader(p_operation);
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 400 THEN
    RAISE EXCEPTION 'exit report dates are not valid' USING ERRCODE='check_violation';
  END IF;
  v_coded := EXISTS (SELECT 1 FROM exit_codes c WHERE c.operation_id = p_operation AND c.retired_at IS NULL);
  RETURN (WITH gone AS (
      SELECT x.*, e.person_id, d.id AS deployment_id, d.name AS program, p.given_name, p.family_name, (e.ends_at AT TIME ZONE v_zone)::date AS left_on,
        c.code, c.name AS code_name, x.standard_reason IS NULL OR (v_coded AND x.exit_code_id IS NULL) AS needs_reason,
        (SELECT ap.grade_level FROM academic_placements ap WHERE ap.enrollment_id = e.id ORDER BY ap.valid_from DESC, ap.id LIMIT 1) AS grade
        FROM enrollment_exits x JOIN enrollments e ON e.id = x.enrollment_id JOIN deployments d ON d.id = e.deployment_id AND d.operation_id = p_operation
        JOIN persons p ON p.id = e.person_id LEFT JOIN exit_codes c ON c.id = x.exit_code_id
       WHERE (e.ends_at AT TIME ZONE v_zone)::date BETWEEN p_from AND p_to
    ), shown AS (SELECT * FROM gone WHERE p_view <> 'needs_reason' OR needs_reason
    ), page AS (SELECT * FROM shown ORDER BY left_on DESC, family_name, given_name, id LIMIT greatest(1, least(p_limit, 100)) OFFSET greatest(0, p_offset))
    SELECT jsonb_build_object('total', (SELECT count(*) FROM shown), 'needsReason', (SELECT count(*) FROM gone WHERE needs_reason),
      'items', coalesce(jsonb_agg(jsonb_build_object('enrollmentId', g.enrollment_id, 'learnerId', g.person_id, 'givenName', g.given_name,
        'familyName', g.family_name, 'gradeLevel', g.grade, 'programName', g.program, 'leftOn', g.left_on, 'kind', g.kind,
        'standardReason', g.standard_reason, 'code', g.code, 'codeName', g.code_name, 'destination', g.destination, 'needsReason', g.needs_reason)
        ORDER BY g.left_on DESC, g.family_name, g.given_name, g.id), '[]'::jsonb)) FROM page g);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.office_audit(uuid, uuid, text, text, uuid, jsonb),
  becomuna_auth.school_attendance_counts(uuid),
  becomuna_auth.attendance_letter_levels(uuid),
  becomuna_auth.create_attendance_letter_level(uuid, text, uuid, uuid, text, text, integer, text),
  becomuna_auth.retire_attendance_letter_level(uuid, text, uuid),
  becomuna_auth.attendance_letters_due_rows(uuid),
  becomuna_auth.attendance_letters_due(uuid, integer, integer),
  becomuna_auth.send_attendance_letters(uuid, text, uuid, uuid[], uuid[], uuid[]),
  becomuna_auth.attendance_letters(uuid, text, text, integer, integer),
  becomuna_auth.attendance_letter_writer(uuid, text, uuid),
  becomuna_auth.record_attendance_letter_delivery(uuid, text, uuid, uuid, text, text, date),
  becomuna_auth.remove_attendance_letter(uuid, text, uuid, text),
  becomuna_auth.my_attendance_letters(uuid, text, uuid),
  becomuna_auth.exit_reason_kind(text),
  becomuna_auth.require_exit_reader(uuid),
  becomuna_auth.exit_codes(uuid),
  becomuna_auth.create_exit_code(uuid, text, uuid, uuid, text, text, text),
  becomuna_auth.retire_exit_code(uuid, text, uuid),
  becomuna_auth.set_enrollment_exit_reason(uuid, text, uuid, text, uuid),
  becomuna_auth.end_program_enrollment_with_reason(uuid, text, uuid, uuid, text, uuid, text, text),
  becomuna_auth.enrollment_exit_reason(uuid),
  becomuna_auth.school_exits(uuid, date, date, text, integer, integer)
  FROM PUBLIC, becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.attendance_letter_levels(uuid),
  becomuna_auth.create_attendance_letter_level(uuid, text, uuid, uuid, text, text, integer, text),
  becomuna_auth.retire_attendance_letter_level(uuid, text, uuid),
  becomuna_auth.attendance_letters_due(uuid, integer, integer),
  becomuna_auth.send_attendance_letters(uuid, text, uuid, uuid[], uuid[], uuid[]),
  becomuna_auth.attendance_letters(uuid, text, text, integer, integer),
  becomuna_auth.record_attendance_letter_delivery(uuid, text, uuid, uuid, text, text, date),
  becomuna_auth.remove_attendance_letter(uuid, text, uuid, text),
  becomuna_auth.my_attendance_letters(uuid, text, uuid),
  becomuna_auth.exit_codes(uuid),
  becomuna_auth.create_exit_code(uuid, text, uuid, uuid, text, text, text),
  becomuna_auth.retire_exit_code(uuid, text, uuid),
  becomuna_auth.set_enrollment_exit_reason(uuid, text, uuid, text, uuid),
  becomuna_auth.end_program_enrollment_with_reason(uuid, text, uuid, uuid, text, uuid, text, text),
  becomuna_auth.enrollment_exit_reason(uuid),
  becomuna_auth.school_exits(uuid, date, date, text, integer, integer)
  TO becomuna_app;
