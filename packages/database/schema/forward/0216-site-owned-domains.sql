-- A site's own domain can open its website.
--
-- Before this a requested domain stayed pending for good. Now a site leader
-- asks for it, adds one DNS record and checks it. Once the domain provider
-- reports the domain and its certificate ready it is verified, and it is active
-- while the site's launch approval stands, as an included address is. Nobody
-- else approves it.
--
-- One website holds a domain. Another cannot take it, even while it is pending,
-- so a domain whose DNS already points here cannot be claimed by someone else.

-- Asking again for a website's own domain returns it as it stands.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_request_website_domain(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid, p_id uuid, p_hostname text
) RETURNS TABLE(id uuid, hostname text, state text, verified_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing website_domains%ROWTYPE;
  v_hostname text := lower(btrim(coalesce(p_hostname,'')));
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF v_hostname !~ '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$' THEN
    RAISE EXCEPTION 'invalid hostname' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM websites w JOIN website_bindings b ON b.website_id=w.id
    WHERE w.id=p_website AND w.owner_id=p_organization AND b.entity_id=target
  ) THEN
    RAISE EXCEPTION 'website not found' USING ERRCODE='42501';
  END IF;
  INSERT INTO website_domains(id,website_id,hostname,state,verified_at)
    VALUES(p_id,p_website,v_hostname,'pending',NULL)
    ON CONFLICT DO NOTHING;
  SELECT * INTO existing FROM website_domains d WHERE d.hostname=v_hostname;
  IF NOT FOUND OR existing.website_id IS DISTINCT FROM p_website THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
  END IF;
  RETURN QUERY SELECT existing.id,existing.hostname,existing.state,existing.verified_at;
END $$;

-- What the domain provider reported for one of a website's own domains. The
-- API calls it after asking the provider; it never takes the answer from the
-- person who asked.
CREATE FUNCTION becomuna_auth.ws06_record_website_domain_check(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid, p_domain uuid, p_ready boolean
) RETURNS TABLE(id uuid, hostname text, state text, verified_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE target uuid; v_state text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF p_ready IS NULL OR NOT EXISTS (
    SELECT 1 FROM website_domains d JOIN websites w ON w.id=d.website_id
    JOIN website_bindings b ON b.website_id=w.id
    WHERE d.id=p_domain AND w.id=p_website AND w.owner_id=p_organization
      AND b.entity_id=target AND position('.' IN d.hostname)>0
  ) THEN
    RAISE EXCEPTION 'domain not found' USING ERRCODE='42501';
  END IF;
  -- The launch approval cannot change between reading it and saving the state.
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna.included-website-address',0));
  v_state := CASE WHEN NOT p_ready THEN 'pending'
    WHEN becomuna_auth.website_launch_approved_site(p_website) IS NULL THEN 'verified'
    ELSE 'active' END;
  RETURN QUERY UPDATE website_domains d
    SET state=v_state,
        verified_at=CASE WHEN p_ready THEN coalesce(d.verified_at,clock_timestamp()) END
    WHERE d.id=p_domain
    RETURNING d.id,d.hostname,d.state,d.verified_at;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_record_website_domain_check(uuid,text,uuid,uuid,uuid,uuid,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_record_website_domain_check(uuid,text,uuid,uuid,uuid,uuid,uuid,boolean) TO becomuna_app;

-- A website's own domains, for the people who run its site.
CREATE FUNCTION becomuna_auth.ws06_website_domains(
  p_organization uuid, p_operation uuid, p_site uuid, p_website uuid
) RETURNS TABLE(id uuid, hostname text, state text, verified_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE target uuid;
BEGIN
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF NOT EXISTS (
    SELECT 1 FROM websites w JOIN website_bindings b ON b.website_id=w.id
    WHERE w.id=p_website AND w.owner_id=p_organization AND b.entity_id=target
  ) THEN
    RAISE EXCEPTION 'website not found' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT d.id,d.hostname,d.state,d.verified_at
  FROM website_domains d
  WHERE d.website_id=p_website AND position('.' IN d.hostname)>0
  ORDER BY d.created_at DESC,d.id LIMIT 50;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_website_domains(uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_website_domains(uuid,uuid,uuid,uuid) TO becomuna_app;

-- As before, and the site's own verified domains follow the launch approval.
CREATE OR REPLACE FUNCTION becomuna_auth.refresh_included_website_address(p_website uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_site uuid; v_base text; v_address text; v_try integer:=1;
BEGIN
  -- Two sites can want the same address, so new ones are given one at a time.
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna.included-website-address',0));
  v_site := becomuna_auth.website_launch_approved_site(p_website);
  UPDATE website_domains d
    SET state=CASE WHEN v_site IS NULL THEN 'disabled' ELSE 'active' END,
        verified_at=CASE WHEN v_site IS NULL THEN d.verified_at ELSE clock_timestamp() END
    WHERE d.website_id=p_website AND position('.' IN d.hostname)=0
      AND d.state IS DISTINCT FROM CASE WHEN v_site IS NULL THEN 'disabled' ELSE 'active' END;
  -- A verified domain of the site's own opens and closes with the approval too.
  UPDATE website_domains d
    SET state=CASE WHEN v_site IS NULL THEN 'verified' ELSE 'active' END
    WHERE d.website_id=p_website AND position('.' IN d.hostname)>0
      AND d.state=CASE WHEN v_site IS NULL THEN 'active' ELSE 'verified' END;
  IF v_site IS NULL
    OR EXISTS(SELECT 1 FROM website_domains d
      WHERE d.website_id=p_website AND position('.' IN d.hostname)=0)
    OR NOT EXISTS(SELECT 1 FROM website_publications p
      WHERE p.website_id=p_website AND p.withdrawn_at IS NULL) THEN
    RETURN;
  END IF;
  SELECT becomuna_auth.address_label(o.route_slug,o.name,'organization')||'--'
      ||becomuna_auth.address_label(s.route_slug,s.name,'site')
    INTO v_base FROM sites s JOIN organizations o ON o.id=s.owner_id WHERE s.id=v_site;
  v_address := v_base;
  WHILE EXISTS(SELECT 1 FROM website_domains d WHERE d.hostname=v_address) LOOP
    v_try := v_try+1;
    v_address := v_base||'-'||v_try;
  END LOOP;
  INSERT INTO website_domains(id,website_id,hostname,state,verified_at)
    VALUES(gen_random_uuid(),p_website,v_address,'active',clock_timestamp());
END $$;
