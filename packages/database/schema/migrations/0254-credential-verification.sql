\echo 'Becomuna forward migration 0254-credential-verification'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0253-study-group-policy-text'
      AND model_sha256='52c0baee357aee3efbd1b75e1a1559434a100736ca224fd73765de12fae7a505'
      AND schema_sha256='3f6a2e1e6d36038bd039711db093df6a8a392847d6e716c014fc363da7d8e9c8'
  ) THEN
    RAISE EXCEPTION '0254-credential-verification requires the 0253-study-group-policy-text ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0254-credential-verification'
  ) THEN
    RAISE EXCEPTION '0254-credential-verification is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0254-credential-verification.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0254-credential-verification',:'model_sha256',:'schema_sha256');

COMMIT;
