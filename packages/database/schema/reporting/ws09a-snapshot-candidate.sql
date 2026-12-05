-- Unallocated snapshot model delta; disposable execution only, not a forward migration.
ALTER TABLE public.metric_observations
 ALTER COLUMN value DROP NOT NULL,
 ADD COLUMN capture_contract text,
 ADD COLUMN capture_state text,
 ADD COLUMN capture_fact_count bigint,
 ADD COLUMN capture_owner_id uuid REFERENCES public.organizations(id),
 ADD COLUMN capture_currency text,
 ADD COLUMN capture_key text UNIQUE,
 ADD COLUMN supersedes_id uuid UNIQUE REFERENCES public.metric_observations(id),
 ADD CONSTRAINT metric_observations_capture_context CHECK (
 (capture_contract IS NULL AND capture_owner_id IS NULL AND capture_currency IS NULL AND capture_key IS NULL AND supersedes_id IS NULL AND capture_state IS NULL AND capture_fact_count IS NULL AND value IS NOT NULL) OR (capture_contract IS NOT NULL AND capture_contract = 'ws09a-v1' AND capture_owner_id IS NOT NULL AND capture_key IS NOT NULL AND capture_state IS NOT NULL AND capture_fact_count IS NOT NULL AND capture_fact_count >= 0 AND (supersedes_id IS NULL OR supersedes_id <> id) AND ((capture_state = 'available' AND value IS NOT NULL AND capture_fact_count > 0) OR (capture_state = 'unavailable' AND value IS NULL AND capture_fact_count = 0 AND population_count = 0)))
 );
ALTER TABLE public.metric_observation_sources DROP CONSTRAINT metric_observation_sources_exactly_one;
ALTER TABLE public.metric_observation_sources
 ADD COLUMN organization_id uuid REFERENCES public.organizations(id),
 ADD UNIQUE (observation_id,organization_id),
 ADD COLUMN site_id uuid REFERENCES public.sites(id),
 ADD UNIQUE (observation_id,site_id),
 ADD COLUMN operation_id uuid REFERENCES public.operations(id),
 ADD UNIQUE (observation_id,operation_id),
 ADD COLUMN class_enrollment_id uuid REFERENCES public.class_enrollments(id),
 ADD UNIQUE (observation_id,class_enrollment_id),
 ADD COLUMN verified_learning_time_id uuid REFERENCES public.verified_learning_time(id),
 ADD UNIQUE (observation_id,verified_learning_time_id),
 ADD COLUMN assessment_result_id uuid REFERENCES public.assessment_results(id),
 ADD UNIQUE (observation_id,assessment_result_id),
 ADD COLUMN credit_award_id uuid REFERENCES public.credit_awards(id),
 ADD UNIQUE (observation_id,credit_award_id),
 ADD COLUMN official_grade_id uuid REFERENCES public.official_academic_grades(id),
 ADD UNIQUE (observation_id,official_grade_id),
 ADD COLUMN class_session_id uuid REFERENCES public.class_sessions(id),
 ADD UNIQUE (observation_id,class_session_id),
 ADD COLUMN launch_workflow_id uuid REFERENCES public.launch_workflows(id),
 ADD UNIQUE (observation_id,launch_workflow_id),
 ADD COLUMN relationship_id uuid REFERENCES public.relationships(id),
 ADD UNIQUE (observation_id,relationship_id),
 ADD COLUMN funding_award_id uuid REFERENCES public.funding_awards(id),
 ADD UNIQUE (observation_id,funding_award_id),
 ADD COLUMN payment_id uuid REFERENCES public.payments(id),
 ADD UNIQUE (observation_id,payment_id),
 ADD COLUMN refund_id uuid REFERENCES public.refunds(id),
 ADD UNIQUE (observation_id,refund_id),
 ADD COLUMN campaign_recipient_id uuid REFERENCES public.campaign_recipients(id),
 ADD UNIQUE (observation_id,campaign_recipient_id),
 ADD COLUMN campaign_delivery_id uuid REFERENCES public.campaign_deliveries(id),
 ADD UNIQUE (observation_id,campaign_delivery_id),
 ADD CONSTRAINT metric_observation_sources_exactly_one CHECK (num_nonnulls(enrollment_id,session_attendance_id,outcome_id,survey_response_id,funding_disbursement_id,organization_id,site_id,operation_id,class_enrollment_id,verified_learning_time_id,assessment_result_id,credit_award_id,official_grade_id,class_session_id,launch_workflow_id,relationship_id,funding_award_id,payment_id,refund_id,campaign_recipient_id,campaign_delivery_id)=1);
CREATE INDEX ON public.metric_observation_sources(organization_id);
CREATE INDEX ON public.metric_observation_sources(site_id);
CREATE INDEX ON public.metric_observation_sources(operation_id);
CREATE INDEX ON public.metric_observation_sources(class_enrollment_id);
CREATE INDEX ON public.metric_observation_sources(verified_learning_time_id);
CREATE INDEX ON public.metric_observation_sources(assessment_result_id);
CREATE INDEX ON public.metric_observation_sources(credit_award_id);
CREATE INDEX ON public.metric_observation_sources(official_grade_id);
CREATE INDEX ON public.metric_observation_sources(class_session_id);
CREATE INDEX ON public.metric_observation_sources(launch_workflow_id);
CREATE INDEX ON public.metric_observation_sources(relationship_id);
CREATE INDEX ON public.metric_observation_sources(funding_award_id);
CREATE INDEX ON public.metric_observation_sources(payment_id);
CREATE INDEX ON public.metric_observation_sources(refund_id);
CREATE INDEX ON public.metric_observation_sources(campaign_recipient_id);
CREATE INDEX ON public.metric_observation_sources(campaign_delivery_id);

-- Only candidate observations and their pins become immutable; preexisting legacy behavior is unchanged.
CREATE FUNCTION becomuna_reporting.protect_capture() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='metric_observations' THEN
   IF OLD.capture_contract='ws09a-v1' THEN RAISE EXCEPTION 'immutable reporting capture'; END IF;
 ELSE
   IF EXISTS(SELECT 1 FROM public.metric_observations o WHERE o.id=OLD.observation_id AND o.capture_contract='ws09a-v1') THEN
     RAISE EXCEPTION 'immutable reporting source pin';
   END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ws09a_protect_observation BEFORE UPDATE OR DELETE ON public.metric_observations
 FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.protect_capture();
CREATE TRIGGER ws09a_protect_source_pin BEFORE UPDATE OR DELETE ON public.metric_observation_sources
 FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.protect_capture();

-- A metric version is an owner-approved catalog contract, not a UI definition.
-- Seed only on the disposable candidate; conflicting existing version is not overwritten.
INSERT INTO public.metric_definitions(id,code,name)
SELECT md5('ws09a:metric:'||metric_code)::uuid,metric_code,replace(metric_code,'_',' ')
FROM becomuna_reporting.metric_catalog ON CONFLICT(code) DO NOTHING;
INSERT INTO public.metric_versions(id,metric_id,revision,grain,calculation,state,unit,eligible_population,aggregation_method)
SELECT md5('ws09a:version:'||m.metric_code)::uuid,d.id,1,m.grain,
 jsonb_build_object('candidate','ws09a-v1','source',m.source_table,'timeBasis',m.time_basis,'historyKind',m.history_kind),
 'published',m.unit,jsonb_build_object('definition',m.population),
 CASE m.aggregation WHEN 'distinct_person' THEN 'distinct_count' WHEN 'ratio' THEN 'rate' ELSE m.aggregation END
FROM becomuna_reporting.metric_catalog m JOIN public.metric_definitions d ON d.code=m.metric_code
ON CONFLICT(metric_id,revision) DO NOTHING;

-- Capture current observed facts in one statement snapshot. This is not a historical reconstruction.
-- One explicit tenant, exact direct scope, UTC date window [start,end), single currency.
-- No measured-zero claim for absent source rows; persist an unavailable capture with NULL value. No source identity or digest is exposed to app roles.
CREATE FUNCTION becomuna_reporting.capture_metric(
 p_owner uuid,p_scope uuid,p_metric_version uuid,p_start date,p_end date,
 p_currency text DEFAULT NULL,p_supersedes uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public
AS $capture$
DECLARE m record; prior public.metric_observations%ROWTYPE; head public.metric_observations%ROWTYPE; manifest jsonb; v numeric;
 n bigint; pop bigint; digest text; key text; result_id uuid; observed_at timestamptz:=statement_timestamp();
BEGIN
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
 PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('|',p_owner,p_scope,p_metric_version,p_start,p_end,coalesce(p_currency,'-')),0));
 IF p_supersedes IS NOT NULL THEN
   SELECT * INTO STRICT prior FROM public.metric_observations WHERE id=p_supersedes;
   IF prior.capture_contract IS DISTINCT FROM 'ws09a-v1' OR prior.capture_owner_id IS DISTINCT FROM p_owner
      OR prior.scope_id IS DISTINCT FROM p_scope OR prior.metric_version_id IS DISTINCT FROM p_metric_version
      OR prior.period_start IS DISTINCT FROM p_start OR prior.period_end IS DISTINCT FROM p_end-1
      OR prior.capture_currency IS DISTINCT FROM p_currency THEN
     RAISE EXCEPTION 'incompatible correction predecessor';
   END IF;
 END IF;
 WITH selected AS MATERIALIZED (
 SELECT f.* FROM becomuna_reporting.current_facts f
 WHERE f.metric_code=m.metric_code AND f.owner_id=p_owner AND f.currency IS NOT DISTINCT FROM p_currency
   AND f.business_at>= (p_start::timestamp AT TIME ZONE 'UTC') AND f.business_at < (p_end::timestamp AT TIME ZONE 'UTC')
   AND f.recorded_at<=observed_at AND EXISTS(SELECT 1 FROM becomuna_reporting.fact_entity_scopes s
     WHERE s.metric_code=f.metric_code AND s.source_id=f.source_id AND s.owner_id=f.owner_id AND s.scope_id=p_scope)
 )
 SELECT jsonb_agg(to_jsonb(selected) ORDER BY source_table,source_id),count(*),
   CASE WHEN count(person_id)=count(*) THEN count(DISTINCT person_id) ELSE count(*) END,
   CASE m.aggregation WHEN 'distinct_person' THEN count(DISTINCT person_id)::numeric
     WHEN 'ratio' THEN 100*sum(amount)/NULLIF(sum(denominator),0)
     WHEN 'sum' THEN sum(amount) WHEN 'count' THEN count(*)::numeric END
 INTO manifest,n,pop,v FROM selected;
 IF n=0 THEN v:=NULL; ELSIF v IS NULL THEN RAISE EXCEPTION 'invalid aggregate denominator'; END IF;
 manifest:=coalesce(manifest,'[]'::jsonb);
 digest:=encode(sha256(convert_to(jsonb_build_object('version',p_metric_version,'owner',p_owner,'scope',p_scope,'start',p_start,'endExclusive',p_end,'currency',p_currency,'facts',manifest)::text,'UTF8')),'hex');
 key:=encode(sha256(convert_to(jsonb_build_array(digest,p_supersedes)::text,'UTF8')),'hex');
 SELECT id INTO result_id FROM public.metric_observations WHERE capture_key=key;
 IF FOUND THEN RETURN result_id; END IF;
 SELECT o.* INTO head FROM public.metric_observations o WHERE o.capture_contract='ws09a-v1'
   AND o.capture_owner_id=p_owner AND o.scope_id=p_scope AND o.metric_version_id=p_metric_version
   AND o.period_start=p_start AND o.period_end=p_end-1 AND o.capture_currency IS NOT DISTINCT FROM p_currency
   AND NOT EXISTS(SELECT 1 FROM public.metric_observations child WHERE child.supersedes_id=o.id);
 IF FOUND AND p_supersedes IS NULL THEN
   IF head.input_digest=digest THEN RETURN head.id; END IF;
   RAISE EXCEPTION 'changed inputs require explicit correction predecessor';
 END IF;
 IF p_supersedes IS NOT NULL AND prior.input_digest=digest THEN RETURN prior.id; END IF;
 IF p_supersedes IS NOT NULL AND EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=p_supersedes) THEN RAISE EXCEPTION 'correction head advanced'; END IF;
 result_id:=gen_random_uuid();
 INSERT INTO public.metric_observations(id,metric_version_id,scope_id,value,period_start,period_end,computed_at,source_cutoff_at,population_count,input_digest,capture_contract,capture_owner_id,capture_currency,capture_key,supersedes_id,capture_state,capture_fact_count)
 VALUES(result_id,p_metric_version,p_scope,v,p_start,p_end-1,observed_at,observed_at,pop,digest,'ws09a-v1',p_owner,p_currency,key,p_supersedes,CASE WHEN n=0 THEN 'unavailable' ELSE 'available' END,n);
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

-- Owner-only eligibility check; not a public release. No values or identities leave this gate.
CREATE FUNCTION becomuna_reporting.capture_disclosure_status(p_capture uuid,p_grant uuid,p_grantee uuid)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $disclosure$
 SELECT coalesce((
   SELECT CASE
    WHEN o.capture_contract IS DISTINCT FROM 'ws09a-v1' THEN 'ineligible'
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

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;
