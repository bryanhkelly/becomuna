-- Exact retries for missing work and message reports, and no conference
-- double-booking (#40). Functions only; no stored row changes.
--
-- 1. record_missing_work and report_thread_message answered a repeat with the
--    earlier result even when the reason differed, so the change was lost
--    without notice. A changed repeat is now a conflict.
-- 2. create_conference_slot refuses a slot that overlaps another scheduled
--    slot of the same organizer, in any series.
-- 3. book_conference refuses a booking that overlaps another booked
--    conference of the learner or the person booking. Several learners may
--    share one group slot. Back-to-back conferences do not overlap.

CREATE OR REPLACE FUNCTION becomuna_auth.record_missing_work(
  p_session uuid, p_digest text, p_evaluation uuid, p_revision uuid,
  p_expected_head integer, p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid; e evaluations%ROWTYPE; item gradebook_items%ROWTYPE;
  prior evaluation_revisions%ROWTYPE; v_recipient uuid; v_due timestamptz;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_grading_context(p_evaluation,actor_id);
  SELECT * INTO e FROM evaluations WHERE id=p_evaluation;
  SELECT * INTO item FROM gradebook_items WHERE id=e.item_id;
  SELECT * INTO prior FROM evaluation_revisions WHERE id=p_revision;
  IF FOUND THEN
    IF (prior.evaluation_id,prior.disposition,prior.evaluator_id,prior.revision,prior.override_reason)
      IS DISTINCT FROM (e.id,'missing',actor_id,p_expected_head+1,NULLIF(btrim(p_reason),'')) THEN
      RAISE EXCEPTION 'missing work payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN p_revision;
  END IF;
  SELECT r.id,rev.due_at INTO v_recipient,v_due
  FROM assignment_recipients r
  JOIN assignment_revisions rev ON rev.id=r.assignment_revision_id
  WHERE rev.assignment_id=item.assignment_id AND r.class_enrollment_id=e.class_enrollment_id
    AND rev.published_at IS NOT NULL
  ORDER BY rev.revision DESC LIMIT 1;
  IF v_recipient IS NULL OR v_due IS NULL OR v_due>=now() THEN
    RAISE EXCEPTION 'missing work requires past-due assigned work' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM submissions s WHERE s.recipient_id=v_recipient
    AND s.state IN ('submitted','reviewed','returned')) THEN
    RAISE EXCEPTION 'submitted work cannot be recorded as missing' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO prior FROM evaluation_revisions WHERE evaluation_id=e.id
  ORDER BY revision DESC LIMIT 1;
  IF COALESCE(prior.revision,0) IS DISTINCT FROM p_expected_head THEN
    RAISE EXCEPTION 'grade revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF prior.id IS NOT NULL AND prior.disposition='missing' THEN
    RAISE EXCEPTION 'work is already recorded as missing' USING ERRCODE='check_violation';
  END IF;
  IF prior.id IS NOT NULL AND (p_reason IS NULL OR btrim(p_reason)='') THEN
    RAISE EXCEPTION 'grade correction requires reason' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO evaluation_revisions(id,evaluation_id,class_enrollment_id,class_id,
    administration_key,submission_revision_id,revision,points,feedback,state,
    evaluator_id,recorded_at,disposition,override_reason,released_at)
  VALUES(p_revision,e.id,e.class_enrollment_id,e.class_id,'none',NULL,
    COALESCE(prior.revision,0)+1,NULL,NULL,'finalized',actor_id,now(),'missing',
    NULLIF(btrim(p_reason),''),now());
  RETURN p_revision;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.report_thread_message(
  p_session uuid, p_digest text, p_thread uuid, p_message uuid, p_report uuid, p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_organization uuid; v_prior communication_message_reports%ROWTYPE;
BEGIN
  -- Someone in the conversation, or a guardian who can read it.
  BEGIN
    PERFORM becomuna_auth.internal_thread_access(p_session, p_digest, p_thread);
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM becomuna_auth.require_guardian_thread(p_session, p_digest, p_thread, NULL);
  END;
  SELECT becomuna_auth.organization_of_ref(t.scope_id) INTO v_organization
  FROM communication_threads t JOIN communication_messages m ON m.thread_id = t.id
  WHERE t.id = p_thread AND m.id = p_message AND m.sender_id <> v_actor AND m.hidden_at IS NULL;
  SELECT * INTO v_prior FROM communication_message_reports WHERE message_id = p_message AND reporter_id = v_actor;
  IF FOUND THEN
    IF v_prior.reason IS DISTINCT FROM btrim(p_reason) THEN
      RAISE EXCEPTION 'message already reported for another reason' USING ERRCODE='unique_violation';
    END IF;
    RETURN v_prior.id;
  END IF;
  IF v_organization IS NULL THEN RAISE EXCEPTION 'message unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  IF char_length(btrim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'reason required' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO communication_message_reports(id, organization_id, message_id, reporter_id, reason, reported_at)
  VALUES (p_report, v_organization, p_message, v_actor, btrim(p_reason), clock_timestamp());
  INSERT INTO notifications(id, person_id, kind, payload, state)
  SELECT gen_random_uuid(), r.person_id, 'workflow',
    jsonb_build_object('event', 'message.reported', 'organizationId', v_organization, 'reportId', p_report), 'unread'
  FROM becomuna_auth.message_report_reviewers(v_organization, p_message, v_actor, NULL) r;
  RETURN p_report;
END $$;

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
