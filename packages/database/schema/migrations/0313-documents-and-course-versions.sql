\echo 'Becomuna forward migration 0313-documents-and-course-versions'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0312-prior-learning'
      AND model_sha256='cf680ae98f519ada003fab7af056bf62cabb7819ad72a38c44c16e96769a3186'
      AND schema_sha256='777fdd2271b3a70163b7059b12ba63ef995f0a76a436de81bdd0cc906cdc464b'
  ) THEN
    RAISE EXCEPTION '0313-documents-and-course-versions requires the 0312-prior-learning ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0313-documents-and-course-versions'
  ) THEN
    RAISE EXCEPTION '0313-documents-and-course-versions is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0313-documents-and-course-versions.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0313-documents-and-course-versions',:'model_sha256',:'schema_sha256');

COMMIT;
