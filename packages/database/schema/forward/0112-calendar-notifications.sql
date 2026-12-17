-- WS-CALENDAR slice 6: calendar notices through the existing notification
-- feed and notification email (0106-notification-feed). The email title
-- function extends the 0110-notification-actions definition.
--
-- Audiences:
--   * Appointments (events on a personal calendar): every participant who has
--     not declined, organizer included.
--   * Class sessions: learners with an active class enrollment current at the
--     session's start, and their guardians whose current authority includes
--     attendance (notification_guardians, the absence notice rule).
--   Organization events have no person audience: registration is out of scope
--   and interest registrations name prospects, not people.
--
-- Producers:
--   * A reschedule or cancellation notifies the audience except the actor who
--     made the change, and archives that recipient's open notices and
--     reminders about the event, so a stale time is not left unread.
--   * issue_calendar_reminders, run by the communications worker each pass,
--     sends one reminder per recipient per start time in the 24 hours before
--     the event and records it in scheduled_reminders. A moved event is
--     reminded again at its new time.
-- Payloads carry identifiers and the start time only: no titles, names or
-- descriptions. Email uses the Schedule preference ('conference' purpose), and
-- the conference booking notice keeps its own 0012 enqueue.

-- The people a calendar event's notices go to, with the context that decides
-- the title and destination.
CREATE FUNCTION becomuna_auth.calendar_notice_recipients(p_event uuid)
RETURNS TABLE(person_id uuid,family boolean,context text,class_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT DISTINCT cp.person_id,false,'appointment',NULL::uuid
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id AND c.owner_person_id IS NOT NULL
  JOIN public.calendar_participants cp ON cp.event_id=e.id
  JOIN public.persons p ON p.id=cp.person_id AND p.status='active'
  WHERE e.id=p_event AND cp.response_state IS DISTINCT FROM 'declined'
  UNION
  SELECT learner.person_id,learner.family,'class_session',s.class_id
  FROM public.class_sessions s
  JOIN public.calendar_events e ON e.id=s.event_id
  CROSS JOIN LATERAL (
    SELECT ce.person_id,false AS family FROM public.class_enrollments ce
    WHERE ce.class_id=s.class_id AND ce.state='active' AND ce.starts_at<=e.starts_at
      AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
    UNION
    SELECT g,true FROM public.class_enrollments ce
    CROSS JOIN LATERAL becomuna_auth.notification_guardians(ce.person_id,ce.operation_id,'attendance') g
    WHERE ce.class_id=s.class_id AND ce.state='active' AND ce.starts_at<=e.starts_at
      AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
  ) learner
  WHERE s.event_id=p_event
$$;

-- Archives a recipient's open calendar notices and reminders about an event.
CREATE FUNCTION becomuna_auth.archive_calendar_notices(p_event uuid,p_person uuid,p_keep uuid)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  UPDATE public.notifications n SET state='archived'
  WHERE n.person_id=p_person AND n.id IS DISTINCT FROM p_keep
    AND n.state IN ('unread','read') AND n.payload->>'eventId'=p_event::text
    AND ((n.kind='workflow' AND n.payload->>'event'='calendar.event.changed')
      OR (n.kind='reminder' AND n.payload->>'source'='calendar_reminder'))
$$;

CREATE FUNCTION becomuna_auth.notify_calendar_event_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  v_change text;
  v_actor uuid := becomuna_auth.actor();
  v_recipient record;
  v_id uuid;
BEGIN
  IF NEW.state='cancelled' AND OLD.state='scheduled' AND OLD.ends_at>now() THEN
    v_change:='cancelled';
  ELSIF NEW.state='scheduled' AND NEW.ends_at>now()
    AND (NEW.starts_at<>OLD.starts_at OR NEW.ends_at<>OLD.ends_at) THEN
    v_change:='rescheduled';
  ELSE
    RETURN NEW;
  END IF;
  FOR v_recipient IN
    SELECT r.* FROM becomuna_auth.calendar_notice_recipients(NEW.id) r
    WHERE r.person_id IS DISTINCT FROM v_actor
  LOOP
    v_id:=md5('calendar-change:'||NEW.id::text||':'||v_change||':'||
      extract(epoch FROM NEW.starts_at)::text||':'||v_recipient.person_id::text)::uuid;
    PERFORM becomuna_auth.archive_calendar_notices(NEW.id,v_recipient.person_id,v_id);
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(v_id,v_recipient.person_id,'workflow',jsonb_strip_nulls(jsonb_build_object(
      'event','calendar.event.changed',
      'change',v_change,
      'context',v_recipient.context,
      'eventId',NEW.id::text,
      'classId',v_recipient.class_id::text,
      'startsAt',to_char(NEW.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'family',v_recipient.family)),'unread')
    ON CONFLICT(id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_calendar_event_change
AFTER UPDATE OF starts_at,ends_at,state ON public.calendar_events
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_calendar_event_change();

-- One communications worker pass: reminders for scheduled appointments and
-- class sessions starting in the next 24 hours, at most p_limit new ones.
-- Returns how many were issued. Replays issue nothing new.
CREATE FUNCTION becomuna_auth.issue_calendar_reminders(p_limit integer)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  v_due record;
  v_count integer := 0;
BEGIN
  IF p_limit IS NULL OR p_limit<1 OR p_limit>1000 THEN
    RAISE EXCEPTION 'Invalid reminder batch' USING ERRCODE='22023';
  END IF;
  FOR v_due IN
    SELECT e.id AS event_id,e.starts_at,r.person_id,r.family,r.context,r.class_id,
      md5('calendar-reminder:'||e.id::text||':'||extract(epoch FROM e.starts_at)::text||':'||r.person_id::text)::uuid AS reminder_id
    FROM public.calendar_events e
    CROSS JOIN LATERAL becomuna_auth.calendar_notice_recipients(e.id) r
    WHERE e.state='scheduled' AND e.starts_at>now() AND e.starts_at<=now()+interval '24 hours'
      AND (EXISTS (SELECT 1 FROM public.calendars c WHERE c.id=e.calendar_id AND c.owner_person_id IS NOT NULL)
        OR EXISTS (SELECT 1 FROM public.class_sessions s WHERE s.event_id=e.id AND s.state='scheduled'))
      AND NOT EXISTS (SELECT 1 FROM public.scheduled_reminders sr
        WHERE sr.id=md5('calendar-reminder:'||e.id::text||':'||extract(epoch FROM e.starts_at)::text||':'||r.person_id::text)::uuid)
    ORDER BY e.starts_at,e.id,r.person_id
    LIMIT p_limit
  LOOP
    INSERT INTO public.scheduled_reminders(id,event_id,person_id,send_at,state)
    VALUES(v_due.reminder_id,v_due.event_id,v_due.person_id,v_due.starts_at-interval '24 hours','sent')
    ON CONFLICT(id) DO NOTHING;
    IF NOT FOUND THEN CONTINUE; END IF;
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(v_due.reminder_id,v_due.person_id,'reminder',jsonb_strip_nulls(jsonb_build_object(
      'source','calendar_reminder',
      'context',v_due.context,
      'eventId',v_due.event_id::text,
      'classId',v_due.class_id::text,
      'startsAt',to_char(v_due.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'family',v_due.family)),'unread')
    ON CONFLICT(id) DO NOTHING;
    v_count:=v_count+1;
  END LOOP;
  RETURN v_count;
END $$;

-- Email: calendar notices use the Schedule preference.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'conference'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'conference'
    WHEN p_kind='workflow' AND p_payload->>'event'='calendar.event.changed' THEN 'conference'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','enrollment.changed') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session' END
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'New message'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN CASE p_payload->>'context'||'.'||(p_payload->>'change')
        WHEN 'appointment.rescheduled' THEN 'Appointment rescheduled'
        WHEN 'appointment.cancelled' THEN 'Appointment cancelled'
        WHEN 'class_session.rescheduled' THEN 'Class session rescheduled'
        WHEN 'class_session.cancelled' THEN 'Class session cancelled' END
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

CREATE OR REPLACE FUNCTION becomuna_auth.enqueue_notification_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_purpose text;
BEGIN
  v_purpose:=becomuna_auth.notification_email_purpose(NEW.kind,NEW.payload);
  IF v_purpose IS NULL OR NEW.payload->>'source'='conference_booking' OR NEW.state<>'unread'
     OR becomuna_auth.notification_email_title(NEW.kind,NEW.payload) IS NULL
     OR NOT becomuna_auth.notification_email_opted_in(NEW.person_id,v_purpose) THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.notification_deliveries(id,notification_id,channel,provider_ref,state,attempted_at)
  VALUES(md5('notification-email:'||NEW.id::text)::uuid,NEW.id,'email',NULL,
    CASE WHEN becomuna_auth.notification_email_destination(NEW.person_id) IS NULL
      THEN 'suppressed' ELSE 'queued' END,now())
  ON CONFLICT(id) DO NOTHING;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.calendar_notice_recipients(uuid),
  becomuna_auth.archive_calendar_notices(uuid,uuid,uuid),
  becomuna_auth.notify_calendar_event_change(),
  becomuna_auth.issue_calendar_reminders(integer)
FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_calendar_reminders(integer)
TO becomuna_communications_worker;
