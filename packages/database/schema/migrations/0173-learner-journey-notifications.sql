\echo 'Becomuna forward migration 0173-learner-journey-notifications'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0172-program-publication'
      AND model_sha256='ac1827284e5b7d6874c2ddb949e892bccdc74330df508a11e5e55c943a3b30b4'
      AND schema_sha256='e98ec5a834b6c538a4ac4bd99826fb20a144d375436c71e52ee0902f6fdaf483'
  ) THEN
    RAISE EXCEPTION '0173-learner-journey-notifications requires the 0172-program-publication ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0173-learner-journey-notifications'
  ) THEN
    RAISE EXCEPTION '0173-learner-journey-notifications is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0173-learner-journey-notifications.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0173-learner-journey-notifications',:'model_sha256',:'schema_sha256');

COMMIT;
