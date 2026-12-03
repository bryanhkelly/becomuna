\echo 'Becomuna accepted migration baseline 0001-v047'
\set ON_ERROR_STOP on

CREATE TABLE IF NOT EXISTS becomuna_migration_history (
  version text PRIMARY KEY,
  model_sha256 text NOT NULL,
  schema_sha256 text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  applied_by text NOT NULL DEFAULT current_user
);

\ir ../v0.4.7.sql

INSERT INTO becomuna_migration_history(
  version,
  model_sha256,
  schema_sha256
) VALUES (
  '0001-v047',
  '15f5cfd83f2bef73412404c682459311e525340c7a4f63fd3507f5639226f6fc',
  '874631cab3364ad2a870a9af688b4f571003b4cc4e3684aacba9d357e03f1827'
) ON CONFLICT (version) DO NOTHING;
