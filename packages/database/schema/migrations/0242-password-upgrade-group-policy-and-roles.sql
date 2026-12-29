\echo 'Becomuna forward migration 0242-password-upgrade-group-policy-and-roles'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0241-safety-staff-messages'
      AND model_sha256='39148afc5fbfd9ec8978abf91dc05ed87014f9045b39ae4fdd701c76b8cb82e3'
      AND schema_sha256='d0f864cc5219447481e38e1728ecc622dc30c740955ac0464376e0d1329da41f'
  ) THEN
    RAISE EXCEPTION '0242-password-upgrade-group-policy-and-roles requires the 0241-safety-staff-messages ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0242-password-upgrade-group-policy-and-roles'
  ) THEN
    RAISE EXCEPTION '0242-password-upgrade-group-policy-and-roles is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0242-password-upgrade-group-policy-and-roles.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0242-password-upgrade-group-policy-and-roles',:'model_sha256',:'schema_sha256');

COMMIT;
