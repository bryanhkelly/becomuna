\echo 'Becomuna forward migration 0049-classroom-heartbeat'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0048-professional-profile-publication'
      AND model_sha256='baf1eb7c74dbb484e99932e19fb7b7d94d05bbb1cf38dbed62f22f3d132ae8bf'
      AND schema_sha256='574c733aeb6331f31992757c71a45000b0f15862fc3a2c69b417614e35d0909a'
  ) THEN
    RAISE EXCEPTION '0049-classroom-heartbeat requires the frozen 0048-professional-profile-publication ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0049-classroom-heartbeat'
  ) THEN
    RAISE EXCEPTION '0049-classroom-heartbeat is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0049-classroom-heartbeat.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0049-classroom-heartbeat',:'model_sha256',:'schema_sha256');

COMMIT;
