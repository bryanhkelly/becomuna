\echo 'Becomuna forward migration 0073-personal-calendar-operations'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0072-staff-invitation-withdrawal'
      AND model_sha256='5a6e50419e8c00db1fce013fef052664a999413f4912e1a7a7f7a5fd7076f82f'
      AND schema_sha256='aaf85400b229c741928891d693fc387ae4adcd8a487cc89eee0c63e73c477adf'
  ) THEN
    RAISE EXCEPTION '0073-personal-calendar-operations requires the frozen 0072-staff-invitation-withdrawal ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0073-personal-calendar-operations'
  ) THEN
    RAISE EXCEPTION '0073-personal-calendar-operations is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0073-personal-calendar-operations.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0073-personal-calendar-operations',:'model_sha256',:'schema_sha256');

COMMIT;
