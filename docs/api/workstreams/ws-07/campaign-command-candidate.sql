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
