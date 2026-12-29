\echo 'Becomuna forward migration 0244-guardians-read-official-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0243-study-group-notices-and-video'
      AND model_sha256='39148afc5fbfd9ec8978abf91dc05ed87014f9045b39ae4fdd701c76b8cb82e3'
      AND schema_sha256='767cc972b11fff4385001fa9d4332a83be3e39c5f4bab00bb50355be6a4ca1bb'
  ) THEN
    RAISE EXCEPTION '0244-guardians-read-official-records requires the 0243-study-group-notices-and-video ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0244-guardians-read-official-records'
  ) THEN
    RAISE EXCEPTION '0244-guardians-read-official-records is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0244-guardians-read-official-records.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0244-guardians-read-official-records',:'model_sha256',:'schema_sha256');

COMMIT;
