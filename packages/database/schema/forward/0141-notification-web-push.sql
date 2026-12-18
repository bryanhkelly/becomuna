-- WS-COMMUNICATIONS web push (migration 0141-notification-web-push).
-- Applied after 0140-class-announcements-and-alerts.
--
-- Standard web push (RFC 8030) with VAPID (RFC 8292): a person's browser
-- registers a push subscription; the communications worker encrypts each
-- message for it (RFC 8291) and posts it to the browser's push service.
-- There is no third-party push service.
--
-- Push follows the notification channel standard:
--   security and emergency: always pushed, never held for quiet hours;
--   action_required: pushed unless the person turns push off for 'alerts';
--   activity: pushed unless turned off for its category; at most three in
--     ten minutes, later ones stay in the app;
--   transactional: never pushed.
-- A push carries the stored notification title only and links into the app.
-- Repeats are collapsed by tagging each push with its notification id.
--
-- Escalation: while a push for a needs-attention notification is queued or
-- was sent, its email waits fifteen minutes; reading it in the app first
-- skips the email (begin_notification_delivery already skips read
-- needs-attention email).

CREATE TABLE public.notification_push_subscriptions (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  last_success_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT notification_push_subscriptions_endpoint_check CHECK (
    endpoint ~ '^https://[^[:space:]]+$' AND char_length(endpoint) <= 2048),
  CONSTRAINT notification_push_subscriptions_keys_check CHECK (
    p256dh ~ '^[A-Za-z0-9_-]{80,100}={0,2}$' AND auth ~ '^[A-Za-z0-9_-]{16,32}={0,2}$'),
  CONSTRAINT notification_push_subscriptions_user_agent_check CHECK (
    user_agent IS NULL OR char_length(user_agent) <= 300)
);
CREATE UNIQUE INDEX notification_push_subscriptions_active_endpoint
  ON public.notification_push_subscriptions (endpoint) WHERE (revoked_at IS NULL);
CREATE INDEX notification_push_subscriptions_person_id_idx
  ON public.notification_push_subscriptions (person_id);
REVOKE ALL ON public.notification_push_subscriptions FROM PUBLIC, becomuna_app;

-- Push choices use the existing channel choices with channel 'push'.
CREATE OR REPLACE FUNCTION becomuna_auth.set_channel_choice(
  p_session uuid,
  p_digest text,
  p_choice uuid,
  p_channel text,
  p_purpose text,
  p_state text
) RETURNS TABLE (
  id uuid,
  channel text,
  purpose text,
  state text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing communication_preferences%ROWTYPE;
  cleaned_purpose text;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  cleaned_purpose := btrim(p_purpose);
  IF p_choice IS NULL OR p_channel NOT IN ('email', 'phone', 'mail', 'push')
     OR cleaned_purpose IS NULL OR cleaned_purpose = '' OR char_length(cleaned_purpose) > 80
     OR p_state NOT IN ('opted_in', 'opted_out') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM communication_preferences WHERE communication_preferences.id = p_choice;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM actor_id OR existing.channel IS DISTINCT FROM p_channel
       OR existing.purpose IS DISTINCT FROM cleaned_purpose THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    UPDATE communication_preferences
       SET state = p_state
     WHERE communication_preferences.id = p_choice
       AND communication_preferences.state IS DISTINCT FROM p_state;
  ELSE
    IF EXISTS (
      SELECT 1 FROM communication_preferences preference
      WHERE preference.person_id = actor_id
        AND preference.channel = p_channel
        AND preference.purpose = cleaned_purpose
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    INSERT INTO communication_preferences (id, person_id, channel, purpose, state)
    VALUES (p_choice, actor_id, p_channel, cleaned_purpose, p_state);
  END IF;
  id := p_choice;
  channel := p_channel;
  purpose := cleaned_purpose;
  state := p_state;
  RETURN NEXT;
END $$;

-- ---------------------------------------------------------------------------
-- The person's own subscriptions
-- ---------------------------------------------------------------------------

-- Registers this browser for the actor. An endpoint belongs to one active
-- subscription; re-registering it (for example after another person signed
-- in on the same browser) moves it to the actor. A person keeps at most ten
-- browsers; the least recently registered beyond that is removed.
CREATE FUNCTION becomuna_auth.save_my_push_subscription(
  p_session uuid,p_digest text,p_subscription uuid,p_endpoint text,
  p_p256dh text,p_auth text,p_user_agent text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; prior notification_push_subscriptions%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_subscription IS NULL OR p_endpoint IS NULL OR p_p256dh IS NULL OR p_auth IS NULL THEN
    RAISE EXCEPTION 'invalid push subscription' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO prior FROM notification_push_subscriptions
  WHERE endpoint=p_endpoint AND revoked_at IS NULL FOR UPDATE;
  IF prior.id IS NOT NULL AND prior.person_id=actor_id
     AND prior.p256dh=p_p256dh AND prior.auth=p_auth THEN
    RETURN prior.id;
  END IF;
  IF prior.id IS NOT NULL THEN
    UPDATE notification_push_subscriptions SET revoked_at=now() WHERE id=prior.id;
  END IF;
  IF EXISTS (SELECT 1 FROM notification_push_subscriptions WHERE id=p_subscription) THEN
    RAISE EXCEPTION 'push subscription replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  INSERT INTO notification_push_subscriptions(id,person_id,endpoint,p256dh,auth,user_agent)
  VALUES(p_subscription,actor_id,p_endpoint,p_p256dh,p_auth,
    NULLIF(left(btrim(p_user_agent),300),''));
  UPDATE notification_push_subscriptions SET revoked_at=now()
  WHERE id IN (
    SELECT s.id FROM notification_push_subscriptions s
    WHERE s.person_id=actor_id AND s.revoked_at IS NULL
    ORDER BY s.created_at DESC,s.id OFFSET 10);
  RETURN p_subscription;
END $$;

-- Removes this browser for the actor. Removing an unknown or already removed
-- endpoint changes nothing.
CREATE FUNCTION becomuna_auth.remove_my_push_subscription(
  p_session uuid,p_digest text,p_endpoint text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; n integer;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  UPDATE notification_push_subscriptions SET revoked_at=now()
  WHERE endpoint=p_endpoint AND person_id=actor_id AND revoked_at IS NULL;
  GET DIAGNOSTICS n=ROW_COUNT;
  RETURN n>0;
END $$;

CREATE FUNCTION becomuna_auth.my_push_subscriptions()
RETURNS TABLE(subscription_id uuid,endpoint text,user_agent text,created_at timestamptz,last_success_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT s.id,s.endpoint,s.user_agent,s.created_at,s.last_success_at
  FROM public.notification_push_subscriptions s
  WHERE s.person_id=becomuna_auth.actor() AND s.revoked_at IS NULL
  ORDER BY s.created_at DESC,s.id
$$;

-- ---------------------------------------------------------------------------
-- Which notifications are pushed
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.notification_push_wanted(p_person uuid,p_kind text,p_payload jsonb)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE becomuna_auth.notification_class(p_kind,p_payload)
    WHEN 'security' THEN true
    WHEN 'emergency' THEN true
    WHEN 'action_required' THEN NOT EXISTS (
      SELECT 1 FROM public.communication_preferences cp
      WHERE cp.person_id=p_person AND cp.channel='push'
        AND cp.purpose='alerts' AND cp.state='opted_out')
    WHEN 'activity' THEN NOT EXISTS (
      SELECT 1 FROM public.communication_preferences cp
      WHERE cp.person_id=p_person AND cp.channel='push'
        AND cp.purpose=becomuna_auth.notification_email_purpose(p_kind,p_payload)
        AND cp.state='opted_out')
    ELSE false
  END
$$;

CREATE FUNCTION becomuna_auth.enqueue_notification_push()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.state<>'unread'
     OR becomuna_auth.notification_email_title(NEW.kind,NEW.payload) IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.notification_push_subscriptions s
       WHERE s.person_id=NEW.person_id AND s.revoked_at IS NULL)
     OR NOT becomuna_auth.notification_push_wanted(NEW.person_id,NEW.kind,NEW.payload) THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.notification_deliveries(id,notification_id,channel,provider_ref,state,attempted_at)
  VALUES(md5('notification-push:'||NEW.id::text)::uuid,NEW.id,'push',NULL,'queued',now())
  ON CONFLICT(id) DO NOTHING;
  RETURN NEW;
END $$;

CREATE TRIGGER notifications_enqueue_push AFTER INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.enqueue_notification_push();

-- ---------------------------------------------------------------------------
-- Worker
-- ---------------------------------------------------------------------------

-- Leases one queued push for two minutes. Pushes other than security and
-- emergency wait for the end of the person's quiet hours.
CREATE FUNCTION becomuna_auth.claim_notification_push(p_claim uuid)
RETURNS TABLE(delivery_id uuid,claim_id uuid,expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_delivery uuid; v_expires timestamptz;
BEGIN
  IF p_claim IS NULL THEN
    RAISE EXCEPTION 'Invalid dispatch claim' USING ERRCODE='22023';
  END IF;
  SELECT d.id INTO v_delivery FROM public.notification_deliveries d
  JOIN public.notifications n ON n.id=d.notification_id
  WHERE d.state='queued' AND d.channel='push'
    AND NOT EXISTS (
      SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='notification_delivery'
      AND e.aggregate_id=d.id AND (
        -- A lease ends when it expires or its outcome is recorded.
        (e.event_kind='notification.push.claimed' AND (e.payload->>'expiresAt')::timestamptz>now()
          AND NOT EXISTS (SELECT 1 FROM public.domain_events o
            WHERE o.event_kind='notification.push.outcome_recorded' AND o.aggregate_id=d.id
              AND o.payload->>'claimId'=e.id::text))
        OR (e.event_kind='notification.push.outcome_recorded' AND (e.payload->>'retryAfter')::timestamptz>now())))
    AND (COALESCE(becomuna_auth.notification_class(n.kind,n.payload),'activity') IN ('security','emergency')
      OR NOT becomuna_auth.in_quiet_hours(n.person_id,now()))
  ORDER BY d.created_at,d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  v_expires:=now()+interval '2 minutes';
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(p_claim,'notification.push.claimed','notification_delivery',v_delivery,now(),
    jsonb_build_object('expiresAt',v_expires));
  RETURN QUERY SELECT v_delivery,p_claim,v_expires;
END $$;

CREATE FUNCTION becomuna_auth.require_notification_push_claim(p_delivery uuid,p_claim uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM domain_events e
    WHERE e.id=p_claim AND e.event_kind='notification.push.claimed'
      AND e.aggregate_type='notification_delivery' AND e.aggregate_id=p_delivery
      AND (e.payload->>'expiresAt')::timestamptz>now()) THEN
    RAISE EXCEPTION 'push claim is not current' USING ERRCODE='serialization_failure';
  END IF;
END $$;

-- The message for a leased push and the subscriptions to send it to. A push
-- that is no longer wanted is closed instead and returns no row:
--   read or archived in the app (security and emergency are still sent);
--   older than its time to live;
--   a fourth update push in ten minutes;
--   no active subscription.
CREATE FUNCTION becomuna_auth.notification_push_message(p_delivery uuid,p_claim uuid)
RETURNS TABLE(notification_id uuid,kind text,payload jsonb,message_class text,title text,
  urgency text,ttl_seconds integer,subscriptions jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE d notification_deliveries%ROWTYPE; n notifications%ROWTYPE; v_class text;
  v_ttl integer; v_reason text; v_subs jsonb;
BEGIN
  PERFORM becomuna_auth.require_notification_push_claim(p_delivery,p_claim);
  SELECT * INTO d FROM notification_deliveries WHERE id=p_delivery AND channel='push' FOR UPDATE;
  IF NOT FOUND OR d.state<>'queued' THEN RETURN; END IF;
  SELECT * INTO n FROM notifications WHERE id=d.notification_id;
  v_class:=COALESCE(becomuna_auth.notification_class(n.kind,n.payload),'activity');
  v_ttl:=CASE WHEN v_class IN ('security','emergency') THEN 86400 ELSE 14400 END;
  SELECT jsonb_agg(jsonb_build_object('subscriptionId',s.id,'endpoint',s.endpoint,
      'p256dh',s.p256dh,'auth',s.auth) ORDER BY s.created_at,s.id)
    INTO v_subs FROM notification_push_subscriptions s
    WHERE s.person_id=n.person_id AND s.revoked_at IS NULL;
  v_reason:=CASE
    WHEN n.state<>'unread' AND v_class NOT IN ('security','emergency') THEN 'read_in_app'
    WHEN d.created_at<now()-make_interval(secs=>v_ttl) THEN 'expired'
    WHEN v_class='activity' AND (
      SELECT count(*) FROM notification_deliveries o
      JOIN notifications on2 ON on2.id=o.notification_id
      WHERE o.channel='push' AND o.state='sent' AND on2.person_id=n.person_id
        AND o.attempted_at>now()-interval '10 minutes')>=3 THEN 'rate_limited'
    WHEN v_subs IS NULL THEN 'no_subscription'
  END;
  IF v_reason IS NOT NULL THEN
    UPDATE notification_deliveries SET state=CASE WHEN v_reason='expired' THEN 'failed' ELSE 'suppressed' END,
      attempted_at=now() WHERE id=p_delivery;
    INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'notification.push.closed','notification_delivery',p_delivery,now(),
      jsonb_build_object('reason',v_reason));
    RETURN;
  END IF;
  RETURN QUERY SELECT n.id,n.kind,n.payload,v_class,
    becomuna_auth.notification_email_title(n.kind,n.payload),
    CASE v_class WHEN 'security' THEN 'high' WHEN 'emergency' THEN 'high'
      WHEN 'action_required' THEN 'normal' ELSE 'low' END,
    v_ttl,v_subs;
END $$;

-- Records what each push service said. A subscription the service reports
-- gone (404 or 410) is removed. Any accepted push marks the delivery sent;
-- otherwise it is retried after 1, 4 and 9 minutes and then fails.
CREATE FUNCTION becomuna_auth.record_notification_push_outcome(
  p_delivery uuid,p_claim uuid,p_results jsonb
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE d notification_deliveries%ROWTYPE; r jsonb; v_accepted integer:=0; v_attempts integer;
  v_state text; v_retry timestamptz;
BEGIN
  PERFORM becomuna_auth.require_notification_push_claim(p_delivery,p_claim);
  IF p_results IS NULL OR jsonb_typeof(p_results)<>'array' OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_results) x
    WHERE jsonb_typeof(x)<>'object' OR x->>'outcome' IS NULL
      OR x->>'outcome' NOT IN ('accepted','gone','failed')
      OR x->>'subscriptionId' !~ '^[0-9a-fA-F-]{36}$') THEN
    RAISE EXCEPTION 'invalid push outcome' USING ERRCODE='22023';
  END IF;
  SELECT * INTO d FROM notification_deliveries WHERE id=p_delivery AND channel='push' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown push delivery' USING ERRCODE='no_data_found'; END IF;
  IF EXISTS (SELECT 1 FROM domain_events e WHERE e.event_kind='notification.push.outcome_recorded'
    AND e.aggregate_id=p_delivery AND e.payload->>'claimId'=p_claim::text) THEN
    RETURN d.state;
  END IF;
  FOR r IN SELECT * FROM jsonb_array_elements(p_results) LOOP
    IF r->>'outcome'='accepted' THEN
      v_accepted:=v_accepted+1;
      UPDATE notification_push_subscriptions SET last_success_at=now()
      WHERE id=(r->>'subscriptionId')::uuid;
    ELSIF r->>'outcome'='gone' THEN
      UPDATE notification_push_subscriptions SET revoked_at=now()
      WHERE id=(r->>'subscriptionId')::uuid AND revoked_at IS NULL;
    END IF;
  END LOOP;
  SELECT count(*)+1 INTO v_attempts FROM domain_events e
  WHERE e.event_kind='notification.push.outcome_recorded' AND e.aggregate_id=p_delivery;
  IF v_accepted>0 THEN
    v_state:='sent';
  ELSIF v_attempts>=4 OR NOT EXISTS (
    SELECT 1 FROM notification_push_subscriptions s JOIN notifications n ON n.person_id=s.person_id
    WHERE n.id=d.notification_id AND s.revoked_at IS NULL) THEN
    v_state:='failed';
  ELSE
    v_state:='queued';
    v_retry:=now()+make_interval(mins=>v_attempts*v_attempts);
  END IF;
  UPDATE notification_deliveries SET state=v_state,attempted_at=now() WHERE id=p_delivery;
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'notification.push.outcome_recorded','notification_delivery',p_delivery,now(),
    jsonb_build_object('claimId',p_claim,'state',v_state,'accepted',v_accepted,
      'attempt',v_attempts,'retryAfter',v_retry,'results',(
        SELECT jsonb_agg(jsonb_build_object('subscriptionId',x->>'subscriptionId',
          'outcome',x->>'outcome','status',x->'status')) FROM jsonb_array_elements(p_results) x)));
  RETURN v_state;
END $$;

-- ---------------------------------------------------------------------------
-- Escalation: needs-attention email waits for the push
-- ---------------------------------------------------------------------------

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
    -- Needs-attention email waits fifteen minutes behind its push, so
    -- reading the push first skips the email.
    AND NOT EXISTS (
      SELECT 1 FROM public.notifications n
      JOIN public.notification_deliveries p ON p.notification_id=n.id AND p.channel='push'
        AND p.state IN ('queued','sent')
      WHERE n.id=d.notification_id AND d.created_at>now()-interval '15 minutes'
        AND becomuna_auth.notification_class(n.kind,n.payload)='action_required'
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

REVOKE ALL ON FUNCTION becomuna_auth.save_my_push_subscription(uuid,text,uuid,text,text,text,text),
  becomuna_auth.remove_my_push_subscription(uuid,text,text),
  becomuna_auth.my_push_subscriptions(),
  becomuna_auth.notification_push_wanted(uuid,text,jsonb),
  becomuna_auth.enqueue_notification_push(),
  becomuna_auth.claim_notification_push(uuid),
  becomuna_auth.require_notification_push_claim(uuid,uuid),
  becomuna_auth.notification_push_message(uuid,uuid),
  becomuna_auth.record_notification_push_outcome(uuid,uuid,jsonb)
  FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.save_my_push_subscription(uuid,text,uuid,text,text,text,text),
  becomuna_auth.remove_my_push_subscription(uuid,text,text),
  becomuna_auth.my_push_subscriptions()
  TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_notification_push(uuid),
  becomuna_auth.notification_push_message(uuid,uuid),
  becomuna_auth.record_notification_push_outcome(uuid,uuid,jsonb)
  TO becomuna_communications_worker;
