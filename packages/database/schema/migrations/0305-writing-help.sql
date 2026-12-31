\echo 'Becomuna forward migration 0305-writing-help'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0304-class-dates'
      AND model_sha256='444a2b1405dc1592ba39663375a5655eed9547ab635ad75438106218c289e109'
      AND schema_sha256='ff8afa690349be5c3ec78e632d6dd50266df93f5d9111ee7bd0c455c6c033a6e'
  ) THEN
    RAISE EXCEPTION '0305-writing-help requires the 0304-class-dates ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0305-writing-help'
  ) THEN
    RAISE EXCEPTION '0305-writing-help is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0305-writing-help.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0305-writing-help',:'model_sha256',:'schema_sha256');

COMMIT;
