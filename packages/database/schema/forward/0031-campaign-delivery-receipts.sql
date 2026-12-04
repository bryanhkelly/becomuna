-- Reconcile authenticated transport receipts against the durable dispatch attempt.
-- Restrict the write boundary to the dedicated communications worker.
CREATE UNIQUE INDEX campaign_delivery_receipt_identity
  ON public.domain_events ((payload->>'provider'),(payload->>'eventId'))
  WHERE aggregate_type='campaign_delivery' AND event_kind='campaign.delivery.receipt_recorded';

CREATE FUNCTION becomuna_auth.record_campaign_delivery_receipt(
  p_delivery uuid,p_provider text,p_event text,p_reference text,
  p_occurred timestamptz,p_state text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_delivery public.campaign_deliveries%ROWTYPE;
  v_prior public.domain_events%ROWTYPE;
  v_first timestamptz; v_owner uuid; v_address text;
  v_payload jsonb; v_next text;
BEGIN
  IF p_delivery IS NULL OR p_provider IS NULL OR p_provider !~ '^[a-z][a-z0-9_-]{0,63}$'
    OR p_event IS NULL OR p_event !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_occurred IS NULL OR NOT isfinite(p_occurred)
    OR p_occurred>clock_timestamp()+interval '5 minutes'
    OR p_state IS NULL OR p_state NOT IN ('accepted','sent','delivered','bounced','complained','failed','suppressed') THEN
    RAISE EXCEPTION 'Invalid campaign delivery receipt' USING ERRCODE='22023';
  END IF;
  -- Serialize event identity across deliveries, including conflicting replays.
  PERFORM pg_advisory_xact_lock(hashtextextended('campaign-receipt/'||p_provider||'/'||p_event,0));
  v_payload:=jsonb_build_object('provider',p_provider,'eventId',p_event,
    'reference',p_reference,'state',p_state);
  SELECT e.* INTO v_prior FROM public.domain_events e
  WHERE e.aggregate_type='campaign_delivery' AND e.event_kind='campaign.delivery.receipt_recorded'
    AND e.payload->>'provider'=p_provider AND e.payload->>'eventId'=p_event;
  IF FOUND THEN
    RETURN v_prior.aggregate_id=p_delivery AND v_prior.payload=v_payload
      AND v_prior.occurred_at=p_occurred;
  END IF;
  SELECT d.* INTO v_delivery FROM public.campaign_deliveries d WHERE d.id=p_delivery FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT min(e.occurred_at) INTO v_first FROM public.domain_events e
  WHERE e.aggregate_type='campaign_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='campaign.delivery.attempt_started' AND e.payload->>'provider'=p_provider;
  IF v_first IS NULL OR p_occurred<v_first-interval '5 minutes'
    OR (v_delivery.provider_ref IS NOT NULL AND v_delivery.provider_ref<>p_reference)
    OR (v_delivery.provider_ref IS NULL AND v_delivery.state<>'unconfirmed') THEN
    RETURN false;
  END IF;
  -- A signed correlation tag may recover an uncertain submission. It may not
  -- attach a receipt to a different delivery already bound to that reference.
  PERFORM pg_advisory_xact_lock(hashtextextended('campaign-reference/'||p_provider||'/'||p_reference,0));
  IF EXISTS (
    SELECT 1 FROM public.campaign_deliveries d
    JOIN public.domain_events e ON e.aggregate_type='campaign_delivery' AND e.aggregate_id=d.id
      AND e.event_kind='campaign.delivery.attempt_started' AND e.payload->>'provider'=p_provider
    WHERE d.id<>p_delivery AND d.provider_ref=p_reference
  ) THEN RETURN false; END IF;

  -- Keep every authentic event, even when a late weaker receipt cannot
  -- downgrade the projection. A complaint or bounce overrides delivery.
  v_next:=CASE
    WHEN v_delivery.state='complained' OR p_state='complained' THEN 'complained'
    WHEN v_delivery.state='bounced' OR p_state='bounced' THEN 'bounced'
    WHEN v_delivery.state='delivered' OR p_state='delivered' THEN 'delivered'
    WHEN v_delivery.state='suppressed' OR p_state='suppressed' THEN 'suppressed'
    WHEN v_delivery.state='failed' OR p_state='failed' THEN 'failed'
    WHEN v_delivery.state='sent' OR p_state='sent' THEN 'sent'
    ELSE 'accepted' END;
  UPDATE public.campaign_deliveries SET provider_ref=p_reference,state=v_next WHERE id=p_delivery;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'campaign.delivery.receipt_recorded','campaign_delivery',p_delivery,p_occurred,v_payload);
  IF p_state IN ('bounced','complained','suppressed') THEN
    SELECT c.owner_id,r.normalized_destination INTO v_owner,v_address
    FROM public.campaign_recipients r JOIN public.campaigns c ON c.id=r.campaign_id
    WHERE r.id=v_delivery.recipient_id;
    INSERT INTO public.contact_suppressions(id,organization_id,channel,address,reason,recorded_at)
    VALUES(gen_random_uuid(),v_owner,'email',v_address,'provider_'||p_state,now())
    ON CONFLICT (organization_id,channel,address) DO NOTHING;
  END IF;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.record_campaign_delivery_receipt(uuid,text,text,text,timestamptz,text) FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_campaign_delivery_receipt(uuid,text,text,text,timestamptz,text) TO becomuna_communications_worker;
