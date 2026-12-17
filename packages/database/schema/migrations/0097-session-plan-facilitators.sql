\echo 'Becomuna forward migration 0097-session-plan-facilitators'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0096-institutional-administration'
      AND model_sha256='210c6f8ade4d72f99906f399d4f126e996273e9981b2c0827c277e0a39df7a10'
      AND schema_sha256='debb255e43150721d47a151d42a4fb68caf216d45120612b39dec2f95fb70836'
  ) THEN
    RAISE EXCEPTION '0097-session-plan-facilitators requires the frozen 0096-institutional-administration ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0097-session-plan-facilitators'
  ) THEN
    RAISE EXCEPTION '0097-session-plan-facilitators is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0097-session-plan-facilitators.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0097-session-plan-facilitators',:'model_sha256',:'schema_sha256');

COMMIT;
