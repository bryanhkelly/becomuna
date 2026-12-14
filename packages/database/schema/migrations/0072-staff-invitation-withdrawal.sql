\echo 'Becomuna forward migration 0072-staff-invitation-withdrawal'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0071-curriculum-marketplace'
      AND model_sha256='52a94d2509d8d4940bacd6c4310669b2e3447efb3d477783b1a514d60a972f06'
      AND schema_sha256='29a1ecb4b4edf02b6a68ea66e602c64e1a3ef9d1eeda6bb7609ed2ee51ad0282'
  ) THEN
    RAISE EXCEPTION '0072-staff-invitation-withdrawal requires the frozen 0071-curriculum-marketplace ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0072-staff-invitation-withdrawal'
  ) THEN
    RAISE EXCEPTION '0072-staff-invitation-withdrawal is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0072-staff-invitation-withdrawal.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0072-staff-invitation-withdrawal',:'model_sha256',:'schema_sha256');

COMMIT;
