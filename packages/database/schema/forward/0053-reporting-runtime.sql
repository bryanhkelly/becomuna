-- Promote the existing reporting runtime candidates into the canonical forward chain.
-- The private reporting schema remains inaccessible to the application role.

CREATE FUNCTION becomuna_auth.reporting_capture(p_session uuid,p_digest text,p_org uuid,p_scope uuid,p_metric uuid,p_start date,p_end date,p_grants uuid[],p_currency text,p_predecessor uuid,p_filters jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start OR p_end-p_start > 366 THEN
    RAISE EXCEPTION 'invalid reporting period' USING ERRCODE='23514';
  END IF;
  RETURN becomuna_reporting.actor_capture(p_session,p_digest,p_org,p_scope,p_metric,p_start,p_end,p_grants,p_currency,p_predecessor,p_filters);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_capture(uuid,text,uuid,uuid,uuid,date,date,uuid[],text,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_capture(uuid,text,uuid,uuid,uuid,date,date,uuid[],text,uuid,jsonb) TO becomuna_app;

CREATE FUNCTION becomuna_auth.reporting_propose_coverage(p_session uuid,p_digest text,p_org uuid,p_observation uuid,p_scope uuid,p_state text,p_watermark timestamptz,p_evidence uuid,p_evidence_digest text,p_predecessor uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  RETURN becomuna_reporting.propose_coverage(p_session,p_digest,p_org,p_observation,p_scope,p_state,p_watermark,p_evidence,p_evidence_digest,p_predecessor);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_propose_coverage(uuid,text,uuid,uuid,uuid,text,timestamptz,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_propose_coverage(uuid,text,uuid,uuid,uuid,text,timestamptz,uuid,text,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.reporting_decide_coverage(p_session uuid,p_digest text,p_org uuid,p_proposal uuid,p_decision text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  RETURN becomuna_reporting.decide_coverage(p_session,p_digest,p_org,p_proposal,p_decision);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_decide_coverage(uuid,text,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_decide_coverage(uuid,text,uuid,uuid,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.reporting_prepare_review(p_session uuid,p_digest text,p_org uuid,p_observation uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  RETURN becomuna_reporting.prepare_review(p_session,p_digest,p_org,p_observation);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_prepare_review(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_prepare_review(uuid,text,uuid,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.reporting_decide_review(p_session uuid,p_digest text,p_org uuid,p_request uuid,p_decision text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_reporting.decide_review(p_session,p_digest,p_org,p_request,p_decision);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_decide_review(uuid,text,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_decide_review(uuid,text,uuid,uuid,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.reporting_revoke_review(p_session uuid,p_digest text,p_org uuid,p_request uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_reporting.revoke_review(p_session,p_digest,p_org,p_request);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_revoke_review(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_revoke_review(uuid,text,uuid,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.reporting_review_status(p_session uuid,p_digest text,p_org uuid,p_request uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  RETURN becomuna_reporting.review_status(p_session,p_digest,p_org,p_request);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_review_status(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_review_status(uuid,text,uuid,uuid) TO becomuna_app;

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

-- Observation readback for governance, not a release of metric values.
-- Cross-owner observations are omitted until a disclosure policy is accepted.
CREATE FUNCTION becomuna_auth.reporting_observation_status(
  p_session uuid,p_digest text,p_org uuid,p_observation uuid
) RETURNS TABLE(observation_id uuid,metric_version_id uuid,scope_id uuid,
  period_start date,period_end_exclusive date,captured_at timestamptz,
  review_id uuid,review_state text,disclosure_state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE o public.metric_observations%ROWTYPE; r uuid; status text;
BEGIN
  PERFORM becomuna_reporting.require_reporting_actor(p_session,p_digest,p_org,'reporting_read_status');
  SELECT * INTO o FROM public.metric_observations x
    WHERE x.id=p_observation AND x.capture_owner_id=p_org
      AND x.capture_contract='ws09a-v1' AND cardinality(x.capture_grant_ids)=0;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT x.id INTO r FROM becomuna_reporting.report_review_requests x
    WHERE x.observation_id=o.id AND x.organization_id=p_org;
  IF EXISTS(SELECT 1 FROM public.metric_observations x WHERE x.supersedes_id=o.id) THEN
    status:='superseded';
  ELSIF r IS NULL THEN
    status:='not_prepared';
  ELSE
    status:=becomuna_reporting.review_status(p_session,p_digest,p_org,r);
  END IF;
  RETURN QUERY SELECT o.id,o.metric_version_id,o.scope_id,o.period_start,
    o.period_end+1,o.source_cutoff_at,r,status,'withheld'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_observation_status(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_observation_status(uuid,text,uuid,uuid) TO becomuna_app;

-- Executive scorecard: own-organization approved observations only.
-- No live recomputation, cross-owner disclosure, or missing-as-zero.
CREATE FUNCTION becomuna_auth.reporting_executive_scorecard(
 p_session uuid,p_digest text,p_org uuid,p_start date,p_end date,p_currency text
) RETURNS TABLE(metric_code text,metric_version_id uuid,unit text,population text,
 observation_id uuid,value_text text,state text,captured_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_reporting.require_reporting_actor(p_session,p_digest,p_org,'reporting_read_status');
 IF p_start IS NULL OR p_end IS NULL OR p_end<=p_start OR p_end-p_start>366
 OR p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$' THEN
   RAISE EXCEPTION 'invalid scorecard period or currency' USING ERRCODE='23514';
 END IF;
 RETURN QUERY
 WITH metrics AS (
 SELECT c.metric_code,v.id,c.unit,c.population
 FROM becomuna_reporting.metric_catalog c
 JOIN public.metric_definitions d ON d.code=c.metric_code
 JOIN public.metric_versions v ON v.metric_id=d.id
 WHERE c.metric_code IN ('unique_enrolled_learners','verified_minutes','funding_reconciled_receipts','completion_decisions','sessions_ended','sites_created_still_active')
 AND v.revision=1 AND v.state='published' AND v.calculation->>'candidate'='ws09a-v1'
 ), heads AS (
 SELECT m.*,o.id AS obs_id,o.source_cutoff_at,r.id AS request_id
 FROM metrics m LEFT JOIN LATERAL (
 SELECT x.* FROM public.metric_observations x JOIN public.entity_refs e ON e.id=x.scope_id
 WHERE x.metric_version_id=m.id AND x.capture_owner_id=p_org
 AND e.kind='organization' AND e.organization_id=p_org
 AND x.capture_contract='ws09a-v1' AND cardinality(x.capture_grant_ids)=0
 AND x.capture_filters='{}'::jsonb AND x.period_start=p_start AND x.period_end=p_end-1
 AND x.capture_currency IS NOT DISTINCT FROM CASE WHEN m.unit='currency' THEN p_currency ELSE NULL END
 AND NOT EXISTS(SELECT 1 FROM public.metric_observations y WHERE y.supersedes_id=x.id)
 ORDER BY x.id LIMIT 1
 ) o ON true LEFT JOIN becomuna_reporting.report_review_requests r ON r.observation_id=o.id AND r.organization_id=p_org
 ), statuses AS MATERIALIZED (
 SELECT h.*,CASE WHEN h.obs_id IS NULL THEN 'not_captured' WHEN h.request_id IS NULL THEN 'not_prepared'
 ELSE becomuna_reporting.review_status(p_session,p_digest,p_org,h.request_id) END AS review_state
 FROM heads h
 )
 SELECT s.metric_code,s.id,s.unit,s.population,s.obs_id,
 CASE WHEN s.review_state='approved_internal_only' THEN
 (SELECT q.candidate_value::text FROM becomuna_reporting.capture_quality(s.obs_id,interval '1 day') q
 WHERE q.coverage_state='attested_complete' AND q.freshness_state='recent_capture') ELSE NULL END,
 s.review_state,s.source_cutoff_at
 FROM statuses s
 ORDER BY s.metric_code;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_executive_scorecard(uuid,text,uuid,date,date,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_executive_scorecard(uuid,text,uuid,date,date,text) TO becomuna_app;
