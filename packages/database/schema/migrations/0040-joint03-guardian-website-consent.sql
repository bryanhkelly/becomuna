\echo 'Becomuna forward migration 0040-joint03-guardian-website-consent'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0039-db01-field-trip-scope'
      AND model_sha256='b122b7954c61d4a610d006ed18c5e665b0063d6f01f3ccda64d8c5537628f1a3'
      AND schema_sha256='7ef3134b2cc6a4260dd28db26fcd91b0e4efa4340c9c332533b4e65c92ef89c5'
  ) THEN
    RAISE EXCEPTION '0040-joint03-guardian-website-consent requires the frozen 0039-db01-field-trip-scope ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0040-joint03-guardian-website-consent'
  ) THEN
    RAISE EXCEPTION '0040-joint03-guardian-website-consent is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0040-joint03-guardian-website-consent.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0040-joint03-guardian-website-consent',:'model_sha256',:'schema_sha256');

COMMIT;
