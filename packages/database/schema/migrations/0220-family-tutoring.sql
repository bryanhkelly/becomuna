\echo 'Becomuna forward migration 0220-family-tutoring'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0219-family-materials'
      AND model_sha256='e7c4b7eae3ddcb8b50d8ba4c8c73a7e219a2f18fce1cf9d74cdd5e6761ad2759'
      AND schema_sha256='a26d19b757a7865b868c06a17dd847af43a82ecbac3d16ffa6a5e53178694c56'
  ) THEN
    RAISE EXCEPTION '0220-family-tutoring requires the 0219-family-materials ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0220-family-tutoring'
  ) THEN
    RAISE EXCEPTION '0220-family-tutoring is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0220-family-tutoring.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0220-family-tutoring',:'model_sha256',:'schema_sha256');

COMMIT;
