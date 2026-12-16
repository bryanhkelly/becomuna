\echo 'Becomuna forward migration 0093-instruction-session-supervision-reads'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0092-instruction-supervision-block-roster'
      AND model_sha256='864e778d1e69ce3684a64f2ab884ad2e004c7b2f8bfeb014f6988a27de0b476d'
      AND schema_sha256='6c05d3060fea86644275fbf01aaf86ba458b53133fb317b1bff43fd5d24bc37a'
  ) THEN
    RAISE EXCEPTION '0093-instruction-session-supervision-reads requires the frozen 0092-instruction-supervision-block-roster ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0093-instruction-session-supervision-reads'
  ) THEN
    RAISE EXCEPTION '0093-instruction-session-supervision-reads is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0093-instruction-session-supervision-reads.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0093-instruction-session-supervision-reads',:'model_sha256',:'schema_sha256');

COMMIT;