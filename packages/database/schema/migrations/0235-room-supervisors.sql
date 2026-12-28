\echo 'Becomuna forward migration 0235-room-supervisors'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0234-program-sites-and-requests'
      AND model_sha256='107b1301ae2ca1b857295c428c73f3b323ffbd61fb61c2a8cb3c010622d87a32'
      AND schema_sha256='a663e5baa33607611167c2bdd12c0177486e2a42a836f8248201fdfec76f6636'
  ) THEN
    RAISE EXCEPTION '0235-room-supervisors requires the 0234-program-sites-and-requests ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0235-room-supervisors'
  ) THEN
    RAISE EXCEPTION '0235-room-supervisors is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0235-room-supervisors.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0235-room-supervisors',:'model_sha256',:'schema_sha256');

COMMIT;
