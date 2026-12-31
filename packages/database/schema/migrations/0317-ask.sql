\echo 'Becomuna forward migration 0317-ask'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0316-next-things'
      AND model_sha256='dc9719cdc5059ec4eeeb7e4fd96e29d505b6308ecdea27006584fc0234defa94'
      AND schema_sha256='dc13ecab4dc17b496dbaaadbd432d648737ba4db3db30f64eea87c811a78153a'
  ) THEN
    RAISE EXCEPTION '0317-ask requires the 0316-next-things ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0317-ask'
  ) THEN
    RAISE EXCEPTION '0317-ask is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0317-ask.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0317-ask',:'model_sha256',:'schema_sha256');

COMMIT;
