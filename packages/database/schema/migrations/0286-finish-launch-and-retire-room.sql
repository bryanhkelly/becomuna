\echo 'Becomuna forward migration 0286-finish-launch-and-retire-room'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0285-curriculum-planned-work'
      AND model_sha256='89cb14f23449e7561eff2e7c2def796ccd583189a056fccfc86216cb6c6c328d'
      AND schema_sha256='66045e28fc39824c7c40020196ad9f6fb03e224dff6a7a3e3539b52b697edc10'
  ) THEN
    RAISE EXCEPTION '0286-finish-launch-and-retire-room requires the 0285-curriculum-planned-work ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0286-finish-launch-and-retire-room'
  ) THEN
    RAISE EXCEPTION '0286-finish-launch-and-retire-room is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0286-finish-launch-and-retire-room.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0286-finish-launch-and-retire-room',:'model_sha256',:'schema_sha256');

COMMIT;
