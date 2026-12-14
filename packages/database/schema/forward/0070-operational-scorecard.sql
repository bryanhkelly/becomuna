-- Expose reviewed enrollment and attendance captures through the existing scorecard.
-- No live recomputation, cross-owner disclosure, or missing-as-zero behavior changes.
CREATE OR REPLACE FUNCTION becomuna_auth.reporting_executive_scorecard(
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
 WHERE c.metric_code IN ('unique_enrolled_learners','verified_minutes','funding_reconciled_receipts','completion_decisions','sessions_ended','sites_created_still_active','class_enrollment_records','attested_attendance','attendance_present_or_late_rate')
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
