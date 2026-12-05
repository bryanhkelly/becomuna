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
