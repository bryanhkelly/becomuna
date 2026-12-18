-- WS-COMMUNICATIONS notification channel policy (migration
-- 0122-notification-channel-policy). Applied after
-- 0121-commerce-seller-payouts. Implements the message classes of
-- docs/engineering/NOTIFICATION-CHANNEL-STANDARD.md for email:
--   security, emergency and transactional: always emailed;
--   action_required: emailed unless the person turns off the "alerts" choice;
--   activity: emailed only when the person turns on the category's choice,
--   after a ten-minute wait, and skipped once read in the app.
-- Conference booking confirmations, which keep their own 0012 email, become
-- transactional too.
-- A dismissed notification is not emailed unless it is security or emergency;
-- a read one is not emailed when it is action_required or activity.
-- The SDK test checks notification_class against the SDK vocabulary. A new
-- producer must add its type here as well as to the purpose and title.

-- Calendar changes and reminders are action_required, so the Schedule email
-- choice that 0120 made opt-out becomes the one "alerts" choice.
INSERT INTO public.communication_preferences(id,person_id,channel,purpose,state)
SELECT gen_random_uuid(),cp.person_id,'email','alerts',cp.state
FROM public.communication_preferences cp
WHERE cp.channel='email' AND cp.purpose='schedule'
  AND NOT EXISTS (SELECT 1 FROM public.communication_preferences a
    WHERE a.person_id=cp.person_id AND a.channel='email' AND a.purpose='alerts');
DELETE FROM public.communication_preferences WHERE channel='email' AND purpose='schedule';

CREATE FUNCTION becomuna_auth.notification_class(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='academic' AND p_payload->>'source'='grade' THEN
      CASE WHEN p_payload->>'event'='missing' THEN 'action_required' ELSE 'activity' END
    WHEN p_kind='academic' AND p_payload->>'source' IN ('report_card','learning_credential')
      THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'activity'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      END
  END
$$;

CREATE FUNCTION becomuna_auth.notification_email_wanted(p_person uuid,p_kind text,p_payload jsonb)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE becomuna_auth.notification_class(p_kind,p_payload)
    WHEN 'security' THEN true
    WHEN 'emergency' THEN true
    WHEN 'transactional' THEN true
    WHEN 'action_required' THEN NOT EXISTS (
      SELECT 1 FROM public.communication_preferences cp
      WHERE cp.person_id=p_person AND cp.channel='email'
        AND cp.purpose='alerts' AND cp.state='opted_out')
    WHEN 'activity' THEN COALESCE(becomuna_auth.notification_email_opted_in(
      p_person,becomuna_auth.notification_email_purpose(p_kind,p_payload)),false)
    ELSE false
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.enqueue_notification_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  -- Conference bookings keep their own 0012 email.
  IF NEW.payload->>'source'='conference_booking' OR NEW.state<>'unread'
     -- The one-hour reminder is in-app only (0120).
     OR (NEW.kind='reminder' AND NEW.payload->>'source'='calendar_reminder'
       AND NEW.payload->>'lead'='PT1H')
     OR becomuna_auth.notification_email_title(NEW.kind,NEW.payload) IS NULL
     OR NOT becomuna_auth.notification_email_wanted(NEW.person_id,NEW.kind,NEW.payload) THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.notification_deliveries(id,notification_id,channel,provider_ref,state,attempted_at)
  VALUES(md5('notification-email:'||NEW.id::text)::uuid,NEW.id,'email',NULL,
    CASE WHEN becomuna_auth.notification_email_destination(NEW.person_id) IS NULL
      THEN 'suppressed' ELSE 'queued' END,now())
  ON CONFLICT(id) DO NOTHING;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.claim_notification_delivery(p_claim uuid,p_provider text)
RETURNS TABLE(delivery_id uuid,claim_id uuid,expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_delivery uuid; v_expires timestamptz;
BEGIN
  IF p_claim IS NULL OR p_provider IS NULL OR p_provider !~ '^[a-z][a-z0-9_-]{0,63}$' THEN
    RAISE EXCEPTION 'Invalid dispatch claim' USING ERRCODE='22023';
  END IF;
  SELECT d.id INTO v_delivery FROM public.notification_deliveries d
  WHERE d.state='queued' AND d.channel='email'
    AND NOT EXISTS (
      SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='notification_delivery'
      AND e.aggregate_id=d.id AND (
        (e.event_kind='notification.delivery.claimed' AND (e.payload->>'expiresAt')::timestamptz>now())
        OR (e.event_kind='notification.delivery.outcome_recorded' AND (e.payload->>'retryAfter')::timestamptz>now())
        OR (e.event_kind='notification.delivery.attempt_started' AND e.payload->>'provider'<>p_provider)
      )
    )
    -- Activity email waits ten minutes so reading it in the app first skips it.
    AND NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.id=d.notification_id AND d.created_at>now()-interval '10 minutes'
        AND becomuna_auth.notification_class(n.kind,n.payload)='activity'
    )
  ORDER BY d.created_at,d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  v_expires:=now()+interval '2 minutes';
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(p_claim,'notification.delivery.claimed','notification_delivery',v_delivery,now(),
    jsonb_build_object('provider',p_provider,'expiresAt',v_expires));
  RETURN QUERY SELECT v_delivery,p_claim,v_expires;
END $$;

-- Rechecks everything at send time and also returns the message class, so
-- the worker can say why the email was sent. The result type changes, so the
-- function is dropped and created again with the same grants.
DROP FUNCTION becomuna_auth.begin_notification_delivery(uuid,uuid,text);
CREATE FUNCTION becomuna_auth.begin_notification_delivery(p_delivery uuid,p_claim uuid,p_provider text)
RETURNS TABLE(attempt_id uuid,provider text,destination text,subject text,category text,
  idempotency_key text,message_class text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_delivery public.notification_deliveries%ROWTYPE;
  v_notification public.notifications%ROWTYPE;
  v_purpose text; v_title text; v_destination text; v_class text;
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
  v_class:=becomuna_auth.notification_class(v_notification.kind,v_notification.payload);
  v_reason:=CASE
    WHEN v_notification.id IS NULL OR v_class IS NULL OR v_title IS NULL THEN 'unregistered'
    WHEN v_notification.state='archived' AND v_class NOT IN ('security','emergency')
      THEN 'notification_archived'
    WHEN v_notification.state='read' AND v_class IN ('action_required','activity')
      THEN 'read_in_app'
    WHEN NOT becomuna_auth.notification_email_wanted(
      v_notification.person_id,v_notification.kind,v_notification.payload) THEN 'opted_out'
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
  -- The preference row that governs an optional email; none for a class that
  -- is always emailed.
  RETURN QUERY SELECT v_attempt,p_provider,v_destination,v_title,
    CASE v_class
      WHEN 'action_required' THEN 'Needs your attention'
      WHEN 'activity' THEN CASE v_purpose
        WHEN 'learning' THEN 'Learning updates'
        WHEN 'communications' THEN 'Messages'
        WHEN 'schedule' THEN 'Schedule'
        WHEN 'purchases' THEN 'Purchases' END
    END,
    'notification/'||p_delivery::text,v_class;
END $$;

-- A conference booking confirmation is transactional, so its email no longer
-- waits for a "conference" email choice. The organization's conference
-- consent, a verified address and address suppression still apply. The body
-- is the 0120 function without the preference check.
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

REVOKE ALL ON FUNCTION becomuna_auth.notification_class(text,jsonb),
  becomuna_auth.notification_email_wanted(uuid,text,jsonb),
  becomuna_auth.begin_notification_delivery(uuid,uuid,text)
FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.begin_notification_delivery(uuid,uuid,text)
TO becomuna_communications_worker;
