\echo 'Becomuna forward migration 0210-included-website-address'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0209-enrolled-learner-guardians'
      AND model_sha256='88d92593b02bde220799339cfdcd8dc7ceb2ae11aae9c3cf991b0ca966cbee81'
      AND schema_sha256='c520244149795277b0dc4dcc69b4b2578c8186076f0f09d552758d5733a8131e'
  ) THEN
    RAISE EXCEPTION '0210-included-website-address requires the 0209-enrolled-learner-guardians ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0210-included-website-address'
  ) THEN
    RAISE EXCEPTION '0210-included-website-address is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0210-included-website-address.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0210-included-website-address',:'model_sha256',:'schema_sha256');

COMMIT;
