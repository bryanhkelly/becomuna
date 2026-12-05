-- WS-09B candidate: restricted governance boundary; not a numbered migration.
-- No observation values, raw facts, release, or role assignments are exposed.
-- Install only in an isolated acceptance database after migration 0036.
BEGIN;

CREATE FUNCTION becomuna_auth.reporting_capture(p_session uuid,p_digest text,p_org uuid,p_scope uuid,p_metric uuid,p_start date,p_end date,p_grants uuid[],p_currency text,p_predecessor uuid,p_filters jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start OR p_end-p_start > 366 THEN
    RAISE EXCEPTION 'invalid reporting period' USING ERRCODE='23514';
  END IF;
  RETURN becomuna_reporting.actor_capture(p_session,p_digest,p_org,p_scope,p_metric,p_start,p_end,p_grants,p_currency,p_predecessor,p_filters);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_capture(uuid,text,uuid,uuid,uuid,date,date,uuid[],text,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_capture(uuid,text,uuid,uuid,uuid,date,date,uuid[],text,uuid,jsonb) TO becomuna_app;

CREATE FUNCTION becomuna_auth.reporting_propose_coverage(p_session uuid,p_digest text,p_org uuid,p_observation uuid,p_scope uuid,p_state text,p_watermark timestamptz,p_evidence uuid,p_evidence_digest text,p_predecessor uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  RETURN becomuna_reporting.propose_coverage(p_session,p_digest,p_org,p_observation,p_scope,p_state,p_watermark,p_evidence,p_evidence_digest,p_predecessor);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_propose_coverage(uuid,text,uuid,uuid,uuid,text,timestamptz,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_propose_coverage(uuid,text,uuid,uuid,uuid,text,timestamptz,uuid,text,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.reporting_decide_coverage(p_session uuid,p_digest text,p_org uuid,p_proposal uuid,p_decision text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  RETURN becomuna_reporting.decide_coverage(p_session,p_digest,p_org,p_proposal,p_decision);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_decide_coverage(uuid,text,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_decide_coverage(uuid,text,uuid,uuid,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.reporting_prepare_review(p_session uuid,p_digest text,p_org uuid,p_observation uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  RETURN becomuna_reporting.prepare_review(p_session,p_digest,p_org,p_observation);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_prepare_review(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_prepare_review(uuid,text,uuid,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.reporting_decide_review(p_session uuid,p_digest text,p_org uuid,p_request uuid,p_decision text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_reporting.decide_review(p_session,p_digest,p_org,p_request,p_decision);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_decide_review(uuid,text,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_decide_review(uuid,text,uuid,uuid,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.reporting_revoke_review(p_session uuid,p_digest text,p_org uuid,p_request uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_reporting.revoke_review(p_session,p_digest,p_org,p_request);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_revoke_review(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_revoke_review(uuid,text,uuid,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.reporting_review_status(p_session uuid,p_digest text,p_org uuid,p_request uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  RETURN becomuna_reporting.review_status(p_session,p_digest,p_org,p_request);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reporting_review_status(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reporting_review_status(uuid,text,uuid,uuid) TO becomuna_app;

COMMIT;
