\echo 'Becomuna forward migration 0324-website-renderer-1-26'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0323-website-program-listing'
      AND model_sha256='1b2c5aa1632488c3d996faccdd06bb93b2157c79c2fd7d3bdb2dad5bb6640617'
      AND schema_sha256='3c492b21a109622890cde0ea6e0669b1a49f7f62c83f14166dd2a0786cba0ddf'
  ) THEN
    RAISE EXCEPTION '0324-website-renderer-1-26 requires the 0323-website-program-listing ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0324-website-renderer-1-26'
  ) THEN
    RAISE EXCEPTION '0324-website-renderer-1-26 is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0324-website-renderer-1-26.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0324-website-renderer-1-26',:'model_sha256',:'schema_sha256');

COMMIT;
