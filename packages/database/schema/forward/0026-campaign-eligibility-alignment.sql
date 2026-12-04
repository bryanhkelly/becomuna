-- Shared execution-time checks for existing frozen campaign recipients.
-- No provider dispatch or additional API authority is granted.
CREATE FUNCTION becomuna_auth.campaign_sender_is_eligible(
  p_organization uuid,p_campaign uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM campaigns c JOIN sender_identities s ON s.id=c.sender_id
    WHERE c.id=p_campaign AND c.owner_id=p_organization
      AND s.organization_id=p_organization AND s.channel='email'
      AND s.verified_at IS NOT NULL AND s.verified_at<=now()
  )
$$;
CREATE FUNCTION becomuna_auth.campaign_recipient_is_eligible(
  p_organization uuid,p_campaign uuid,p_recipient uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM campaign_recipients r
    JOIN campaigns campaign ON campaign.id=r.campaign_id
    JOIN prospects p ON p.id=r.prospect_id
    WHERE r.id=p_recipient AND r.campaign_id=p_campaign
      AND campaign.owner_id=p_organization AND p.owner_id=p_organization
      AND campaign.state='scheduled' AND campaign.scheduled_at<=now()
      AND p.status<>'closed' AND p.person_id IS NOT NULL
      AND p.contact_kind='email'
      AND lower(btrim(p.contact_value))=r.normalized_destination
      AND EXISTS (
        SELECT 1 FROM person_contacts pc WHERE pc.person_id=p.person_id
          AND pc.kind='email' AND pc.verified_at IS NOT NULL
          AND pc.verified_at<=now()
          AND lower(btrim(pc.value))=r.normalized_destination
      )
      AND EXISTS (
        SELECT 1 FROM communication_preferences pref
        WHERE pref.person_id=p.person_id AND pref.channel='email'
          AND pref.purpose='marketing' AND pref.state='opted_in'
      )
      AND EXISTS (
        SELECT 1 FROM consents c JOIN consent_scopes cs ON cs.id=c.consent_scope_id
        WHERE c.subject_id=p.person_id AND c.purpose='marketing'
          AND cs.purpose='marketing' AND cs.controller_id=p_organization
          AND c.decision='granted' AND c.is_current AND c.recorded_at<=now()
          AND (c.expires_at IS NULL OR c.expires_at>now())
      )
      AND NOT EXISTS (
        SELECT 1 FROM contact_suppressions sup
        WHERE sup.organization_id=p_organization AND sup.channel='email'
          AND lower(btrim(sup.address))=r.normalized_destination
      )
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.campaign_sender_is_eligible(uuid,uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.campaign_recipient_is_eligible(uuid,uuid,uuid) FROM PUBLIC,becomuna_app;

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
    RETURN QUERY SELECT v_current.id, v_current.state;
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
