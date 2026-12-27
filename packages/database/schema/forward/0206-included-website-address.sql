-- A published website gets an address on Becomuna itself, with no DNS.
--
-- Before this nothing ever made an address active, so no published website
-- could be opened. The address is one label made from the organization and site
-- names, `harbor--new-hall`. A requested domain always has a dot, so nobody can
-- request, or be given, another website's included address.
--
-- It is live only while the site's launch approval stands, so the platform
-- still decides who goes public. Publishing and approval each bring it up to
-- date, in either order. Withdrawing the website closes it, as every public
-- read already needs a current publication. The address never changes once
-- given, so renaming a site breaks no link.

CREATE FUNCTION becomuna_auth.address_label(p_claimed text, p_name text, p_fallback text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(p_claimed, nullif(btrim(left(
    btrim(regexp_replace(lower(coalesce(p_name,'')),'[^a-z0-9]+','-','g'),'-'),60),'-'),''), p_fallback)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.address_label(text,text,text) FROM PUBLIC;

-- The site a website is for, while an operation with a standing launch approval
-- runs it. Null when there is none.
CREATE FUNCTION becomuna_auth.website_launch_approved_site(p_website uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT s.id FROM website_bindings b
  JOIN websites w ON w.id=b.website_id
  JOIN entity_refs r ON r.id=b.entity_id AND r.kind='site'
  JOIN sites s ON s.id=r.site_id AND s.owner_id=w.owner_id
  JOIN operation_sites l ON l.site_id=s.id AND l.valid_from<=now()
    AND (l.valid_to IS NULL OR l.valid_to>now())
  JOIN operations o ON o.id=l.operation_id AND o.operator_id=w.owner_id
  WHERE b.website_id=p_website
    AND becomuna_auth.operating_authorization_for(o.id,NULL) IS NOT NULL
  ORDER BY s.id LIMIT 1
$$;
REVOKE ALL ON FUNCTION becomuna_auth.website_launch_approved_site(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.refresh_included_website_address(p_website uuid)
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
REVOKE ALL ON FUNCTION becomuna_auth.refresh_included_website_address(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.address_published_website()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.refresh_included_website_address(NEW.website_id);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.address_published_website() FROM PUBLIC;
CREATE TRIGGER address_published_website
AFTER INSERT ON public.website_publications
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.address_published_website();

CREATE FUNCTION becomuna_auth.address_authorized_websites()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_website uuid;
BEGIN
  FOR v_website IN
    SELECT DISTINCT b.website_id FROM operation_sites l
    JOIN entity_refs r ON r.kind='site' AND r.site_id=l.site_id
    JOIN website_bindings b ON b.entity_id=r.id
    WHERE l.operation_id=NEW.operation_id ORDER BY b.website_id
  LOOP
    PERFORM becomuna_auth.refresh_included_website_address(v_website);
  END LOOP;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.address_authorized_websites() FROM PUBLIC;
CREATE TRIGGER address_authorized_websites
AFTER INSERT OR UPDATE ON public.operating_authorizations
FOR EACH ROW WHEN (NEW.kind='institutional')
EXECUTE FUNCTION becomuna_auth.address_authorized_websites();

-- Where the public opens this website, for the people who run its site.
CREATE FUNCTION becomuna_auth.ws06_website_address(
  p_organization uuid, p_operation uuid, p_site uuid, p_website uuid
) RETURNS TABLE(state text, address text)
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
  RETURN QUERY SELECT CASE
      WHEN NOT EXISTS(SELECT 1 FROM website_publications p
        WHERE p.website_id=p_website AND p.withdrawn_at IS NULL) THEN 'not_published'
      WHEN d.state='active' THEN 'live'
      ELSE 'awaiting_launch_approval' END,
    d.hostname
  FROM (SELECT 1) one LEFT JOIN website_domains d
    ON d.website_id=p_website AND position('.' IN d.hostname)=0;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_website_address(uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_website_address(uuid,uuid,uuid,uuid) TO becomuna_app;

-- Websites already published before this.
SELECT becomuna_auth.refresh_included_website_address(p.website_id)
FROM public.website_publications p WHERE p.withdrawn_at IS NULL;
