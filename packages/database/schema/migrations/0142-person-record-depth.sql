\echo 'Becomuna forward migration 0142-person-record-depth'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0141-notification-web-push'
      AND model_sha256='7d1e66e9ac2f39471e588e1d504703abe7153a82c489038e8c8cfe7fbb3024bd'
      AND schema_sha256='4a6682f24d840fe2a27b5a0189014337aac09a878642478d27ae4d950a361d70'
  ) THEN
    RAISE EXCEPTION '0142-person-record-depth requires the 0141-notification-web-push ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0142-person-record-depth'
  ) THEN
    RAISE EXCEPTION '0142-person-record-depth is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0142-person-record-depth.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0142-person-record-depth',:'model_sha256',:'schema_sha256');

COMMIT;
