\echo 'Becomuna forward migration 0096-institutional-administration'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0095-calendar-event-child'
      AND model_sha256='210c6f8ade4d72f99906f399d4f126e996273e9981b2c0827c277e0a39df7a10'
      AND schema_sha256='60c1159856ced0cec6c6700cd60ee456d385aacd111e7d74c9295eb743f4069e'
  ) THEN
    RAISE EXCEPTION '0096-institutional-administration requires the frozen 0095-calendar-event-child ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0096-institutional-administration'
  ) THEN
    RAISE EXCEPTION '0096-institutional-administration is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0096-institutional-administration.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0096-institutional-administration',:'model_sha256',:'schema_sha256');

COMMIT;
