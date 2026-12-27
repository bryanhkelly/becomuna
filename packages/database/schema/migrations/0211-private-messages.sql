\echo 'Becomuna forward migration 0211-private-messages'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0210-included-website-address'
      AND model_sha256='88d92593b02bde220799339cfdcd8dc7ceb2ae11aae9c3cf991b0ca966cbee81'
      AND schema_sha256='749299a7f65aaf6461a534f58f5f50fb03928be5b6d40d7fda982070bf60835b'
  ) THEN
    RAISE EXCEPTION '0211-private-messages requires the 0210-included-website-address ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0211-private-messages'
  ) THEN
    RAISE EXCEPTION '0211-private-messages is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0211-private-messages.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0211-private-messages',:'model_sha256',:'schema_sha256');

COMMIT;
