\echo 'Becomuna initial baseline 0001-v047'
\set ON_ERROR_STOP on

-- Never reapply DDL when a recorded migration already exists.
SELECT to_regclass('public.becomuna_migration_history') IS NOT NULL AS has_history \gset
\if :has_history
  DO $$
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM public.becomuna_migration_history
      WHERE version = '0001-v047'
        AND model_sha256 = 'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8'
        AND schema_sha256 = '3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192'
    ) THEN
      RAISE EXCEPTION 'Existing migration history differs from baseline; reconcile without reapplying';
    END IF;
  END
  $$;
  \echo 'Baseline already recorded with matching checksums; no DDL executed.'
\else
  DO $$
  BEGIN
    IF EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f')
    ) OR EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'becomuna_auth') THEN
      RAISE EXCEPTION 'Target is not empty and has no baseline history; reconcile without reapplying';
    END IF;
  END
  $$;
  \ir 0001-v047-schema.sql
  BEGIN;
  CREATE TABLE public.becomuna_migration_history (
    version text PRIMARY KEY,
    model_sha256 text NOT NULL,
    schema_sha256 text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now(),
    applied_by text NOT NULL DEFAULT current_user
  );
  REVOKE ALL ON TABLE public.becomuna_migration_history FROM PUBLIC;
  GRANT SELECT ON TABLE public.becomuna_migration_history TO becomuna_app;
  INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
  VALUES ('0001-v047', 'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8', '3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192');
  COMMIT;
\endif
