\echo 'Becomuna forward migration 0278-curriculum-plan-revisions'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0277-lesson-links-and-plans'
      AND model_sha256='cd2bb8c2b65f4805a62de1384f2c8615465188aea55b5e991e61a98fc2ca5e6f'
      AND schema_sha256='530298bacf61a1f91c77273c0ec58d217e537315832b73cd444e3e55b5d4c81f'
  ) THEN
    RAISE EXCEPTION '0278-curriculum-plan-revisions requires the 0277-lesson-links-and-plans ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0278-curriculum-plan-revisions'
  ) THEN
    RAISE EXCEPTION '0278-curriculum-plan-revisions is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0278-curriculum-plan-revisions.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0278-curriculum-plan-revisions',:'model_sha256',:'schema_sha256');

COMMIT;
