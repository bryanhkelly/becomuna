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

CREATE FUNCTION becomuna_reporting.capture_dimension_evidence(f becomuna_reporting.current_facts,p_filters jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE refs uuid[]; g jsonb:='[]'; t jsonb:='[]'; r jsonb:='[]';
BEGIN
 IF (p_filters?'operation' AND f.operation_id IS DISTINCT FROM (p_filters->>'operation')::uuid)
 OR (p_filters?'class' AND f.class_id IS DISTINCT FROM (p_filters->>'class')::uuid)
 OR (p_filters?'program' AND f.program_id IS DISTINCT FROM (p_filters->>'program')::uuid)
 OR (p_filters?'site' AND f.site_id IS DISTINCT FROM (p_filters->>'site')::uuid) THEN RETURN NULL; END IF;
 IF p_filters?'area' THEN
 SELECT coalesce(jsonb_agg(jsonb_build_object('assignment',a.id,'area',a.area_id,'boundary_version',a.area_version_id,'valid_from',a.valid_from,'valid_to',a.valid_to,'boundary_valid_from',v.valid_from,'boundary_valid_to',v.valid_to) ORDER BY a.id),'[]') INTO g
 FROM public.site_geographic_assignments a JOIN public.geographic_area_versions v ON v.id=a.area_version_id AND v.area_id=a.area_id
 WHERE a.site_id=f.site_id AND a.area_id=(p_filters->>'area')::uuid AND a.valid_from<=f.business_at AND (a.valid_to IS NULL OR a.valid_to>f.business_at)
 AND v.valid_from<=(f.business_at AT TIME ZONE 'UTC')::date AND (v.valid_to IS NULL OR v.valid_to>(f.business_at AT TIME ZONE 'UTC')::date);
 IF g='[]' THEN RETURN NULL; END IF;
 END IF;
 IF p_filters?'tag' OR p_filters?'network' OR p_filters?'relationship' THEN
 SELECT array_agg(e.id) INTO refs FROM public.entity_refs e WHERE
 (e.kind='organization' AND e.organization_id=f.owner_id) OR (e.kind='operation' AND e.operation_id=f.operation_id) OR (e.kind='site' AND e.site_id=f.site_id)
 OR (e.kind='program' AND e.program_id=f.program_id) OR (e.kind='class' AND e.class_id=f.class_id)
 OR (e.kind='deployment' AND EXISTS(SELECT 1 FROM public.classes c WHERE c.id=f.class_id AND c.deployment_id=e.deployment_id));
 END IF;
 IF p_filters?'tag' THEN
 SELECT coalesce(jsonb_agg(jsonb_build_object('assignment',et.id,'tag',et.tag_id,'entity',et.entity_id,'created_at',et.created_at) ORDER BY et.id),'[]') INTO t
 FROM public.entity_tags et JOIN public.tags tag ON tag.id=et.tag_id AND tag.owner_id=f.owner_id WHERE et.entity_id=ANY(refs) AND et.tag_id=(p_filters->>'tag')::uuid;
 IF t='[]' THEN RETURN NULL; END IF;
 END IF;
 IF p_filters?'network' OR p_filters?'relationship' THEN
 SELECT coalesce(jsonb_agg(jsonb_build_object('relationship',rel.id,'source',rel.source_id,'target',rel.target_id,'type',rel.type_id,'state',rel.state,'valid_from',rel.valid_from,'valid_to',rel.valid_to,'network',target.network_id) ORDER BY rel.id),'[]') INTO r
 FROM public.relationships rel JOIN public.entity_refs target ON target.id=rel.target_id
 WHERE rel.source_id=ANY(refs) AND rel.state='accepted' AND target.kind IN ('organization','network')
 AND rel.valid_from<=f.business_at AND (rel.valid_to IS NULL OR rel.valid_to>f.business_at) AND rel.valid_from<=now() AND (rel.valid_to IS NULL OR rel.valid_to>now())
 AND (NOT (p_filters?'network') OR target.network_id=(p_filters->>'network')::uuid) AND (NOT (p_filters?'relationship') OR rel.id=(p_filters->>'relationship')::uuid);
 IF r='[]' THEN RETURN NULL; END IF;
 END IF;
 RETURN jsonb_build_object('geography',g,'tags_at_capture',t,'relationships_at_capture',r);
END $$;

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

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;
