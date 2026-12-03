\echo 'Becomuna initial migration 0001-initial'
\set ON_ERROR_STOP on

CREATE TABLE IF NOT EXISTS becomuna_migration_history (
  version text PRIMARY KEY,
  model_sha256 text NOT NULL,
  schema_sha256 text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  applied_by text NOT NULL DEFAULT current_user
);

\ir ../schema.sql

INSERT INTO becomuna_migration_history(
  version,
  model_sha256,
  schema_sha256
) VALUES (
  '0001-initial',
  'e8eaed182ba0ae1599445882b3aba0d4a1025cc30fffb5c321c2b7e4b5c1d5dc',
  '836c2d4a0fcc87cd99226843bd77cba7efe7321cf3d4f040e3f7b03b627bf829'
);
