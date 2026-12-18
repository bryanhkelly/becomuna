-- WS-COMMUNICATIONS notification digests (migration 0138-notification-digests).
-- Applied after 0137-calendar-event-series-edits.
--
-- A person may receive activity email as one daily or weekly summary instead
-- of one email per notification (notification channel standard). Only the
-- activity class is summarized: security, emergency, transactional and
-- action-required email stays immediate. In-app notifications are unchanged.
--
-- While a person has a digest schedule, the per-notification claim leaves
-- their activity email queued. At each scheduled time the communications
-- worker assembles the queued activity email into one notification_digests
-- row, moves each delivery to 'digested', and sends the digest through the
-- same lease, uncertain-attempt, bounded-retry, outcome and receipt contract
-- as single notification email (0106). Clearing the schedule releases
-- unassembled activity email to the per-notification path.
--
-- Content is the stored titles only, as for single notification email: no
-- grades, names or message text.

-- Registration changes the logical model: notification_deliveries state
-- gains 'digested'.
ALTER TABLE public.notification_deliveries DROP CONSTRAINT notification_deliveries_state_allowed;
ALTER TABLE public.notification_deliveries ADD CONSTRAINT notification_deliveries_state_allowed
  CHECK (state IN ('queued', 'sent', 'delivered', 'failed', 'suppressed', 'bounced', 'accepted', 'unconfirmed', 'complained', 'digested'));

CREATE TABLE public.notification_digest_schedules (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  person_id uuid NOT NULL UNIQUE REFERENCES public.persons(id),
  cadence text NOT NULL,
  send_at time NOT NULL,
  weekday smallint,
  time_zone text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_digest_schedules_cadence_check CHECK (
    (cadence = 'daily' AND weekday IS NULL)
    OR (cadence = 'weekly' AND weekday BETWEEN 1 AND 7))
);
REVOKE ALL ON public.notification_digest_schedules FROM PUBLIC, becomuna_app;

CREATE TABLE public.notification_digests (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  period_ends_at timestamptz NOT NULL,
  cadence text NOT NULL,
  state text NOT NULL,
  provider_ref text,
  attempted_at timestamptz,
  UNIQUE (person_id, period_ends_at),
  CONSTRAINT notification_digests_cadence_check CHECK (cadence IN ('daily', 'weekly')),
  CONSTRAINT notification_digests_state_check CHECK (state IN ('queued', 'unconfirmed', 'accepted', 'sent', 'delivered', 'failed', 'suppressed', 'bounced', 'complained'))
);
REVOKE ALL ON public.notification_digests FROM PUBLIC, becomuna_app;

CREATE TABLE public.notification_digest_items (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  digest_id uuid NOT NULL REFERENCES public.notification_digests(id),
  delivery_id uuid NOT NULL UNIQUE REFERENCES public.notification_deliveries(id)
);
CREATE INDEX notification_digest_items_digest ON public.notification_digest_items (digest_id);
REVOKE ALL ON public.notification_digest_items FROM PUBLIC, becomuna_app;

CREATE INDEX IF NOT EXISTS notification_digest_event_lookup
  ON public.domain_events(aggregate_id,event_kind,occurred_at)
  WHERE aggregate_type='notification_digest';

-- The most recent scheduled moment at or before p_at, in the schedule's time
-- zone. Weekdays are ISO: Monday is 1.
CREATE FUNCTION becomuna_auth.notification_digest_boundary(
  p_cadence text,p_send_at time,p_weekday smallint,p_time_zone text,p_at timestamptz
) RETURNS timestamptz LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH l AS (SELECT p_at AT TIME ZONE p_time_zone AS local),
  c AS (
    SELECT l.local, CASE WHEN p_cadence='daily' THEN l.local::date+p_send_at
      ELSE (l.local::date-((extract(isodow FROM l.local)::integer-p_weekday+7)%7))+p_send_at
    END AS candidate FROM l
  )
  SELECT (CASE WHEN c.candidate<=c.local THEN c.candidate
    WHEN p_cadence='daily' THEN c.candidate-interval '1 day'
    ELSE c.candidate-interval '7 days' END) AT TIME ZONE p_time_zone
  FROM c
$$;

-- Whether a queued email belongs to its person's next digest: activity email
-- for a person with a schedule, that no attempt has begun sending alone.
CREATE FUNCTION becomuna_auth.notification_delivery_held_for_digest(p_delivery uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.notification_deliveries d
    JOIN public.notifications n ON n.id=d.notification_id
    JOIN public.notification_digest_schedules s ON s.person_id=n.person_id
    WHERE d.id=p_delivery AND d.channel='email'
      AND becomuna_auth.notification_class(n.kind,n.payload)='activity'
      AND NOT EXISTS (
        SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='notification_delivery'
        AND e.aggregate_id=d.id AND e.event_kind='notification.delivery.attempt_started'))
$$;

CREATE FUNCTION becomuna_auth.my_notification_digest()
RETURNS TABLE(cadence text,send_at text,weekday smallint,time_zone text,updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT s.cadence,to_char(s.send_at,'HH24:MI'),s.weekday,s.time_zone,s.updated_at
  FROM public.notification_digest_schedules s
  WHERE s.person_id=becomuna_auth.actor()
$$;

CREATE FUNCTION becomuna_auth.set_my_notification_digest(
  p_cadence text,p_send_at time,p_weekday smallint,p_time_zone text
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.actor(); v_id uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE='42501';
  END IF;
  IF p_cadence IS NULL OR p_send_at IS NULL OR p_time_zone IS NULL
     OR NOT COALESCE((p_cadence='daily' AND p_weekday IS NULL)
       OR (p_cadence='weekly' AND p_weekday BETWEEN 1 AND 7),false)
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name=p_time_zone) THEN
    RAISE EXCEPTION 'Invalid digest schedule' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.notification_digest_schedules(id,person_id,cadence,send_at,weekday,time_zone)
  VALUES(gen_random_uuid(),v_actor,p_cadence,date_trunc('minute',p_send_at)::time,p_weekday,p_time_zone)
  ON CONFLICT (person_id) DO UPDATE SET cadence=EXCLUDED.cadence,send_at=EXCLUDED.send_at,
    weekday=EXCLUDED.weekday,time_zone=EXCLUDED.time_zone,updated_at=now()
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION becomuna_auth.clear_my_notification_digest()
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.actor();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE='42501';
  END IF;
  DELETE FROM public.notification_digest_schedules WHERE person_id=v_actor;
  RETURN true;
END $$;

-- The 0126 claim, also leaving activity email for people with a digest
-- schedule to the digest.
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
    -- Quiet hours hold email for every class except security and emergency.
    AND NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.id=d.notification_id
        AND COALESCE(becomuna_auth.notification_class(n.kind,n.payload),'activity')
          NOT IN ('security','emergency')
        AND becomuna_auth.in_quiet_hours(n.person_id,now())
    )
    -- Activity email waits ten minutes so reading it in the app first skips it.
    AND NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.id=d.notification_id AND d.created_at>now()-interval '10 minutes'
        AND becomuna_auth.notification_class(n.kind,n.payload)='activity'
    )
    AND NOT becomuna_auth.notification_delivery_held_for_digest(d.id)
  ORDER BY d.created_at,d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  v_expires:=now()+interval '2 minutes';
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(p_claim,'notification.delivery.claimed','notification_delivery',v_delivery,now(),
    jsonb_build_object('provider',p_provider,'expiresAt',v_expires));
  RETURN QUERY SELECT v_delivery,p_claim,v_expires;
END $$;

-- Builds the digests whose scheduled time has passed. The first digest after
-- a schedule is saved is at its next scheduled time. Each digest takes the
-- held activity email queued up to that time; later email waits for the next
-- one. No digest is created when nothing is held.
CREATE FUNCTION becomuna_auth.assemble_notification_digests(p_limit integer)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_schedule record; v_digest uuid; v_items integer; v_count integer:=0;
BEGIN
  IF p_limit IS NULL OR p_limit<1 OR p_limit>1000 THEN
    RAISE EXCEPTION 'Invalid digest batch size' USING ERRCODE='22023';
  END IF;
  FOR v_schedule IN
    SELECT s.person_id,s.cadence,b.boundary
    FROM public.notification_digest_schedules s
    CROSS JOIN LATERAL (SELECT becomuna_auth.notification_digest_boundary(
      s.cadence,s.send_at,s.weekday,s.time_zone,now()) AS boundary) b
    WHERE b.boundary>=s.updated_at
      AND NOT EXISTS (SELECT 1 FROM public.notification_digests g
        WHERE g.person_id=s.person_id AND g.period_ends_at=b.boundary)
      AND EXISTS (SELECT 1 FROM public.notification_deliveries d
        JOIN public.notifications n ON n.id=d.notification_id
        WHERE n.person_id=s.person_id AND d.state='queued' AND d.created_at<=b.boundary
          AND becomuna_auth.notification_delivery_held_for_digest(d.id))
    ORDER BY b.boundary,s.person_id
    LIMIT p_limit
    FOR UPDATE OF s SKIP LOCKED
  LOOP
    v_digest:=md5('notification-digest:'||v_schedule.person_id::text||':'||v_schedule.boundary::text)::uuid;
    INSERT INTO public.notification_digests(id,person_id,period_ends_at,cadence,state)
    VALUES(v_digest,v_schedule.person_id,v_schedule.boundary,v_schedule.cadence,'queued')
    ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN CONTINUE; END IF;
    WITH held AS (
      SELECT d.id FROM public.notification_deliveries d
      JOIN public.notifications n ON n.id=d.notification_id
      WHERE n.person_id=v_schedule.person_id AND d.state='queued'
        AND d.created_at<=v_schedule.boundary
        AND becomuna_auth.notification_delivery_held_for_digest(d.id)
        AND NOT EXISTS (
          SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='notification_delivery'
          AND e.aggregate_id=d.id AND e.event_kind='notification.delivery.claimed'
          AND (e.payload->>'expiresAt')::timestamptz>now())
      FOR UPDATE OF d SKIP LOCKED
    ), moved AS (
      UPDATE public.notification_deliveries d SET state='digested'
      FROM held WHERE d.id=held.id RETURNING d.id
    )
    INSERT INTO public.notification_digest_items(id,digest_id,delivery_id)
    SELECT md5('notification-digest-item:'||moved.id::text)::uuid,v_digest,moved.id FROM moved;
    GET DIAGNOSTICS v_items=ROW_COUNT;
    IF v_items=0 THEN
      DELETE FROM public.notification_digests WHERE id=v_digest;
      CONTINUE;
    END IF;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'notification.digest.assembled','notification_digest',v_digest,now(),
      jsonb_build_object('items',v_items,'periodEndsAt',v_schedule.boundary));
    v_count:=v_count+1;
  END LOOP;
  RETURN v_count;
END $$;

CREATE FUNCTION becomuna_auth.claim_notification_digest(p_claim uuid,p_provider text)
RETURNS TABLE(digest_id uuid,claim_id uuid,expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_digest uuid; v_expires timestamptz;
BEGIN
  IF p_claim IS NULL OR p_provider IS NULL OR p_provider !~ '^[a-z][a-z0-9_-]{0,63}$' THEN
    RAISE EXCEPTION 'Invalid dispatch claim' USING ERRCODE='22023';
  END IF;
  SELECT g.id INTO v_digest FROM public.notification_digests g
  WHERE g.state='queued'
    AND NOT EXISTS (
      SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='notification_digest'
      AND e.aggregate_id=g.id AND (
        (e.event_kind='notification.digest.claimed' AND (e.payload->>'expiresAt')::timestamptz>now())
        OR (e.event_kind='notification.digest.outcome_recorded' AND (e.payload->>'retryAfter')::timestamptz>now())
        OR (e.event_kind='notification.digest.attempt_started' AND e.payload->>'provider'<>p_provider)
      )
    )
    AND NOT becomuna_auth.in_quiet_hours(g.person_id,now())
  ORDER BY g.created_at,g.id LIMIT 1 FOR UPDATE OF g SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  v_expires:=now()+interval '2 minutes';
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(p_claim,'notification.digest.claimed','notification_digest',v_digest,now(),
    jsonb_build_object('provider',p_provider,'expiresAt',v_expires));
  RETURN QUERY SELECT v_digest,p_claim,v_expires;
END $$;

-- The first attempt fixes the digest's items: those still unread, not
-- dismissed and still wanted by email. Retries send the same items so the
-- provider's idempotency key covers identical content. Returns at most 20
-- titles and the number left out.
CREATE FUNCTION becomuna_auth.begin_notification_digest(p_digest uuid,p_claim uuid,p_provider text)
RETURNS TABLE(attempt_id uuid,provider text,destination text,cadence text,titles text[],
  remaining integer,idempotency_key text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_digest public.notification_digests%ROWTYPE;
  v_items uuid[]; v_titles text[]; v_destination text;
  v_count integer; v_first timestamptz; v_attempt uuid; v_reason text;
BEGIN
  SELECT g.* INTO v_digest FROM public.notification_digests g WHERE g.id=p_digest FOR UPDATE;
  IF NOT FOUND OR v_digest.state<>'queued' OR NOT EXISTS (
    SELECT 1 FROM public.domain_events e WHERE e.id=p_claim
    AND e.aggregate_type='notification_digest' AND e.aggregate_id=p_digest
    AND e.event_kind='notification.digest.claimed' AND e.payload->>'provider'=p_provider
    AND (e.payload->>'expiresAt')::timestamptz>=clock_timestamp()+interval '35 seconds'
  ) THEN RETURN; END IF;
  IF EXISTS (
    SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='notification_digest'
    AND e.aggregate_id=p_digest AND e.event_kind='notification.digest.attempt_started'
    AND (e.payload->>'provider'<>p_provider OR e.payload->>'claimId'=p_claim::text)
  ) THEN RETURN; END IF;
  SELECT count(*)::integer,min(e.occurred_at) INTO v_count,v_first
  FROM public.domain_events e WHERE e.aggregate_type='notification_digest'
    AND e.aggregate_id=p_digest AND e.event_kind='notification.digest.attempt_started';
  IF v_count>0 THEN
    SELECT ARRAY(SELECT jsonb_array_elements_text(e.payload->'items')::uuid)
      INTO v_items
    FROM public.domain_events e WHERE e.aggregate_type='notification_digest'
      AND e.aggregate_id=p_digest AND e.event_kind='notification.digest.attempt_started'
    ORDER BY e.occurred_at LIMIT 1;
  ELSE
    SELECT COALESCE(array_agg(i.delivery_id ORDER BY n.created_at,n.id),'{}') INTO v_items
    FROM public.notification_digest_items i
    JOIN public.notification_deliveries d ON d.id=i.delivery_id
    JOIN public.notifications n ON n.id=d.notification_id
    WHERE i.digest_id=p_digest AND n.state='unread'
      AND becomuna_auth.notification_email_title(n.kind,n.payload) IS NOT NULL
      AND becomuna_auth.notification_email_wanted(n.person_id,n.kind,n.payload);
  END IF;
  v_destination:=becomuna_auth.notification_email_destination(v_digest.person_id);
  v_reason:=CASE
    WHEN cardinality(v_items)=0 THEN 'nothing_to_send'
    WHEN v_destination IS NULL THEN 'no_destination'
  END;
  IF v_reason IS NOT NULL THEN
    UPDATE public.notification_digests SET state='suppressed' WHERE id=p_digest;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'notification.digest.invalidated','notification_digest',p_digest,now(),
      jsonb_build_object('claimId',p_claim::text,'reason',v_reason));
    RETURN;
  END IF;
  IF v_count>=4 OR v_first<=now()-interval '20 hours' THEN
    UPDATE public.notification_digests SET state='failed' WHERE id=p_digest;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'notification.digest.invalidated','notification_digest',p_digest,now(),
      jsonb_build_object('claimId',p_claim::text,'reason','retry_exhausted'));
    RETURN;
  END IF;
  SELECT ARRAY(
    SELECT becomuna_auth.notification_email_title(n.kind,n.payload)
    FROM unnest(v_items) WITH ORDINALITY AS item(delivery_id,position)
    JOIN public.notification_deliveries d ON d.id=item.delivery_id
    JOIN public.notifications n ON n.id=d.notification_id
    ORDER BY item.position LIMIT 20) INTO v_titles;
  v_attempt:=gen_random_uuid();
  -- Commit uncertainty BEFORE releasing the content. A crash cannot requeue it.
  UPDATE public.notification_digests SET state='unconfirmed',attempted_at=now() WHERE id=p_digest;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(v_attempt,'notification.digest.attempt_started','notification_digest',p_digest,now(),
    jsonb_build_object('claimId',p_claim::text,'provider',p_provider,'attemptNo',v_count+1,
      'destination',v_destination,'items',to_jsonb(v_items)));
  RETURN QUERY SELECT v_attempt,p_provider,v_destination,v_digest.cadence,v_titles,
    greatest(cardinality(v_items)-20,0),'notification-digest/'||p_digest::text;
END $$;

CREATE FUNCTION becomuna_auth.record_notification_digest_outcome(
  p_digest uuid,p_claim uuid,p_attempt uuid,p_provider text,p_state text,p_reference text,p_retryable boolean
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_current public.notification_digests%ROWTYPE; v_started jsonb; v_prior jsonb;
  v_payload jsonb; v_retry_after timestamptz; v_first timestamptz;
BEGIN
  IF p_state IS NULL OR p_state NOT IN ('accepted','rejected','unconfirmed')
    OR p_retryable IS NULL OR (p_state='accepted' AND (p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9_-]{1,128}$'))
    OR (p_state<>'accepted' AND p_reference IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid dispatch outcome' USING ERRCODE='22023';
  END IF;
  SELECT g.* INTO v_current FROM public.notification_digests g WHERE g.id=p_digest FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT e.payload INTO v_started FROM public.domain_events e WHERE e.id=p_attempt
    AND e.aggregate_type='notification_digest' AND e.aggregate_id=p_digest
    AND e.event_kind='notification.digest.attempt_started' AND e.payload->>'claimId'=p_claim::text
    AND e.payload->>'provider'=p_provider;
  IF NOT FOUND THEN RETURN false; END IF;
  v_payload:=jsonb_build_object('attemptId',p_attempt::text,'provider',p_provider,
    'state',p_state,'reference',p_reference,'retryable',p_retryable);
  SELECT e.payload INTO v_prior FROM public.domain_events e
  WHERE e.aggregate_type='notification_digest' AND e.aggregate_id=p_digest
    AND e.event_kind='notification.digest.outcome_recorded' AND e.payload->>'attemptId'=p_attempt::text;
  IF FOUND THEN RETURN (v_prior-'retryAfter')=v_payload; END IF;
  IF p_state='accepted' THEN
    IF v_current.provider_ref IS NOT NULL AND v_current.provider_ref<>p_reference THEN RETURN false; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('notification-digest-reference/'||p_provider||'/'||p_reference,0));
    IF EXISTS (
      SELECT 1 FROM public.notification_digests g
      WHERE g.id<>p_digest AND g.provider_ref=p_reference
    ) THEN RETURN false; END IF;
    UPDATE public.notification_digests SET provider_ref=p_reference,
      state=CASE WHEN state='unconfirmed' THEN 'accepted' ELSE state END WHERE id=p_digest;
  ELSIF p_state='rejected' AND v_current.state='unconfirmed' THEN
    SELECT min(e.occurred_at) INTO v_first FROM public.domain_events e
      WHERE e.aggregate_type='notification_digest' AND e.aggregate_id=p_digest
      AND e.event_kind='notification.digest.attempt_started';
    IF p_retryable AND (v_started->>'attemptNo')::integer<4 AND v_first>now()-interval '20 hours' THEN
      v_retry_after:=now()+interval '2 minutes';
      UPDATE public.notification_digests SET state='queued' WHERE id=p_digest;
    ELSE
      UPDATE public.notification_digests SET state='failed' WHERE id=p_digest;
    END IF;
  END IF;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'notification.digest.outcome_recorded','notification_digest',p_digest,now(),
    v_payload||jsonb_build_object('retryAfter',v_retry_after));
  RETURN true;
END $$;

CREATE FUNCTION becomuna_auth.record_notification_digest_receipt(
  p_digest uuid,p_provider text,p_event text,p_reference text,p_occurred timestamptz,p_state text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $receipt$
DECLARE
  v_digest public.notification_digests%ROWTYPE;
  v_prior public.domain_events%ROWTYPE;
  v_first timestamptz; v_destination text; v_payload jsonb; v_next text;
BEGIN
  IF p_digest IS NULL OR p_provider IS NULL OR p_provider !~ '^[a-z][a-z0-9_-]{0,63}$'
    OR p_event IS NULL OR p_event !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_occurred IS NULL OR NOT isfinite(p_occurred)
    OR p_occurred>clock_timestamp()+interval '5 minutes'
    OR p_state IS NULL OR p_state NOT IN ('accepted','sent','delivered','bounced','complained','failed','suppressed') THEN
    RAISE EXCEPTION 'Invalid notification digest receipt' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('notification-digest-receipt/'||p_provider||'/'||p_event,0));
  SELECT g.* INTO v_digest FROM public.notification_digests g WHERE g.id=p_digest FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT min(e.occurred_at),(array_agg(e.payload->>'destination' ORDER BY e.occurred_at DESC))[1]
    INTO v_first,v_destination
  FROM public.domain_events e
  WHERE e.aggregate_type='notification_digest' AND e.aggregate_id=p_digest
    AND e.event_kind='notification.digest.attempt_started' AND e.payload->>'provider'=p_provider;
  v_payload:=jsonb_build_object('provider',p_provider,'eventId',p_event,
    'reference',p_reference,'state',p_state,'destination',v_destination);
  SELECT e.* INTO v_prior FROM public.domain_events e
  WHERE e.aggregate_type='notification_digest' AND e.event_kind='notification.digest.receipt_recorded'
    AND e.payload->>'provider'=p_provider AND e.payload->>'eventId'=p_event;
  IF FOUND THEN
    RETURN v_prior.aggregate_id=p_digest AND v_prior.payload=v_payload
      AND v_prior.occurred_at=p_occurred;
  END IF;
  IF v_first IS NULL OR p_occurred<v_first-interval '5 minutes'
    OR (v_digest.provider_ref IS NOT NULL AND v_digest.provider_ref<>p_reference)
    OR (v_digest.provider_ref IS NULL AND v_digest.state<>'unconfirmed') THEN
    RETURN false;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('notification-digest-reference/'||p_provider||'/'||p_reference,0));
  IF EXISTS (
    SELECT 1 FROM public.notification_digests g
    WHERE g.id<>p_digest AND g.provider_ref=p_reference
  ) THEN RETURN false; END IF;
  v_next:=CASE
    WHEN v_digest.state='complained' OR p_state='complained' THEN 'complained'
    WHEN v_digest.state='bounced' OR p_state='bounced' THEN 'bounced'
    WHEN v_digest.state='delivered' OR p_state='delivered' THEN 'delivered'
    WHEN v_digest.state='suppressed' OR p_state='suppressed' THEN 'suppressed'
    WHEN v_digest.state='failed' OR p_state='failed' THEN 'failed'
    WHEN v_digest.state='sent' OR p_state='sent' THEN 'sent'
    ELSE 'accepted' END;
  UPDATE public.notification_digests SET provider_ref=p_reference,state=v_next WHERE id=p_digest;
  INSERT INTO public.domain_events(id,created_at,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),clock_timestamp(),'notification.digest.receipt_recorded','notification_digest',
    p_digest,p_occurred,v_payload);
  RETURN true;
END $receipt$;

-- A bounce or complaint on a digest refuses the address for later
-- notification email, as one on a single notification email does. Otherwise
-- as 0110.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_destination(p_person uuid)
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
      WHERE s.channel='email' AND s.reason<>'unsubscribed'
        AND lower(btrim(s.address))=lower(btrim(pc.value)))
    AND NOT EXISTS (
      SELECT 1 FROM public.domain_events e
      WHERE ((e.aggregate_type='notification_delivery'
          AND e.event_kind='notification.delivery.receipt_recorded')
        OR (e.aggregate_type='notification_digest'
          AND e.event_kind='notification.digest.receipt_recorded'))
        AND e.payload->>'state' IN ('bounced','complained')
        AND e.payload->>'destination'=lower(btrim(pc.value)))
  ORDER BY pc.verified_at DESC,pc.id
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION becomuna_auth.notification_digest_boundary(text,time,smallint,text,timestamptz),
  becomuna_auth.notification_delivery_held_for_digest(uuid),
  becomuna_auth.my_notification_digest(),
  becomuna_auth.set_my_notification_digest(text,time,smallint,text),
  becomuna_auth.clear_my_notification_digest(),
  becomuna_auth.assemble_notification_digests(integer),
  becomuna_auth.claim_notification_digest(uuid,text),
  becomuna_auth.begin_notification_digest(uuid,uuid,text),
  becomuna_auth.record_notification_digest_outcome(uuid,uuid,uuid,text,text,text,boolean),
  becomuna_auth.record_notification_digest_receipt(uuid,text,text,text,timestamptz,text)
FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_notification_digest(),
  becomuna_auth.set_my_notification_digest(text,time,smallint,text),
  becomuna_auth.clear_my_notification_digest()
TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.assemble_notification_digests(integer),
  becomuna_auth.claim_notification_digest(uuid,text),
  becomuna_auth.begin_notification_digest(uuid,uuid,text),
  becomuna_auth.record_notification_digest_outcome(uuid,uuid,uuid,text,text,text,boolean),
  becomuna_auth.record_notification_digest_receipt(uuid,text,text,text,timestamptz,text)
TO becomuna_communications_worker;
