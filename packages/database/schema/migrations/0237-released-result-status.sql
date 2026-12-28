\echo 'Becomuna forward migration 0237-released-result-status'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0236-source-labels-and-class-clash-notices'
      AND model_sha256='15bfab627b7e2e183dd669d16c839af4b28d39b1794402cdc3ffbb87833cd64e'
      AND schema_sha256='d4b593abf3dc3c25bd60bc1553e2338fc6a188ee868eff22439e032dec30b362'
  ) THEN
    RAISE EXCEPTION '0237-released-result-status requires the 0236-source-labels-and-class-clash-notices ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0237-released-result-status'
  ) THEN
    RAISE EXCEPTION '0237-released-result-status is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0237-released-result-status.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0237-released-result-status',:'model_sha256',:'schema_sha256');

COMMIT;
