-- WS-CALENDAR: invitations, schedule email and reminder timing.
--
-- 1. Schedule email. The Schedule category's email preference is stored as
--    purpose 'schedule' (it was 'conference', named after its first producer).
--    Schedule email is transactional, so it is on unless the person turns it
--    off: no saved choice means on. Learning, communications and purchases
--    keep explicit opt-in, and marketing keeps its separate consent. Conference
--    booking email follows the same preference and still needs conference
--    consent.
-- 2. Reminders follow common calendar practice: one day before (in-app and,
--    by the Schedule preference, email) and one hour before (in-app only). A
--    reminder whose time passed before the event existed is not sent late.
-- 3. Organization event invitees. Organizers invite people who take part in
--    the operation. Invitees see the published event on My Calendar, answer
--    it, and get invitation, change, cancellation and reminder notices, as do
--    people registered for the event.
-- 4. Class session guardians. Guardians are notified for minors and for
--    learners without a recorded birth date. A learner who is a verified adult
--    on the session's local date (the 0103 rule) is notified alone.

-- ---------------------------------------------------------------------------
-- 1. Schedule email
-- ---------------------------------------------------------------------------

UPDATE public.communication_preferences
SET purpose='schedule'
WHERE purpose='conference' AND channel='email';

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_opted_in(p_person uuid,p_purpose text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE WHEN p_purpose='schedule' THEN NOT EXISTS (
      SELECT 1 FROM public.communication_preferences cp
      WHERE cp.person_id=p_person AND cp.channel='email'
        AND cp.purpose='schedule' AND cp.state='opted_out')
    ELSE EXISTS (
      SELECT 1 FROM public.communication_preferences cp
      WHERE cp.person_id=p_person AND cp.channel='email'
        AND cp.purpose=p_purpose AND cp.state='opted_in')
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='workflow' AND p_payload->>'event'='calendar.event.changed' THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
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
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'New message'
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
     -- The one-hour reminder is in-app only.
     OR (NEW.kind='reminder' AND NEW.payload->>'source'='calendar_reminder'
       AND NEW.payload->>'lead'='PT1H')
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

CREATE OR REPLACE FUNCTION becomuna_auth.begin_notification_delivery(p_delivery uuid,p_claim uuid,p_provider text)
RETURNS TABLE(attempt_id uuid,provider text,destination text,subject text,category text,idempotency_key text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_delivery public.notification_deliveries%ROWTYPE;
  v_notification public.notifications%ROWTYPE;
  v_purpose text; v_title text; v_destination text;
  v_count integer; v_first timestamptz; v_attempt uuid; v_reason text;
BEGIN
  SELECT d.* INTO v_delivery FROM public.notification_deliveries d WHERE d.id=p_delivery FOR UPDATE;
  IF NOT FOUND OR v_delivery.state<>'queued' OR v_delivery.channel<>'email' OR NOT EXISTS (
    SELECT 1 FROM public.domain_events e WHERE e.id=p_claim
    AND e.aggregate_type='notification_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='notification.delivery.claimed' AND e.payload->>'provider'=p_provider
    AND (e.payload->>'expiresAt')::timestamptz>=clock_timestamp()+interval '35 seconds'
  ) THEN RETURN; END IF;
  IF EXISTS (
    SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='notification_delivery'
    AND e.aggregate_id=p_delivery AND e.event_kind='notification.delivery.attempt_started'
    AND (e.payload->>'provider'<>p_provider OR e.payload->>'claimId'=p_claim::text)
  ) THEN RETURN; END IF;
  SELECT count(*)::integer,min(e.occurred_at) INTO v_count,v_first
  FROM public.domain_events e WHERE e.aggregate_type='notification_delivery'
    AND e.aggregate_id=p_delivery AND e.event_kind='notification.delivery.attempt_started';
  SELECT n.* INTO v_notification FROM public.notifications n WHERE n.id=v_delivery.notification_id;
  v_purpose:=becomuna_auth.notification_email_purpose(v_notification.kind,v_notification.payload);
  v_title:=becomuna_auth.notification_email_title(v_notification.kind,v_notification.payload);
  v_destination:=becomuna_auth.notification_email_destination(v_notification.person_id);
  v_reason:=CASE
    WHEN v_notification.id IS NULL OR v_purpose IS NULL OR v_title IS NULL THEN 'unregistered'
    WHEN v_notification.state='archived' THEN 'notification_archived'
    WHEN NOT becomuna_auth.notification_email_opted_in(v_notification.person_id,v_purpose) THEN 'opted_out'
    WHEN v_destination IS NULL THEN 'no_destination'
  END;
  IF v_reason IS NOT NULL THEN
    UPDATE public.notification_deliveries SET state='suppressed' WHERE id=p_delivery;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'notification.delivery.invalidated','notification_delivery',p_delivery,now(),
      jsonb_build_object('claimId',p_claim::text,'reason',v_reason));
    RETURN;
  END IF;
  IF v_count>=4 OR v_first<=now()-interval '20 hours' THEN
    UPDATE public.notification_deliveries SET state='failed' WHERE id=p_delivery;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'notification.delivery.invalidated','notification_delivery',p_delivery,now(),
      jsonb_build_object('claimId',p_claim::text,'reason','retry_exhausted'));
    RETURN;
  END IF;
  v_attempt:=gen_random_uuid();
  -- Commit uncertainty BEFORE releasing the content. A crash cannot requeue it.
  UPDATE public.notification_deliveries SET state='unconfirmed',attempted_at=now() WHERE id=p_delivery;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(v_attempt,'notification.delivery.attempt_started','notification_delivery',p_delivery,now(),
    jsonb_build_object('claimId',p_claim::text,'provider',p_provider,'attemptNo',v_count+1,
      'destination',v_destination));
  RETURN QUERY SELECT v_attempt,p_provider,v_destination,v_title,
    CASE v_purpose WHEN 'communications' THEN 'Communications'
      WHEN 'schedule' THEN 'Schedule' ELSE 'Learning' END,
    'notification/'||p_delivery::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.materialize_conference_notification()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_event_id uuid;
  v_notification_id uuid;
  v_delivery_id uuid;
  v_scope uuid;
  v_operator uuid;
  v_delivery_state text;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.state = 'booked' THEN
    v_event_id := md5(
      'ws07:conference:booked:' || NEW.id::text
    )::uuid;
    v_notification_id := md5(
      'ws07:conference:notification:' || NEW.id::text
    )::uuid;
    v_delivery_id := md5(
      'ws07:conference:delivery:email:' || NEW.id::text
    )::uuid;

    SELECT er.id, o.operator_id
    INTO v_scope, v_operator
    FROM public.conference_slots sl
    JOIN public.conference_series cs ON cs.id = sl.series_id
    JOIN public.operations o ON o.id = cs.operation_id
    JOIN public.entity_refs er ON er.operation_id = o.id
    WHERE sl.id = NEW.slot_id
    ORDER BY er.id
    LIMIT 1;
    IF v_scope IS NULL OR v_operator IS NULL THEN
      RAISE EXCEPTION 'Conference operation scope unavailable'
        USING ERRCODE = '23514';
    END IF;

    SELECT CASE
      WHEN EXISTS (
        SELECT 1
        FROM public.person_contacts pc
        WHERE pc.person_id = NEW.booker_id
          AND pc.kind = 'email'
          AND pc.verified_at IS NOT NULL
      )
      AND becomuna_auth.notification_email_opted_in(NEW.booker_id, 'schedule')
      AND EXISTS (
        SELECT 1
        FROM public.consents c
        JOIN public.consent_scopes cs ON cs.id = c.consent_scope_id
        WHERE c.subject_id = NEW.booker_id
          AND c.purpose = 'conference'
          AND cs.purpose = 'conference'
          AND cs.controller_id = v_operator
          AND c.decision = 'granted'
          AND c.is_current
          AND (c.expires_at IS NULL OR c.expires_at > now())
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.person_contacts pc
        JOIN public.contact_suppressions sup
          ON sup.organization_id = v_operator
         AND sup.channel = 'email'
         AND lower(btrim(sup.address)) = lower(btrim(pc.value))
        WHERE pc.person_id = NEW.booker_id
          AND pc.kind = 'email'
          AND pc.verified_at IS NOT NULL
      )
      THEN 'queued'
      ELSE 'suppressed'
    END
    INTO v_delivery_state;

    INSERT INTO public.domain_events (
      id, scope_id, event_kind, aggregate_type, aggregate_id,
      occurred_at, payload
    ) VALUES (
      v_event_id,
      v_scope,
      'conference.booking.created',
      'conference_booking',
      NEW.id,
      clock_timestamp(),
      jsonb_build_object(
        'bookingId', NEW.id::text,
        'recipientId', NEW.booker_id::text,
        'notificationId', v_notification_id::text
      )
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.notifications (
      id, person_id, kind, payload, state
    ) VALUES (
      v_notification_id,
      NEW.booker_id,
      'reminder',
      jsonb_build_object(
        'source', 'conference_booking',
        'eventId', v_event_id::text,
        'bookingId', NEW.id::text,
        'eventKind', 'conference.booking.created'
      ),
      'unread'
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.notification_deliveries (
      id, notification_id, channel, provider_ref, state, attempted_at
    ) VALUES (
      v_delivery_id,
      v_notification_id,
      'email',
      NULL,
      v_delivery_state,
      clock_timestamp()
    ) ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.state = 'booked'
     AND NEW.state = 'cancelled' THEN
    v_event_id := md5(
      'ws07:conference:cancelled:' || NEW.id::text
    )::uuid;
    v_notification_id := md5(
      'ws07:conference:notification:' || NEW.id::text
    )::uuid;

    UPDATE public.notification_deliveries
    SET state = 'suppressed'
    WHERE notification_id = v_notification_id
      AND state = 'queued';
    UPDATE public.notifications
    SET state = 'archived'
    WHERE id = v_notification_id;

    SELECT er.id
    INTO v_scope
    FROM public.conference_slots sl
    JOIN public.conference_series cs ON cs.id = sl.series_id
    JOIN public.entity_refs er ON er.operation_id = cs.operation_id
    WHERE sl.id = NEW.slot_id
    ORDER BY er.id
    LIMIT 1;

    INSERT INTO public.domain_events (
      id, scope_id, event_kind, aggregate_type, aggregate_id,
      occurred_at, payload
    ) VALUES (
      v_event_id,
      v_scope,
      'conference.booking.cancelled',
      'conference_booking',
      NEW.id,
      clock_timestamp(),
      jsonb_build_object(
        'bookingId', NEW.id::text,
        'recipientId', NEW.booker_id::text,
        'notificationId', v_notification_id::text
      )
    ) ON CONFLICT (id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Reminders
-- ---------------------------------------------------------------------------

-- Lead times: P1D (one day, in-app and email) and PT1H (one hour, in-app).
-- A reminder is due from its send time until a short grace after it; one that
-- was already past when the event was created or moved is skipped.
CREATE OR REPLACE FUNCTION becomuna_auth.issue_calendar_reminders(p_limit integer)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  v_due record;
  v_count integer := 0;
BEGIN
  IF p_limit IS NULL OR p_limit<1 OR p_limit>1000 THEN
    RAISE EXCEPTION 'Invalid reminder batch' USING ERRCODE='22023';
  END IF;
  FOR v_due IN
    SELECT e.id AS event_id,e.starts_at,lead.code AS lead,lead.offset_by,
      r.person_id,r.family,r.context,r.class_id,
      md5('calendar-reminder:'||lead.code||':'||e.id::text||':'||
        extract(epoch FROM e.starts_at)::text||':'||r.person_id::text)::uuid AS reminder_id
    FROM public.calendar_events e
    CROSS JOIN (VALUES ('P1D',interval '1 day',interval '3 hours'),
                       ('PT1H',interval '1 hour',interval '1 hour')) AS lead(code,offset_by,grace)
    CROSS JOIN LATERAL becomuna_auth.calendar_notice_recipients(e.id) r
    WHERE e.state='scheduled' AND e.starts_at>now() AND e.starts_at<=now()+interval '1 day'
      AND now()>=e.starts_at-lead.offset_by
      AND now()<e.starts_at-lead.offset_by+lead.grace
      AND (lead.code<>'P1D' OR e.starts_at>now()+interval '2 hours')
      AND (EXISTS (SELECT 1 FROM public.calendars c WHERE c.id=e.calendar_id AND c.owner_person_id IS NOT NULL)
        OR EXISTS (SELECT 1 FROM public.class_sessions s WHERE s.event_id=e.id AND s.state='scheduled')
        OR EXISTS (SELECT 1 FROM public.interest_events i WHERE i.event_id=e.id AND i.publication_state='published'))
      AND NOT EXISTS (SELECT 1 FROM public.scheduled_reminders sr
        WHERE sr.id=md5('calendar-reminder:'||lead.code||':'||e.id::text||':'||
          extract(epoch FROM e.starts_at)::text||':'||r.person_id::text)::uuid)
    ORDER BY e.starts_at,e.id,r.person_id,lead.code
    LIMIT p_limit
  LOOP
    INSERT INTO public.scheduled_reminders(id,event_id,person_id,send_at,state)
    VALUES(v_due.reminder_id,v_due.event_id,v_due.person_id,v_due.starts_at-v_due.offset_by,'sent')
    ON CONFLICT(id) DO NOTHING;
    IF NOT FOUND THEN CONTINUE; END IF;
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(v_due.reminder_id,v_due.person_id,'reminder',jsonb_strip_nulls(jsonb_build_object(
      'source','calendar_reminder',
      'lead',v_due.lead,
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

-- ---------------------------------------------------------------------------
-- 3 and 4. Audience
-- ---------------------------------------------------------------------------

-- True when the person is a verified adult in the operation on the local date
-- of the instant in the time zone. Unknown birth dates and zones are not adult.
CREATE FUNCTION becomuna_auth.calendar_person_is_adult(
  p_person uuid,p_operation uuid,p_at timestamptz,p_timezone text
) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE local_date date;
BEGIN
  BEGIN
    local_date:=(p_at AT TIME ZONE p_timezone)::date;
  EXCEPTION WHEN invalid_parameter_value THEN
    RETURN false;
  END;
  RETURN EXISTS (
    SELECT 1 FROM public.person_operation_profiles pop
    WHERE pop.person_id=p_person AND pop.operation_id=p_operation
      AND pop.birth_date IS NOT NULL
      AND pop.birth_date<=local_date-interval '18 years');
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.calendar_notice_recipients(p_event uuid)
RETURNS TABLE(person_id uuid,family boolean,context text,class_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT DISTINCT cp.person_id,false,'appointment',NULL::uuid
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id AND c.owner_person_id IS NOT NULL
  JOIN public.calendar_participants cp ON cp.event_id=e.id
  JOIN public.persons p ON p.id=cp.person_id AND p.status='active'
  WHERE e.id=p_event AND cp.response_state IS DISTINCT FROM 'declined'
  UNION
  SELECT who.person_id,false,'organization_event',NULL::uuid
  FROM public.interest_events i
  JOIN public.calendar_events e ON e.id=i.event_id
  JOIN public.calendars c ON c.id=e.calendar_id AND c.owner_person_id IS NULL
  JOIN public.operations op ON op.id=c.operation_id
  CROSS JOIN LATERAL (
    SELECT cp.person_id FROM public.calendar_participants cp
    WHERE cp.event_id=e.id AND cp.role='invitee'
      AND cp.response_state IS DISTINCT FROM 'declined'
    UNION
    SELECT pr.person_id FROM public.interest_event_registrations r
    JOIN public.prospects pr ON pr.id=r.prospect_id
    WHERE r.event_id=i.id AND r.state='registered'
      AND pr.person_id IS NOT NULL AND pr.owner_id=op.operator_id
  ) who
  JOIN public.persons p ON p.id=who.person_id AND p.status='active'
  WHERE i.event_id=p_event AND i.publication_state='published'
  UNION
  SELECT learner.person_id,learner.family,'class_session',s.class_id
  FROM public.class_sessions s
  JOIN public.calendar_events e ON e.id=s.event_id
  JOIN public.calendars cal ON cal.id=e.calendar_id
  CROSS JOIN LATERAL (
    SELECT ce.person_id,false AS family FROM public.class_enrollments ce
    WHERE ce.class_id=s.class_id AND ce.state='active' AND ce.starts_at<=e.starts_at
      AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
    UNION
    SELECT g,true FROM public.class_enrollments ce
    CROSS JOIN LATERAL (
      SELECT becomuna_auth.notification_guardians(ce.person_id,ce.operation_id,'attendance')
      UNION
      SELECT becomuna_auth.notification_guardians(ce.person_id,ce.operation_id,'enrollment')
    ) AS guardian(g)
    WHERE ce.class_id=s.class_id AND ce.state='active' AND ce.starts_at<=e.starts_at
      AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
      AND NOT becomuna_auth.calendar_person_is_adult(ce.person_id,ce.operation_id,e.starts_at,cal.timezone)
  ) learner
  WHERE s.event_id=p_event
$$;

-- An invitation notice for one invitee of a published organization event.
CREATE FUNCTION becomuna_auth.notify_organization_event_invitee(p_calendar_event uuid,p_person uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_starts timestamptz; v_id uuid;
BEGIN
  SELECT e.starts_at INTO v_starts FROM public.calendar_events e
  JOIN public.interest_events i ON i.event_id=e.id AND i.publication_state='published'
  WHERE e.id=p_calendar_event AND e.state='scheduled' AND e.ends_at>now();
  IF v_starts IS NULL OR p_person IS NOT DISTINCT FROM becomuna_auth.actor() THEN
    RETURN;
  END IF;
  v_id:=md5('calendar-invited:'||p_calendar_event::text||':'||p_person::text)::uuid;
  INSERT INTO public.notifications(id,person_id,kind,payload,state)
  VALUES(v_id,p_person,'workflow',jsonb_build_object(
    'event','calendar.event.changed',
    'change','invited',
    'context','organization_event',
    'eventId',p_calendar_event::text,
    'startsAt',to_char(v_starts AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'family',false),'unread')
  ON CONFLICT(id) DO NOTHING;
END $$;

-- Publishing an event invites everyone already on its list.
CREATE FUNCTION becomuna_auth.notify_organization_event_publication()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_person uuid;
BEGIN
  IF NEW.publication_state='published' AND OLD.publication_state<>'published' THEN
    FOR v_person IN
      SELECT cp.person_id FROM public.calendar_participants cp
      WHERE cp.event_id=NEW.event_id AND cp.role='invitee'
        AND cp.response_state IS DISTINCT FROM 'declined'
    LOOP
      PERFORM becomuna_auth.notify_organization_event_invitee(NEW.event_id,v_person);
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_organization_event_publication
AFTER UPDATE OF publication_state ON public.interest_events
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_organization_event_publication();

-- Organizer reads and commands for the invitee list.
CREATE FUNCTION becomuna_auth.organization_event_invitees(p_event uuid)
RETURNS TABLE(participant_id uuid,person_id uuid,display_name text,response_state text,responded_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE ev becomuna_auth.organization_event;
BEGIN
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.event_id IS NULL THEN RETURN; END IF;
  PERFORM becomuna_auth.require_workspace_operation(ev.operation_id);
  IF becomuna_auth.organization_event_authorized(ev.operation_id) IS NOT TRUE THEN RETURN; END IF;
  RETURN QUERY
  SELECT cp.id,cp.person_id,
    coalesce(profile.display_name,btrim(person.given_name||' '||person.family_name)),
    cp.response_state,cp.responded_at
  FROM public.calendar_participants cp
  JOIN public.persons person ON person.id=cp.person_id
  LEFT JOIN public.person_operation_profiles profile
    ON profile.person_id=cp.person_id AND profile.operation_id=ev.operation_id
  WHERE cp.event_id=ev.calendar_event_id AND cp.role='invitee'
  ORDER BY 3,cp.id
  LIMIT 500;
END $$;

CREATE FUNCTION becomuna_auth.organization_event_invitee_search(
  p_operation uuid,p_query text,p_limit integer DEFAULT 10
) RETURNS TABLE(person_id uuid,display_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_pattern text;
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF becomuna_auth.organization_event_authorized(p_operation) IS NOT TRUE
    OR p_query IS NULL OR length(btrim(p_query)) NOT BETWEEN 2 AND 100 THEN
    RETURN;
  END IF;
  v_pattern:='%'||replace(replace(replace(btrim(p_query),'\','\\'),'%','\%'),'_','\_')||'%';
  RETURN QUERY
  SELECT p.id,coalesce(profile.display_name,btrim(p.given_name||' '||p.family_name))
  FROM public.persons p
  LEFT JOIN public.person_operation_profiles profile
    ON profile.person_id=p.id AND profile.operation_id=p_operation
  WHERE p.status='active'
    AND becomuna_auth.personal_calendar_operation_person(p_operation,p.id) IS TRUE
    AND (profile.display_name ILIKE v_pattern
      OR btrim(p.given_name||' '||p.family_name) ILIKE v_pattern)
  ORDER BY 2,p.id
  LIMIT greatest(1,least(coalesce(p_limit,10),25));
END $$;

CREATE FUNCTION becomuna_auth.invite_organization_event_person(
  p_session uuid,p_digest text,p_event uuid,p_person uuid
) RETURNS TABLE(participant_id uuid,person_id uuid,display_name text,response_state text,responded_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ev becomuna_auth.organization_event; v_participant uuid;
BEGIN
  actor_id:=becomuna_auth.lock_organization_event(p_session,p_digest,p_event);
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.event_state<>'scheduled' OR ev.ends_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'organization event is closed' USING ERRCODE='check_violation';
  END IF;
  IF p_person IS NULL OR NOT EXISTS (SELECT 1 FROM public.persons p WHERE p.id=p_person AND p.status='active')
    OR becomuna_auth.personal_calendar_operation_person(ev.operation_id,p_person) IS NOT TRUE THEN
    RAISE EXCEPTION 'invitee is not part of the operation' USING ERRCODE='check_violation';
  END IF;
  v_participant:=md5('organization-event-invitee:'||ev.calendar_event_id::text||':'||p_person::text)::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.calendar_participants cp
      WHERE cp.event_id=ev.calendar_event_id AND cp.person_id=p_person) THEN
    IF (SELECT count(*) FROM public.calendar_participants cp
        WHERE cp.event_id=ev.calendar_event_id AND cp.role='invitee')>=500 THEN
      RAISE EXCEPTION 'organization event invitee limit reached' USING ERRCODE='check_violation';
    END IF;
    INSERT INTO public.calendar_participants(id,event_id,person_id,role,response_state,responded_at)
    VALUES(v_participant,ev.calendar_event_id,p_person,'invitee','invited',NULL);
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),actor_id,p_session,'organization_event.invitee_added','interest_event',p_event,
      clock_timestamp(),jsonb_build_object('personId',p_person));
    PERFORM becomuna_auth.notify_organization_event_invitee(ev.calendar_event_id,p_person);
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.organization_event_invitees(p_event);
END $$;

CREATE FUNCTION becomuna_auth.remove_organization_event_invitee(
  p_session uuid,p_digest text,p_event uuid,p_person uuid
) RETURNS TABLE(participant_id uuid,person_id uuid,display_name text,response_state text,responded_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ev becomuna_auth.organization_event;
BEGIN
  actor_id:=becomuna_auth.lock_organization_event(p_session,p_digest,p_event);
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  DELETE FROM public.calendar_participants cp
  WHERE cp.event_id=ev.calendar_event_id AND cp.person_id=p_person AND cp.role='invitee';
  IF FOUND THEN
    PERFORM becomuna_auth.archive_calendar_notices(ev.calendar_event_id,p_person,NULL);
    UPDATE public.scheduled_reminders reminder SET state='cancelled'
    WHERE reminder.event_id=ev.calendar_event_id AND reminder.person_id=p_person
      AND reminder.state='scheduled';
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),actor_id,p_session,'organization_event.invitee_removed','interest_event',p_event,
      clock_timestamp(),jsonb_build_object('personId',p_person));
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.organization_event_invitees(p_event);
END $$;

-- Invitees read and answer a published organization event like an
-- appointment. They see only their own participant row.
CREATE OR REPLACE FUNCTION becomuna_auth.my_calendar_event(p_event uuid)
RETURNS TABLE(
  event_id uuid,calendar_id uuid,title text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,
  starts_at timestamptz,ends_at timestamptz,timezone text,
  organizer_person_id uuid,participants jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id,c.id,e.title,e.state,o.id,o.name,op.id,e.starts_at,e.ends_at,c.timezone,
         c.owner_person_id,
         (SELECT jsonb_agg(jsonb_build_object(
            'id',cp.id,'personId',cp.person_id,'personName',coalesce(
              profile.display_name,btrim(person.given_name || ' ' || person.family_name)
            ),
            'role',cp.role,'responseState',cp.response_state,'respondedAt',cp.responded_at
          ) ORDER BY cp.role DESC,coalesce(
            profile.display_name,btrim(person.given_name || ' ' || person.family_name)
          ),cp.id)
          FROM public.calendar_participants cp
          JOIN public.persons person ON person.id=cp.person_id
          LEFT JOIN public.person_operation_profiles profile
            ON profile.person_id=cp.person_id AND profile.operation_id=op.id
          WHERE cp.event_id=e.id
            AND (c.owner_person_id=becomuna_auth.actor()
              OR cp.person_id=becomuna_auth.actor()
              OR (c.owner_person_id IS NOT NULL AND cp.person_id=c.owner_person_id)))
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id
  JOIN public.operations op ON op.id=c.operation_id
  JOIN public.organizations o ON o.id=op.operator_id
  WHERE e.id=p_event AND (
    (c.owner_person_id IS NOT NULL
      AND EXISTS(SELECT 1 FROM public.calendar_participants own
        WHERE own.event_id=e.id AND own.person_id=becomuna_auth.actor()))
    OR (c.owner_person_id IS NULL AND e.kind='community_event'
      AND EXISTS(SELECT 1 FROM public.interest_events i
        WHERE i.event_id=e.id AND i.publication_state='published')
      AND EXISTS(SELECT 1 FROM public.calendar_participants own
        WHERE own.event_id=e.id AND own.person_id=becomuna_auth.actor() AND own.role='invitee')))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.respond_my_calendar_invitation(
  p_session uuid,p_digest text,p_event uuid,p_response text
) RETURNS TABLE(
  event_id uuid,calendar_id uuid,title text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,
  starts_at timestamptz,ends_at timestamptz,timezone text,
  organizer_person_id uuid,participants jsonb
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  event_record public.calendar_events%ROWTYPE;
  participant_record public.calendar_participants%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_response IS NULL OR p_response NOT IN ('accepted','declined','tentative') THEN
    RAISE EXCEPTION 'invalid calendar response' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(173,hashtext(p_event::text));
  SELECT e.* INTO event_record FROM public.calendar_events e
    JOIN public.calendars c ON c.id=e.calendar_id
    WHERE e.id=p_event AND (c.owner_person_id IS NOT NULL
      OR (e.kind='community_event' AND EXISTS(SELECT 1 FROM public.interest_events i
        WHERE i.event_id=e.id AND i.publication_state='published')))
    FOR UPDATE OF e;
  IF event_record.id IS NULL THEN RAISE EXCEPTION 'personal calendar event not found' USING ERRCODE='02000'; END IF;
  SELECT cp.* INTO participant_record FROM public.calendar_participants cp
    WHERE cp.event_id=p_event AND cp.person_id=actor_id AND cp.role='invitee' FOR UPDATE;
  IF participant_record.id IS NULL THEN RAISE EXCEPTION 'calendar invitation not found' USING ERRCODE='42501'; END IF;
  IF event_record.state<>'scheduled' OR event_record.ends_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'calendar invitation is closed' USING ERRCODE='23514';
  END IF;
  IF participant_record.response_state IS DISTINCT FROM p_response THEN
    UPDATE public.calendar_participants
      SET response_state=p_response,responded_at=clock_timestamp() WHERE id=participant_record.id;
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),actor_id,p_session,'personal_calendar.invitation_responded',
      'calendar_event',p_event,clock_timestamp(),jsonb_build_object('response',p_response));
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
END $$;

-- My Calendar lists published organization events the person is invited to.
CREATE OR REPLACE FUNCTION becomuna_auth.my_calendar_range(
  p_start timestamptz,p_end timestamptz,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  event_id uuid,source_id uuid,calendar_id uuid,title text,source_kind text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,starts_at timestamptz,
  ends_at timestamptz,timezone text,organizer_person_id uuid,participant_id uuid,
  response_state text,responded_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id,
         CASE WHEN c.owner_person_id IS NOT NULL THEN e.id
           WHEN e.kind='community_event' THEN (
             SELECT i.id FROM public.interest_events i
             WHERE i.event_id=e.id ORDER BY i.id LIMIT 1)
           WHEN e.kind='tutoring' THEN (
             SELECT sg.id FROM public.study_group_sessions sg
             WHERE sg.event_id=e.id ORDER BY sg.id LIMIT 1)
           ELSE (
             SELECT s.id FROM public.class_sessions s
             WHERE s.event_id=e.id ORDER BY s.id LIMIT 1) END,
         c.id,e.title,
         CASE WHEN c.owner_person_id IS NOT NULL THEN 'personal'
           WHEN e.kind='community_event' THEN 'event' ELSE 'learning' END,
         e.state,o.id,o.name,op.id,e.starts_at,e.ends_at,c.timezone,c.owner_person_id,
         (SELECT cp.id FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1),
         (SELECT cp.response_state FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1),
         (SELECT cp.responded_at FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1)
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id
  JOIN public.operations op ON op.id=c.operation_id
  JOIN public.organizations o ON o.id=op.operator_id
  WHERE p_end>p_start AND p_end-p_start<=interval '93 days'
    AND e.starts_at<p_end AND e.ends_at>p_start
    AND (p_after IS NULL OR e.id>p_after)
    AND (
      (c.owner_person_id IS NULL AND e.kind<>'community_event' AND EXISTS(
        SELECT 1 FROM public.class_sessions s
        JOIN public.class_enrollments ce ON ce.class_id=s.class_id
        WHERE s.event_id=e.id AND ce.person_id=becomuna_auth.actor()
          AND ce.operation_id=op.id AND ce.starts_at<=e.starts_at
          AND (ce.ends_at IS NULL OR e.starts_at<ce.ends_at)
          AND ((ce.state IN ('active','pending') AND ce.starts_at<=now()
              AND (ce.ends_at IS NULL OR ce.ends_at>now()))
            OR (ce.state IN ('completed','withdrawn','transferred')
              AND ce.ends_at IS NOT NULL AND e.ends_at<=now())))) OR
      (c.owner_person_id IS NULL AND e.kind='tutoring' AND op.status='active' AND EXISTS(
        SELECT 1 FROM public.study_group_sessions sg_session
        JOIN public.study_groups sg ON sg.id=sg_session.group_id
        JOIN public.classes cls ON cls.id=sg.class_id
        JOIN public.deployments dep ON dep.id=cls.deployment_id
        WHERE sg_session.event_id=e.id AND dep.operation_id=op.id
          AND sg.state='active'
          AND (
            EXISTS(
              SELECT 1 FROM public.study_group_members m
              JOIN public.class_enrollments ce ON ce.id=m.class_enrollment_id
              JOIN public.enrollments en ON en.id=ce.enrollment_id
              WHERE m.group_id=sg.id AND m.class_id=cls.id AND m.state='active'
                AND ce.class_id=cls.id AND ce.operation_id=op.id
                AND ce.person_id=becomuna_auth.actor() AND ce.state='active'
                AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
                AND ce.starts_at<=e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
                AND en.state='active' AND en.starts_at<=now() AND (en.ends_at IS NULL OR en.ends_at>now())
                AND becomuna_auth.study_group_participation_allowed(sg.id,ce.id)
            ) OR (
              becomuna_auth.has_role_permission(op.id,dep.id,cls.id,'manage_delivery')
              AND EXISTS(
                SELECT 1 FROM public.class_staff_assignments a
                WHERE a.class_id=cls.id AND a.person_id=becomuna_auth.actor()
                  AND a.role IN ('teacher','instructor','facilitator')
                  AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now())
              )
            )
          ))) OR
      (c.owner_person_id IS NULL AND e.kind='community_event' AND EXISTS(
        SELECT 1 FROM public.interest_events i
        JOIN public.interest_event_registrations r ON r.event_id=i.id
        JOIN public.prospects p ON p.id=r.prospect_id
        WHERE i.event_id=e.id AND p.person_id=becomuna_auth.actor()
          AND p.owner_id=o.id AND r.state IN ('registered','attended','no_show'))) OR
      (c.owner_person_id IS NOT NULL AND EXISTS(
        SELECT 1 FROM public.calendar_participants cp
        WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor())) OR
      (c.owner_person_id IS NULL AND e.kind='community_event' AND EXISTS(
        SELECT 1 FROM public.calendar_participants cp
        JOIN public.interest_events i ON i.event_id=e.id AND i.publication_state='published'
        WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() AND cp.role='invitee'))
    )
  ORDER BY e.id
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

REVOKE ALL ON FUNCTION becomuna_auth.calendar_person_is_adult(uuid,uuid,timestamptz,text),
  becomuna_auth.notify_organization_event_invitee(uuid,uuid),
  becomuna_auth.notify_organization_event_publication()
FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.organization_event_invitees(uuid),
  becomuna_auth.organization_event_invitee_search(uuid,text,integer),
  becomuna_auth.invite_organization_event_person(uuid,text,uuid,uuid),
  becomuna_auth.remove_organization_event_invitee(uuid,text,uuid,uuid)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_event_invitees(uuid),
  becomuna_auth.organization_event_invitee_search(uuid,text,integer),
  becomuna_auth.invite_organization_event_person(uuid,text,uuid,uuid),
  becomuna_auth.remove_organization_event_invitee(uuid,text,uuid,uuid)
TO becomuna_app;
