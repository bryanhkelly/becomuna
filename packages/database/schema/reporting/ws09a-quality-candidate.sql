-- Unallocated owner-only quality candidate. Apply after union capture.
-- Expected scopes are captured grant scopes, not an inferred institutional census.
-- Attestations are evidence-backed owner assertions, not verified actor authority or public certification.
CREATE FUNCTION becomuna_reporting.expected_capture_scopes(p_capture uuid) RETURNS TABLE(scope_id uuid,owner_id uuid,fact_count bigint) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 WITH obs AS MATERIALIZED (SELECT * FROM public.metric_observations WHERE id=p_capture AND capture_contract='ws09a-v1'),
 expected AS (SELECT o.scope_id,o.capture_owner_id AS owner_id FROM obs o WHERE cardinality(o.capture_grant_ids)=0
 UNION SELECT (j->>'scope')::uuid,(j->>'owner')::uuid FROM obs o CROSS JOIN LATERAL jsonb_array_elements(o.capture_grant_evidence) j)
 SELECT e.scope_id,e.owner_id,(SELECT count(*) FROM public.metric_observation_sources s CROSS JOIN obs o WHERE s.observation_id=o.id AND
 (cardinality(o.capture_grant_ids)=0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(o.capture_grant_evidence) j WHERE (j->>'scope')::uuid=e.scope_id AND (j->>'owner')::uuid=e.owner_id AND (s.fact_projection->'matching_grants')?(j->>'grant'))))
 FROM expected e
$$;

CREATE TABLE becomuna_reporting.coverage_attestations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 observation_id uuid NOT NULL REFERENCES public.metric_observations(id),
 scope_id uuid NOT NULL REFERENCES public.entity_refs(id),
 owner_id uuid NOT NULL REFERENCES public.organizations(id),
 state text NOT NULL CHECK(state IN ('partial','complete')),
 covered_through timestamptz NOT NULL,
 evidence_version_id uuid NOT NULL REFERENCES public.document_versions(id),
 evidence_digest text NOT NULL,
 preparer_id uuid NOT NULL REFERENCES public.persons(id),
 reviewer_id uuid NOT NULL REFERENCES public.persons(id),
 attested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(preparer_id<>reviewer_id),
 UNIQUE(observation_id,scope_id)
);

CREATE FUNCTION becomuna_reporting.check_coverage_attestation() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE o public.metric_observations%ROWTYPE; expected_owner uuid; doc_digest text;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'immutable coverage attestation' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT o FROM public.metric_observations WHERE id=NEW.observation_id AND capture_contract='ws09a-v1';
 IF EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) THEN RAISE EXCEPTION 'superseded observation' USING ERRCODE='23514'; END IF;
 SELECT e.owner_id INTO expected_owner FROM becomuna_reporting.expected_capture_scopes(o.id) e WHERE e.scope_id=NEW.scope_id;
 IF NOT FOUND OR expected_owner IS DISTINCT FROM NEW.owner_id THEN RAISE EXCEPTION 'coverage scope not in captured population' USING ERRCODE='23514'; END IF;
 SELECT v.digest INTO doc_digest FROM public.document_versions v JOIN public.documents d ON d.id=v.document_id JOIN public.assets a ON a.id=v.asset_id
 WHERE v.id=NEW.evidence_version_id AND d.owner_id=NEW.owner_id AND a.owner_id=NEW.owner_id AND v.digest=a.digest AND length(v.digest)>0;
 IF NOT FOUND OR doc_digest IS DISTINCT FROM NEW.evidence_digest THEN RAISE EXCEPTION 'coverage evidence ownership or digest mismatch' USING ERRCODE='23514'; END IF;
 IF NEW.covered_through>o.source_cutoff_at OR NEW.covered_through< (o.period_start::timestamp AT TIME ZONE 'UTC') OR
 (NEW.state='complete' AND NEW.covered_through<((o.period_end+1)::timestamp AT TIME ZONE 'UTC')) THEN RAISE EXCEPTION 'coverage watermark incompatible with captured period' USING ERRCODE='23514'; END IF;
 NEW.attested_at:=clock_timestamp();
 RETURN NEW;
END $$;

CREATE TRIGGER ws09a_coverage_guard BEFORE INSERT OR UPDATE OR DELETE ON becomuna_reporting.coverage_attestations FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.check_coverage_attestation();

CREATE FUNCTION becomuna_reporting.capture_quality(p_capture uuid,p_max_age interval) RETURNS TABLE(expected_scopes bigint,contributing_scopes bigint,attested_scopes bigint,complete_scopes bigint,missing_scopes bigint,coverage_state text,freshness_state text,oldest_coverage_watermark timestamptz,latest_fact_recorded_at timestamptz,value_state text,candidate_value numeric) LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE o public.metric_observations%ROWTYPE; agg text; is_superseded boolean; closed_period boolean;
BEGIN
 IF p_max_age IS NULL OR p_max_age<=interval '0' THEN RAISE EXCEPTION 'positive freshness interval required'; END IF;
 SELECT * INTO STRICT o FROM public.metric_observations WHERE id=p_capture AND capture_contract='ws09a-v1';
 SELECT aggregation_method INTO agg FROM public.metric_versions WHERE id=o.metric_version_id;
 SELECT EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) INTO is_superseded;
 closed_period:=o.source_cutoff_at>=((o.period_end+1)::timestamp AT TIME ZONE 'UTC');
 RETURN QUERY WITH coverage AS (
 SELECT count(*) AS expected,count(*) FILTER(WHERE e.fact_count>0) AS contributing,count(a.id) AS attested,count(*) FILTER(WHERE a.state='complete') AS complete,min(a.covered_through) AS watermark
 FROM becomuna_reporting.expected_capture_scopes(o.id) e LEFT JOIN becomuna_reporting.coverage_attestations a ON a.observation_id=o.id AND a.scope_id=e.scope_id AND a.owner_id=e.owner_id
 ), fact AS (SELECT max((s.fact_projection->>'recorded_at')::timestamptz) AS latest FROM public.metric_observation_sources s WHERE s.observation_id=o.id)
 SELECT c.expected,c.contributing,c.attested,c.complete,c.expected-c.attested,
 CASE WHEN is_superseded THEN 'superseded' WHEN c.expected=0 THEN 'unknown' WHEN c.complete=c.expected AND closed_period THEN 'attested_complete' WHEN c.attested>0 THEN 'partial' ELSE 'unverified' END,
 CASE WHEN statement_timestamp()-o.source_cutoff_at>p_max_age THEN 'stale' ELSE 'recent_capture' END,
 c.watermark,f.latest,
 CASE WHEN is_superseded THEN 'superseded' WHEN o.capture_fact_count>0 THEN 'observed' WHEN c.expected>0 AND c.complete=c.expected AND closed_period AND agg IN ('count','distinct_count','sum') THEN 'attested_zero_candidate' ELSE 'unavailable' END,
 CASE WHEN is_superseded THEN NULL::numeric WHEN o.capture_fact_count>0 THEN o.value WHEN c.expected>0 AND c.complete=c.expected AND closed_period AND agg IN ('count','distinct_count','sum') THEN 0::numeric ELSE NULL::numeric END
 FROM coverage c CROSS JOIN fact f;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

-- Append-only coverage revisions and fail-closed grant checks.
ALTER TABLE becomuna_reporting.coverage_attestations ADD COLUMN supersedes_id uuid UNIQUE REFERENCES becomuna_reporting.coverage_attestations(id), ADD CHECK(supersedes_id IS DISTINCT FROM id);

CREATE UNIQUE INDEX ws09a_coverage_one_root ON becomuna_reporting.coverage_attestations(observation_id,scope_id) WHERE supersedes_id IS NULL;

ALTER TABLE becomuna_reporting.coverage_attestations DROP CONSTRAINT coverage_attestations_observation_id_scope_id_key;

CREATE OR REPLACE FUNCTION becomuna_reporting.check_coverage_attestation() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE o public.metric_observations%ROWTYPE; expected_owner uuid; doc_digest text; prior becomuna_reporting.coverage_attestations%ROWTYPE;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'immutable coverage attestation' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT o FROM public.metric_observations WHERE id=NEW.observation_id AND capture_contract='ws09a-v1';
 IF EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) THEN RAISE EXCEPTION 'superseded observation' USING ERRCODE='23514'; END IF;
 SELECT e.owner_id INTO expected_owner FROM becomuna_reporting.expected_capture_scopes(o.id) e WHERE e.scope_id=NEW.scope_id;
 IF NOT FOUND OR expected_owner IS DISTINCT FROM NEW.owner_id THEN RAISE EXCEPTION 'coverage scope not in captured population' USING ERRCODE='23514'; END IF;
 SELECT v.digest INTO doc_digest FROM public.document_versions v JOIN public.documents d ON d.id=v.document_id JOIN public.assets a ON a.id=v.asset_id
 WHERE v.id=NEW.evidence_version_id AND d.owner_id=NEW.owner_id AND a.owner_id=NEW.owner_id AND v.digest=a.digest AND length(v.digest)>0;
 IF NOT FOUND OR doc_digest IS DISTINCT FROM NEW.evidence_digest THEN RAISE EXCEPTION 'coverage evidence ownership or digest mismatch' USING ERRCODE='23514'; END IF;
 IF NEW.covered_through>o.source_cutoff_at OR NEW.covered_through< (o.period_start::timestamp AT TIME ZONE 'UTC') OR
 (NEW.state='complete' AND NEW.covered_through<((o.period_end+1)::timestamp AT TIME ZONE 'UTC')) THEN RAISE EXCEPTION 'coverage watermark incompatible with captured period' USING ERRCODE='23514'; END IF;
 IF NEW.supersedes_id IS NOT NULL THEN
 SELECT * INTO STRICT prior FROM becomuna_reporting.coverage_attestations WHERE id=NEW.supersedes_id;
 IF prior.observation_id IS DISTINCT FROM NEW.observation_id OR prior.scope_id IS DISTINCT FROM NEW.scope_id OR prior.owner_id IS DISTINCT FROM NEW.owner_id THEN RAISE EXCEPTION 'incompatible coverage predecessor' USING ERRCODE='23514'; END IF;
 END IF;
 NEW.attested_at:=clock_timestamp();
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION becomuna_reporting.capture_quality(p_capture uuid,p_max_age interval) RETURNS TABLE(expected_scopes bigint,contributing_scopes bigint,attested_scopes bigint,complete_scopes bigint,missing_scopes bigint,coverage_state text,freshness_state text,oldest_coverage_watermark timestamptz,latest_fact_recorded_at timestamptz,value_state text,candidate_value numeric) LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE o public.metric_observations%ROWTYPE; agg text; is_superseded boolean; closed_period boolean; authorization_current boolean:=true;
BEGIN
 IF p_max_age IS NULL OR p_max_age<=interval '0' THEN RAISE EXCEPTION 'positive freshness interval required'; END IF;
 SELECT * INTO STRICT o FROM public.metric_observations WHERE id=p_capture AND capture_contract='ws09a-v1';
 SELECT aggregation_method INTO agg FROM public.metric_versions WHERE id=o.metric_version_id;
 SELECT EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) INTO is_superseded;
 IF cardinality(o.capture_grant_ids)>0 THEN authorization_current:=becomuna_reporting.union_capture_disclosure_status(o.id,o.capture_owner_id)<>'ineligible'; END IF;
 closed_period:=o.source_cutoff_at>=((o.period_end+1)::timestamp AT TIME ZONE 'UTC');
 RETURN QUERY WITH coverage AS (
 SELECT count(*) AS expected,count(*) FILTER(WHERE e.fact_count>0) AS contributing,count(a.id) AS attested,count(*) FILTER(WHERE a.state='complete') AS complete,min(a.covered_through) AS watermark
 FROM becomuna_reporting.expected_capture_scopes(o.id) e LEFT JOIN becomuna_reporting.coverage_attestations a ON a.observation_id=o.id AND a.scope_id=e.scope_id AND a.owner_id=e.owner_id AND NOT EXISTS(SELECT 1 FROM becomuna_reporting.coverage_attestations child WHERE child.supersedes_id=a.id)
 ), fact AS (SELECT max((s.fact_projection->>'recorded_at')::timestamptz) AS latest FROM public.metric_observation_sources s WHERE s.observation_id=o.id)
 SELECT c.expected,c.contributing,c.attested,c.complete,c.expected-c.attested,
 CASE WHEN NOT authorization_current THEN 'ineligible' WHEN is_superseded THEN 'superseded' WHEN c.expected=0 THEN 'unknown' WHEN c.complete=c.expected AND closed_period THEN 'attested_complete' WHEN c.attested>0 THEN 'partial' ELSE 'unverified' END,
 CASE WHEN statement_timestamp()-o.source_cutoff_at>p_max_age THEN 'stale' ELSE 'recent_capture' END,
 c.watermark,f.latest,
 CASE WHEN NOT authorization_current THEN 'ineligible' WHEN is_superseded THEN 'superseded' WHEN o.capture_fact_count>0 THEN 'observed' WHEN c.expected>0 AND c.complete=c.expected AND closed_period AND agg IN ('count','distinct_count','sum') THEN 'attested_zero_candidate' ELSE 'unavailable' END,
 CASE WHEN NOT authorization_current OR is_superseded THEN NULL::numeric WHEN o.capture_fact_count>0 THEN o.value WHEN c.expected>0 AND c.complete=c.expected AND closed_period AND agg IN ('count','distinct_count','sum') THEN 0::numeric ELSE NULL::numeric END
 FROM coverage c CROSS JOIN fact f;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;
