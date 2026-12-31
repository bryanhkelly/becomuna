\echo 'Becomuna forward migration 0315-documents-and-course-versions'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0314-registration-policies'
      AND model_sha256='e48e92ec54bf577d4d496c10381856be2183def87f051890cc96d0edc32c41dc'
      AND schema_sha256='f6696f12cdd57f8a873d807779212114ebbf712fa5bc9b2e292ce46f2500cc47'
  ) THEN
    RAISE EXCEPTION '0315-documents-and-course-versions requires the 0314-registration-policies ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0315-documents-and-course-versions'
  ) THEN
    RAISE EXCEPTION '0315-documents-and-course-versions is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0315-documents-and-course-versions.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0315-documents-and-course-versions',:'model_sha256',:'schema_sha256');

COMMIT;
