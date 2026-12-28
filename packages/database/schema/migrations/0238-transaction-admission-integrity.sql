\echo 'Becomuna forward migration 0238-transaction-admission-integrity'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0237-released-result-status'
      AND model_sha256='15bfab627b7e2e183dd669d16c839af4b28d39b1794402cdc3ffbb87833cd64e'
      AND schema_sha256='d415b3761920f5b3b49ada4e244acb00efc276c7c3280f09e4a9fbe21ed7602d'
  ) THEN
    RAISE EXCEPTION '0238-transaction-admission-integrity requires the 0237-released-result-status ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0238-transaction-admission-integrity'
  ) THEN
    RAISE EXCEPTION '0238-transaction-admission-integrity is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0238-transaction-admission-integrity.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0238-transaction-admission-integrity',:'model_sha256',:'schema_sha256');

COMMIT;
