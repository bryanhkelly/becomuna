\echo 'Becomuna forward migration 0307-first-program-reads'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0306-classroom-connect-rooms'
      AND model_sha256='250cf66d2c82c12d4c72ea6681571c378a08bbc16cc30cf37ce253baaea2dccc'
      AND schema_sha256='cb419d3ed30643de4d760d1150705a96cd2629d525c455418d9b97d4e43c05df'
  ) THEN
    RAISE EXCEPTION '0307-first-program-reads requires the 0306-classroom-connect-rooms ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0307-first-program-reads'
  ) THEN
    RAISE EXCEPTION '0307-first-program-reads is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0307-first-program-reads.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0307-first-program-reads',:'model_sha256',:'schema_sha256');

COMMIT;
