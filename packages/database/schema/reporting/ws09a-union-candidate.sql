-- Owner-only candidate union; no report issuance, consumer grant or application exposure.
CREATE FUNCTION becomuna_reporting.granted_union_candidate(
 p_grantee uuid,p_metric_version uuid,p_from timestamptz,p_to timestamptz,p_grants uuid[],p_currency text DEFAULT NULL
) RETURNS TABLE(value numeric,fact_count bigint,population_count bigint,disclosure_status text)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $union$
DECLARE m record; v_count bigint; v_floor integer;
BEGIN
 IF p_grantee IS NULL OR p_from IS NULL OR p_to IS NULL OR p_from>=p_to OR p_to>statement_timestamp() OR
    p_grants IS NULL OR cardinality(p_grants)<1 OR cardinality(p_grants)>100 OR
    cardinality(p_grants)<>(SELECT count(DISTINCT x) FROM unnest(p_grants) x) THEN
   RAISE EXCEPTION 'invalid requested union scope';
 END IF;
 SELECT c.*,v.metric_id INTO STRICT m
 FROM public.metric_versions v JOIN public.metric_definitions d ON d.id=v.metric_id
 JOIN becomuna_reporting.metric_catalog c ON c.metric_code=d.code
 WHERE v.id=p_metric_version AND v.revision=1 AND v.state='published'
 AND v.calculation->>'candidate'='ws09a-v1' AND v.calculation->>'source'=c.source_table
 AND v.calculation->>'timeBasis'=c.time_basis AND v.calculation->>'historyKind'=c.history_kind
 AND v.grain=c.grain AND v.unit=c.unit AND v.eligible_population->>'definition'=c.population
 AND v.aggregation_method=CASE c.aggregation WHEN 'distinct_person' THEN 'distinct_count' WHEN 'ratio' THEN 'rate' ELSE c.aggregation END;
 IF (m.unit='currency') IS DISTINCT FROM (p_currency IS NOT NULL) THEN RAISE EXCEPTION 'currency required only for monetary metric'; END IF;
 SELECT count(*),greatest(5,max(g.min_cell_size)) INTO v_count,v_floor
 FROM becomuna_reporting.eligible_grant_metrics g JOIN public.entity_refs e ON e.id=g.scope_id
 WHERE g.grant_id=ANY(p_grants) AND g.grantee_id=p_grantee AND g.metric_id=m.metric_id
 AND e.kind IN ('organization','operation','site','class','deployment')
 AND becomuna_auth.organization_of_ref(e.id) IS NOT NULL;
 IF v_count<>cardinality(p_grants) THEN RAISE EXCEPTION 'union includes ineligible grant'; END IF;
 RETURN QUERY
 WITH allowed AS MATERIALIZED (
   SELECT g.scope_id,becomuna_auth.organization_of_ref(g.scope_id) AS owner_id
   FROM becomuna_reporting.eligible_grant_metrics g
   WHERE g.grant_id=ANY(p_grants) AND g.grantee_id=p_grantee AND g.metric_id=m.metric_id
 ), cohort AS MATERIALIZED (
   SELECT f.* FROM becomuna_reporting.current_facts f
   WHERE f.metric_code=m.metric_code AND f.currency IS NOT DISTINCT FROM p_currency
   AND f.business_at>=p_from AND f.business_at<p_to
   AND EXISTS(SELECT 1 FROM allowed a JOIN becomuna_reporting.fact_entity_scopes s
     ON s.scope_id=a.scope_id AND s.owner_id=a.owner_id
     WHERE s.metric_code=f.metric_code AND s.source_id=f.source_id AND s.owner_id=f.owner_id)
 ), result AS (
   SELECT count(*) AS n,CASE WHEN count(person_id)=count(*) THEN count(DISTINCT person_id) ELSE count(*) END AS pop,
     CASE m.aggregation WHEN 'distinct_person' THEN count(DISTINCT person_id)::numeric
     WHEN 'ratio' THEN 100*sum(amount)/NULLIF(sum(denominator),0)
     WHEN 'sum' THEN sum(amount) WHEN 'count' THEN count(*)::numeric END AS metric_value
   FROM cohort
 )
 SELECT CASE WHEN n=0 THEN NULL::numeric ELSE metric_value END,n,pop,
   CASE WHEN n=0 OR metric_value IS NULL THEN 'unavailable'
        WHEN pop<v_floor THEN 'suppressed' ELSE 'independent_review_required' END
 FROM result;
END
$union$;

REVOKE ALL ON FUNCTION becomuna_reporting.granted_union_candidate(uuid,uuid,timestamptz,timestamptz,uuid[],text) FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_reporting.granted_union_candidate(uuid,uuid,timestamptz,timestamptz,uuid[],text) FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;
