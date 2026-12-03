-- WS-07 campaign draft read/write contract candidate for WS-00.
-- This is NOT an allocated or applied migration. No provider transport is implied.
CREATE OR REPLACE FUNCTION becomuna_auth.create_draft_campaign(
  p_organization uuid,
  p_campaign uuid,
  p_sender uuid,
  p_title text
) RETURNS TABLE (campaign_id uuid, campaign_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_current public.campaigns%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_organization, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Campaign resource unavailable' USING ERRCODE = '42501';
  END IF;
  IF length(btrim(coalesce(p_title, ''))) < 1 OR length(p_title) > 200 THEN
    RAISE EXCEPTION 'Campaign title invalid' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.sender_identities AS si
    WHERE si.id = p_sender AND si.organization_id = p_organization
      AND si.verified_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Verified sender unavailable' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.campaigns (id, owner_id, sender_id, title, state)
    VALUES (p_campaign, p_organization, p_sender, btrim(p_title), 'draft')
    ON CONFLICT (id) DO NOTHING;

  SELECT c.* INTO v_current FROM public.campaigns AS c
  WHERE c.id = p_campaign;
  IF NOT FOUND
     OR v_current.owner_id IS DISTINCT FROM p_organization
     OR v_current.sender_id IS DISTINCT FROM p_sender
     OR v_current.title IS DISTINCT FROM btrim(p_title) THEN
    RAISE EXCEPTION 'Campaign idempotency conflict' USING ERRCODE = '23505';
  END IF;
  RETURN QUERY SELECT v_current.id, v_current.state;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_campaigns(
  p_organization uuid,
  p_limit integer,
  p_after uuid DEFAULT NULL
) RETURNS TABLE (
  id uuid,
  owner_id uuid,
  sender_id uuid,
  title text,
  state text,
  scheduled_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_organization, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Campaign resource unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'Invalid page size' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT c.id, c.owner_id, c.sender_id, c.title, c.state,
           c.scheduled_at, c.created_at
    FROM public.campaigns AS c
    WHERE c.owner_id = p_organization
      AND (p_after IS NULL OR c.id > p_after)
    ORDER BY c.id
    LIMIT p_limit;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_campaign_detail(
  p_organization uuid,
  p_campaign uuid
) RETURNS TABLE (
  id uuid,
  owner_id uuid,
  sender_id uuid,
  title text,
  state text,
  scheduled_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_organization, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Campaign resource unavailable' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT c.id, c.owner_id, c.sender_id, c.title, c.state,
           c.scheduled_at, c.created_at
    FROM public.campaigns AS c
    WHERE c.owner_id = p_organization AND c.id = p_campaign;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.create_draft_campaign(uuid, uuid, uuid, text)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_campaigns(uuid, integer, uuid)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_campaign_detail(uuid, uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_draft_campaign(uuid, uuid, uuid, text)
  TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_campaigns(uuid, integer, uuid)
  TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_campaign_detail(uuid, uuid)
  TO becomuna_app;


-- Membership and contact eligibility are snapshotted atomically under the
-- campaign row lock. This schedules no provider send. Re-check opt-outs,
-- suppression, sender validity and consent at actual dispatch.
CREATE OR REPLACE FUNCTION becomuna_auth.schedule_campaign_from_list(
  p_organization uuid,
  p_campaign uuid,
  p_list uuid,
  p_scheduled_at timestamptz
) RETURNS TABLE (campaign_id uuid, campaign_state text, recipient_count integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_campaign public.campaigns%ROWTYPE;
  v_channel text;
  v_total integer;
  v_stored integer;
  v_expected_payload jsonb;
  v_existing_payload jsonb;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_organization, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Campaign resource unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT c.* INTO v_campaign FROM public.campaigns c
  WHERE c.id = p_campaign AND c.owner_id = p_organization
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Campaign unavailable' USING ERRCODE = '42501';
  END IF;
  v_expected_payload := jsonb_build_object(
    'listId', p_list::text, 'scheduledAt', p_scheduled_at
  );
  IF v_campaign.state = 'scheduled'
     AND v_campaign.scheduled_at IS NOT DISTINCT FROM p_scheduled_at THEN
    SELECT d.payload INTO v_existing_payload FROM public.domain_events d
    WHERE d.aggregate_type = 'campaign'
      AND d.aggregate_id = p_campaign
      AND d.event_kind = 'campaign.scheduled';
    IF NOT FOUND OR v_existing_payload IS DISTINCT FROM v_expected_payload THEN
      RAISE EXCEPTION 'Campaign schedule replay conflict' USING ERRCODE = '23505';
    END IF;
    SELECT count(*)::integer INTO v_stored
    FROM public.campaign_recipients cr WHERE cr.campaign_id = p_campaign;
    RETURN QUERY SELECT p_campaign, v_campaign.state, v_stored;
    RETURN;
  END IF;
  IF v_campaign.state <> 'draft' THEN
    RAISE EXCEPTION 'Campaign cannot be scheduled' USING ERRCODE = '23514';
  END IF;
  IF p_scheduled_at IS NULL OR p_scheduled_at <= now() THEN
    RAISE EXCEPTION 'Schedule must be in the future' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.campaign_lists l
    WHERE l.id = p_list AND l.owner_id = p_organization
  ) THEN
    RAISE EXCEPTION 'Recipient list unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT s.channel INTO v_channel FROM public.sender_identities s
  WHERE s.id = v_campaign.sender_id
    AND s.organization_id = p_organization
    AND s.verified_at IS NOT NULL;
  IF v_channel IS DISTINCT FROM 'email' THEN
    RAISE EXCEPTION 'Verified email sender unavailable' USING ERRCODE = '42501';
  END IF;

  -- Freeze one statement snapshot. The reported count MUST match inserted rows.
  INSERT INTO public.campaign_recipients (
    id, campaign_id, prospect_id, address, normalized_destination
  )
  SELECT gen_random_uuid(), p_campaign, eligible.prospect_id,
         eligible.address, eligible.destination
  FROM (
    SELECT DISTINCT ON (lower(btrim(p.contact_value)))
       p.id AS prospect_id,
       p.contact_value AS address,
       lower(btrim(p.contact_value)) AS destination
    FROM public.campaign_list_members lm
    JOIN public.prospects p ON p.id = lm.prospect_id
    WHERE lm.list_id = p_list AND p.owner_id = p_organization
      AND p.status <> 'closed'
      AND p.person_id IS NOT NULL
      AND p.contact_kind = 'email'
      AND length(p.contact_value) <= 254
      AND btrim(p.contact_value) ~* '^[^[:space:]@]+@[^[:space:]@]+[.][[:alpha:]]{2,63}$'
      AND EXISTS (
        SELECT 1 FROM public.person_contacts pc
        WHERE pc.person_id = p.person_id AND pc.kind = 'email'
          AND lower(btrim(pc.value)) = lower(btrim(p.contact_value))
          AND pc.verified_at IS NOT NULL
      )
      AND EXISTS (
        SELECT 1 FROM public.communication_preferences pref
        WHERE pref.person_id = p.person_id AND pref.channel = 'email'
          AND pref.purpose = 'marketing' AND pref.state = 'opted_in'
      )
      AND EXISTS (
        SELECT 1 FROM public.consents c
        JOIN public.consent_scopes cs ON cs.id = c.consent_scope_id
        WHERE c.subject_id = p.person_id
          AND c.purpose = 'marketing' AND cs.purpose = 'marketing'
          AND cs.controller_id = p_organization
          AND c.decision = 'granted' AND c.is_current
          AND c.recorded_at <= now()
          AND (c.expires_at IS NULL OR c.expires_at > now())
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.contact_suppressions sup
        WHERE sup.organization_id = p_organization
          AND sup.channel = 'email'
          AND lower(btrim(sup.address)) = lower(btrim(p.contact_value))
      )
    ORDER BY lower(btrim(p.contact_value)), p.id
  ) eligible
  LIMIT 1001;
  GET DIAGNOSTICS v_total = ROW_COUNT;
  IF v_total < 1 OR v_total > 1000 THEN
    RAISE EXCEPTION 'Eligible recipient count out of range' USING ERRCODE = '23514';
  END IF;

  UPDATE public.campaigns c
  SET state = 'scheduled', scheduled_at = p_scheduled_at
  WHERE c.id = p_campaign;
  INSERT INTO public.domain_events (
    id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
  ) VALUES (
    gen_random_uuid(), 'campaign.scheduled', 'campaign',
    p_campaign, now(), v_expected_payload
  );
  RETURN QUERY SELECT p_campaign, 'scheduled'::text, v_total;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.cancel_draft_or_scheduled_campaign(
  p_organization uuid,
  p_campaign uuid
) RETURNS TABLE (campaign_id uuid, campaign_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_campaign public.campaigns%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_organization, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Campaign resource unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT c.* INTO v_campaign FROM public.campaigns c
  WHERE c.id = p_campaign AND c.owner_id = p_organization FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Campaign unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_campaign.state = 'cancelled' THEN
    RETURN QUERY SELECT p_campaign, 'cancelled'::text;
    RETURN;
  END IF;
  IF v_campaign.state NOT IN ('draft', 'scheduled') THEN
    RAISE EXCEPTION 'Campaign cannot be cancelled' USING ERRCODE = '23514';
  END IF;
  UPDATE public.campaigns c SET state = 'cancelled'
  WHERE c.id = p_campaign;
  INSERT INTO public.domain_events (
    id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
  ) VALUES (
    gen_random_uuid(), 'campaign.cancelled', 'campaign',
    p_campaign, now(), jsonb_build_object('reason', 'operator_cancelled')
  );
  RETURN QUERY SELECT p_campaign, 'cancelled'::text;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.schedule_campaign_from_list(uuid, uuid, uuid, timestamptz)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.cancel_draft_or_scheduled_campaign(uuid, uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.schedule_campaign_from_list(uuid, uuid, uuid, timestamptz)
  TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.cancel_draft_or_scheduled_campaign(uuid, uuid)
  TO becomuna_app;


-- Prepare a single scheduled recipient for eventual delivery, NEVER send to
-- a provider. Rechecks preferences, explicit consent, verified sender and
-- suppression after audience freeze. An external sender must recheck again at
-- actual send time and record a verifiable provider receipt separately.
CREATE OR REPLACE FUNCTION becomuna_auth.prepare_campaign_delivery_intent(
  p_organization uuid, p_campaign uuid,
  p_recipient uuid, p_delivery uuid
) RETURNS TABLE (delivery_id uuid, delivery_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_campaign public.campaigns%ROWTYPE;
  v_recipient public.campaign_recipients%ROWTYPE;
  v_person uuid;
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
  SELECT p.person_id INTO v_person FROM public.prospects p
  WHERE p.id = v_recipient.prospect_id AND p.owner_id = p_organization
    AND p.status <> 'closed'
    AND p.contact_kind = 'email'
    AND lower(btrim(p.contact_value)) = v_recipient.normalized_destination;
  SELECT EXISTS (
    SELECT 1 FROM public.sender_identities s
    WHERE s.id=v_campaign.sender_id AND s.organization_id=p_organization
      AND s.channel='email' AND s.verified_at IS NOT NULL
  ) INTO v_sender_ok;
  SELECT v_person IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.person_contacts pc
       WHERE pc.person_id=v_person
         AND pc.kind='email' AND pc.verified_at IS NOT NULL
         AND lower(btrim(pc.value))=v_recipient.normalized_destination
     )
     AND EXISTS (
       SELECT 1 FROM public.communication_preferences pref
       WHERE pref.person_id=v_person AND pref.channel='email'
         AND pref.purpose='marketing' AND pref.state='opted_in'
     )
     AND EXISTS (
       SELECT 1 FROM public.consents c
       JOIN public.consent_scopes cs ON cs.id=c.consent_scope_id
       WHERE c.subject_id=v_person AND c.purpose='marketing'
         AND cs.purpose='marketing' AND cs.controller_id=p_organization
         AND c.decision='granted' AND c.is_current
         AND (c.expires_at IS NULL OR c.expires_at > now())
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.contact_suppressions sup
       WHERE sup.organization_id=p_organization AND sup.channel='email'
         AND lower(btrim(sup.address))=v_recipient.normalized_destination
     ) INTO v_eligible;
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

REVOKE ALL ON FUNCTION becomuna_auth.prepare_campaign_delivery_intent(uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.prepare_campaign_delivery_intent(uuid,uuid,uuid,uuid) TO becomuna_app;
