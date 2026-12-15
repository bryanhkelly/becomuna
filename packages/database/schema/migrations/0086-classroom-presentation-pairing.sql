\echo 'Becomuna forward migration 0086-classroom-presentation-pairing'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0085-learner-outcome-and-admission-cancel'
      AND model_sha256='525e6d242c58780f09fbf1653398db237ec94f998dc4420cffe73aee338d71c9'
      AND schema_sha256='24d74c09fe67cc5e8de7559c0b629fb00057261d0f628d249739200ca96ca8dc'
  ) THEN
    RAISE EXCEPTION '0086-classroom-presentation-pairing requires the frozen 0085-learner-outcome-and-admission-cancel ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0086-classroom-presentation-pairing'
  ) THEN
    RAISE EXCEPTION '0086-classroom-presentation-pairing is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0086-classroom-presentation-pairing.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0086-classroom-presentation-pairing',:'model_sha256',:'schema_sha256');

COMMIT;