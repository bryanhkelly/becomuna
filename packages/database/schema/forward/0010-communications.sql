-- WS-07 canonical notification, campaign, CRM and survey contracts.
-- Executed only through the versioned migration runner.

-- Source: docs/api/workstreams/ws-07/notification-command-candidate.sql
-- WS-07 source candidate for WS-00 review and migration allocation.
-- NOT an applied migration. Never execute this file against primary directly.
-- Uses existing canonical tables; no new queue or notification tables.
-- Narrow self-scoped commands, no direct runtime table grants.

CREATE OR REPLACE FUNCTION becomuna_auth.my_notifications(
  p_limit integer,
  p_after uuid DEFAULT NULL
) RETURNS TABLE (
  id uuid,
  person_id uuid,
  kind text,
  state text,
  payload jsonb,
  created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'Invalid page size' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT n.id, n.person_id, n.kind, n.state, n.payload, n.created_at
    FROM public.notifications AS n
    WHERE n.person_id = becomuna_auth.actor()
      AND (p_after IS NULL OR n.id > p_after)
    ORDER BY n.id
    LIMIT p_limit;
END;
$$;

-- Transactionally creates one feed intent for an existing, still-booked
-- conference. The booking's real booker is the only eligible recipient.
-- No email/SMS send or provider receipt is represented by this command.
CREATE OR REPLACE FUNCTION becomuna_auth.enqueue_conference_booking_notification(
  p_booking uuid,
  p_notification uuid
) RETURNS TABLE (notification_id uuid, notification_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_booker uuid;
  v_state text;
  v_existing public.notifications%ROWTYPE;
  v_payload jsonb;
  v_event_payload jsonb;
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE = '42501';
  END IF;
  SELECT b.booker_id, b.state INTO v_booker, v_state
  FROM public.conference_bookings AS b WHERE b.id = p_booking
  FOR UPDATE;
  IF NOT FOUND OR v_booker IS DISTINCT FROM becomuna_auth.actor() THEN
    RAISE EXCEPTION 'Booking unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_state <> 'booked' THEN
    RAISE EXCEPTION 'Booking is not active' USING ERRCODE = '23514';
  END IF;

  v_payload := jsonb_build_object(
    'source', 'conference_booking',
    'bookingId', p_booking::text
  );
  SELECT d.payload INTO v_event_payload FROM public.domain_events d
  WHERE d.aggregate_type = 'conference_booking'
    AND d.aggregate_id = p_booking
    AND d.event_kind = 'conference.booking.notification_intent';
  IF FOUND AND v_event_payload IS DISTINCT FROM jsonb_build_object(
    'notificationId', p_notification::text
  ) THEN
    RAISE EXCEPTION 'Notification intent replay conflict' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.notifications (id, person_id, kind, payload, state)
    VALUES (p_notification, v_booker, 'reminder', v_payload, 'unread')
    ON CONFLICT (id) DO NOTHING;

  SELECT * INTO v_existing FROM public.notifications WHERE id = p_notification;
  IF NOT FOUND
    OR v_existing.person_id IS DISTINCT FROM v_booker
    OR v_existing.kind IS DISTINCT FROM 'reminder'
    OR v_existing.payload IS DISTINCT FROM v_payload
  THEN
    RAISE EXCEPTION 'Notification replay conflict' USING ERRCODE = '23505';
  END IF;
  IF v_event_payload IS NULL THEN
    INSERT INTO public.domain_events (
      id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
    ) VALUES (
      gen_random_uuid(), 'conference.booking.notification_intent',
      'conference_booking', p_booking, now(),
      jsonb_build_object('notificationId', p_notification::text)
    );
  END IF;
  RETURN QUERY SELECT n.id, n.state FROM public.notifications n WHERE n.id = p_notification;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.mark_my_notification_read(
  p_notification uuid
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.notifications AS n
    SET state = 'read'
    WHERE n.id = p_notification
      AND n.person_id = becomuna_auth.actor()
      AND n.state IN ('read', 'unread');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Notification unavailable' USING ERRCODE = '42501';
  END IF;
  RETURN p_notification;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.my_notifications(integer, uuid)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.enqueue_conference_booking_notification(uuid, uuid)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.mark_my_notification_read(uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_notifications(integer, uuid)
  TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.enqueue_conference_booking_notification(uuid, uuid)
  TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.mark_my_notification_read(uuid)
  TO becomuna_app;


-- Called when the existing WS-05 booking operation has changed state to
-- cancelled. It does NOT cancel the booking or publish an external provider
-- receipt. Queued deliveries may be suppressed, not recalled after sending.
CREATE OR REPLACE FUNCTION becomuna_auth.invalidate_cancelled_booking_notification(
  p_booking uuid,
  p_notification uuid
) RETURNS TABLE (notification_id uuid, notification_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_booker uuid;
  v_booking_state text;
  v_notification public.notifications%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE = '42501';
  END IF;
  SELECT b.booker_id, b.state INTO v_booker, v_booking_state
  FROM public.conference_bookings b WHERE b.id = p_booking FOR UPDATE;
  IF NOT FOUND OR v_booker IS DISTINCT FROM becomuna_auth.actor() THEN
    RAISE EXCEPTION 'Booking unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_booking_state <> 'cancelled' THEN
    RAISE EXCEPTION 'Booking must be cancelled first' USING ERRCODE = '23514';
  END IF;
  SELECT n.* INTO v_notification FROM public.notifications n
  WHERE n.id = p_notification
    AND n.person_id = v_booker
    AND n.kind = 'reminder'
    AND n.payload = jsonb_build_object(
      'source', 'conference_booking', 'bookingId', p_booking::text
    ) FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Notification unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_notification.state <> 'archived' THEN
    UPDATE public.notifications n SET state = 'archived'
    WHERE n.id = p_notification;
    UPDATE public.notification_deliveries d SET state = 'suppressed'
    WHERE d.notification_id = p_notification AND d.state = 'queued';
    INSERT INTO public.domain_events (
      id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
    ) VALUES (
      gen_random_uuid(), 'conference.booking.notification_invalidated',
      'conference_booking', p_booking, now(),
      jsonb_build_object('notificationId', p_notification::text)
    );
  END IF;
  RETURN QUERY SELECT n.id, n.state FROM public.notifications n
  WHERE n.id = p_notification;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.invalidate_cancelled_booking_notification(uuid, uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.invalidate_cancelled_booking_notification(uuid, uuid)
  TO becomuna_app;

-- Source: docs/api/workstreams/ws-07/campaign-command-candidate.sql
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

-- Source: docs/api/workstreams/ws-07/crm-command-candidate.sql
-- WS-07 scoped CRM adapter; NOT an allocated or applied migration.
-- Prospect capture here is for an already-identified, consented contact.
-- Public website capture waits for WS-06 verified publication/purpose token.
CREATE OR REPLACE FUNCTION becomuna_auth.create_consented_prospect(
  p_organization uuid, p_prospect uuid, p_person uuid,
  p_contact_kind text, p_contact_value text
) RETURNS TABLE (prospect_id uuid, prospect_status text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_existing public.prospects%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_organization, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Prospect unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_contact_kind <> 'email'
     OR p_contact_value IS NULL
     OR length(p_contact_value) > 254
     OR btrim(p_contact_value) !~* '^[^[:space:]@]+@[^[:space:]@]+[.][[:alpha:]]{2,63}$' THEN
    RAISE EXCEPTION 'Invalid prospect contact' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.person_contacts pc
    WHERE pc.person_id = p_person
      AND pc.kind = 'email'
      AND pc.verified_at IS NOT NULL
      AND lower(btrim(pc.value)) = lower(btrim(p_contact_value))
  ) OR NOT EXISTS (
    SELECT 1 FROM public.communication_preferences cp
    WHERE cp.person_id = p_person
      AND cp.channel = 'email' AND cp.purpose = 'marketing'
      AND cp.state = 'opted_in'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.consents c
    JOIN public.consent_scopes cs ON cs.id = c.consent_scope_id
    WHERE c.subject_id = p_person AND c.purpose = 'marketing'
      AND cs.purpose = 'marketing'
      AND cs.controller_id = p_organization
      AND c.decision = 'granted' AND c.is_current
      AND (c.expires_at IS NULL OR c.expires_at > now())
  ) OR EXISTS (
    SELECT 1 FROM public.contact_suppressions sup
    WHERE sup.organization_id = p_organization
      AND sup.channel = 'email'
      AND lower(btrim(sup.address)) = lower(btrim(p_contact_value))
  ) THEN
    RAISE EXCEPTION 'Prospect contact not authorized or consented'
      USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'ws07:prospect:' || p_organization::text || ':' || p_person::text || ':'
    || lower(btrim(p_contact_value)), 0
  ));
  SELECT p.* INTO v_existing FROM public.prospects p
  WHERE p.id = p_prospect FOR UPDATE;
  IF FOUND THEN
    IF v_existing.owner_id IS DISTINCT FROM p_organization
       OR v_existing.person_id IS DISTINCT FROM p_person
       OR v_existing.contact_kind IS DISTINCT FROM p_contact_kind
       OR v_existing.contact_value IS DISTINCT FROM btrim(p_contact_value) THEN
      RAISE EXCEPTION 'Prospect replay conflict' USING ERRCODE = '23505';
    END IF;
    RETURN QUERY SELECT v_existing.id, v_existing.status;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.prospects p
    WHERE p.owner_id = p_organization AND p.person_id = p_person
      AND p.contact_kind = p_contact_kind
      AND lower(btrim(p.contact_value)) = lower(btrim(p_contact_value))
      AND p.id <> p_prospect
  ) THEN
    RAISE EXCEPTION 'Existing prospect must be reused'
      USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.prospects (
    id, owner_id, person_id, contact_kind, contact_value, status
  ) VALUES (
    p_prospect, p_organization, p_person,
    p_contact_kind, btrim(p_contact_value), 'new'
  ) ON CONFLICT (id) DO NOTHING;
  SELECT p.* INTO v_existing FROM public.prospects p
  WHERE p.id = p_prospect;
  IF NOT FOUND
     OR v_existing.owner_id IS DISTINCT FROM p_organization
     OR v_existing.person_id IS DISTINCT FROM p_person
     OR v_existing.contact_kind IS DISTINCT FROM p_contact_kind
     OR v_existing.contact_value IS DISTINCT FROM btrim(p_contact_value) THEN
    RAISE EXCEPTION 'Prospect replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN QUERY SELECT v_existing.id, v_existing.status;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.create_recruitment_list(
  p_organization uuid, p_list uuid, p_name text
) RETURNS TABLE (list_id uuid, list_name text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_existing public.campaign_lists%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_organization, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Recruitment list unavailable' USING ERRCODE = '42501';
  END IF;
  IF length(btrim(coalesce(p_name, ''))) < 1
     OR length(p_name) > 120 THEN
    RAISE EXCEPTION 'Invalid list name' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.campaign_lists (id, owner_id, name)
  VALUES (p_list, p_organization, btrim(p_name))
  ON CONFLICT (id) DO NOTHING;
  SELECT l.* INTO v_existing FROM public.campaign_lists l WHERE l.id=p_list;
  IF NOT FOUND OR v_existing.owner_id IS DISTINCT FROM p_organization
     OR v_existing.name IS DISTINCT FROM btrim(p_name) THEN
    RAISE EXCEPTION 'List replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN QUERY SELECT v_existing.id, v_existing.name;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.add_recruitment_list_member(
  p_organization uuid, p_list uuid, p_prospect uuid, p_membership uuid
) RETURNS TABLE (membership_id uuid, membership_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_current public.campaign_list_members%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_organization, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Recruitment list unavailable' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.campaign_lists l
    WHERE l.id = p_list AND l.owner_id = p_organization
  ) OR NOT EXISTS (
    SELECT 1 FROM public.prospects p
    WHERE p.id = p_prospect AND p.owner_id = p_organization
  ) THEN
    RAISE EXCEPTION 'List or prospect unavailable' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.campaign_list_members (id,list_id,prospect_id)
  VALUES (p_membership,p_list,p_prospect)
  ON CONFLICT (id) DO NOTHING;
  SELECT lm.* INTO v_current FROM public.campaign_list_members lm
  WHERE lm.id = p_membership;
  IF NOT FOUND OR v_current.list_id IS DISTINCT FROM p_list
     OR v_current.prospect_id IS DISTINCT FROM p_prospect THEN
    RAISE EXCEPTION 'List membership replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN QUERY SELECT v_current.id, 'member'::text;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_organization_prospects(
  p_organization uuid, p_limit integer, p_after uuid DEFAULT NULL
) RETURNS TABLE (
  id uuid, owner_id uuid, person_id uuid, contact_kind text,
  contact_value text, status text, created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_organization, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Prospect list unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'Invalid page size' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT p.id, p.owner_id, p.person_id, p.contact_kind,
           p.contact_value, p.status, p.created_at
    FROM public.prospects p
    WHERE p.owner_id = p_organization
      AND (p_after IS NULL OR p.id > p_after)
    ORDER BY p.id LIMIT p_limit;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.create_consented_prospect(uuid,uuid,uuid,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.create_recruitment_list(uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.add_recruitment_list_member(uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_organization_prospects(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_consented_prospect(uuid,uuid,uuid,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_recruitment_list(uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.add_recruitment_list_member(uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_organization_prospects(uuid,integer,uuid) TO becomuna_app;

-- Source: docs/api/workstreams/ws-07/survey-command-candidate.sql
-- WS-07 authoring and collection functions for WS-00 coordination.
-- NOT an allocated migration. Apply only to isolated disposable verification.
-- Staff operations use existing organization authority; no public token write.

CREATE OR REPLACE FUNCTION becomuna_auth.create_survey_draft(
  p_owner uuid, p_survey uuid, p_version uuid,
  p_code text, p_title text, p_purpose text, p_locale text
) RETURNS TABLE (survey_id uuid, version_id uuid, version_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_definition public.survey_definitions%ROWTYPE;
  v_version public.survey_versions%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_code IS NULL OR p_code !~ '^[a-z][a-z0-9_]{1,63}$'
     OR length(btrim(coalesce(p_title, ''))) < 1
     OR length(p_title) > 200
     OR coalesce(p_purpose, '') NOT IN (
       'feedback','qualification','needs','impact','other'
     )
     OR p_locale IS NULL OR length(p_locale) > 24 OR length(p_locale) < 2 THEN
    RAISE EXCEPTION 'Invalid survey definition' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.survey_definitions (id, owner_id, code, title, purpose)
  VALUES (p_survey, p_owner, p_code, btrim(p_title), btrim(p_purpose))
  ON CONFLICT (id) DO NOTHING;
  SELECT d.* INTO v_definition FROM public.survey_definitions d
  WHERE d.id = p_survey FOR UPDATE;
  IF NOT FOUND
     OR v_definition.owner_id IS DISTINCT FROM p_owner
     OR v_definition.code IS DISTINCT FROM p_code
     OR v_definition.title IS DISTINCT FROM btrim(p_title)
     OR v_definition.purpose IS DISTINCT FROM btrim(p_purpose) THEN
    RAISE EXCEPTION 'Survey draft replay conflict' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.survey_versions (
    id, survey_id, revision, locale, state
  ) VALUES (p_version, p_survey, 1, p_locale, 'draft')
  ON CONFLICT (id) DO NOTHING;
  SELECT v.* INTO v_version FROM public.survey_versions v
  WHERE v.id = p_version;
  IF NOT FOUND OR v_version.survey_id IS DISTINCT FROM p_survey
    OR v_version.revision IS DISTINCT FROM 1
    OR v_version.locale IS DISTINCT FROM p_locale THEN
    RAISE EXCEPTION 'Survey version replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN QUERY SELECT p_survey, p_version, v_version.state;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.add_survey_question(
  p_owner uuid, p_version uuid, p_question uuid, p_key text,
  p_position integer, p_prompt text, p_kind text,
  p_required boolean, p_configuration jsonb
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_survey uuid;
  v_state text;
  v_current public.survey_questions%ROWTYPE;
  v_options jsonb;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT v.survey_id, v.state INTO v_survey, v_state
  FROM public.survey_versions v
  JOIN public.survey_definitions d ON d.id = v.survey_id
  WHERE v.id = p_version AND d.owner_id = p_owner
  FOR UPDATE OF v;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey version unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_state <> 'draft' THEN
    RAISE EXCEPTION 'Published survey is immutable' USING ERRCODE = '23514';
  END IF;
  IF p_key IS NULL OR p_key !~ '^[a-z][a-z0-9_]{0,63}$'
     OR p_position IS NULL OR p_position < 1 OR p_position > 100
     OR length(btrim(coalesce(p_prompt, ''))) < 1
     OR length(p_prompt) > 800
     OR p_kind NOT IN (
       'text','number','single_choice','multiple_choice','rating','boolean'
     )
     OR p_required IS NULL OR jsonb_typeof(p_configuration) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid survey question' USING ERRCODE = '22023';
  END IF;
  IF p_kind IN ('single_choice', 'multiple_choice') THEN
    v_options := p_configuration->'options';
    IF jsonb_typeof(v_options) IS DISTINCT FROM 'array'
       OR jsonb_array_length(v_options) < 2
       OR jsonb_array_length(v_options) > 40
       OR EXISTS (
         SELECT 1 FROM jsonb_array_elements(v_options) e(x)
         WHERE jsonb_typeof(e.x) <> 'string'
           OR length(btrim(e.x #>> '{}')) < 1
           OR length(e.x #>> '{}') > 80
       )
       OR (SELECT count(DISTINCT e.x #>> '{}')
           FROM jsonb_array_elements(v_options) e(x))
            <> jsonb_array_length(v_options) THEN
      RAISE EXCEPTION 'Survey option keys invalid' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p_kind = 'rating' AND (
    jsonb_typeof(p_configuration->'min') IS DISTINCT FROM 'number'
    OR jsonb_typeof(p_configuration->'max') IS DISTINCT FROM 'number'
    OR (p_configuration->>'min')::numeric >=
       (p_configuration->>'max')::numeric
  ) THEN
    RAISE EXCEPTION 'Survey rating scale invalid' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.survey_questions (
    id, version_id, key, position, prompt, kind, required, configuration
  ) VALUES (
    p_question, p_version, p_key, p_position, btrim(p_prompt),
    p_kind, p_required, p_configuration
  ) ON CONFLICT (id) DO NOTHING;
  SELECT q.* INTO v_current FROM public.survey_questions q
  WHERE q.id = p_question;
  IF NOT FOUND OR v_current.version_id IS DISTINCT FROM p_version
    OR v_current.key IS DISTINCT FROM p_key
    OR v_current.position IS DISTINCT FROM p_position
    OR v_current.prompt IS DISTINCT FROM btrim(p_prompt)
    OR v_current.kind IS DISTINCT FROM p_kind
    OR v_current.required IS DISTINCT FROM p_required
    OR v_current.configuration IS DISTINCT FROM p_configuration THEN
    RAISE EXCEPTION 'Survey question replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN p_question;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.add_survey_branch(
  p_owner uuid, p_version uuid, p_branch uuid,
  p_source uuid, p_target uuid, p_predicate jsonb
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_state text;
  v_source public.survey_questions%ROWTYPE;
  v_target public.survey_questions%ROWTYPE;
  v_current public.survey_branch_rules%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT v.state INTO v_state FROM public.survey_versions v
  JOIN public.survey_definitions d ON d.id = v.survey_id
  WHERE v.id = p_version AND d.owner_id = p_owner
  FOR UPDATE OF v;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey version unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_state <> 'draft' THEN
    RAISE EXCEPTION 'Published survey is immutable' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_source FROM public.survey_questions q
  WHERE q.id = p_source AND q.version_id = p_version;
  SELECT * INTO v_target FROM public.survey_questions q
  WHERE q.id = p_target AND q.version_id = p_version;
  IF v_source.id IS NULL OR v_target.id IS NULL
     OR v_source.position >= v_target.position
     OR jsonb_typeof(p_predicate) IS DISTINCT FROM 'object'
     OR p_predicate->>'op' <> 'equals'
     OR jsonb_typeof(p_predicate->'value') NOT IN (
       'string', 'number', 'boolean'
     ) THEN
    RAISE EXCEPTION 'Survey branch invalid' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.survey_branch_rules (
    id, version_id, source_question_id, target_question_id, predicate
  ) VALUES (p_branch, p_version, p_source, p_target, p_predicate)
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO v_current FROM public.survey_branch_rules b
  WHERE b.id = p_branch;
  IF NOT FOUND OR v_current.version_id IS DISTINCT FROM p_version
    OR v_current.source_question_id IS DISTINCT FROM p_source
    OR v_current.target_question_id IS DISTINCT FROM p_target
    OR v_current.predicate IS DISTINCT FROM p_predicate THEN
    RAISE EXCEPTION 'Survey branch replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN p_branch;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.publish_survey_version(
  p_owner uuid, p_version uuid
) RETURNS TABLE (version_id uuid, version_state text, published_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_state text;
  v_published timestamptz;
  v_survey uuid;
  v_revision integer;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT v.state, v.published_at, v.survey_id, v.revision
  INTO v_state, v_published, v_survey, v_revision
  FROM public.survey_versions v
  JOIN public.survey_definitions d ON d.id = v.survey_id
  WHERE v.id = p_version AND d.owner_id = p_owner
  FOR UPDATE OF v;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey version unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_state = 'published' THEN
    RETURN QUERY SELECT p_version, v_state, v_published;
    RETURN;
  END IF;
  IF v_state <> 'draft'
     OR NOT EXISTS (
       SELECT 1 FROM public.survey_questions q WHERE q.version_id = p_version
     )
     OR EXISTS (
       SELECT 1 FROM public.survey_branch_rules b
       JOIN public.survey_questions s ON s.id = b.source_question_id
       JOIN public.survey_questions t ON t.id = b.target_question_id
       WHERE b.version_id = p_version
         AND (s.version_id <> p_version OR t.version_id <> p_version
              OR s.position >= t.position)
     ) THEN
    RAISE EXCEPTION 'Survey publication precondition failed' USING ERRCODE = '23514';
  END IF;
  UPDATE public.survey_versions v
    SET state = 'published', published_at = now()
  WHERE v.id = p_version
  RETURNING v.published_at INTO v_published;
  INSERT INTO public.domain_events (
    id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
  ) VALUES (
    gen_random_uuid(), 'survey.version.published', 'survey_version',
    p_version, now(), jsonb_build_object(
      'surveyId', v_survey::text, 'revision', v_revision
    )
  );
  RETURN QUERY SELECT p_version, 'published'::text, v_published;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.create_survey_draft(uuid, uuid, uuid, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.add_survey_question(uuid, uuid, uuid, text, integer, text, text, boolean, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.add_survey_branch(uuid, uuid, uuid, uuid, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.publish_survey_version(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_survey_draft(uuid, uuid, uuid, text, text, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.add_survey_question(uuid, uuid, uuid, text, integer, text, text, boolean, jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.add_survey_branch(uuid, uuid, uuid, uuid, uuid, jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_survey_version(uuid, uuid) TO becomuna_app;


CREATE OR REPLACE FUNCTION becomuna_auth.create_survey_campaign(
  p_owner uuid, p_campaign uuid, p_version uuid, p_scope uuid,
  p_mode text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_min_cell_size integer
) RETURNS TABLE (campaign_id uuid, campaign_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_current public.survey_campaigns%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey campaign unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_mode NOT IN ('identified', 'anonymous', 'confidential')
     OR p_min_cell_size IS NULL OR p_min_cell_size < 5
     OR p_min_cell_size > 1000
     OR p_starts_at IS NULL
     OR (p_ends_at IS NOT NULL AND p_ends_at <= p_starts_at)
     OR (p_ends_at IS NOT NULL AND p_ends_at <= now()) THEN
    RAISE EXCEPTION 'Invalid survey campaign configuration' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.survey_versions v
    JOIN public.survey_definitions d ON d.id = v.survey_id
    WHERE v.id = p_version AND v.state = 'published'
      AND d.owner_id = p_owner
  ) OR NOT EXISTS (
    SELECT 1 FROM public.entity_refs e
    LEFT JOIN public.operations o ON o.id = e.operation_id
    WHERE e.id = p_scope
      AND (e.organization_id = p_owner OR o.operator_id = p_owner)
  ) THEN
    RAISE EXCEPTION 'Survey version or scope unavailable' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.survey_campaigns (
    id, version_id, scope_id, owner_id, mode, state,
    starts_at, ends_at, min_cell_size
  ) VALUES (
    p_campaign, p_version, p_scope, p_owner, p_mode, 'draft',
    p_starts_at, p_ends_at, p_min_cell_size
  ) ON CONFLICT (id) DO NOTHING;
  SELECT s.* INTO v_current FROM public.survey_campaigns s
  WHERE s.id = p_campaign;
  IF NOT FOUND OR v_current.version_id IS DISTINCT FROM p_version
    OR v_current.owner_id IS DISTINCT FROM p_owner
    OR v_current.scope_id IS DISTINCT FROM p_scope
    OR v_current.mode IS DISTINCT FROM p_mode
    OR v_current.starts_at IS DISTINCT FROM p_starts_at
    OR v_current.ends_at IS DISTINCT FROM p_ends_at
    OR v_current.min_cell_size IS DISTINCT FROM p_min_cell_size THEN
    RAISE EXCEPTION 'Survey campaign replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN QUERY SELECT v_current.id, v_current.state;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.open_survey_campaign(
  p_owner uuid, p_campaign uuid
) RETURNS TABLE (campaign_id uuid, campaign_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_state text;
  v_ends_at timestamptz;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey campaign unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT s.state, s.ends_at INTO v_state, v_ends_at
  FROM public.survey_campaigns s
  WHERE s.id = p_campaign AND s.owner_id = p_owner
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey campaign unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_state = 'open' THEN
    RETURN QUERY SELECT p_campaign, 'open'::text;
    RETURN;
  END IF;
  IF v_state <> 'draft'
     OR (v_ends_at IS NOT NULL AND v_ends_at <= now()) THEN
    RAISE EXCEPTION 'Survey campaign cannot open' USING ERRCODE = '23514';
  END IF;
  UPDATE public.survey_campaigns s SET state = 'open'
  WHERE s.id = p_campaign;
  INSERT INTO public.domain_events (
    id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
  ) VALUES (
    gen_random_uuid(), 'survey.campaign.opened', 'survey_campaign',
    p_campaign, now(), jsonb_build_object('ownerId', p_owner::text)
  );
  RETURN QUERY SELECT p_campaign, 'open'::text;
END;
$$;

-- This records a scoped invitation only, not a sent/accepted message.
-- The login-bound recipient is verified on submission. The token digest is
-- reserved for a separate purpose-token delivery contract, never treated
-- as evidence that an external message was sent.
CREATE OR REPLACE FUNCTION becomuna_auth.invite_survey_recipient(
  p_owner uuid, p_campaign uuid, p_invitation uuid, p_recipient uuid,
  p_token_digest text, p_expires_at timestamptz
) RETURNS TABLE (invitation_id uuid, invitation_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_campaign public.survey_campaigns%ROWTYPE;
  v_current public.survey_invitations%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey campaign unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT s.* INTO v_campaign FROM public.survey_campaigns s
  WHERE s.id = p_campaign AND s.owner_id = p_owner FOR UPDATE;
  IF NOT FOUND OR v_campaign.state <> 'open' THEN
    RAISE EXCEPTION 'Survey campaign not open' USING ERRCODE = '23514';
  END IF;
  IF p_token_digest IS NULL OR p_token_digest !~ '^[a-f0-9]{64}$'
     OR p_expires_at IS NULL OR p_expires_at <= now()
     OR (v_campaign.ends_at IS NOT NULL
         AND p_expires_at > v_campaign.ends_at) THEN
    RAISE EXCEPTION 'Invalid survey invitation' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.prospects p
    WHERE p.owner_id = p_owner AND p.person_id = p_recipient
  ) AND NOT EXISTS (
    SELECT 1 FROM public.role_assignments ra
    JOIN public.entity_refs e ON e.id = ra.scope_id
    WHERE ra.person_id = p_recipient
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND e.organization_id = p_owner
  ) THEN
    RAISE EXCEPTION 'Recipient relationship unavailable' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.consents c
    JOIN public.consent_scopes cs ON cs.id = c.consent_scope_id
    WHERE c.subject_id = p_recipient
      AND c.purpose = 'survey' AND cs.purpose = 'survey'
      AND cs.controller_id = p_owner
      AND c.decision = 'granted' AND c.is_current
      AND (c.expires_at IS NULL OR c.expires_at > now())
  ) THEN
    RAISE EXCEPTION 'Survey invitation consent unavailable' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.survey_invitations (
    id, campaign_id, recipient_id, token_digest, expires_at
  ) VALUES (
    p_invitation, p_campaign, p_recipient, p_token_digest, p_expires_at
  ) ON CONFLICT (id) DO NOTHING;
  SELECT i.* INTO v_current FROM public.survey_invitations i
  WHERE i.id = p_invitation;
  IF NOT FOUND OR v_current.campaign_id IS DISTINCT FROM p_campaign
     OR v_current.recipient_id IS DISTINCT FROM p_recipient
     OR v_current.token_digest IS DISTINCT FROM p_token_digest
     OR v_current.expires_at IS DISTINCT FROM p_expires_at THEN
    RAISE EXCEPTION 'Survey invitation replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN QUERY SELECT v_current.id,
    CASE WHEN v_current.redeemed_at IS NULL
         THEN 'issued'::text ELSE 'redeemed'::text END;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.create_survey_campaign(uuid, uuid, uuid, uuid, text, timestamptz, timestamptz, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.open_survey_campaign(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.invite_survey_recipient(uuid, uuid, uuid, uuid, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_survey_campaign(uuid, uuid, uuid, uuid, text, timestamptz, timestamptz, integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.open_survey_campaign(uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.invite_survey_recipient(uuid, uuid, uuid, uuid, text, timestamptz) TO becomuna_app;


-- Invited response submission. The invitation is one-use and bound to the
-- authenticated actor, but an anonymous response has neither person_id nor
-- invitation_id. Confidential identity lives only in the escrow table.
-- No raw response or identity export is authorized by this function.
CREATE OR REPLACE FUNCTION becomuna_auth.submit_invited_survey_response(
  p_campaign uuid, p_invitation uuid, p_response uuid, p_receipt uuid,
  p_answers jsonb, p_confidential_consent uuid DEFAULT NULL
) RETURNS TABLE (response_id uuid, response_state text, receipt_key uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_campaign public.survey_campaigns%ROWTYPE;
  v_invitation public.survey_invitations%ROWTYPE;
  v_existing public.survey_responses%ROWTYPE;
  v_question public.survey_questions%ROWTYPE;
  v_map jsonb;
  v_old_map jsonb;
  v_value jsonb;
  v_has_branch boolean;
  v_visible boolean;
  v_is_answered boolean;
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'Authenticated recipient required' USING ERRCODE = '42501';
  END IF;
  SELECT s.* INTO v_campaign FROM public.survey_campaigns s
  WHERE s.id = p_campaign FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey campaign unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT i.* INTO v_invitation FROM public.survey_invitations i
  WHERE i.id = p_invitation AND i.campaign_id = p_campaign
    AND i.recipient_id = becomuna_auth.actor()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey invitation unavailable' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Survey answers must be an array' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_answers) < 1
     OR jsonb_array_length(p_answers) > 100 THEN
    RAISE EXCEPTION 'Invalid survey answer count' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_answers) a(x)
    WHERE jsonb_typeof(a.x) IS DISTINCT FROM 'object'
      OR jsonb_typeof(a.x->'questionId') IS DISTINCT FROM 'string'
      OR a.x->'value' IS NULL
  ) OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_answers) a(x)
    GROUP BY a.x->>'questionId' HAVING count(*) > 1
  ) OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_answers) a(x)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.survey_questions q
      WHERE q.version_id = v_campaign.version_id
        AND q.id::text = a.x->>'questionId'
    )
  ) THEN
    RAISE EXCEPTION 'Unknown or repeated survey answers' USING ERRCODE = '23514';
  END IF;
  SELECT jsonb_object_agg(a.x->>'questionId', a.x->'value')
    INTO v_map FROM jsonb_array_elements(p_answers) a(x);
  SELECT r.* INTO v_existing FROM public.survey_responses r
  WHERE r.id = p_response OR (
    r.campaign_id = p_campaign AND r.receipt_key = p_receipt
  ) FOR UPDATE;
  IF FOUND THEN
    SELECT coalesce(jsonb_object_agg(a.question_id::text, a.value), '{}'::jsonb)
      INTO v_old_map FROM public.survey_answers a
      WHERE a.response_id = v_existing.id;
    IF v_existing.id IS DISTINCT FROM p_response
       OR v_existing.campaign_id IS DISTINCT FROM p_campaign
       OR v_existing.receipt_key IS DISTINCT FROM p_receipt
       OR v_old_map IS DISTINCT FROM v_map
       OR (v_campaign.mode = 'identified'
         AND v_existing.person_id IS DISTINCT FROM becomuna_auth.actor())
       OR (v_campaign.mode <> 'identified'
         AND v_existing.person_id IS NOT NULL)
       OR v_invitation.redeemed_at IS NULL
       OR (v_campaign.mode <> 'confidential'
           AND p_confidential_consent IS NOT NULL)
       OR (v_campaign.mode = 'confidential' AND NOT EXISTS (
         SELECT 1 FROM public.survey_confidential_links l
         WHERE l.response_id = v_existing.id
           AND l.consent_id IS NOT DISTINCT FROM p_confidential_consent
       )) THEN
      RAISE EXCEPTION 'Survey response replay conflict' USING ERRCODE = '23505';
    END IF;
    RETURN QUERY SELECT v_existing.id, 'submitted'::text, v_existing.receipt_key;
    RETURN;
  END IF;
  IF v_invitation.redeemed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Survey invitation already redeemed' USING ERRCODE = '23505';
  END IF;
  IF v_campaign.state <> 'open'
     OR v_campaign.starts_at > now()
     OR (v_campaign.ends_at IS NOT NULL AND v_campaign.ends_at <= now())
     OR v_invitation.expires_at <= now() THEN
    RAISE EXCEPTION 'Survey campaign or invitation not active' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.consents c
    JOIN public.consent_scopes cs ON cs.id = c.consent_scope_id
    WHERE c.subject_id = becomuna_auth.actor()
      AND c.purpose = 'survey' AND cs.purpose = 'survey'
      AND cs.controller_id = v_campaign.owner_id
      AND c.decision = 'granted' AND c.is_current
      AND (c.expires_at IS NULL OR c.expires_at > now())
  ) THEN
    RAISE EXCEPTION 'Survey consent withdrawn' USING ERRCODE = '23514';
  END IF;
  IF v_campaign.mode = 'confidential' THEN
    IF p_confidential_consent IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.consents c
      JOIN public.consent_scopes cs ON cs.id = c.consent_scope_id
      WHERE c.id = p_confidential_consent
        AND c.subject_id = becomuna_auth.actor()
        AND c.purpose = 'survey_confidential_identity'
        AND cs.purpose = 'survey_confidential_identity'
        AND cs.controller_id = v_campaign.owner_id
        AND c.decision = 'granted' AND c.is_current
        AND (c.expires_at IS NULL OR c.expires_at > now())
    ) THEN
      RAISE EXCEPTION 'Confidential identity escrow consent required'
        USING ERRCODE = '23514';
    END IF;
  ELSIF p_confidential_consent IS NOT NULL THEN
    RAISE EXCEPTION 'Identity escrow forbidden in this survey mode'
      USING ERRCODE = '23514';
  END IF;

  FOR v_question IN
    SELECT q.* FROM public.survey_questions q
    WHERE q.version_id = v_campaign.version_id
    ORDER BY q.position, q.id
  LOOP
    v_is_answered := v_map ? v_question.id::text;
    v_value := v_map->(v_question.id::text);
    SELECT EXISTS (
      SELECT 1 FROM public.survey_branch_rules b
      WHERE b.version_id = v_campaign.version_id
        AND b.target_question_id = v_question.id
    ) INTO v_has_branch;
    IF v_has_branch THEN
      SELECT EXISTS (
        SELECT 1 FROM public.survey_branch_rules b
        WHERE b.version_id = v_campaign.version_id
          AND b.target_question_id = v_question.id
          AND (
            v_map->(b.source_question_id::text) = b.predicate->'value'
            OR (
              jsonb_typeof(v_map->(b.source_question_id::text)) = 'array'
              AND (v_map->(b.source_question_id::text))
                  @> jsonb_build_array(b.predicate->'value')
            )
          )
      ) INTO v_visible;
    ELSE
      v_visible := true;
    END IF;
    IF NOT v_visible AND v_is_answered THEN
      RAISE EXCEPTION 'Answer supplied for hidden question'
        USING ERRCODE = '23514';
    END IF;
    IF v_visible AND v_question.required AND NOT v_is_answered THEN
      RAISE EXCEPTION 'Required survey answer missing'
        USING ERRCODE = '23514';
    END IF;
    IF NOT v_visible OR NOT v_is_answered THEN
      CONTINUE;
    END IF;
    IF v_question.kind = 'text' THEN
      IF jsonb_typeof(v_value) <> 'string'
         OR length(v_value #>> '{}') > 4000
         OR (v_question.required
             AND length(btrim(v_value #>> '{}')) = 0) THEN
        RAISE EXCEPTION 'Invalid survey text answer' USING ERRCODE = '23514';
      END IF;
    ELSIF v_question.kind IN ('number','rating') THEN
      IF jsonb_typeof(v_value) <> 'number' THEN
        RAISE EXCEPTION 'Invalid survey numeric answer' USING ERRCODE = '23514';
      END IF;
      IF (
        v_question.configuration ? 'min'
        AND (v_value #>> '{}')::numeric <
            (v_question.configuration->>'min')::numeric
      ) OR (
        v_question.configuration ? 'max'
        AND (v_value #>> '{}')::numeric >
            (v_question.configuration->>'max')::numeric
      ) THEN
        RAISE EXCEPTION 'Survey numeric answer outside allowed range'
          USING ERRCODE = '23514';
      END IF;
    ELSIF v_question.kind = 'single_choice' THEN
      IF jsonb_typeof(v_value) <> 'string'
         OR NOT (
           (v_question.configuration->'options')
              @> jsonb_build_array(v_value)
         ) THEN
        RAISE EXCEPTION 'Unknown survey option' USING ERRCODE = '23514';
      END IF;
    ELSIF v_question.kind = 'multiple_choice' THEN
      IF jsonb_typeof(v_value) <> 'array' THEN
        RAISE EXCEPTION 'Survey answer must be a list' USING ERRCODE = '23514';
      END IF;
      IF jsonb_array_length(v_value) < 1
         OR jsonb_array_length(v_value) > 40
         OR NOT (v_question.configuration->'options' @> v_value)
         OR (
           SELECT count(DISTINCT x.item)
           FROM jsonb_array_elements(v_value) x(item)
         ) <> jsonb_array_length(v_value) THEN
        RAISE EXCEPTION 'Invalid survey multiple-choice answer'
          USING ERRCODE = '23514';
      END IF;
    ELSIF v_question.kind = 'boolean' THEN
      IF jsonb_typeof(v_value) <> 'boolean' THEN
        RAISE EXCEPTION 'Survey boolean answer invalid' USING ERRCODE = '23514';
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.survey_responses (
    id, campaign_id, person_id, receipt_key, submitted_at
  ) VALUES (
    p_response, p_campaign,
    CASE WHEN v_campaign.mode = 'identified'
      THEN becomuna_auth.actor() ELSE NULL END,
    p_receipt, now()
  );
  FOR v_question IN
    SELECT q.* FROM public.survey_questions q
    WHERE q.version_id = v_campaign.version_id
    ORDER BY q.position, q.id
  LOOP
    IF v_map ? v_question.id::text THEN
      INSERT INTO public.survey_answers (id, response_id, question_id, value)
      VALUES (
        gen_random_uuid(), p_response, v_question.id,
        v_map->(v_question.id::text)
      );
    END IF;
  END LOOP;
  IF v_campaign.mode = 'confidential' THEN
    INSERT INTO public.survey_confidential_links (
      id, response_id, person_id, consent_id
    ) VALUES (
      gen_random_uuid(), p_response, becomuna_auth.actor(),
      p_confidential_consent
    );
  END IF;
  UPDATE public.survey_invitations i
  SET redeemed_at = CASE WHEN v_campaign.mode = 'anonymous'
      THEN date_trunc('day', now()) ELSE now() END
  WHERE i.id = p_invitation;
  RETURN QUERY SELECT p_response, 'submitted'::text, p_receipt;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.submit_invited_survey_response(uuid, uuid, uuid, uuid, jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_invited_survey_response(uuid, uuid, uuid, uuid, jsonb, uuid) TO becomuna_app;


-- The respondent can inspect only a form they were invited to answer.
-- This projection contains published question definitions and branch predicates,
-- never another person's response, escrow, invite token digest, or raw notes.
CREATE OR REPLACE FUNCTION becomuna_auth.my_survey_invitation_form(
  p_invitation uuid
) RETURNS TABLE (
  invitation_id uuid,
  campaign_id uuid,
  version_id uuid,
  mode text,
  state text,
  questions jsonb,
  branches jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_invitation public.survey_invitations%ROWTYPE;
  v_campaign public.survey_campaigns%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'Authenticated recipient required' USING ERRCODE = '42501';
  END IF;
  SELECT i.* INTO v_invitation FROM public.survey_invitations i
  WHERE i.id = p_invitation
    AND i.recipient_id = becomuna_auth.actor();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey invitation unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT c.* INTO v_campaign FROM public.survey_campaigns c
  WHERE c.id = v_invitation.campaign_id;
  IF NOT FOUND OR v_campaign.state <> 'open'
     OR v_campaign.starts_at > now()
     OR (v_campaign.ends_at IS NOT NULL AND v_campaign.ends_at <= now())
     OR v_invitation.expires_at <= now() THEN
    RAISE EXCEPTION 'Survey invitation inactive' USING ERRCODE = '23514';
  END IF;
  RETURN QUERY
    SELECT v_invitation.id, v_campaign.id, v_campaign.version_id,
           v_campaign.mode,
           CASE WHEN v_invitation.redeemed_at IS NULL
                THEN 'issued'::text ELSE 'redeemed'::text END,
           coalesce((
             SELECT jsonb_agg(
               jsonb_build_object(
                 'id',q.id,'key',q.key,'position',q.position,
                 'prompt',q.prompt,'kind',q.kind,'required',q.required,
                 'configuration',q.configuration
               ) ORDER BY q.position, q.id
             )
             FROM public.survey_questions q
             WHERE q.version_id = v_campaign.version_id
           ), '[]'::jsonb),
           coalesce((
             SELECT jsonb_agg(
               jsonb_build_object(
                 'id',b.id,
                 'sourceId',b.source_question_id,
                 'targetId',b.target_question_id,
                 'predicate',b.predicate
               ) ORDER BY s.position, t.position, b.id
             )
             FROM public.survey_branch_rules b
             JOIN public.survey_questions s ON s.id=b.source_question_id
             JOIN public.survey_questions t ON t.id=b.target_question_id
             WHERE b.version_id = v_campaign.version_id
           ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.my_survey_invitation_form(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_survey_invitation_form(uuid) TO becomuna_app;

-- Ordinary conference booking and cancellation are the producers. Notification
-- intent is materialized in the same transaction; no client follow-up request
-- is required and a delivery row still does not imply provider acceptance.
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
        FROM public.communication_preferences cp
        WHERE cp.person_id = NEW.booker_id
          AND cp.channel = 'email'
          AND cp.purpose = 'conference'
          AND cp.state = 'opted_in'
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

REVOKE ALL ON FUNCTION becomuna_auth.materialize_conference_notification()
  FROM PUBLIC;
DROP TRIGGER IF EXISTS ws07_materialize_conference_notification
  ON public.conference_bookings;
CREATE TRIGGER ws07_materialize_conference_notification
AFTER INSERT OR UPDATE OF state ON public.conference_bookings
FOR EACH ROW
EXECUTE FUNCTION becomuna_auth.materialize_conference_notification();
