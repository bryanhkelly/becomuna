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
