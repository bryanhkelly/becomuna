\echo 'Becomuna forward migration 0139-notification-delivery-controls'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0138-notification-digests'
      AND model_sha256='7937a289edcbe67e07b7d39fb971155be954e0e694172a4ffa6cecadd2a66250'
      AND schema_sha256='bd72e05505e8f59ac99e92b7ad877d51a982e8cdcaecb71bb0c934ee608c720c'
  ) THEN
    RAISE EXCEPTION '0139-notification-delivery-controls requires the 0138-notification-digests ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0139-notification-delivery-controls'
  ) THEN
    RAISE EXCEPTION '0139-notification-delivery-controls is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0139-notification-delivery-controls.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0139-notification-delivery-controls',:'model_sha256',:'schema_sha256');

COMMIT;