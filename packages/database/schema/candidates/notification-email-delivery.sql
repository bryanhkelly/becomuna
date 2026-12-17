-- Candidate notification email delivery for migration 0099 (WS-COMMUNICATIONS).
-- Not applied anywhere. Follows notification-feed, achievement-notifications,
-- notification-producers and guardian-gradebook-access in the 0099 artifact.
--
-- Notification email reuses the campaign dispatch contract from 0030, 0031
-- and 0035: one communications worker role, a claim lease, an attempt that is
-- committed as uncertain before content is released, bounded retries, a
-- recorded provider outcome, and authenticated receipts. The rows are the
-- existing notification_deliveries, which conference bookings already queue
-- (0012) and nothing has dispatched until now.
--
-- Registration also changes the logical model: notification_deliveries state
-- gains accepted, unconfirmed, bounced and complained, as campaign_deliveries
-- did in 0030.
--
-- Content is a title and a link only. Payloads carry identifiers, never grades,
-- names or message text, and the email repeats none of them.

ALTER TABLE public.notification_deliveries DROP CONSTRAINT notification_deliveries_state_allowed;
ALTER TABLE public.notification_deliveries ADD CONSTRAINT notification_deliveries_state_allowed
  CHECK (state IN ('queued','sent','delivered','failed','suppressed','accepted','unconfirmed','bounced','complained'));

CREATE INDEX IF NOT EXISTS notification_dispatch_event_lookup
  ON public.domain_events(aggregate_id,event_kind,occurred_at)
  WHERE aggregate_type='notification_delivery';

-- The communication_preferences purpose that governs email for a stored
-- notification, or NULL when no registered producer writes it. Matches
-- notificationEmailPurposes in the SDK.
CREATE FUNCTION becomuna_auth.notification_email_purpose(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'conference'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','enrollment.changed') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$$;

-- The email subject: the same title the SDK's notificationTitle gives, so the
-- inbox and the feed agree. The SDK test checks every title appears here.
CREATE FUNCTION becomuna_auth.notification_email_title(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'New message'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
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
        WHEN 'corrected' THEN 'Grade updated'
        WHEN 'released' THEN CASE WHEN p_payload->>'hasFeedback'='true'
          THEN 'Grade and feedback released' ELSE 'Grade released' END
        END
      END
  END
$$;

-- The verified email a person can be sent notifications at, or NULL. An
-- address suppressed by any organization, or that bounced or complained on an
-- earlier notification email, is not used.
CREATE FUNCTION becomuna_auth.notification_email_destination(p_person uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT lower(btrim(pc.value))
  FROM public.person_contacts pc
  JOIN public.persons p ON p.id=pc.person_id AND p.status='active'
  WHERE pc.person_id=p_person AND pc.kind='email' AND pc.verified_at IS NOT NULL
    AND length(btrim(pc.value))<=254
    AND btrim(pc.value) ~* '^[^[:space:]@]+@[^[:space:]@]+[.][[:alpha:]]{2,63}$'
    AND lower(btrim(pc.value)) NOT LIKE '%.demo'
    AND NOT EXISTS (
      SELECT 1 FROM public.contact_suppressions s
      WHERE s.channel='email' AND lower(btrim(s.address))=lower(btrim(pc.value)))
    AND NOT EXISTS (
      SELECT 1 FROM public.domain_events e
      WHERE e.aggregate_type='notification_delivery'
        AND e.event_kind='notification.delivery.receipt_recorded'
        AND e.payload->>'state' IN ('bounced','complained')
        AND e.payload->>'destination'=lower(btrim(pc.value)))
  ORDER BY pc.verified_at DESC,pc.id
  LIMIT 1
$$;

CREATE FUNCTION becomuna_auth.notification_email_opted_in(p_person uuid,p_purpose text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.communication_preferences cp
    WHERE cp.person_id=p_person AND cp.channel='email'
      AND cp.purpose=p_purpose AND cp.state='opted_in')
$$;

-- A new notification queues one email when its purpose is opted in. Without a
-- usable address the decision is recorded as suppressed. Conference bookings
-- keep their own 0012 enqueue, which also requires conference consent.
CREATE FUNCTION becomuna_auth.enqueue_notification_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_purpose text;
BEGIN
  v_purpose:=becomuna_auth.notification_email_purpose(NEW.kind,NEW.payload);
  IF v_purpose IS NULL OR v_purpose='conference' OR NEW.state<>'unread'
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
CREATE TRIGGER enqueue_notification_email AFTER INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.enqueue_notification_email();

CREATE FUNCTION becomuna_auth.claim_notification_delivery(p_claim uuid,p_provider text)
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
  ORDER BY d.created_at,d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  v_expires:=now()+interval '2 minutes';
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(p_claim,'notification.delivery.claimed','notification_delivery',v_delivery,now(),
    jsonb_build_object('provider',p_provider,'expiresAt',v_expires));
  RETURN QUERY SELECT v_delivery,p_claim,v_expires;
END $$;

-- Rechecks everything at send time: the notification is still open, the
-- person still opts in, and the address is still usable. The returned title
-- and category are the only content; the worker adds the sender and links.
CREATE FUNCTION becomuna_auth.begin_notification_delivery(p_delivery uuid,p_claim uuid,p_provider text)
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
      WHEN 'conference' THEN 'Schedule' ELSE 'Learning' END,
    'notification/'||p_delivery::text;
END $$;

CREATE FUNCTION becomuna_auth.record_notification_delivery_outcome(
  p_delivery uuid,p_claim uuid,p_attempt uuid,p_provider text,p_state text,p_reference text,p_retryable boolean
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_current public.notification_deliveries%ROWTYPE; v_started jsonb; v_prior jsonb;
  v_payload jsonb; v_retry_after timestamptz; v_first timestamptz;
BEGIN
  IF p_state IS NULL OR p_state NOT IN ('accepted','rejected','unconfirmed')
    OR p_retryable IS NULL OR (p_state='accepted' AND (p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9_-]{1,128}$'))
    OR (p_state<>'accepted' AND p_reference IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid dispatch outcome' USING ERRCODE='22023';
  END IF;
  SELECT d.* INTO v_current FROM public.notification_deliveries d WHERE d.id=p_delivery FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT e.payload INTO v_started FROM public.domain_events e WHERE e.id=p_attempt
    AND e.aggregate_type='notification_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='notification.delivery.attempt_started' AND e.payload->>'claimId'=p_claim::text
    AND e.payload->>'provider'=p_provider;
  IF NOT FOUND THEN RETURN false; END IF;
  v_payload:=jsonb_build_object('attemptId',p_attempt::text,'provider',p_provider,
    'state',p_state,'reference',p_reference,'retryable',p_retryable);
  SELECT e.payload INTO v_prior FROM public.domain_events e
  WHERE e.aggregate_type='notification_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='notification.delivery.outcome_recorded' AND e.payload->>'attemptId'=p_attempt::text;
  IF FOUND THEN RETURN (v_prior-'retryAfter')=v_payload; END IF;
  IF p_state='accepted' THEN
    IF v_current.provider_ref IS NOT NULL AND v_current.provider_ref<>p_reference THEN RETURN false; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('notification-reference/'||p_provider||'/'||p_reference,0));
    IF EXISTS (
      SELECT 1 FROM public.notification_deliveries d
      JOIN public.domain_events e ON e.aggregate_type='notification_delivery' AND e.aggregate_id=d.id
        AND e.event_kind='notification.delivery.attempt_started' AND e.payload->>'provider'=p_provider
      WHERE d.id<>p_delivery AND d.provider_ref=p_reference
    ) THEN RETURN false; END IF;
    UPDATE public.notification_deliveries SET provider_ref=p_reference,
      state=CASE WHEN state='unconfirmed' THEN 'accepted' ELSE state END WHERE id=p_delivery;
  ELSIF p_state='rejected' AND v_current.state='unconfirmed' THEN
    SELECT min(e.occurred_at) INTO v_first FROM public.domain_events e
      WHERE e.aggregate_type='notification_delivery' AND e.aggregate_id=p_delivery
      AND e.event_kind='notification.delivery.attempt_started';
    IF p_retryable AND (v_started->>'attemptNo')::integer<4 AND v_first>now()-interval '20 hours' THEN
      v_retry_after:=now()+interval '2 minutes';
      UPDATE public.notification_deliveries SET state='queued' WHERE id=p_delivery;
    ELSE
      UPDATE public.notification_deliveries SET state='failed' WHERE id=p_delivery;
    END IF;
  END IF;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'notification.delivery.outcome_recorded','notification_delivery',p_delivery,now(),
    v_payload||jsonb_build_object('retryAfter',v_retry_after));
  RETURN true;
END $$;

-- A bounce or complaint is recorded with the attempt's destination, which
-- notification_email_destination then refuses for every later notification.
CREATE FUNCTION becomuna_auth.record_notification_delivery_receipt(
  p_delivery uuid,p_provider text,p_event text,p_reference text,p_occurred timestamptz,p_state text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $receipt$
DECLARE
  v_delivery public.notification_deliveries%ROWTYPE;
  v_prior public.domain_events%ROWTYPE;
  v_first timestamptz; v_destination text; v_payload jsonb; v_next text;
BEGIN
  IF p_delivery IS NULL OR p_provider IS NULL OR p_provider !~ '^[a-z][a-z0-9_-]{0,63}$'
    OR p_event IS NULL OR p_event !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_occurred IS NULL OR NOT isfinite(p_occurred)
    OR p_occurred>clock_timestamp()+interval '5 minutes'
    OR p_state IS NULL OR p_state NOT IN ('accepted','sent','delivered','bounced','complained','failed','suppressed') THEN
    RAISE EXCEPTION 'Invalid notification delivery receipt' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('notification-receipt/'||p_provider||'/'||p_event,0));
  SELECT d.* INTO v_delivery FROM public.notification_deliveries d WHERE d.id=p_delivery FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT min(e.occurred_at),(array_agg(e.payload->>'destination' ORDER BY e.occurred_at DESC))[1]
    INTO v_first,v_destination
  FROM public.domain_events e
  WHERE e.aggregate_type='notification_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='notification.delivery.attempt_started' AND e.payload->>'provider'=p_provider;
  v_payload:=jsonb_build_object('provider',p_provider,'eventId',p_event,
    'reference',p_reference,'state',p_state,'destination',v_destination);
  SELECT e.* INTO v_prior FROM public.domain_events e
  WHERE e.aggregate_type='notification_delivery' AND e.event_kind='notification.delivery.receipt_recorded'
    AND e.payload->>'provider'=p_provider AND e.payload->>'eventId'=p_event;
  IF FOUND THEN
    RETURN v_prior.aggregate_id=p_delivery AND v_prior.payload=v_payload
      AND v_prior.occurred_at=p_occurred;
  END IF;
  IF v_first IS NULL OR p_occurred<v_first-interval '5 minutes'
    OR (v_delivery.provider_ref IS NOT NULL AND v_delivery.provider_ref<>p_reference)
    OR (v_delivery.provider_ref IS NULL AND v_delivery.state<>'unconfirmed') THEN
    RETURN false;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('notification-reference/'||p_provider||'/'||p_reference,0));
  IF EXISTS (
    SELECT 1 FROM public.notification_deliveries d
    JOIN public.domain_events e ON e.aggregate_type='notification_delivery' AND e.aggregate_id=d.id
      AND e.event_kind='notification.delivery.attempt_started' AND e.payload->>'provider'=p_provider
    WHERE d.id<>p_delivery AND d.provider_ref=p_reference
  ) THEN RETURN false; END IF;
  v_next:=CASE
    WHEN v_delivery.state='complained' OR p_state='complained' THEN 'complained'
    WHEN v_delivery.state='bounced' OR p_state='bounced' THEN 'bounced'
    WHEN v_delivery.state='delivered' OR p_state='delivered' THEN 'delivered'
    WHEN v_delivery.state='suppressed' OR p_state='suppressed' THEN 'suppressed'
    WHEN v_delivery.state='failed' OR p_state='failed' THEN 'failed'
    WHEN v_delivery.state='sent' OR p_state='sent' THEN 'sent'
    ELSE 'accepted' END;
  UPDATE public.notification_deliveries SET provider_ref=p_reference,state=v_next WHERE id=p_delivery;
  INSERT INTO public.domain_events(id,created_at,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),clock_timestamp(),'notification.delivery.receipt_recorded','notification_delivery',
    p_delivery,p_occurred,v_payload);
  RETURN true;
END $receipt$;

REVOKE ALL ON FUNCTION becomuna_auth.notification_email_purpose(text,jsonb),
  becomuna_auth.notification_email_title(text,jsonb),
  becomuna_auth.notification_email_destination(uuid),
  becomuna_auth.notification_email_opted_in(uuid,text),
  becomuna_auth.enqueue_notification_email(),
  becomuna_auth.claim_notification_delivery(uuid,text),
  becomuna_auth.begin_notification_delivery(uuid,uuid,text),
  becomuna_auth.record_notification_delivery_outcome(uuid,uuid,uuid,text,text,text,boolean),
  becomuna_auth.record_notification_delivery_receipt(uuid,text,text,text,timestamptz,text)
FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_notification_delivery(uuid,text),
  becomuna_auth.begin_notification_delivery(uuid,uuid,text),
  becomuna_auth.record_notification_delivery_outcome(uuid,uuid,uuid,text,text,text,boolean),
  becomuna_auth.record_notification_delivery_receipt(uuid,text,text,text,timestamptz,text)
TO becomuna_communications_worker;
