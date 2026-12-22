\echo 'Becomuna forward migration 0179-site-launch-approval'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0178-review-recording-attendance'
      AND model_sha256='8fa80a3124e9a59c25c6e365d577976e439e149ba8ca587c4874d5e00f124f4b'
      AND schema_sha256='f1b47e87902ec326a7a66502169c19aa095037ce62ba0089c584c6edde7d1d04'
  ) THEN
    RAISE EXCEPTION '0179-site-launch-approval requires the 0178-review-recording-attendance ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0179-site-launch-approval'
  ) THEN
    RAISE EXCEPTION '0179-site-launch-approval is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0179-site-launch-approval.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0179-site-launch-approval',:'model_sha256',:'schema_sha256');

COMMIT;
