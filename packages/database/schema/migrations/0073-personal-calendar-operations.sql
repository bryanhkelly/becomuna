\echo 'Becomuna forward migration 0073-personal-calendar-operations'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0070-operational-scorecard'
      AND model_sha256='c6bad3166e9169be46c7e2162a2ef6e6ad3afab6114614a6492d4c50d5205e56'
      AND schema_sha256='7a5c41dc85aa55fa747604b7377969f3dcc86aea3f5111feac56744afa638bce'
  ) THEN
    RAISE EXCEPTION '0073-personal-calendar-operations requires the frozen 0070-operational-scorecard ledger row';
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
