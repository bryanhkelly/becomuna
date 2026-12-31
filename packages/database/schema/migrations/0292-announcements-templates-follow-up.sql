\echo 'Becomuna forward migration 0292-announcements-templates-follow-up'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0291-admission-to-class'
      AND model_sha256='7c432cad879e6e47240b5bb81f1d647aaf27013e20639b64f9aa785630ad8796'
      AND schema_sha256='973f71f88d232bddc46cddc31d9d3478c8c0b49f2444da0f6f8353260dfa0255'
  ) THEN
    RAISE EXCEPTION '0292-announcements-templates-follow-up requires the 0291-admission-to-class ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0292-announcements-templates-follow-up'
  ) THEN
    RAISE EXCEPTION '0292-announcements-templates-follow-up is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0292-announcements-templates-follow-up.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0292-announcements-templates-follow-up',:'model_sha256',:'schema_sha256');

COMMIT;
