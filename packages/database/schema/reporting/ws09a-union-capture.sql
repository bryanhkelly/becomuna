-- Unallocated candidate: apply after filtered capture and union candidate. No runtime grant or report release.
CREATE FUNCTION becomuna_reporting.canonical_grant_ids(p uuid[]) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
SELECT p IS NOT NULL AND p=ARRAY(SELECT DISTINCT x FROM unnest(p) x WHERE x IS NOT NULL ORDER BY x) AND cardinality(p)<=100
$$;

ALTER TABLE public.metric_observations ADD COLUMN capture_grant_ids uuid[] NOT NULL DEFAULT '{}'::uuid[], ADD COLUMN capture_grant_evidence jsonb, ADD COLUMN capture_disclosure_floor integer, ADD CONSTRAINT ws09a_capture_grant_context CHECK (becomuna_reporting.canonical_grant_ids(capture_grant_ids) AND ((cardinality(capture_grant_ids)=0 AND capture_grant_evidence IS NULL AND capture_disclosure_floor IS NULL) OR (capture_contract IS NOT NULL AND cardinality(capture_grant_ids)>0 AND capture_grant_evidence IS NOT NULL AND jsonb_typeof(capture_grant_evidence)='array' AND jsonb_array_length(capture_grant_evidence)=cardinality(capture_grant_ids) AND capture_disclosure_floor IS NOT NULL AND capture_disclosure_floor>=5)));

CREATE UNIQUE INDEX ws09a_one_union_aware_capture_root ON public.metric_observations(capture_owner_id,scope_id,metric_version_id,period_start,period_end,capture_currency,capture_filters,capture_grant_ids) NULLS NOT DISTINCT WHERE capture_contract='ws09a-v1' AND supersedes_id IS NULL;

DROP INDEX public.ws09a_one_filtered_capture_root;

CREATE FUNCTION becomuna_reporting.union_grant_evidence(p_grantee uuid,p_metric uuid,p_grants uuid[]) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
SELECT coalesce(jsonb_agg(jsonb_build_object('grant',g.id,'scope',g.scope_id,'owner',becomuna_auth.organization_of_ref(g.scope_id),'grantee',g.grantee_id,'metric',gm.metric_id,'allowlist',gm.id,'relationship',r.id,'relationship_type',r.type_id,'relationship_source',r.source_id,'relationship_target',r.target_id,'relationship_valid_from',r.valid_from,'relationship_valid_to',r.valid_to,'valid_from',g.valid_from,'valid_to',g.valid_to,'min_cell_size',g.min_cell_size) ORDER BY g.id),'[]'::jsonb)
FROM becomuna_reporting.eligible_grant_metrics eg JOIN public.reporting_grants g ON g.id=eg.grant_id
JOIN public.reporting_grant_metrics gm ON gm.grant_id=g.id AND gm.metric_id=eg.metric_id
JOIN public.relationships r ON r.id=g.relationship_id JOIN public.entity_refs e ON e.id=g.scope_id
WHERE eg.grantee_id=p_grantee AND eg.metric_id=p_metric AND eg.grant_id=ANY(p_grants)
AND e.kind IN ('organization','operation','site','class','deployment') AND becomuna_auth.organization_of_ref(e.id) IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION becomuna_reporting.check_capture_predecessor() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE p public.metric_observations%ROWTYPE;
BEGIN
 IF NEW.supersedes_id IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO STRICT p FROM public.metric_observations WHERE id=NEW.supersedes_id;
 IF p.capture_contract IS DISTINCT FROM NEW.capture_contract
 OR p.capture_owner_id IS DISTINCT FROM NEW.capture_owner_id
 OR p.scope_id IS DISTINCT FROM NEW.scope_id
 OR p.metric_version_id IS DISTINCT FROM NEW.metric_version_id
 OR p.period_start IS DISTINCT FROM NEW.period_start
 OR p.period_end IS DISTINCT FROM NEW.period_end
 OR p.capture_currency IS DISTINCT FROM NEW.capture_currency OR p.capture_filters IS DISTINCT FROM NEW.capture_filters OR p.capture_grant_ids IS DISTINCT FROM NEW.capture_grant_ids THEN
  RAISE EXCEPTION 'incompatible reporting capture predecessor' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION becomuna_reporting.capture_metric_filtered(
 p_owner uuid,p_scope uuid,p_metric_version uuid,p_start date,p_end date,
 p_currency text,p_supersedes uuid,p_filters jsonb
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public
AS $capture$
DECLARE m record; prior public.metric_observations%ROWTYPE; head public.metric_observations%ROWTYPE; manifest jsonb; v numeric;
 n bigint; pop bigint; digest text; key text; result_id uuid; observed_at timestamptz:=statement_timestamp();
BEGIN
 IF NOT becomuna_reporting.valid_capture_filters(p_filters) THEN RAISE EXCEPTION 'invalid capture filters'; END IF;
 IF p_owner IS NULL OR p_scope IS NULL OR p_start IS NULL OR p_end IS NULL OR p_start>=p_end OR p_end>(observed_at AT TIME ZONE 'UTC')::date+1 THEN
   RAISE EXCEPTION 'invalid capture scope or period';
 END IF;
 SELECT c.*, mv.id AS version_id INTO STRICT m FROM public.metric_versions mv
 JOIN public.metric_definitions md ON md.id=mv.metric_id
 JOIN becomuna_reporting.metric_catalog c ON c.metric_code=md.code
 WHERE mv.id=p_metric_version AND mv.revision=1 AND mv.state='published'
   AND mv.calculation->>'candidate'='ws09a-v1' AND mv.calculation->>'source'=c.source_table
   AND mv.calculation->>'timeBasis'=c.time_basis AND mv.calculation->>'historyKind'=c.history_kind
   AND mv.grain=c.grain AND mv.unit=c.unit AND mv.eligible_population->>'definition'=c.population
   AND mv.aggregation_method=CASE c.aggregation WHEN 'distinct_person' THEN 'distinct_count' WHEN 'ratio' THEN 'rate' ELSE c.aggregation END;
 IF (m.unit='currency') IS DISTINCT FROM (p_currency IS NOT NULL) THEN RAISE EXCEPTION 'currency required only for monetary metric'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.entity_refs e WHERE e.id=p_scope AND
    ((e.kind='organization' AND e.organization_id=p_owner)
      OR (e.kind='operation' AND EXISTS(SELECT 1 FROM public.operations o WHERE o.id=e.operation_id AND o.operator_id=p_owner))
      OR (e.kind='site' AND EXISTS(SELECT 1 FROM public.sites s WHERE s.id=e.site_id AND s.owner_id=p_owner))
      OR (e.kind='class' AND EXISTS(SELECT 1 FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id JOIN public.operations o ON o.id=d.operation_id WHERE c.id=e.class_id AND o.operator_id=p_owner))
      OR (e.kind='deployment' AND EXISTS(SELECT 1 FROM public.deployments d JOIN public.operations o ON o.id=d.operation_id WHERE d.id=e.deployment_id AND o.operator_id=p_owner)))) THEN
   RAISE EXCEPTION 'scope not owned by capture tenant';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('|',p_owner,p_scope,p_metric_version,p_start,p_end,coalesce(p_currency,'-'),p_filters::text),0));
 IF p_supersedes IS NOT NULL THEN
   SELECT * INTO STRICT prior FROM public.metric_observations WHERE id=p_supersedes;
   IF prior.capture_contract IS DISTINCT FROM 'ws09a-v1' OR prior.capture_owner_id IS DISTINCT FROM p_owner
      OR prior.scope_id IS DISTINCT FROM p_scope OR prior.metric_version_id IS DISTINCT FROM p_metric_version
      OR prior.period_start IS DISTINCT FROM p_start OR prior.period_end IS DISTINCT FROM p_end-1
      OR prior.capture_currency IS DISTINCT FROM p_currency OR prior.capture_filters IS DISTINCT FROM p_filters OR cardinality(prior.capture_grant_ids)<>0 THEN
     RAISE EXCEPTION 'incompatible correction predecessor';
   END IF;
 END IF;
 WITH base AS MATERIALIZED (
 SELECT f FROM becomuna_reporting.current_facts f JOIN public.entity_refs e ON e.id=p_scope
 WHERE f.metric_code=m.metric_code AND f.owner_id=p_owner AND f.currency IS NOT DISTINCT FROM p_currency
 AND f.business_at>= (p_start::timestamp AT TIME ZONE 'UTC') AND f.business_at < (p_end::timestamp AT TIME ZONE 'UTC') AND f.recorded_at<=observed_at
 AND ((e.kind='organization' AND e.organization_id=f.owner_id) OR (e.kind='operation' AND e.operation_id=f.operation_id) OR (e.kind='site' AND e.site_id=f.site_id)
 OR (e.kind='class' AND e.class_id=f.class_id) OR (e.kind='deployment' AND EXISTS(SELECT 1 FROM public.classes c WHERE c.id=f.class_id AND c.deployment_id=e.deployment_id)))
 ), classified AS MATERIALIZED (
 SELECT (b.f).*, CASE WHEN p_filters='{}' THEN '{}'::jsonb ELSE becomuna_reporting.capture_dimension_evidence(b.f,p_filters) END AS dimension_evidence FROM base b
 ), selected AS MATERIALIZED (SELECT * FROM classified WHERE dimension_evidence IS NOT NULL)
 SELECT jsonb_agg(CASE WHEN p_filters='{}'::jsonb THEN to_jsonb(selected)-'dimension_evidence' ELSE to_jsonb(selected) END ORDER BY source_table,source_id),count(*),
   CASE WHEN count(person_id)=count(*) THEN count(DISTINCT person_id) ELSE count(*) END,
   CASE m.aggregation WHEN 'distinct_person' THEN count(DISTINCT person_id)::numeric
     WHEN 'ratio' THEN 100*sum(amount)/NULLIF(sum(denominator),0)
     WHEN 'sum' THEN sum(amount) WHEN 'count' THEN count(*)::numeric END
 INTO manifest,n,pop,v FROM selected;
 IF n=0 THEN v:=NULL; ELSIF v IS NULL THEN RAISE EXCEPTION 'invalid aggregate denominator'; END IF;
 manifest:=coalesce(manifest,'[]'::jsonb);
 digest:=encode(sha256(convert_to((jsonb_build_object('version',p_metric_version,'owner',p_owner,'scope',p_scope,'start',p_start,'endExclusive',p_end,'currency',p_currency,'facts',manifest) || CASE WHEN p_filters='{}'::jsonb THEN '{}'::jsonb ELSE jsonb_build_object('filters',p_filters) END)::text,'UTF8')),'hex');
 key:=encode(sha256(convert_to(jsonb_build_array(digest,p_supersedes)::text,'UTF8')),'hex');
 SELECT id INTO result_id FROM public.metric_observations WHERE capture_key=key;
 IF FOUND THEN RETURN result_id; END IF;
 SELECT o.* INTO head FROM public.metric_observations o WHERE o.capture_contract='ws09a-v1'
   AND o.capture_owner_id=p_owner AND o.scope_id=p_scope AND o.metric_version_id=p_metric_version
   AND o.period_start=p_start AND o.period_end=p_end-1 AND o.capture_currency IS NOT DISTINCT FROM p_currency AND o.capture_filters=p_filters AND cardinality(o.capture_grant_ids)=0
   AND NOT EXISTS(SELECT 1 FROM public.metric_observations child WHERE child.supersedes_id=o.id);
 IF FOUND AND p_supersedes IS NULL THEN
   IF head.input_digest=digest THEN RETURN head.id; END IF;
   RAISE EXCEPTION 'changed inputs require explicit correction predecessor';
 END IF;
 IF p_supersedes IS NOT NULL AND prior.input_digest=digest THEN RETURN prior.id; END IF;
 IF p_supersedes IS NOT NULL AND EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=p_supersedes) THEN RAISE EXCEPTION 'correction head advanced'; END IF;
 result_id:=gen_random_uuid();
 INSERT INTO public.metric_observations(id,metric_version_id,scope_id,value,period_start,period_end,computed_at,source_cutoff_at,population_count,input_digest,capture_contract,capture_owner_id,capture_currency,capture_key,supersedes_id,capture_state,capture_fact_count,capture_filters)
 VALUES(result_id,p_metric_version,p_scope,v,p_start,p_end-1,observed_at,observed_at,pop,digest,'ws09a-v1',p_owner,p_currency,key,p_supersedes,CASE WHEN n=0 THEN 'unavailable' ELSE 'available' END,n,p_filters);
 INSERT INTO public.metric_observation_sources(id,observation_id,fact_at,fact_projection,deduplication_key,deduplication_namespace,
   session_attendance_id,outcome_id,survey_response_id,funding_disbursement_id,organization_id,site_id,operation_id,class_enrollment_id,verified_learning_time_id,assessment_result_id,credit_award_id,official_grade_id,class_session_id,launch_workflow_id,relationship_id,funding_award_id,payment_id,refund_id,campaign_recipient_id,campaign_delivery_id)
 SELECT gen_random_uuid(),result_id,(j->>'business_at')::timestamptz,j-'person_id',
  CASE WHEN m.aggregation='distinct_person' THEN j->>'person_id' ELSE j->>'source_id' END,
  m.metric_code||':v1',
  CASE WHEN j->>'source_table'='session_attendance' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_outcomes' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='survey_responses' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='funding_disbursements' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='organizations' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='sites' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='operations' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_enrollments' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='verified_learning_time' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='assessment_results' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='credit_awards' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='official_academic_grades' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_sessions' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='launch_workflows' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='relationships' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='funding_awards' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='payments' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='refunds' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='campaign_recipients' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='campaign_deliveries' THEN (j->>'source_id')::uuid END
 FROM jsonb_array_elements(manifest) j;
 RETURN result_id;
END
$capture$;

CREATE OR REPLACE FUNCTION becomuna_reporting.capture_disclosure_status(p_capture uuid,p_grant uuid,p_grantee uuid)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $disclosure$
 SELECT coalesce((
   SELECT CASE
    WHEN o.capture_contract IS DISTINCT FROM 'ws09a-v1' OR cardinality(o.capture_grant_ids)<>0 THEN 'ineligible'
    WHEN NOT EXISTS(SELECT 1 FROM becomuna_reporting.eligible_grant_metrics g
      WHERE g.grant_id=p_grant AND g.grantee_id=p_grantee AND g.scope_id=o.scope_id AND g.metric_id=v.metric_id) THEN 'ineligible'
    WHEN EXISTS(SELECT 1 FROM public.metric_observations child WHERE child.supersedes_id=o.id) THEN 'superseded'
    WHEN o.capture_state='unavailable' THEN 'unavailable'
    WHEN o.population_count < greatest(5,(SELECT g.min_cell_size FROM becomuna_reporting.eligible_grant_metrics g
      WHERE g.grant_id=p_grant AND g.grantee_id=p_grantee AND g.scope_id=o.scope_id AND g.metric_id=v.metric_id)) THEN 'suppressed'
    ELSE 'independent_review_required'
   END
   FROM public.metric_observations o JOIN public.metric_versions v ON v.id=o.metric_version_id WHERE o.id=p_capture
 ) ,'ineligible')
$disclosure$;

CREATE FUNCTION becomuna_reporting.capture_granted_union(
 p_owner uuid,p_metric_version uuid,p_start date,p_end date,p_grants uuid[],
 p_currency text,p_supersedes uuid,p_filters jsonb
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public SET TimeZone='UTC'
AS $capture$
DECLARE m record; prior public.metric_observations%ROWTYPE; head public.metric_observations%ROWTYPE; manifest jsonb; v numeric;
 n bigint; pop bigint; digest text; key text; result_id uuid; observed_at timestamptz:=statement_timestamp(); p_scope uuid; grant_ids uuid[]; grant_evidence jsonb; floor_size int;
BEGIN
 IF NOT becomuna_reporting.valid_capture_filters(p_filters) THEN RAISE EXCEPTION 'invalid capture filters'; END IF;
 IF p_owner IS NULL OR p_start IS NULL OR p_end IS NULL OR p_start>=p_end OR p_end>(observed_at AT TIME ZONE 'UTC')::date+1 THEN
   RAISE EXCEPTION 'invalid capture scope or period';
 END IF;
 SELECT c.*, mv.id AS version_id,mv.metric_id INTO STRICT m FROM public.metric_versions mv
 JOIN public.metric_definitions md ON md.id=mv.metric_id
 JOIN becomuna_reporting.metric_catalog c ON c.metric_code=md.code
 WHERE mv.id=p_metric_version AND mv.revision=1 AND mv.state='published'
   AND mv.calculation->>'candidate'='ws09a-v1' AND mv.calculation->>'source'=c.source_table
   AND mv.calculation->>'timeBasis'=c.time_basis AND mv.calculation->>'historyKind'=c.history_kind
   AND mv.grain=c.grain AND mv.unit=c.unit AND mv.eligible_population->>'definition'=c.population
   AND mv.aggregation_method=CASE c.aggregation WHEN 'distinct_person' THEN 'distinct_count' WHEN 'ratio' THEN 'rate' ELSE c.aggregation END;
 IF (m.unit='currency') IS DISTINCT FROM (p_currency IS NOT NULL) THEN RAISE EXCEPTION 'currency required only for monetary metric'; END IF;
 SELECT e.id INTO STRICT p_scope FROM public.entity_refs e WHERE e.kind='organization' AND e.organization_id=p_owner;
 SELECT array_agg(DISTINCT x ORDER BY x) INTO grant_ids FROM unnest(p_grants) x WHERE x IS NOT NULL;
 IF p_grants IS NULL OR cardinality(p_grants)<1 OR cardinality(p_grants)>100 OR cardinality(p_grants) IS DISTINCT FROM cardinality(grant_ids) THEN RAISE EXCEPTION 'invalid requested union scope'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('|','union',p_owner,p_metric_version,p_start,p_end,coalesce(p_currency,'-'),p_filters::text,grant_ids::text),0));
 -- Hold authorization rows through commit; capture is private, not a release decision.
 PERFORM g.id FROM public.reporting_grants g WHERE g.id=ANY(grant_ids) ORDER BY g.id FOR SHARE;
 PERFORM r.id FROM public.relationships r WHERE r.id IN (SELECT g.relationship_id FROM public.reporting_grants g WHERE g.id=ANY(grant_ids)) ORDER BY r.id FOR SHARE;
 PERFORM gm.id FROM public.reporting_grant_metrics gm WHERE gm.grant_id=ANY(grant_ids) AND gm.metric_id=m.metric_id ORDER BY gm.id FOR SHARE;
 grant_evidence:=becomuna_reporting.union_grant_evidence(p_owner,m.metric_id,grant_ids);
 IF jsonb_array_length(grant_evidence)<>cardinality(grant_ids) THEN RAISE EXCEPTION 'union includes ineligible grant'; END IF;
 SELECT greatest(5,max((j->>'min_cell_size')::int)) INTO floor_size FROM jsonb_array_elements(grant_evidence) j;
 IF p_supersedes IS NOT NULL THEN
   SELECT * INTO STRICT prior FROM public.metric_observations WHERE id=p_supersedes;
   IF prior.capture_contract IS DISTINCT FROM 'ws09a-v1' OR prior.capture_owner_id IS DISTINCT FROM p_owner
      OR prior.scope_id IS DISTINCT FROM p_scope OR prior.metric_version_id IS DISTINCT FROM p_metric_version
      OR prior.period_start IS DISTINCT FROM p_start OR prior.period_end IS DISTINCT FROM p_end-1
      OR prior.capture_currency IS DISTINCT FROM p_currency OR prior.capture_filters IS DISTINCT FROM p_filters OR prior.capture_grant_ids IS DISTINCT FROM grant_ids THEN
     RAISE EXCEPTION 'incompatible correction predecessor';
   END IF;
 END IF;
 WITH allowed AS MATERIALIZED (
 SELECT (j->>'grant')::uuid AS grant_id,(j->>'owner')::uuid AS owner_id,e.*
 FROM jsonb_array_elements(grant_evidence) j JOIN public.entity_refs e ON e.id=(j->>'scope')::uuid
 ), base AS MATERIALIZED (
 SELECT f, (SELECT jsonb_agg(a.grant_id ORDER BY a.grant_id) FROM allowed a
 WHERE a.owner_id=f.owner_id AND ((a.kind='organization' AND a.organization_id=f.owner_id) OR (a.kind='operation' AND a.operation_id=f.operation_id) OR (a.kind='site' AND a.site_id=f.site_id)
 OR (a.kind='class' AND a.class_id=f.class_id) OR (a.kind='deployment' AND EXISTS(SELECT 1 FROM public.classes c WHERE c.id=f.class_id AND c.deployment_id=a.deployment_id)))) AS matching_grants
 FROM becomuna_reporting.current_facts f
 WHERE f.metric_code=m.metric_code AND f.currency IS NOT DISTINCT FROM p_currency AND f.owner_id IN (SELECT a.owner_id FROM allowed a)
 AND f.business_at>= (p_start::timestamp AT TIME ZONE 'UTC') AND f.business_at < (p_end::timestamp AT TIME ZONE 'UTC') AND f.recorded_at<=observed_at
 ), classified AS MATERIALIZED (
 SELECT (b.f).*, b.matching_grants, CASE WHEN p_filters='{}' THEN '{}'::jsonb ELSE becomuna_reporting.capture_dimension_evidence(b.f,p_filters) END AS dimension_evidence FROM base b WHERE matching_grants IS NOT NULL
 ), selected AS MATERIALIZED (SELECT * FROM classified WHERE dimension_evidence IS NOT NULL)
 SELECT jsonb_agg(to_jsonb(selected) ORDER BY owner_id,source_table,source_id),count(*),
   CASE WHEN count(person_id)=count(*) THEN count(DISTINCT person_id) ELSE count(*) END,
   CASE m.aggregation WHEN 'distinct_person' THEN count(DISTINCT person_id)::numeric
     WHEN 'ratio' THEN 100*sum(amount)/NULLIF(sum(denominator),0)
     WHEN 'sum' THEN sum(amount) WHEN 'count' THEN count(*)::numeric END
 INTO manifest,n,pop,v FROM selected;
 IF n=0 THEN v:=NULL; ELSIF v IS NULL THEN RAISE EXCEPTION 'invalid aggregate denominator'; END IF;
 manifest:=coalesce(manifest,'[]'::jsonb);
 digest:=encode(sha256(convert_to((jsonb_build_object('version',p_metric_version,'owner',p_owner,'scope',p_scope,'start',p_start,'endExclusive',p_end,'currency',p_currency,'facts',manifest,'filters',p_filters,'grants',grant_evidence))::text,'UTF8')),'hex');
 key:=encode(sha256(convert_to(jsonb_build_array(digest,p_supersedes)::text,'UTF8')),'hex');
 SELECT id INTO result_id FROM public.metric_observations WHERE capture_key=key;
 IF FOUND THEN RETURN result_id; END IF;
 SELECT o.* INTO head FROM public.metric_observations o WHERE o.capture_contract='ws09a-v1'
   AND o.capture_owner_id=p_owner AND o.scope_id=p_scope AND o.metric_version_id=p_metric_version
   AND o.period_start=p_start AND o.period_end=p_end-1 AND o.capture_currency IS NOT DISTINCT FROM p_currency AND o.capture_filters=p_filters AND o.capture_grant_ids=grant_ids
   AND NOT EXISTS(SELECT 1 FROM public.metric_observations child WHERE child.supersedes_id=o.id);
 IF FOUND AND p_supersedes IS NULL THEN
   IF head.input_digest=digest THEN RETURN head.id; END IF;
   RAISE EXCEPTION 'changed inputs require explicit correction predecessor';
 END IF;
 IF p_supersedes IS NOT NULL AND prior.input_digest=digest THEN RETURN prior.id; END IF;
 IF p_supersedes IS NOT NULL AND EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=p_supersedes) THEN RAISE EXCEPTION 'correction head advanced'; END IF;
 result_id:=gen_random_uuid();
 INSERT INTO public.metric_observations(id,metric_version_id,scope_id,value,period_start,period_end,computed_at,source_cutoff_at,population_count,input_digest,capture_contract,capture_owner_id,capture_currency,capture_key,supersedes_id,capture_state,capture_fact_count,capture_filters,capture_grant_ids,capture_grant_evidence,capture_disclosure_floor)
 VALUES(result_id,p_metric_version,p_scope,v,p_start,p_end-1,observed_at,observed_at,pop,digest,'ws09a-v1',p_owner,p_currency,key,p_supersedes,CASE WHEN n=0 THEN 'unavailable' ELSE 'available' END,n,p_filters,grant_ids,grant_evidence,floor_size);
 INSERT INTO public.metric_observation_sources(id,observation_id,fact_at,fact_projection,deduplication_key,deduplication_namespace,
   session_attendance_id,outcome_id,survey_response_id,funding_disbursement_id,organization_id,site_id,operation_id,class_enrollment_id,verified_learning_time_id,assessment_result_id,credit_award_id,official_grade_id,class_session_id,launch_workflow_id,relationship_id,funding_award_id,payment_id,refund_id,campaign_recipient_id,campaign_delivery_id)
 SELECT gen_random_uuid(),result_id,(j->>'business_at')::timestamptz,j-'person_id',
  CASE WHEN m.aggregation='distinct_person' THEN j->>'person_id' ELSE j->>'source_id' END,
  m.metric_code||':v1',
  CASE WHEN j->>'source_table'='session_attendance' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_outcomes' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='survey_responses' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='funding_disbursements' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='organizations' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='sites' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='operations' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_enrollments' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='verified_learning_time' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='assessment_results' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='credit_awards' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='official_academic_grades' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_sessions' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='launch_workflows' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='relationships' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='funding_awards' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='payments' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='refunds' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='campaign_recipients' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='campaign_deliveries' THEN (j->>'source_id')::uuid END
 FROM jsonb_array_elements(manifest) j;
 RETURN result_id;
END
$capture$;

CREATE FUNCTION becomuna_reporting.union_capture_disclosure_status(p_capture uuid,p_grantee uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public SET TimeZone='UTC' AS $$
DECLARE o public.metric_observations%ROWTYPE; m uuid; live jsonb; floor_size int;
BEGIN
 SELECT * INTO o FROM public.metric_observations WHERE id=p_capture AND capture_owner_id=p_grantee AND capture_contract='ws09a-v1' AND cardinality(capture_grant_ids)>0;
 IF NOT FOUND THEN RETURN 'ineligible'; END IF;
 SELECT metric_id INTO m FROM public.metric_versions WHERE id=o.metric_version_id;
 live:=becomuna_reporting.union_grant_evidence(p_grantee,m,o.capture_grant_ids);
 IF live IS DISTINCT FROM o.capture_grant_evidence THEN RETURN 'ineligible'; END IF;
 IF EXISTS(SELECT 1 FROM public.metric_observations c WHERE c.supersedes_id=o.id) THEN RETURN 'superseded'; END IF;
 IF o.capture_state='unavailable' THEN RETURN 'unavailable'; END IF;
 SELECT greatest(o.capture_disclosure_floor,5,max((j->>'min_cell_size')::int)) INTO floor_size FROM jsonb_array_elements(live) j;
 IF o.population_count<floor_size THEN RETURN 'suppressed'; END IF;
 RETURN 'independent_review_required';
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;
