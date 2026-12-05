-- Unallocated WS-09A candidate hardening; apply after snapshot candidate and before union candidate.
-- The capture command inserts its complete evidence set in one statement. The deferred
-- observation check also rejects incomplete direct captures at commit. This protects
-- normal DML, not a database owner who disables triggers or changes DDL.
CREATE FUNCTION becomuna_reporting.assert_capture_pin_count(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE expected bigint; actual bigint;
BEGIN
 SELECT capture_fact_count INTO expected FROM public.metric_observations WHERE id=p_id AND capture_contract='ws09a-v1';
 IF NOT FOUND THEN RETURN; END IF;
 SELECT count(*) INTO actual FROM public.metric_observation_sources WHERE observation_id=p_id;
 IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'reporting capture evidence count mismatch' USING ERRCODE='23514'; END IF;
END $$;

CREATE FUNCTION becomuna_reporting.check_capture_on_commit() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN PERFORM becomuna_reporting.assert_capture_pin_count(NEW.id); RETURN NULL; END $$;

CREATE CONSTRAINT TRIGGER ws09a_complete_capture AFTER INSERT ON public.metric_observations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.capture_contract='ws09a-v1') EXECUTE FUNCTION becomuna_reporting.check_capture_on_commit();

CREATE FUNCTION becomuna_reporting.check_inserted_pins() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE capture_id uuid;
BEGIN
 FOR capture_id IN SELECT DISTINCT p.observation_id FROM inserted_pins p JOIN public.metric_observations o ON o.id=p.observation_id WHERE o.capture_contract='ws09a-v1' LOOP
  PERFORM becomuna_reporting.assert_capture_pin_count(capture_id);
 END LOOP;
 RETURN NULL;
END $$;

CREATE TRIGGER ws09a_seal_pins AFTER INSERT ON public.metric_observation_sources REFERENCING NEW TABLE AS inserted_pins FOR EACH STATEMENT EXECUTE FUNCTION becomuna_reporting.check_inserted_pins();

CREATE FUNCTION becomuna_reporting.reject_capture_conversion() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='metric_observations' THEN
  IF NEW.capture_contract='ws09a-v1' AND OLD.capture_contract IS DISTINCT FROM 'ws09a-v1' THEN RAISE EXCEPTION 'cannot convert legacy observation into reporting capture' USING ERRCODE='23514'; END IF;
 ELSE
  IF NEW.observation_id IS DISTINCT FROM OLD.observation_id AND EXISTS(SELECT 1 FROM public.metric_observations WHERE id=NEW.observation_id AND capture_contract='ws09a-v1') THEN RAISE EXCEPTION 'cannot move evidence into reporting capture' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER ws09a_no_capture_conversion BEFORE UPDATE ON public.metric_observations FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.reject_capture_conversion();

CREATE TRIGGER ws09a_no_pin_conversion BEFORE UPDATE ON public.metric_observation_sources FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.reject_capture_conversion();

CREATE FUNCTION becomuna_reporting.freeze_candidate_metric() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='metric_versions' THEN
  IF OLD.calculation->>'candidate'='ws09a-v1' THEN RAISE EXCEPTION 'immutable reporting metric version' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' THEN
   IF NEW.calculation->>'candidate'='ws09a-v1' THEN RAISE EXCEPTION 'cannot convert legacy metric version' USING ERRCODE='23514'; END IF;
  END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.metric_versions WHERE metric_id=OLD.id AND calculation->>'candidate'='ws09a-v1') THEN RAISE EXCEPTION 'immutable reporting metric identity' USING ERRCODE='23514'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER ws09a_freeze_metric_version BEFORE UPDATE OR DELETE ON public.metric_versions FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.freeze_candidate_metric();

CREATE TRIGGER ws09a_freeze_metric_identity BEFORE UPDATE OR DELETE ON public.metric_definitions FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.freeze_candidate_metric();

CREATE UNIQUE INDEX ws09a_one_capture_root ON public.metric_observations(capture_owner_id,scope_id,metric_version_id,period_start,period_end,capture_currency) NULLS NOT DISTINCT WHERE capture_contract='ws09a-v1' AND supersedes_id IS NULL;

DO $$ DECLARE c uuid; BEGIN FOR c IN SELECT id FROM public.metric_observations WHERE capture_contract='ws09a-v1' LOOP PERFORM becomuna_reporting.assert_capture_pin_count(c); END LOOP; END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

-- Enforce compatible correction identity even for direct inserts.
CREATE FUNCTION becomuna_reporting.check_capture_predecessor() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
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
 OR p.capture_currency IS DISTINCT FROM NEW.capture_currency THEN
  RAISE EXCEPTION 'incompatible reporting capture predecessor' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER ws09a_check_predecessor BEFORE INSERT ON public.metric_observations FOR EACH ROW WHEN (NEW.capture_contract='ws09a-v1') EXECUTE FUNCTION becomuna_reporting.check_capture_predecessor();

REVOKE ALL ON FUNCTION becomuna_reporting.check_capture_predecessor() FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_reporting.check_capture_predecessor() FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;
