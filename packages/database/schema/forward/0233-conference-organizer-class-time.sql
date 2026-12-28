-- A conference is not offered or booked while its organizer teaches (#40).
-- Functions only; no stored row changes.
--
-- 1. create_conference_slot refuses a slot during a class session the
--    organizer staffs.
-- 2. book_conference refuses a booking when the organizer was given a class
--    session at that time after offering the slot.
--
-- The learner's own classes do not block a conference, and scheduling a class
-- session is never refused because of a conference.

-- Whether a person staffs a class session in a period, by the assignments
-- instruction_schedule_occurrence staffs a session from. Half-open, so a
-- session that ends as the period starts does not count.
CREATE FUNCTION becomuna_auth.staffs_class_session_between(
  p_person uuid, p_starts timestamptz, p_ends timestamptz
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM class_staff_assignments staff
    JOIN class_sessions session ON session.class_id = staff.class_id
    JOIN calendar_events event ON event.id = session.event_id
    WHERE staff.person_id = p_person
      AND staff.role IN ('teacher', 'instructor', 'facilitator', 'assistant')
      AND staff.valid_from <= event.starts_at
      AND (staff.valid_to IS NULL OR staff.valid_to > event.starts_at)
      AND session.state IN ('scheduled', 'in_progress')
      AND event.state = 'scheduled'
      AND event.starts_at < p_ends
      AND event.ends_at > p_starts
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.staffs_class_session_between(uuid,timestamptz,timestamptz)
  FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.create_conference_slot(
  p_session uuid,
  p_digest text,
  p_series uuid,
  p_slot uuid,
  p_event uuid,
  p_calendar uuid,
  p_title text,
  p_starts timestamptz,
  p_ends timestamptz,
  p_capacity integer
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  series conference_series%ROWTYPE;
  existing_slot conference_slots%ROWTYPE;
  existing_event calendar_events%ROWTYPE;
BEGIN
  SELECT * INTO series FROM conference_series WHERE id = p_series FOR UPDATE;
  IF series.id IS NULL THEN
    RAISE EXCEPTION 'conference series not found' USING ERRCODE='insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_conference_actor(
    p_session, p_digest, series.operation_id
  );
  IF series.organizer_id <> actor_id OR series.state NOT IN ('draft', 'published') THEN
    RAISE EXCEPTION 'conference slot not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_title, '')) = '' OR p_starts IS NULL
    OR p_ends IS NULL OR p_ends <= p_starts
    OR p_capacity IS NULL OR p_capacity < 1 OR p_capacity > 99
  THEN
    RAISE EXCEPTION 'conference slot is invalid' USING ERRCODE='check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM calendars
    WHERE id = p_calendar AND operation_id = series.operation_id
  ) THEN
    RAISE EXCEPTION 'conference calendar not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;

  SELECT * INTO existing_slot FROM conference_slots WHERE id = p_slot;
  SELECT * INTO existing_event FROM calendar_events WHERE id = p_event;
  IF existing_slot.id IS NOT NULL THEN
    IF existing_slot.series_id IS DISTINCT FROM p_series
      OR existing_slot.event_id IS DISTINCT FROM p_event
      OR existing_slot.capacity IS DISTINCT FROM p_capacity
      OR existing_event.calendar_id IS DISTINCT FROM p_calendar
      OR existing_event.title IS DISTINCT FROM p_title
      OR existing_event.starts_at IS DISTINCT FROM p_starts
      OR existing_event.ends_at IS DISTINCT FROM p_ends
    THEN
      RAISE EXCEPTION 'conference slot payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing_slot.id;
  END IF;
  IF existing_event.id IS NOT NULL THEN
    RAISE EXCEPTION 'conference event payload conflict'
      USING ERRCODE='unique_violation';
  END IF;
  -- One organizer's slots are added one at a time, across all their series.
  PERFORM pg_advisory_xact_lock(hashtextextended('conference-person:' || actor_id::text, 0));
  IF EXISTS (
    SELECT 1
    FROM conference_slots other
    JOIN conference_series other_series ON other_series.id = other.series_id
    JOIN calendar_events other_event ON other_event.id = other.event_id
    WHERE other_series.organizer_id = actor_id
      AND other_event.state = 'scheduled'
      AND other_event.starts_at < p_ends
      AND other_event.ends_at > p_starts
  ) THEN
    RAISE EXCEPTION 'conference slot overlaps another'
      USING ERRCODE='exclusion_violation';
  END IF;
  IF becomuna_auth.staffs_class_session_between(actor_id, p_starts, p_ends) THEN
    RAISE EXCEPTION 'conference slot is during a class'
      USING ERRCODE='exclusion_violation';
  END IF;
  INSERT INTO calendar_events(id, calendar_id, title, kind, starts_at, ends_at, state)
  VALUES (p_event, p_calendar, p_title, 'conference', p_starts, p_ends, 'scheduled');
  INSERT INTO calendar_participants(id, event_id, person_id, role)
  VALUES (md5('conference-organizer:' || p_event::text)::uuid, p_event, actor_id, 'organizer');
  INSERT INTO conference_slots(id, series_id, event_id, capacity)
  VALUES (p_slot, p_series, p_event, p_capacity);
  RETURN p_slot;
END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.book_conference(
  p_session uuid,
  p_digest text,
  p_slot uuid,
  p_learner uuid,
  p_booking uuid,
  p_replace uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  sl conference_slots%ROWTYPE;
  series conference_series%ROWTYPE;
  ev calendar_events%ROWTYPE;
  old conference_bookings%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_learner IS NULL OR (
    actor_id <> p_learner
    AND NOT EXISTS (
      SELECT 1
      FROM guardian_authorities ga
      WHERE ga.guardian_id = actor_id
        AND ga.dependent_id = p_learner
        AND ga.valid_from <= now()
        AND (ga.valid_to IS NULL OR ga.valid_to > now())
        AND ga.revoked_at IS NULL
        AND ga.scope @> '{"conference":true}'::jsonb
    )
  ) THEN
    RAISE EXCEPTION 'conference learner not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM conference_bookings
    WHERE id = p_booking
      AND slot_id = p_slot
      AND booker_id = actor_id
      AND learner_id IS NOT DISTINCT FROM p_learner
      AND previous_booking_id IS NOT DISTINCT FROM p_replace
      AND state = 'booked'
  ) THEN
    RETURN p_booking;
  END IF;
  IF EXISTS (SELECT 1 FROM conference_bookings WHERE id = p_booking) THEN
    RAISE EXCEPTION 'conference command payload conflict'
      USING ERRCODE='unique_violation';
  END IF;

  -- One person's bookings are made one at a time, whichever slot they are for.
  PERFORM pg_advisory_xact_lock(person.key)
  FROM (
    SELECT DISTINCT hashtextextended('conference-person:' || id::text, 0) AS key
    FROM unnest(ARRAY[actor_id, p_learner]) AS id
    ORDER BY key
  ) person;

  IF p_replace IS NOT NULL THEN
    SELECT * INTO old FROM conference_bookings WHERE id = p_replace FOR UPDATE;
    IF NOT FOUND OR old.booker_id <> actor_id
      OR old.learner_id IS DISTINCT FROM p_learner
    THEN
      RAISE EXCEPTION 'conference replacement not authorized'
        USING ERRCODE='insufficient_privilege';
    END IF;
  END IF;

  SELECT * INTO sl FROM conference_slots WHERE id = p_slot FOR UPDATE;
  SELECT * INTO series FROM conference_series WHERE id = sl.series_id;
  SELECT * INTO ev FROM calendar_events WHERE id = sl.event_id;
  IF series.id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM enrollments e
    JOIN deployments d ON d.id = e.deployment_id
    WHERE e.person_id = p_learner
      AND d.operation_id = series.operation_id
      AND e.state = 'active'
      AND e.starts_at <= now()
      AND (e.ends_at IS NULL OR e.ends_at > now())
  ) THEN
    RAISE EXCEPTION 'conference operation not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  IF series.state <> 'published' OR ev.state <> 'scheduled' OR ev.starts_at <= now() THEN
    RAISE EXCEPTION 'conference is unavailable'
      USING ERRCODE='check_violation';
  END IF;
  IF p_replace IS NOT NULL AND (
    old.state <> 'booked'
    OR NOT EXISTS (
      SELECT 1
      FROM conference_slots old_slot
      WHERE old_slot.id = old.slot_id
        AND old_slot.series_id = series.id
    )
  ) THEN
    RAISE EXCEPTION 'conference replacement is unavailable'
      USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM conference_bookings
    WHERE slot_id = sl.id AND learner_id = p_learner AND state = 'booked'
  ) THEN
    RAISE EXCEPTION 'learner already booked'
      USING ERRCODE='check_violation';
  END IF;
  -- Siblings may share one group slot; nobody may be in two at once.
  IF EXISTS (
    SELECT 1
    FROM conference_bookings booking
    JOIN conference_slots other ON other.id = booking.slot_id
    JOIN calendar_events other_event ON other_event.id = other.event_id
    WHERE booking.state = 'booked'
      AND booking.id IS DISTINCT FROM p_replace
      AND other.id <> sl.id
      AND (booking.learner_id IN (actor_id, p_learner)
        OR booking.booker_id IN (actor_id, p_learner))
      AND other_event.state = 'scheduled'
      AND other_event.starts_at < ev.ends_at
      AND other_event.ends_at > ev.starts_at
  ) THEN
    RAISE EXCEPTION 'conference booking overlaps another'
      USING ERRCODE='exclusion_violation';
  END IF;
  -- A class may have been given to the organizer since the slot was offered.
  -- The learner's own classes do not count: a family often meets the teacher
  -- while the child is in class.
  IF becomuna_auth.staffs_class_session_between(
    series.organizer_id, ev.starts_at, ev.ends_at
  ) THEN
    RAISE EXCEPTION 'conference organizer has a class then'
      USING ERRCODE='exclusion_violation';
  END IF;
  IF p_replace IS NOT NULL THEN
    UPDATE conference_bookings SET state = 'cancelled' WHERE id = old.id;
  END IF;
  INSERT INTO conference_bookings(
    id, slot_id, booker_id, learner_id, previous_booking_id, state
  ) VALUES (
    p_booking, sl.id, actor_id, p_learner, p_replace, 'booked'
  );
  RETURN p_booking;
END
$$;
