-- Unallocated Phase 04B candidate. Existing campaign events are authoritative.
-- No provider traffic, no new engagement facts and no inferred delivery timestamps.
CREATE FUNCTION becomuna_auth.protect_campaign_evidence() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $guard$
BEGIN
 IF OLD.event_kind LIKE 'campaign.delivery.%' OR OLD.event_kind='campaign.scheduled' THEN
  IF TG_OP='DELETE' THEN
   RAISE EXCEPTION 'campaign evidence is append only' USING ERRCODE='check_violation';
  END IF;
  IF (to_jsonb(NEW)-'published_at') IS DISTINCT FROM (to_jsonb(OLD)-'published_at') THEN
   RAISE EXCEPTION 'campaign evidence is append only' USING ERRCODE='check_violation';
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION becomuna_auth.protect_campaign_evidence() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE TRIGGER campaign_event_evidence_immutable BEFORE UPDATE OR DELETE ON public.domain_events FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_campaign_evidence();
CREATE UNIQUE INDEX closure_campaign_provider_receipt_key
 ON public.domain_events ((payload->>'provider'),(payload->>'eventId'))
 WHERE aggregate_type='campaign_delivery' AND event_kind='campaign.delivery.receipt_recorded';
CREATE VIEW becomuna_auth.campaign_delivery_evidence AS
 SELECT d.id AS delivery_id,r.id AS recipient_id,c.id AS campaign_id,c.owner_id,
 d.state AS current_state,
 intent.prepared_at,
 evidence.first_attempt_at,evidence.last_attempt_at,coalesce(evidence.attempt_count,0) AS attempt_count,
 evidence.first_delivered_occurred_at,evidence.first_delivered_recorded_at,
 evidence.last_receipt_occurred_at,evidence.last_receipt_recorded_at,
 (d.state='delivered' AND evidence.first_delivered_occurred_at IS NOT NULL) AS confirmed_current_delivery,
 (evidence.first_delivered_occurred_at IS NOT NULL) AS has_delivery_receipt
 FROM public.campaign_deliveries d
 JOIN public.campaign_recipients r ON r.id=d.recipient_id
 JOIN public.campaigns c ON c.id=r.campaign_id
 LEFT JOIN LATERAL (
  SELECT min(e.occurred_at) AS prepared_at FROM public.domain_events e
  WHERE e.aggregate_type='campaign_recipient' AND e.aggregate_id=r.id
  AND e.event_kind='campaign.delivery.intent_recorded' AND e.payload->>'deliveryId'=d.id::text
 ) intent ON true
 LEFT JOIN LATERAL (
  SELECT min(e.occurred_at) FILTER(WHERE e.event_kind='campaign.delivery.attempt_started') AS first_attempt_at,
  max(e.occurred_at) FILTER(WHERE e.event_kind='campaign.delivery.attempt_started') AS last_attempt_at,
  count(*) FILTER(WHERE e.event_kind='campaign.delivery.attempt_started') AS attempt_count,
  min(e.occurred_at) FILTER(WHERE e.event_kind='campaign.delivery.receipt_recorded' AND e.payload->>'state'='delivered') AS first_delivered_occurred_at,
  min(e.created_at) FILTER(WHERE e.event_kind='campaign.delivery.receipt_recorded' AND e.payload->>'state'='delivered') AS first_delivered_recorded_at,
  max(e.occurred_at) FILTER(WHERE e.event_kind='campaign.delivery.receipt_recorded') AS last_receipt_occurred_at,
  max(e.created_at) FILTER(WHERE e.event_kind='campaign.delivery.receipt_recorded') AS last_receipt_recorded_at
  FROM public.domain_events e WHERE e.aggregate_type='campaign_delivery' AND e.aggregate_id=d.id
 ) evidence ON true;
REVOKE ALL ON becomuna_auth.campaign_delivery_evidence FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE OR REPLACE FUNCTION becomuna_auth.record_campaign_delivery_outcome(p_delivery uuid, p_claim uuid, p_attempt uuid, p_provider text, p_state text, p_reference text, p_retryable boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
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
    -- Share the receipt path's provider-reference lock and collision check.
    PERFORM pg_advisory_xact_lock(hashtextextended('campaign-reference/'||p_provider||'/'||p_reference,0));
    IF EXISTS (
      SELECT 1 FROM public.campaign_deliveries d
      JOIN public.domain_events e ON e.aggregate_type='campaign_delivery' AND e.aggregate_id=d.id
        AND e.event_kind='campaign.delivery.attempt_started' AND e.payload->>'provider'=p_provider
      WHERE d.id<>p_delivery AND d.provider_ref=p_reference
    ) THEN RETURN false; END IF;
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
END $command$;
