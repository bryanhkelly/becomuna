-- Durable campaign dispatch using the existing delivery and transactional event records.
-- No provider calls, scheduler activation, or ordinary API authority.
ALTER TABLE public.campaign_deliveries DROP CONSTRAINT campaign_deliveries_state_allowed;
ALTER TABLE public.campaign_deliveries ADD CONSTRAINT campaign_deliveries_state_allowed
  CHECK (state IN ('queued', 'sent', 'delivered', 'failed', 'suppressed', 'bounced', 'accepted', 'unconfirmed', 'complained'));

CREATE INDEX IF NOT EXISTS campaign_dispatch_event_lookup
  ON public.domain_events(aggregate_id,event_kind,occurred_at)
  WHERE aggregate_type='campaign_delivery';

CREATE FUNCTION becomuna_auth.claim_campaign_delivery(p_claim uuid,p_provider text)
RETURNS TABLE(delivery_id uuid,claim_id uuid,expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_delivery uuid; v_expires timestamptz;
BEGIN
  IF p_claim IS NULL OR p_provider IS NULL OR p_provider !~ '^[a-z][a-z0-9_-]{0,63}$' THEN
    RAISE EXCEPTION 'Invalid dispatch claim' USING ERRCODE='22023';
  END IF;
  SELECT d.id INTO v_delivery FROM public.campaign_deliveries d
  JOIN public.campaign_recipients r ON r.id=d.recipient_id
  JOIN public.campaigns c ON c.id=r.campaign_id
  WHERE d.state='queued' AND c.scheduled_at<=now()
    AND EXISTS (SELECT 1 FROM public.campaign_message_versions m WHERE m.campaign_id=c.id AND m.published_at IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='campaign_delivery'
      AND e.aggregate_id=d.id AND (
        (e.event_kind='campaign.delivery.claimed' AND (e.payload->>'expiresAt')::timestamptz>now())
        OR (e.event_kind='campaign.delivery.outcome_recorded' AND (e.payload->>'retryAfter')::timestamptz>now())
        OR (e.event_kind='campaign.delivery.attempt_started' AND e.payload->>'provider'<>p_provider)
      )
    )
  ORDER BY d.created_at,d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  v_expires:=now()+interval '2 minutes';
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(p_claim,'campaign.delivery.claimed','campaign_delivery',v_delivery,now(),
    jsonb_build_object('provider',p_provider,'expiresAt',v_expires));
  RETURN QUERY SELECT v_delivery,p_claim,v_expires;
END $$;

CREATE FUNCTION becomuna_auth.begin_campaign_delivery(p_delivery uuid,p_claim uuid,p_provider text)
RETURNS TABLE(attempt_id uuid,provider text,sender text,destination text,subject text,body_text text,idempotency_key text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_campaign uuid; v_recipient uuid; v_owner uuid; v_attempt uuid;
  v_count integer; v_first timestamptz; v_sender text; v_destination text;
  v_subject text; v_body text; v_state text;
BEGIN
  SELECT c.id,r.id,c.owner_id INTO v_campaign,v_recipient,v_owner
  FROM public.campaign_deliveries d JOIN public.campaign_recipients r ON r.id=d.recipient_id
  JOIN public.campaigns c ON c.id=r.campaign_id WHERE d.id=p_delivery;
  IF NOT FOUND THEN RETURN; END IF;
  -- Same campaign/recipient lock order as the existing preparation command.
  PERFORM 1 FROM public.campaigns WHERE id=v_campaign FOR UPDATE;
  PERFORM 1 FROM public.campaign_recipients WHERE id=v_recipient FOR UPDATE;
  SELECT d.state INTO v_state FROM public.campaign_deliveries d WHERE d.id=p_delivery FOR UPDATE;
  IF v_state IS DISTINCT FROM 'queued' OR NOT EXISTS (
    SELECT 1 FROM public.domain_events e WHERE e.id=p_claim
    AND e.aggregate_type='campaign_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='campaign.delivery.claimed' AND e.payload->>'provider'=p_provider
    AND (e.payload->>'expiresAt')::timestamptz>=clock_timestamp()+interval '35 seconds'
  ) THEN RETURN; END IF;
  IF EXISTS (
    SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='campaign_delivery'
    AND e.aggregate_id=p_delivery AND e.event_kind='campaign.delivery.attempt_started'
    AND (e.payload->>'provider'<>p_provider OR e.payload->>'claimId'=p_claim::text)
  ) THEN RETURN; END IF;
  SELECT count(*)::integer,min(e.occurred_at) INTO v_count,v_first
  FROM public.domain_events e WHERE e.aggregate_type='campaign_delivery'
    AND e.aggregate_id=p_delivery AND e.event_kind='campaign.delivery.attempt_started';
  SELECT s.address,r.normalized_destination,m.subject,m.body_text
  INTO v_sender,v_destination,v_subject,v_body
  FROM public.campaigns c JOIN public.sender_identities s ON s.id=c.sender_id
  JOIN public.campaign_recipients r ON r.campaign_id=c.id AND r.id=v_recipient
  JOIN public.campaign_message_versions m ON m.campaign_id=c.id AND m.published_at IS NOT NULL
  WHERE c.id=v_campaign;
  IF NOT FOUND OR NOT becomuna_auth.campaign_sender_is_eligible(v_owner,v_campaign)
    OR NOT becomuna_auth.campaign_recipient_is_eligible(v_owner,v_campaign,v_recipient)
    OR v_destination LIKE '%.demo' THEN
    UPDATE public.campaign_deliveries SET state='suppressed' WHERE id=p_delivery;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'campaign.delivery.invalidated','campaign_delivery',p_delivery,now(),
      jsonb_build_object('claimId',p_claim::text,'reason','execution_eligibility'));
    RETURN;
  END IF;
  IF v_count>=4 OR v_first<=now()-interval '20 hours' THEN
    UPDATE public.campaign_deliveries SET state='failed' WHERE id=p_delivery;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'campaign.delivery.invalidated','campaign_delivery',p_delivery,now(),
      jsonb_build_object('claimId',p_claim::text,'reason','retry_exhausted'));
    RETURN;
  END IF;
  v_attempt:=gen_random_uuid();
  -- Commit uncertainty BEFORE releasing the content. A crash cannot requeue it.
  UPDATE public.campaign_deliveries SET state='unconfirmed',attempted_at=now() WHERE id=p_delivery;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(v_attempt,'campaign.delivery.attempt_started','campaign_delivery',p_delivery,now(),
    jsonb_build_object('claimId',p_claim::text,'provider',p_provider,'attemptNo',v_count+1));
  RETURN QUERY SELECT v_attempt,p_provider,v_sender,v_destination,v_subject,v_body,'campaign/'||p_delivery::text;
END $$;

CREATE FUNCTION becomuna_auth.record_campaign_delivery_outcome(
  p_delivery uuid,p_claim uuid,p_attempt uuid,p_provider text,p_state text,p_reference text,p_retryable boolean
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_current public.campaign_deliveries%ROWTYPE; v_started jsonb; v_prior jsonb;
  v_payload jsonb; v_retry_after timestamptz; v_first timestamptz;
BEGIN
  IF p_state IS NULL OR p_state NOT IN ('accepted','rejected','unconfirmed')
    OR p_retryable IS NULL OR (p_state='accepted' AND (p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9_-]{1,128}$'))
    OR (p_state<>'accepted' AND p_reference IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid dispatch outcome' USING ERRCODE='22023';
  END IF;
  SELECT d.* INTO v_current FROM public.campaign_deliveries d WHERE d.id=p_delivery FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT e.payload INTO v_started FROM public.domain_events e WHERE e.id=p_attempt
    AND e.aggregate_type='campaign_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='campaign.delivery.attempt_started' AND e.payload->>'claimId'=p_claim::text
    AND e.payload->>'provider'=p_provider;
  IF NOT FOUND THEN RETURN false; END IF;
  v_payload:=jsonb_build_object('attemptId',p_attempt::text,'provider',p_provider,
    'state',p_state,'reference',p_reference,'retryable',p_retryable);
  SELECT e.payload INTO v_prior FROM public.domain_events e
  WHERE e.aggregate_type='campaign_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='campaign.delivery.outcome_recorded' AND e.payload->>'attemptId'=p_attempt::text;
  IF FOUND THEN RETURN (v_prior-'retryAfter')=v_payload; END IF;
  IF p_state='accepted' THEN
    IF v_current.provider_ref IS NOT NULL AND v_current.provider_ref<>p_reference THEN RETURN false; END IF;
    UPDATE public.campaign_deliveries SET provider_ref=p_reference,
      state=CASE WHEN state='unconfirmed' THEN 'accepted' ELSE state END WHERE id=p_delivery;
  ELSIF p_state='rejected' AND v_current.state='unconfirmed' THEN
    SELECT min(e.occurred_at) INTO v_first FROM public.domain_events e
      WHERE e.aggregate_type='campaign_delivery' AND e.aggregate_id=p_delivery
      AND e.event_kind='campaign.delivery.attempt_started';
    IF p_retryable AND (v_started->>'attemptNo')::integer<4 AND v_first>now()-interval '20 hours' THEN
      v_retry_after:=now()+interval '2 minutes';
      UPDATE public.campaign_deliveries SET state='queued' WHERE id=p_delivery;
    ELSE
      UPDATE public.campaign_deliveries SET state='failed' WHERE id=p_delivery;
    END IF;
  END IF;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'campaign.delivery.outcome_recorded','campaign_delivery',p_delivery,now(),
    v_payload||jsonb_build_object('retryAfter',v_retry_after));
  RETURN true;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_communications_worker') THEN
    CREATE ROLE becomuna_communications_worker NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_communications_worker'
    AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit))
    OR pg_has_role('becomuna_app','becomuna_communications_worker','MEMBER')
    OR pg_has_role('becomuna_communications_worker','becomuna_app','MEMBER')
    OR EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname='becomuna_api_runtime'
      AND pg_has_role(r.oid,'becomuna_communications_worker','MEMBER')) THEN
    RAISE EXCEPTION 'unsafe communications worker role';
  END IF;
END $$;
GRANT USAGE ON SCHEMA becomuna_auth TO becomuna_communications_worker;
REVOKE ALL ON FUNCTION becomuna_auth.claim_campaign_delivery(uuid,text) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.begin_campaign_delivery(uuid,uuid,text) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.record_campaign_delivery_outcome(uuid,uuid,uuid,text,text,text,boolean) FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_campaign_delivery(uuid,text) TO becomuna_communications_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.begin_campaign_delivery(uuid,uuid,text) TO becomuna_communications_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_campaign_delivery_outcome(uuid,uuid,uuid,text,text,text,boolean) TO becomuna_communications_worker;

-- Replay returns the original intent decision, not the later transport state.
CREATE OR REPLACE FUNCTION becomuna_auth.prepare_campaign_delivery_intent(
  p_organization uuid, p_campaign uuid,
  p_recipient uuid, p_delivery uuid
) RETURNS TABLE (delivery_id uuid, delivery_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_campaign public.campaigns%ROWTYPE;
  v_recipient public.campaign_recipients%ROWTYPE;
  v_sender_ok boolean;
  v_eligible boolean;
  v_current public.campaign_deliveries%ROWTYPE;
  v_state text;
  v_reason text;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_organization, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Campaign unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT c.* INTO v_campaign FROM public.campaigns c
  WHERE c.id=p_campaign AND c.owner_id=p_organization
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Campaign unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_campaign.state <> 'scheduled'
     OR v_campaign.scheduled_at IS NULL
     OR v_campaign.scheduled_at > now() THEN
    RAISE EXCEPTION 'Campaign is not due for preparation'
      USING ERRCODE = '23514';
  END IF;
  SELECT r.* INTO v_recipient FROM public.campaign_recipients r
  WHERE r.id=p_recipient AND r.campaign_id=p_campaign FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Campaign recipient unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT d.* INTO v_current FROM public.campaign_deliveries d
  WHERE d.recipient_id=p_recipient ORDER BY d.created_at,d.id LIMIT 1;
  IF FOUND THEN
    IF v_current.id IS DISTINCT FROM p_delivery THEN
      RAISE EXCEPTION 'Delivery intent replay conflict' USING ERRCODE = '23505';
    END IF;
    SELECT e.payload->>'state' INTO v_state FROM public.domain_events e
    WHERE e.aggregate_type='campaign_recipient' AND e.aggregate_id=p_recipient
      AND e.event_kind='campaign.delivery.intent_recorded' AND e.payload->>'deliveryId'=p_delivery::text;
    IF v_state IS NULL OR v_state NOT IN ('queued','suppressed') THEN
      RAISE EXCEPTION 'Delivery intent evidence unavailable' USING ERRCODE='23514';
    END IF;
    RETURN QUERY SELECT v_current.id, v_state;
    RETURN;
  END IF;
  SELECT becomuna_auth.campaign_sender_is_eligible(p_organization,p_campaign)
    INTO v_sender_ok;
  SELECT becomuna_auth.campaign_recipient_is_eligible(p_organization,p_campaign,p_recipient)
    INTO v_eligible;
  v_state := CASE WHEN v_sender_ok AND v_eligible
                  THEN 'queued' ELSE 'suppressed' END;
  v_reason := CASE WHEN NOT v_sender_ok THEN 'sender_unverified'
                   WHEN NOT v_eligible THEN 'recipient_not_eligible'
                   ELSE 'eligible_at_preparation' END;
  INSERT INTO public.campaign_deliveries (
    id, recipient_id, provider_ref, state, attempted_at
  ) VALUES (
    p_delivery, p_recipient, NULL, v_state, now()
  );
  INSERT INTO public.domain_events (
    id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
  ) VALUES (
    gen_random_uuid(), 'campaign.delivery.intent_recorded',
    'campaign_recipient', p_recipient, now(),
    jsonb_build_object(
      'deliveryId',p_delivery::text,
      'campaignId',p_campaign::text,
      'state',v_state,
      'decision',v_reason,
      'providerAccepted',false
    )
  );
  RETURN QUERY SELECT p_delivery, v_state;
END;
$$;
