\echo 'Becomuna forward migration 0276-class-curriculum-order'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0275-curriculum-import-discard'
      AND model_sha256='cd2bb8c2b65f4805a62de1384f2c8615465188aea55b5e991e61a98fc2ca5e6f'
      AND schema_sha256='6e8ecb6257be7c211c18a5e1bd74aec311e4160bdcb1c95fddc18a27a06cbcac'
  ) THEN
    RAISE EXCEPTION '0276-class-curriculum-order requires the 0275-curriculum-import-discard ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0276-class-curriculum-order'
  ) THEN
    RAISE EXCEPTION '0276-class-curriculum-order is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0276-class-curriculum-order.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0276-class-curriculum-order',:'model_sha256',:'schema_sha256');

COMMIT;
