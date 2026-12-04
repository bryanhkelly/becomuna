-- Unallocated owner-only candidate; explicit scoped permission and active self sessions.
-- Apply after governance candidate. No default roles or runtime grants.
SELECT becomuna_auth.ensure_permission(p) FROM unnest(ARRAY['reporting_capture','reporting_coverage_prepare','reporting_coverage_review']) p;

CREATE TABLE becomuna_reporting.capture_actor_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), observation_id uuid NOT NULL REFERENCES public.metric_observations(id),
 actor_id uuid NOT NULL REFERENCES public.persons(id), session_id uuid NOT NULL REFERENCES public.auth_sessions(id),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(observation_id,actor_id,session_id)
);

CREATE TABLE becomuna_reporting.coverage_proposals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), observation_id uuid NOT NULL REFERENCES public.metric_observations(id),
 scope_id uuid NOT NULL REFERENCES public.entity_refs(id), owner_id uuid NOT NULL REFERENCES public.organizations(id),
 state text NOT NULL CHECK(state IN ('partial','complete')), covered_through timestamptz NOT NULL,
 evidence_version_id uuid NOT NULL REFERENCES public.document_versions(id), evidence_digest text NOT NULL,
 preparer_id uuid NOT NULL REFERENCES public.persons(id), preparer_session_id uuid NOT NULL REFERENCES public.auth_sessions(id),
 supersedes_id uuid REFERENCES becomuna_reporting.coverage_attestations(id), proposed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE becomuna_reporting.coverage_proposal_decisions (
 proposal_id uuid PRIMARY KEY REFERENCES becomuna_reporting.coverage_proposals(id),
 reviewer_id uuid NOT NULL REFERENCES public.persons(id), reviewer_session_id uuid NOT NULL REFERENCES public.auth_sessions(id),
 decision text NOT NULL CHECK(decision IN ('approved','rejected')), attestation_id uuid UNIQUE REFERENCES becomuna_reporting.coverage_attestations(id),
 decided_at timestamptz NOT NULL DEFAULT clock_timestamp(), CHECK((decision='approved')=(attestation_id IS NOT NULL))
);

CREATE TRIGGER ws09a_immutable_actor_record BEFORE UPDATE OR DELETE ON becomuna_reporting.capture_actor_receipts FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.immutable_review_record();

CREATE TRIGGER ws09a_immutable_actor_record BEFORE UPDATE OR DELETE ON becomuna_reporting.coverage_proposals FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.immutable_review_record();

CREATE TRIGGER ws09a_immutable_actor_record BEFORE UPDATE OR DELETE ON becomuna_reporting.coverage_proposal_decisions FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.immutable_review_record();

CREATE FUNCTION becomuna_reporting.require_capture_actor(p_session uuid,p_digest text,p_org uuid,p_permission text) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid;
BEGIN
 a:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF p_permission NOT IN ('reporting_capture','reporting_coverage_prepare','reporting_coverage_review') OR NOT becomuna_auth.actor_has_organization_permission(p_org,p_permission) THEN RAISE EXCEPTION 'capture or coverage command not authorized' USING ERRCODE='42501'; END IF;
 RETURN a;
END $$;

CREATE FUNCTION becomuna_reporting.actor_capture(p_session uuid,p_digest text,p_org uuid,p_scope uuid,p_metric uuid,p_start date,p_end date,p_grants uuid[],p_currency text,p_predecessor uuid,p_filters jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; x uuid;
BEGIN
 a:=becomuna_reporting.require_capture_actor(p_session,p_digest,p_org,'reporting_capture');
 IF p_grants IS NULL THEN RAISE EXCEPTION 'explicit grant set required' USING ERRCODE='23514'; END IF;
 IF cardinality(p_grants)=0 THEN
 x:=becomuna_reporting.capture_metric_filtered(p_org,p_scope,p_metric,p_start,p_end,p_currency,p_predecessor,p_filters);
 ELSE
 IF p_scope IS NOT NULL THEN RAISE EXCEPTION 'union scope is derived from grantee' USING ERRCODE='23514'; END IF;
 x:=becomuna_reporting.capture_granted_union(p_org,p_metric,p_start,p_end,p_grants,p_currency,p_predecessor,p_filters);
 END IF;
 INSERT INTO becomuna_reporting.capture_actor_receipts(observation_id,actor_id,session_id) VALUES(x,a,p_session) ON CONFLICT DO NOTHING;
 RETURN x;
END $$;

CREATE FUNCTION becomuna_reporting.validate_coverage_proposal(p_observation uuid,p_scope uuid,p_org uuid,p_state text,p_watermark timestamptz,p_evidence uuid,p_digest text,p_predecessor uuid) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE o public.metric_observations%ROWTYPE; current_id uuid;
BEGIN
 SELECT * INTO o FROM public.metric_observations WHERE id=p_observation AND capture_contract='ws09a-v1';
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) OR NOT EXISTS(SELECT 1 FROM becomuna_reporting.expected_capture_scopes(o.id) e WHERE e.scope_id=p_scope AND e.owner_id=p_org) OR (cardinality(o.capture_grant_ids)>0 AND becomuna_reporting.union_capture_disclosure_status(o.id,o.capture_owner_id)='ineligible') THEN RAISE EXCEPTION 'coverage population not authorized' USING ERRCODE='42501'; END IF;
 IF p_state IS NULL OR p_state NOT IN ('partial','complete') OR p_watermark IS NULL OR p_watermark>o.source_cutoff_at OR p_watermark<(o.period_start::timestamp AT TIME ZONE 'UTC') OR (p_state='complete' AND p_watermark<((o.period_end+1)::timestamp AT TIME ZONE 'UTC')) THEN RAISE EXCEPTION 'invalid coverage watermark' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.document_versions v JOIN public.documents d ON d.id=v.document_id JOIN public.assets a ON a.id=v.asset_id WHERE v.id=p_evidence AND d.owner_id=p_org AND a.owner_id=p_org AND v.digest=a.digest AND v.digest=p_digest AND length(v.digest)>0) THEN RAISE EXCEPTION 'invalid coverage evidence' USING ERRCODE='23514'; END IF;
 SELECT a.id INTO current_id FROM becomuna_reporting.coverage_attestations a WHERE a.observation_id=o.id AND a.scope_id=p_scope AND NOT EXISTS(SELECT 1 FROM becomuna_reporting.coverage_attestations c WHERE c.supersedes_id=a.id);
 IF current_id IS DISTINCT FROM p_predecessor THEN RAISE EXCEPTION 'coverage predecessor not current' USING ERRCODE='23514'; END IF;
END $$;

CREATE FUNCTION becomuna_reporting.propose_coverage(p_session uuid,p_digest text,p_org uuid,p_observation uuid,p_scope uuid,p_state text,p_watermark timestamptz,p_evidence uuid,p_evidence_digest text,p_predecessor uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; x uuid;
BEGIN
 a:=becomuna_reporting.require_capture_actor(p_session,p_digest,p_org,'reporting_coverage_prepare');
 PERFORM pg_advisory_xact_lock(hashtextextended('coverage:'||p_observation::text||':'||p_scope::text,0));
 PERFORM becomuna_reporting.validate_coverage_proposal(p_observation,p_scope,p_org,p_state,p_watermark,p_evidence,p_evidence_digest,p_predecessor);
 INSERT INTO becomuna_reporting.coverage_proposals(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,preparer_session_id,supersedes_id)
 VALUES(p_observation,p_scope,p_org,p_state,p_watermark,p_evidence,p_evidence_digest,a,p_session,p_predecessor) RETURNING id INTO x;
 RETURN x;
END $$;

CREATE FUNCTION becomuna_reporting.decide_coverage(p_session uuid,p_digest text,p_org uuid,p_proposal uuid,p_decision text) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; p becomuna_reporting.coverage_proposals%ROWTYPE; x uuid;
BEGIN
 a:=becomuna_reporting.require_capture_actor(p_session,p_digest,p_org,'reporting_coverage_review');
 SELECT * INTO p FROM becomuna_reporting.coverage_proposals WHERE id=p_proposal AND owner_id=p_org;
 IF NOT FOUND OR p.preparer_id=a THEN RAISE EXCEPTION 'independent coverage reviewer required' USING ERRCODE='42501'; END IF;
 IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'invalid coverage decision' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('coverage:'||p.observation_id::text||':'||p.scope_id::text,0));
 IF EXISTS(SELECT 1 FROM becomuna_reporting.coverage_proposal_decisions WHERE proposal_id=p.id) THEN RAISE EXCEPTION 'coverage proposal already decided' USING ERRCODE='23505'; END IF;
 IF p_decision='approved' THEN
 PERFORM becomuna_reporting.validate_coverage_proposal(p.observation_id,p.scope_id,p.owner_id,p.state,p.covered_through,p.evidence_version_id,p.evidence_digest,p.supersedes_id);
 INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id,supersedes_id)
 VALUES(p.observation_id,p.scope_id,p.owner_id,p.state,p.covered_through,p.evidence_version_id,p.evidence_digest,p.preparer_id,a,p.supersedes_id) RETURNING id INTO x;
 END IF;
 INSERT INTO becomuna_reporting.coverage_proposal_decisions(proposal_id,reviewer_id,reviewer_session_id,decision,attestation_id) VALUES(p.id,a,p_session,p_decision,x);
 RETURN x;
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
