\echo 'Becomuna forward migration 0043-managed-go-links'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0042-friendly-site-identity'
      AND model_sha256='b122b7954c61d4a610d006ed18c5e665b0063d6f01f3ccda64d8c5537628f1a3'
      AND schema_sha256='131d50da9e3cc84fbc3417ba2141c6c38177483b96cf81b45e7e5874e4f64530'
  ) THEN
    RAISE EXCEPTION '0043-managed-go-links requires the frozen 0042-friendly-site-identity ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0043-managed-go-links'
  ) THEN
    RAISE EXCEPTION '0043-managed-go-links is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0043-managed-go-links.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0043-managed-go-links',:'model_sha256',:'schema_sha256');

COMMIT;
