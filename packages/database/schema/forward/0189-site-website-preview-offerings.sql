-- 0189: site-scoped live offerings for unpublished website preview.
--
-- Published delivery reads offerings by hostname after the site is public.
-- Draft and saved preview happen before that, so an editor who manages the
-- site, or a holder of a live preview grant, reads the same open-registration
-- facts for the site or the previewed website. No hostname and no published
-- revision are required. Nothing is written.

CREATE FUNCTION becomuna_auth.website_open_offerings(
  p_organization uuid, p_operation uuid, p_site uuid, p_limit integer
) RETURNS TABLE(
  deployment_id uuid, title text, description text, credit_eligible boolean,
  starts_at timestamptz, ends_at timestamptz, registration_closes_at timestamptz,
  prices jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT d.id,o.title,pv.description,COALESCE((ov.configuration->>'creditEligible')::boolean,false),
  d.starts_at,d.ends_at,rw.closes_at,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('amount',pr.amount::text,'currency',pr.currency,'validTo',pr.valid_to)
     ORDER BY pr.amount,pr.id)
   FROM prices pr WHERE pr.offering_version_id=ov.id
     AND pr.valid_from<=now() AND (pr.valid_to IS NULL OR pr.valid_to>now())),'[]'::jsonb)
 FROM organizations org
 JOIN operations op ON op.operator_id=org.id AND op.status='active'
 JOIN deployments d ON d.operation_id=op.id AND d.state='active'
 JOIN offering_versions ov ON ov.id=d.offering_version_id AND ov.state='published'
 JOIN offerings o ON o.id=ov.offering_id AND o.status='available'
 JOIN programs pg ON pg.id=o.program_id AND pg.status='active'
 JOIN program_versions pv ON pv.id=ov.program_version_id
 JOIN LATERAL (
  SELECT CASE WHEN bool_or(x.closes_at IS NULL) THEN NULL ELSE max(x.closes_at) END AS closes_at
  FROM registration_windows x
  WHERE x.deployment_id=d.id AND x.state='open' AND x.audience='open'
    AND x.opens_at<=now() AND (x.closes_at IS NULL OR x.closes_at>now())
  HAVING count(*)>0
 ) rw ON true
 WHERE org.id=p_organization AND org.status='active'
   AND (
     (p_operation IS NOT NULL AND op.id=p_operation)
     OR (p_operation IS NULL AND p_site IS NOT NULL AND EXISTS (
       SELECT 1 FROM operation_sites os
       WHERE os.site_id=p_site AND os.operation_id=op.id
         AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())
     ))
   )
 ORDER BY d.starts_at NULLS LAST,o.title,d.id
 LIMIT least(greatest(coalesce(p_limit,24),1),48)
$$;

CREATE FUNCTION becomuna_auth.ws06_site_website_offerings(
  p_organization uuid, p_operation uuid, p_site uuid, p_limit integer
) RETURNS TABLE(
  deployment_id uuid, title text, description text, credit_eligible boolean,
  starts_at timestamptz, ends_at timestamptz, registration_closes_at timestamptz,
  prices jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  RETURN QUERY
  SELECT * FROM becomuna_auth.website_open_offerings(
    p_organization, NULL, p_site, p_limit
  );
END $$;

CREATE FUNCTION becomuna_auth.ws06_site_website_time_zone(
  p_organization uuid, p_operation uuid, p_site uuid
) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE zone text;
BEGIN
  PERFORM becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  SELECT coalesce(org.settings_timezone,'UTC') INTO zone
  FROM organizations org
  WHERE org.id=p_organization AND org.status='active';
  RETURN coalesce(zone,'UTC');
END $$;

CREATE FUNCTION becomuna_auth.ws06_preview_website_offerings(
  p_token_digest text, p_limit integer
) RETURNS TABLE(
  deployment_id uuid, title text, description text, credit_eligible boolean,
  starts_at timestamptz, ends_at timestamptz, registration_closes_at timestamptz,
  prices jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE owner uuid; bound_operation uuid; bound_site uuid;
BEGIN
  SELECT w.owner_id, er.operation_id, er.site_id
    INTO owner, bound_operation, bound_site
  FROM website_preview_grants g
  JOIN website_revisions r ON r.id=g.website_revision_id
  JOIN websites w ON w.id=r.website_id
  JOIN website_bindings b ON b.website_id=w.id
  JOIN entity_refs er ON er.id=b.entity_id
  WHERE g.token_digest=p_token_digest AND g.revoked_at IS NULL
    AND g.expires_at>now() AND r.state IN ('draft','approved');
  IF owner IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT * FROM becomuna_auth.website_open_offerings(
    owner, bound_operation, bound_site, p_limit
  );
END $$;

CREATE FUNCTION becomuna_auth.ws06_preview_website_time_zone(p_token_digest text)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT coalesce(org.settings_timezone,'UTC')
  FROM website_preview_grants g
  JOIN website_revisions r ON r.id=g.website_revision_id
  JOIN websites w ON w.id=r.website_id
  JOIN organizations org ON org.id=w.owner_id AND org.status='active'
  WHERE g.token_digest=p_token_digest AND g.revoked_at IS NULL
    AND g.expires_at>now() AND r.state IN ('draft','approved')
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION becomuna_auth.website_open_offerings(uuid,uuid,uuid,integer) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_site_website_offerings(uuid,uuid,uuid,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_site_website_time_zone(uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_preview_website_offerings(text,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_preview_website_time_zone(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_site_website_offerings(uuid,uuid,uuid,integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_site_website_time_zone(uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_preview_website_offerings(text,integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_preview_website_time_zone(text) TO becomuna_app;
