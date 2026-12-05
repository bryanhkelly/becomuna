\echo 'Becomuna forward migration 0048-professional-profile-publication'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0047-classroom-playback'
      AND model_sha256='b122b7954c61d4a610d006ed18c5e665b0063d6f01f3ccda64d8c5537628f1a3'
      AND schema_sha256='14a8cd003c14e669dd0bf8698d997854f665633c809d1f0b0e98c569214dcb85'
  ) THEN
    RAISE EXCEPTION '0048-professional-profile-publication requires the frozen 0047-classroom-playback ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0048-professional-profile-publication'
  ) THEN
    RAISE EXCEPTION '0048-professional-profile-publication is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0048-professional-profile-publication.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0048-professional-profile-publication',:'model_sha256',:'schema_sha256');

COMMIT;
