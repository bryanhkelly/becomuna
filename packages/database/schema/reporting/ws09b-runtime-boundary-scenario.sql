-- Run after installing ws09b-runtime-boundary-candidate.sql on a disposable database.
-- ACL regression: no raw access; only explicit command entry points are exposed.
DO $$
DECLARE sig text;
BEGIN
  FOREACH sig IN ARRAY ARRAY[
    'reporting_capture(uuid,text,uuid,uuid,uuid,date,date,uuid[],text,uuid,jsonb)',
    'reporting_propose_coverage(uuid,text,uuid,uuid,uuid,text,timestamptz,uuid,text,uuid)',
    'reporting_decide_coverage(uuid,text,uuid,uuid,text)',
    'reporting_prepare_review(uuid,text,uuid,uuid)',
    'reporting_decide_review(uuid,text,uuid,uuid,text)',
    'reporting_revoke_review(uuid,text,uuid,uuid)',
    'reporting_review_status(uuid,text,uuid,uuid)'
  ] LOOP
    IF NOT has_function_privilege('becomuna_app','becomuna_auth.'||sig,'EXECUTE') THEN
      RAISE EXCEPTION 'missing restricted command: %',sig;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      WHERE p.oid=to_regprocedure('becomuna_auth.'||sig) AND a.grantee=0 AND a.privilege_type='EXECUTE') THEN
      RAISE EXCEPTION 'public command access: %',sig;
    END IF;
  END LOOP;
  IF has_schema_privilege('becomuna_app','becomuna_reporting','USAGE')
     OR has_table_privilege('becomuna_app','public.metric_observations','SELECT')
     OR has_table_privilege('becomuna_app','public.metric_observation_sources','SELECT') THEN
    RAISE EXCEPTION 'private reporting access leaked';
  END IF;
END $$;
BEGIN;
SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  BEGIN
    PERFORM becomuna_auth.reporting_review_status(gen_random_uuid(),'invalid',gen_random_uuid(),gen_random_uuid());
    RAISE EXCEPTION 'invalid session accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
ROLLBACK;
