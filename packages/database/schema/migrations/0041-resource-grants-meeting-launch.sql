\echo 'Becomuna forward migration 0041-resource-grants-meeting-launch'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0040-joint03-guardian-website-consent'
      AND model_sha256='b122b7954c61d4a610d006ed18c5e665b0063d6f01f3ccda64d8c5537628f1a3'
      AND schema_sha256='dc2623ee30b7b229dbd9a481387cb0a24cf36d597c45587a59fd80c4a8d5fa7d'
  ) THEN
    RAISE EXCEPTION '0041-resource-grants-meeting-launch requires the frozen 0040-joint03-guardian-website-consent ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0041-resource-grants-meeting-launch'
  ) THEN
    RAISE EXCEPTION '0041-resource-grants-meeting-launch is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0041-resource-grants-meeting-launch.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0041-resource-grants-meeting-launch',:'model_sha256',:'schema_sha256');

COMMIT;
