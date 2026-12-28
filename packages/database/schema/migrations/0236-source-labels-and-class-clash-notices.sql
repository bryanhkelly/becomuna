\echo 'Becomuna forward migration 0236-source-labels-and-class-clash-notices'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0235-room-supervisors'
      AND model_sha256='15bfab627b7e2e183dd669d16c839af4b28d39b1794402cdc3ffbb87833cd64e'
      AND schema_sha256='5d9ea76800a3de492e4b4409c8a6866b526a093d99e1f5e438daebfdf7a54558'
  ) THEN
    RAISE EXCEPTION '0236-source-labels-and-class-clash-notices requires the 0235-room-supervisors ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0236-source-labels-and-class-clash-notices'
  ) THEN
    RAISE EXCEPTION '0236-source-labels-and-class-clash-notices is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0236-source-labels-and-class-clash-notices.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0236-source-labels-and-class-clash-notices',:'model_sha256',:'schema_sha256');

COMMIT;
