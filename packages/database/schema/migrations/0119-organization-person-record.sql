\echo 'Becomuna forward migration 0119-organization-person-record'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0118-commerce-deployment-seat-check'
      AND model_sha256='f79e78e2ab7f1b67ef7024efca06bdc768ff30a1ecdaa8e09373865da865c765'
      AND schema_sha256='b67b1fafcce8540dd0909f89e2c43e2441a5ec31a33032c89c411750125a1725'
  ) THEN
    RAISE EXCEPTION '0119-organization-person-record requires the 0118-commerce-deployment-seat-check ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0119-organization-person-record'
  ) THEN
    RAISE EXCEPTION '0119-organization-person-record is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0119-organization-person-record.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0119-organization-person-record',:'model_sha256',:'schema_sha256');

COMMIT;