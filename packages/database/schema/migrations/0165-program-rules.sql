\echo 'Becomuna forward migration 0165-program-rules'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0164-organization-event-video'
      AND model_sha256='d27db3a2ae01be941ef94d558059febaf68902ad6006d4450856c3f1a0e99de9'
      AND schema_sha256='0d6cbbf1f61b53fe00cda15e4a5c96c1e16e390fbb64b53060b05b3d36a920ae'
  ) THEN
    RAISE EXCEPTION '0165-program-rules requires the 0164-organization-event-video ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0165-program-rules'
  ) THEN
    RAISE EXCEPTION '0165-program-rules is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0165-program-rules.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0165-program-rules',:'model_sha256',:'schema_sha256');

COMMIT;
