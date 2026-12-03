-- Integration candidate; WS-00 owns migration allocation and canonical support SQL.
-- No public prospect capture or provider delivery is enabled by these commands.
CREATE FUNCTION becomuna_auth.ws07_create_campaign(
  p_session uuid,p_digest text,p_owner uuid,p_id uuid,p_sender uuid,p_title text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE existing public.campaigns%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_manager(p_owner);
  IF p_id IS NULL OR p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'invalid campaign' USING ERRCODE='check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sender_identities s
    WHERE s.id=p_sender AND s.organization_id=p_owner AND s.channel='email' AND s.verified_at IS NOT NULL) THEN
    RAISE EXCEPTION 'sender unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  INSERT INTO public.campaigns(id,owner_id,sender_id,title,state)
    VALUES(p_id,p_owner,p_sender,btrim(p_title),'draft') ON CONFLICT(id) DO NOTHING;
  SELECT * INTO existing FROM public.campaigns WHERE id=p_id;
  IF existing.owner_id IS DISTINCT FROM p_owner OR existing.sender_id IS DISTINCT FROM p_sender
    OR existing.title IS DISTINCT FROM btrim(p_title) THEN
    RAISE EXCEPTION 'campaign payload conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN p_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.ws07_create_campaign(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws07_create_campaign(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;

-- Initial eligibility is deliberately restricted to linked people with verified
-- email and explicit current campaign channel opt-in. Unlinked prospect consent
-- requires a separate approved capture contract; never infer it here.
CREATE FUNCTION becomuna_auth.ws07_campaign_eligible(p_owner uuid,p_prospect uuid)
RETURNS TABLE(prospect_id uuid,address text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT p.id,lower(btrim(p.contact_value))
  FROM public.prospects p
  WHERE p.id=p_prospect AND p.owner_id=p_owner AND p.status IN ('qualified','converted')
    AND p.contact_kind='email' AND p.person_id IS NOT NULL
    AND nullif(btrim(p.contact_value),'') IS NOT NULL
    AND EXISTS(SELECT 1 FROM public.person_contacts pc WHERE pc.person_id=p.person_id
      AND pc.kind='email' AND pc.verified_at IS NOT NULL
      AND lower(btrim(pc.value))=lower(btrim(p.contact_value)))
    AND EXISTS(SELECT 1 FROM public.communication_preferences cp WHERE cp.person_id=p.person_id
      AND cp.channel='email' AND cp.purpose='campaign' AND cp.state='opted_in')
    AND NOT EXISTS(SELECT 1 FROM public.contact_suppressions cs WHERE cs.organization_id=p_owner
      AND cs.channel='email' AND lower(btrim(cs.address))=lower(btrim(p.contact_value)))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.ws07_campaign_eligible(uuid,uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.ws07_schedule_campaign(
  p_session uuid,p_digest text,p_owner uuid,p_campaign uuid,p_list uuid,p_at timestamptz
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE c public.campaigns%ROWTYPE; recipient_count integer; source_ref uuid; event_id uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_manager(p_owner);
  SELECT * INTO c FROM public.campaigns WHERE id=p_campaign AND owner_id=p_owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'campaign unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  event_id:=md5('ws07:campaign-scheduled:' || p_campaign::text)::uuid;
  IF c.state='scheduled' THEN
    IF c.scheduled_at IS DISTINCT FROM p_at OR NOT EXISTS(SELECT 1 FROM public.domain_events de
      WHERE de.id=event_id AND de.payload->>'listId'=p_list::text) THEN
      RAISE EXCEPTION 'schedule payload conflict' USING ERRCODE='unique_violation';
    END IF;
    SELECT count(*)::integer INTO recipient_count FROM public.campaign_recipients WHERE campaign_id=p_campaign;
    RETURN recipient_count;
  END IF;
  IF c.state<>'draft' OR p_at IS NULL OR p_at<=now() THEN
    RAISE EXCEPTION 'campaign cannot be scheduled' USING ERRCODE='check_violation';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.campaign_lists WHERE id=p_list AND owner_id=p_owner)
     OR NOT EXISTS(SELECT 1 FROM public.sender_identities WHERE id=c.sender_id
       AND organization_id=p_owner AND channel='email' AND verified_at IS NOT NULL) THEN
    RAISE EXCEPTION 'campaign scope unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT id INTO source_ref FROM public.entity_refs WHERE organization_id=p_owner AND kind='organization';
  IF source_ref IS NULL THEN RAISE EXCEPTION 'organization scope missing' USING ERRCODE='check_violation'; END IF;
  INSERT INTO public.campaign_recipients(id,campaign_id,prospect_id,address,normalized_destination)
    SELECT md5('ws07:campaign-recipient:' || p_campaign::text || ':' || a.prospect_id::text)::uuid,
      p_campaign,a.prospect_id,a.address,a.address
    FROM (SELECT DISTINCT ON (eligible.address) eligible.prospect_id,eligible.address
      FROM public.campaign_list_members m
      CROSS JOIN LATERAL becomuna_auth.ws07_campaign_eligible(p_owner,m.prospect_id) eligible
      WHERE m.list_id=p_list ORDER BY eligible.address,eligible.prospect_id) a;
  GET DIAGNOSTICS recipient_count=ROW_COUNT;
  IF recipient_count=0 THEN RAISE EXCEPTION 'no eligible recipients' USING ERRCODE='check_violation'; END IF;
  UPDATE public.campaigns SET state='scheduled',scheduled_at=p_at WHERE id=p_campaign;
  INSERT INTO public.domain_events(id,scope_id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(event_id,source_ref,'campaign.scheduled','campaign',p_campaign,clock_timestamp(),
      jsonb_build_object('listId',p_list,'recipientCount',recipient_count,'scheduledAt',p_at));
  RETURN recipient_count;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.ws07_schedule_campaign(uuid,text,uuid,uuid,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws07_schedule_campaign(uuid,text,uuid,uuid,uuid,timestamptz) TO becomuna_app;

CREATE FUNCTION becomuna_auth.ws07_cancel_campaign(
  p_session uuid,p_digest text,p_owner uuid,p_campaign uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_manager(p_owner);
  SELECT * INTO c FROM public.campaigns WHERE id=p_campaign AND owner_id=p_owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'campaign unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  IF c.state='cancelled' THEN RETURN p_campaign; END IF;
  IF c.state NOT IN ('draft','scheduled') THEN
    RAISE EXCEPTION 'campaign cannot be cancelled' USING ERRCODE='check_violation';
  END IF;
  UPDATE public.campaigns SET state='cancelled' WHERE id=p_campaign;
  UPDATE public.campaign_deliveries d SET state='suppressed'
    FROM public.campaign_recipients r WHERE r.id=d.recipient_id
      AND r.campaign_id=p_campaign AND d.state='queued';
  RETURN p_campaign;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.ws07_cancel_campaign(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws07_cancel_campaign(uuid,text,uuid,uuid) TO becomuna_app;
