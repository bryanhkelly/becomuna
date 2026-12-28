\echo 'Becomuna forward migration 0226-admission-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0225-family-self-service'
      AND model_sha256='58c3672e82ea0c8b13e4021fff7adeaac2d2be7f9910096b9629270aa6e80a51'
      AND schema_sha256='78b13c2563118c6b702865ff39f5528f26de2653847f94d1abbdca0882b25194'
  ) THEN
    RAISE EXCEPTION '0226-admission-records requires the 0225-family-self-service ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0226-admission-records'
  ) THEN
    RAISE EXCEPTION '0226-admission-records is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0226-admission-records.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0226-admission-records',:'model_sha256',:'schema_sha256');

COMMIT;
