\echo 'Becomuna forward migration 0287-announcements-templates-follow-up'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0286-finish-launch-and-retire-room'
      AND model_sha256='89cb14f23449e7561eff2e7c2def796ccd583189a056fccfc86216cb6c6c328d'
      AND schema_sha256='52e192c04197fa0571f74142e442f91d3fd0daa84792bca9bfa250361660996e'
  ) THEN
    RAISE EXCEPTION '0287-announcements-templates-follow-up requires the 0286-finish-launch-and-retire-room ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0287-announcements-templates-follow-up'
  ) THEN
    RAISE EXCEPTION '0287-announcements-templates-follow-up is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0287-announcements-templates-follow-up.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0287-announcements-templates-follow-up',:'model_sha256',:'schema_sha256');

COMMIT;
