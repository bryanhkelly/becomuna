-- Authored plain-text campaign revisions. No provider dispatch is activated.
CREATE TABLE IF NOT EXISTS "campaign_message_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "campaign_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "author_id" uuid NOT NULL,
  "subject" text NOT NULL,
  "body_text" text NOT NULL,
  "published_at" timestamptz,
  CONSTRAINT "campaign_message_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campaign_message_versions_campaign_id_revision_key" UNIQUE ("campaign_id", "revision"),
  CONSTRAINT "campaign_message_versions_revision_check" CHECK (revision > 0),
  CONSTRAINT "campaign_message_versions_subject_check" CHECK (length(btrim(subject)) BETWEEN 1 AND 200 AND subject !~ '[[:cntrl:]]'),
  CONSTRAINT "campaign_message_versions_body_check" CHECK (length(btrim(body_text)) BETWEEN 1 AND 20000),
  CONSTRAINT "campaign_message_versions_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns" ("id"),
  CONSTRAINT "campaign_message_versions_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "campaign_message_versions" IS 'Immutable campaign message revisions and scheduled publication pin';
CREATE UNIQUE INDEX IF NOT EXISTS "campaign_message_versions_one_published" ON "campaign_message_versions" ("campaign_id") WHERE (published_at IS NOT NULL);
CREATE INDEX IF NOT EXISTS "ix_campaign_message_versions_author_id" ON "campaign_message_versions" ("author_id");
REVOKE ALL ON TABLE public.campaign_message_versions FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.append_campaign_message_version(
  p_organization uuid,p_campaign uuid,p_version uuid,p_revision integer,
  p_subject text,p_body text
) RETURNS TABLE (id uuid,revision integer,subject text,body_text text,published_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_campaign public.campaigns%ROWTYPE;
  v_existing public.campaign_message_versions%ROWTYPE;
  v_actor uuid := becomuna_auth.actor();
  v_head integer;
BEGIN
  IF v_actor IS NULL OR NOT becomuna_auth.actor_has_organization_permission(
      p_organization,'manage_organization') THEN
    RAISE EXCEPTION 'Campaign unavailable' USING ERRCODE='42501';
  END IF;
  SELECT c.* INTO v_campaign FROM public.campaigns c
  WHERE c.id=p_campaign AND c.owner_id=p_organization FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING ERRCODE='42501'; END IF;
  SELECT m.* INTO v_existing FROM public.campaign_message_versions m WHERE m.id=p_version;
  IF FOUND THEN
    IF v_existing.campaign_id IS DISTINCT FROM p_campaign
      OR v_existing.revision IS DISTINCT FROM p_revision
      OR v_existing.author_id IS DISTINCT FROM v_actor
      OR v_existing.subject IS DISTINCT FROM p_subject
      OR v_existing.body_text IS DISTINCT FROM p_body THEN
      RAISE EXCEPTION 'Message replay conflict' USING ERRCODE='23505';
    END IF;
    RETURN QUERY SELECT v_existing.id,v_existing.revision,v_existing.subject,
      v_existing.body_text,v_existing.published_at;
    RETURN;
  END IF;
  IF v_campaign.state<>'draft' THEN
    RAISE EXCEPTION 'Campaign message is frozen' USING ERRCODE='23514';
  END IF;
  SELECT coalesce(max(m.revision),0) INTO v_head
  FROM public.campaign_message_versions m WHERE m.campaign_id=p_campaign;
  IF p_revision IS DISTINCT FROM v_head+1 THEN
    RAISE EXCEPTION 'Message revision conflict' USING ERRCODE='23505';
  END IF;
  RETURN QUERY
  INSERT INTO public.campaign_message_versions AS m
    (id,campaign_id,revision,author_id,subject,body_text)
  VALUES (p_version,p_campaign,p_revision,v_actor,p_subject,p_body)
  RETURNING m.id,m.revision,m.subject,m.body_text,m.published_at;
END $$;

CREATE FUNCTION becomuna_auth.read_campaign_message_version(
  p_organization uuid,p_campaign uuid
) RETURNS TABLE (id uuid,revision integer,subject text,body_text text,published_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_campaign public.campaigns%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL OR NOT becomuna_auth.actor_has_organization_permission(
      p_organization,'manage_organization') THEN
    RAISE EXCEPTION 'Campaign unavailable' USING ERRCODE='42501';
  END IF;
  SELECT c.* INTO v_campaign FROM public.campaigns c
  WHERE c.id=p_campaign AND c.owner_id=p_organization;
  IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT m.id,m.revision,m.subject,m.body_text,m.published_at
  FROM public.campaign_message_versions m WHERE m.campaign_id=p_campaign
  ORDER BY m.revision DESC LIMIT 1;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.append_campaign_message_version(uuid,uuid,uuid,integer,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.read_campaign_message_version(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.append_campaign_message_version(uuid,uuid,uuid,integer,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_campaign_message_version(uuid,uuid) TO becomuna_app;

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
  -- Freeze the latest authored revision in the same transaction as audience.
  -- Legacy intent-only campaigns remain readable but have no dispatchable pin.
  UPDATE public.campaign_message_versions m SET published_at=now()
  WHERE m.id=(
    SELECT v.id FROM public.campaign_message_versions v
    WHERE v.campaign_id=p_campaign ORDER BY v.revision DESC LIMIT 1
  );
  INSERT INTO public.domain_events (
    id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
  ) VALUES (
    gen_random_uuid(), 'campaign.scheduled', 'campaign',
    p_campaign, now(), v_expected_payload
  );
  RETURN QUERY SELECT p_campaign, 'scheduled'::text, v_total;
END;
$$;
