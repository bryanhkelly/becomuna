-- Unallocated candidate. Apply after capture integrity; not a primary migration.
-- Existing unfiltered digest and public owner-only signature remain compatible.
CREATE FUNCTION becomuna_reporting.valid_capture_filters(p jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE k text; v jsonb;
BEGIN
 IF p IS NULL OR jsonb_typeof(p)<>'object' THEN RETURN false; END IF;
 FOR k,v IN SELECT key,value FROM jsonb_each(p) LOOP
  IF k NOT IN ('operation','class','program','site','area','tag','network','relationship') OR jsonb_typeof(v)<>'string' OR (v#>>'{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $$;

ALTER TABLE public.metric_observations ADD COLUMN capture_filters jsonb NOT NULL DEFAULT '{}'::jsonb, ADD CONSTRAINT ws09a_capture_filters CHECK (becomuna_reporting.valid_capture_filters(capture_filters) AND (capture_contract IS NOT NULL OR capture_filters='{}'::jsonb));

CREATE UNIQUE INDEX ws09a_one_filtered_capture_root ON public.metric_observations(capture_owner_id,scope_id,metric_version_id,period_start,period_end,capture_currency,capture_filters) NULLS NOT DISTINCT WHERE capture_contract='ws09a-v1' AND supersedes_id IS NULL;

DROP INDEX public.ws09a_one_capture_root;

CREATE FUNCTION becomuna_reporting.fact_filter_evidence(p_metric text,p_source uuid,p_owner uuid,p_filters jsonb) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
SELECT jsonb_build_object(
 'geography',COALESCE((SELECT jsonb_agg(jsonb_build_object('assignment',g.id,'area',g.area_id,'boundary_version',g.area_version_id,'valid_from',g.valid_from,'valid_to',g.valid_to,'boundary_valid_from',v.valid_from,'boundary_valid_to',v.valid_to) ORDER BY g.id)
 FROM becomuna_reporting.current_facts f JOIN public.site_geographic_assignments g ON g.site_id=f.site_id
 JOIN public.geographic_area_versions v ON v.id=g.area_version_id AND v.area_id=g.area_id
 WHERE f.metric_code=p_metric AND f.source_id=p_source AND f.owner_id=p_owner AND g.area_id=(p_filters->>'area')::uuid
 AND g.valid_from<=f.business_at AND (g.valid_to IS NULL OR g.valid_to>f.business_at)
 AND v.valid_from<=(f.business_at AT TIME ZONE 'UTC')::date AND (v.valid_to IS NULL OR v.valid_to>(f.business_at AT TIME ZONE 'UTC')::date)),'[]'::jsonb),
 'tags_at_capture',COALESCE((SELECT jsonb_agg(jsonb_build_object('assignment',t.id,'tag',t.tag_id,'entity',t.entity_id,'created_at',t.created_at) ORDER BY t.id)
 FROM becomuna_reporting.fact_entity_scopes s JOIN public.entity_tags t ON t.entity_id=s.scope_id JOIN public.tags tag ON tag.id=t.tag_id AND tag.owner_id=s.owner_id
 WHERE s.metric_code=p_metric AND s.source_id=p_source AND s.owner_id=p_owner AND t.tag_id=(p_filters->>'tag')::uuid),'[]'::jsonb),
 'relationships_at_capture',COALESCE((SELECT jsonb_agg(jsonb_build_object('relationship',r.id,'source',r.source_id,'target',r.target_id,'type',r.type_id,'state',r.state,'valid_from',r.valid_from,'valid_to',r.valid_to,'network',fr.network_id) ORDER BY r.id)
 FROM becomuna_reporting.fact_formal_relationships fr JOIN public.relationships r ON r.id=fr.relationship_id
 WHERE fr.metric_code=p_metric AND fr.source_id=p_source AND fr.owner_id=p_owner AND (p_filters?'network' OR p_filters?'relationship')
 AND (NOT (p_filters?'network') OR fr.network_id=(p_filters->>'network')::uuid) AND (NOT (p_filters?'relationship') OR fr.relationship_id=(p_filters->>'relationship')::uuid)),'[]'::jsonb))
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
 OR p.capture_currency IS DISTINCT FROM NEW.capture_currency OR p.capture_filters IS DISTINCT FROM NEW.capture_filters THEN
  RAISE EXCEPTION 'incompatible reporting capture predecessor' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION becomuna_reporting.capture_metric_filtered(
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
      OR prior.capture_currency IS DISTINCT FROM p_currency OR prior.capture_filters IS DISTINCT FROM p_filters THEN
     RAISE EXCEPTION 'incompatible correction predecessor';
   END IF;
 END IF;
 WITH selected AS MATERIALIZED (
 SELECT f.*, CASE WHEN p_filters='{}'::jsonb THEN NULL ELSE becomuna_reporting.fact_filter_evidence(f.metric_code,f.source_id,f.owner_id,p_filters) END AS dimension_evidence
 FROM becomuna_reporting.current_facts f
 WHERE f.metric_code=m.metric_code AND f.owner_id=p_owner AND f.currency IS NOT DISTINCT FROM p_currency
   AND f.business_at>= (p_start::timestamp AT TIME ZONE 'UTC') AND f.business_at < (p_end::timestamp AT TIME ZONE 'UTC')
   AND f.recorded_at<=observed_at
   AND (NOT (p_filters?'operation') OR f.operation_id=(p_filters->>'operation')::uuid)
   AND (NOT (p_filters?'class') OR f.class_id=(p_filters->>'class')::uuid)
   AND (NOT (p_filters?'program') OR f.program_id=(p_filters->>'program')::uuid)
   AND (NOT (p_filters?'site') OR f.site_id=(p_filters->>'site')::uuid)
   AND (NOT (p_filters?'area') OR EXISTS (SELECT 1 FROM becomuna_reporting.fact_geography g WHERE g.metric_code=f.metric_code AND g.source_id=f.source_id AND g.owner_id=f.owner_id AND g.area_id=(p_filters->>'area')::uuid))
   AND (NOT (p_filters?'tag') OR EXISTS (SELECT 1 FROM becomuna_reporting.fact_current_tags t WHERE t.metric_code=f.metric_code AND t.source_id=f.source_id AND t.owner_id=f.owner_id AND t.tag_id=(p_filters->>'tag')::uuid))
   AND (NOT (p_filters?'network' OR p_filters?'relationship') OR EXISTS (
      SELECT 1 FROM becomuna_reporting.fact_formal_relationships r WHERE r.metric_code=f.metric_code AND r.source_id=f.source_id AND r.owner_id=f.owner_id
      AND (NOT (p_filters?'network') OR r.network_id=(p_filters->>'network')::uuid)
      AND (NOT (p_filters?'relationship') OR r.relationship_id=(p_filters->>'relationship')::uuid)))
   AND EXISTS(SELECT 1 FROM becomuna_reporting.fact_entity_scopes s
     WHERE s.metric_code=f.metric_code AND s.source_id=f.source_id AND s.owner_id=f.owner_id AND s.scope_id=p_scope)
 )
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
   AND o.period_start=p_start AND o.period_end=p_end-1 AND o.capture_currency IS NOT DISTINCT FROM p_currency AND o.capture_filters=p_filters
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

CREATE OR REPLACE FUNCTION becomuna_reporting.capture_metric(p_owner uuid,p_scope uuid,p_metric_version uuid,p_start date,p_end date,p_currency text DEFAULT NULL,p_supersedes uuid DEFAULT NULL) RETURNS uuid LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public AS $$ SELECT becomuna_reporting.capture_metric_filtered(p_owner,p_scope,p_metric_version,p_start,p_end,p_currency,p_supersedes,'{}'::jsonb) $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC,becomuna_app,becomuna_api_runtime;
