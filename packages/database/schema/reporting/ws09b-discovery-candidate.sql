-- Restricted discovery of versioned metric definitions. No observations or fact values.
CREATE FUNCTION becomuna_auth.reporting_metric_catalog(p_session uuid,p_digest text,p_org uuid)
RETURNS TABLE(metric_version_id uuid,metric_code text,revision integer,domain text,unit text,grain text,aggregation text,population text,time_basis text,history_kind text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_reporting.require_capture_actor(p_session,p_digest,p_org,'reporting_capture');
  RETURN QUERY
  SELECT v.id,m.metric_code,v.revision::integer,m.domain,m.unit,m.grain,m.aggregation,m.population,m.time_basis,m.history_kind
  FROM becomuna_reporting.metric_catalog m
  JOIN public.metric_definitions d ON d.code=m.metric_code
  JOIN public.metric_versions v ON v.metric_id=d.id
  WHERE v.state='published' AND v.revision=1 AND v.calculation->>'candidate'='ws09a-v1'
  ORDER BY m.metric_code;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_metric_catalog(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_metric_catalog(uuid,text,uuid) TO becomuna_app;

-- Only currently eligible grant/metric pairs for the authenticated grantee.
CREATE FUNCTION becomuna_auth.reporting_grant_options(p_session uuid,p_digest text,p_org uuid,p_metric uuid,p_after uuid,p_limit integer)
RETURNS TABLE(grant_id uuid,scope_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_reporting.require_capture_actor(p_session,p_digest,p_org,'reporting_capture');
  RETURN QUERY SELECT g.grant_id,g.scope_id
  FROM becomuna_reporting.eligible_grant_metrics g
  JOIN public.metric_versions v ON v.metric_id=g.metric_id
  WHERE g.grantee_id=p_org AND v.id=p_metric AND v.state='published'
    AND v.revision=1 AND v.calculation->>'candidate'='ws09a-v1'
    AND (p_after IS NULL OR g.grant_id>p_after)
  ORDER BY g.grant_id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_grant_options(uuid,text,uuid,uuid,uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_grant_options(uuid,text,uuid,uuid,uuid,integer) TO becomuna_app;
