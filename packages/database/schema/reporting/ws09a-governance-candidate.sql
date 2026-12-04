-- Unallocated owner-only governance candidate; no publication or runtime grants.
-- Permission codes intentionally not assigned to existing roles pending policy approval.
SELECT becomuna_auth.ensure_permission(p) FROM unnest(ARRAY['reporting_prepare','reporting_review','reporting_read_status','reporting_revoke']) p;

CREATE TABLE becomuna_reporting.report_review_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 observation_id uuid NOT NULL UNIQUE REFERENCES public.metric_observations(id),
 organization_id uuid NOT NULL REFERENCES public.organizations(id),
 prepared_by uuid NOT NULL REFERENCES public.persons(id),
 prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 input_digest text NOT NULL,
 quality_snapshot jsonb NOT NULL,
 coverage_digest text NOT NULL
);

CREATE TABLE becomuna_reporting.report_review_decisions (
 request_id uuid PRIMARY KEY REFERENCES becomuna_reporting.report_review_requests(id),
 reviewed_by uuid NOT NULL REFERENCES public.persons(id),
 decision text NOT NULL CHECK(decision IN ('approved','rejected')),
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE becomuna_reporting.report_review_revocations (
 request_id uuid PRIMARY KEY REFERENCES becomuna_reporting.report_review_requests(id),
 revoked_by uuid NOT NULL REFERENCES public.persons(id),
 revoked_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION becomuna_reporting.immutable_review_record() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'immutable reporting review record' USING ERRCODE='23514'; END $$;

CREATE TRIGGER ws09a_immutable_review BEFORE UPDATE OR DELETE ON becomuna_reporting.report_review_requests FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.immutable_review_record();

CREATE TRIGGER ws09a_immutable_review BEFORE UPDATE OR DELETE ON becomuna_reporting.report_review_decisions FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.immutable_review_record();

CREATE TRIGGER ws09a_immutable_review BEFORE UPDATE OR DELETE ON becomuna_reporting.report_review_revocations FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.immutable_review_record();

CREATE FUNCTION becomuna_reporting.require_reporting_actor(p_session uuid,p_digest text,p_org uuid,p_permission text) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid;
BEGIN
 a:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF p_permission NOT IN ('reporting_prepare','reporting_review','reporting_read_status','reporting_revoke') OR NOT becomuna_auth.actor_has_organization_permission(p_org,p_permission) THEN RAISE EXCEPTION 'reporting command not authorized' USING ERRCODE='42501'; END IF;
 RETURN a;
END $$;

CREATE FUNCTION becomuna_reporting.review_coverage_digest(p_observation uuid) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public SET TimeZone='UTC' AS $$
 SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.scope_id),'[]'::jsonb)::text,'UTF8')),'hex')
 FROM becomuna_reporting.coverage_attestations a WHERE a.observation_id=p_observation AND NOT EXISTS(SELECT 1 FROM becomuna_reporting.coverage_attestations c WHERE c.supersedes_id=a.id)
$$;

CREATE FUNCTION becomuna_reporting.prepare_review(p_session uuid,p_digest text,p_org uuid,p_observation uuid) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; o public.metric_observations%ROWTYPE; r becomuna_reporting.report_review_requests%ROWTYPE; q jsonb; d text; result uuid;
BEGIN
 a:=becomuna_reporting.require_reporting_actor(p_session,p_digest,p_org,'reporting_prepare');
 PERFORM pg_advisory_xact_lock(hashtextextended('report-review:'||p_observation::text,0));
 SELECT * INTO o FROM public.metric_observations WHERE id=p_observation AND capture_owner_id=p_org AND capture_contract='ws09a-v1';
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) OR (cardinality(o.capture_grant_ids)>0 AND becomuna_reporting.union_capture_disclosure_status(o.id,p_org)='ineligible') THEN RAISE EXCEPTION 'reporting observation not eligible' USING ERRCODE='42501'; END IF;
 SELECT to_jsonb(x)-'candidate_value' INTO q FROM becomuna_reporting.capture_quality(o.id,interval '1 day') x;
 d:=becomuna_reporting.review_coverage_digest(o.id);
 SELECT * INTO r FROM becomuna_reporting.report_review_requests WHERE observation_id=o.id;
 IF FOUND THEN
 IF r.prepared_by=a AND r.coverage_digest=d AND r.input_digest=o.input_digest AND NOT EXISTS(SELECT 1 FROM becomuna_reporting.report_review_revocations WHERE request_id=r.id) THEN RETURN r.id; END IF;
 RAISE EXCEPTION 'review already exists or inputs changed' USING ERRCODE='23514';
 END IF;
 INSERT INTO becomuna_reporting.report_review_requests(observation_id,organization_id,prepared_by,input_digest,quality_snapshot,coverage_digest) VALUES(o.id,p_org,a,o.input_digest,q,d) RETURNING id INTO result;
 RETURN result;
END $$;

CREATE FUNCTION becomuna_reporting.decide_review(p_session uuid,p_digest text,p_org uuid,p_request uuid,p_decision text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; r becomuna_reporting.report_review_requests%ROWTYPE; o public.metric_observations%ROWTYPE;
BEGIN
 a:=becomuna_reporting.require_reporting_actor(p_session,p_digest,p_org,'reporting_review');
 SELECT * INTO r FROM becomuna_reporting.report_review_requests WHERE id=p_request AND organization_id=p_org;
 IF NOT FOUND OR r.prepared_by=a THEN RAISE EXCEPTION 'independent reporting reviewer required' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('report-review:'||r.observation_id::text,0));
 SELECT * INTO STRICT o FROM public.metric_observations WHERE id=r.observation_id;
 IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'invalid review decision' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_reporting.report_review_revocations WHERE request_id=r.id) OR EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) OR r.coverage_digest IS DISTINCT FROM becomuna_reporting.review_coverage_digest(o.id) OR (cardinality(o.capture_grant_ids)>0 AND becomuna_reporting.union_capture_disclosure_status(o.id,p_org)='ineligible') THEN RAISE EXCEPTION 'report review inputs no longer current' USING ERRCODE='42501'; END IF;
 INSERT INTO becomuna_reporting.report_review_decisions(request_id,reviewed_by,decision) VALUES(r.id,a,p_decision);
END $$;

CREATE FUNCTION becomuna_reporting.revoke_review(p_session uuid,p_digest text,p_org uuid,p_request uuid) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; r becomuna_reporting.report_review_requests%ROWTYPE;
BEGIN
 a:=becomuna_reporting.require_reporting_actor(p_session,p_digest,p_org,'reporting_revoke');
 SELECT * INTO r FROM becomuna_reporting.report_review_requests WHERE id=p_request AND organization_id=p_org;
 IF NOT FOUND THEN RAISE EXCEPTION 'report review unavailable' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('report-review:'||r.observation_id::text,0));
 INSERT INTO becomuna_reporting.report_review_revocations(request_id,revoked_by) VALUES(r.id,a) ON CONFLICT(request_id) DO NOTHING;
END $$;

CREATE FUNCTION becomuna_reporting.review_status(p_session uuid,p_digest text,p_org uuid,p_request uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE r becomuna_reporting.report_review_requests%ROWTYPE; o public.metric_observations%ROWTYPE; d text; q record; disclosure text;
BEGIN
 PERFORM becomuna_reporting.require_reporting_actor(p_session,p_digest,p_org,'reporting_read_status');
 SELECT * INTO r FROM becomuna_reporting.report_review_requests WHERE id=p_request AND organization_id=p_org;
 IF NOT FOUND THEN RETURN 'ineligible'; END IF;
 SELECT * INTO STRICT o FROM public.metric_observations WHERE id=r.observation_id;
 IF EXISTS(SELECT 1 FROM becomuna_reporting.report_review_revocations WHERE request_id=r.id) THEN RETURN 'revoked'; END IF;
 IF EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) OR r.coverage_digest IS DISTINCT FROM becomuna_reporting.review_coverage_digest(o.id) THEN RETURN 'superseded'; END IF;
 IF cardinality(o.capture_grant_ids)>0 THEN
 disclosure:=becomuna_reporting.union_capture_disclosure_status(o.id,p_org);
 IF disclosure IN ('ineligible','superseded') THEN RETURN 'ineligible'; END IF;
 END IF;
 SELECT decision INTO d FROM becomuna_reporting.report_review_decisions WHERE request_id=r.id;
 IF NOT FOUND THEN RETURN 'awaiting_review'; END IF;
 IF d='rejected' THEN RETURN 'rejected'; END IF;
 SELECT * INTO q FROM becomuna_reporting.capture_quality(o.id,interval '1 day');
 IF q.freshness_state='stale' THEN RETURN 'stale'; END IF;
 IF disclosure='suppressed' THEN RETURN 'suppressed'; END IF;
 IF q.coverage_state<>'attested_complete' OR q.value_state='unavailable' THEN RETURN 'coverage_required'; END IF;
 RETURN 'approved_internal_only';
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
