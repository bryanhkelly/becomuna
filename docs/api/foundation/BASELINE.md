# API foundation baseline

The deployed database baseline remains migration `0001-v047`.

- Model SHA-256: `e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8`
- Historical schema SHA-256: `3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192`
- Live database: Neon project `becomuna-v2-db`, branch `main` (`br-quiet-surf-bedh51zp`), database `becomuna_v1`
- Runtime login: `becomuna_api_runtime`
- Application role: `becomuna_app`

`0001-initial.sql` applies the immutable artifact `migrations/0001-v047-schema.sql` and records those historical hashes. It does not apply the current compiled `schema.sql`. Already-recorded checksums are verified before any migration SQL. A mismatch is rejected. A match is skipped.

`0001-v047` and `0002-api-foundation` are frozen. `0002` executes `migrations/0002-api-foundation.artifact.sql`, a byte copy of the deployed foundation functions, and records schema `0a500e5bd29aa9a4a74ecb575627d9852176e06daec7310de48d6057c97cd059` with model `e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8`. `0003-request-context` adds `becomuna_auth.class_scope` and records schema `02a991b816f64ad32a4b61d3846b56da7ab68149dc68c73ba56e85e9c62d3d12` against the same model digest. Later model changes do not rewrite those rows. Fresh installation and upgrade from the historical artifact produce the same `becomuna_auth` catalog.

`0004-identity-organizations` executes `forward/0004-identity-organizations.sql` and records schema `0763d8497f9c1c70cabb5b621d63879491fcb77fd48fe56e57f68287d4913653`. It does not change the logical model or the frozen ledger rows. Isolated Neon branch `ws01-scope-correction` and primary `becomuna_v1` accepted this file on top of the historical ledger.

`0005-programs-enrollment` executes `forward/0005-programs-enrollment.sql`. It does not change the logical model or migrations `0001` through `0004`. `db:verify` checks that `schema.sql` matches `compile_schema.py`. The compiled catalog digest is not a migration ledger value.

Historical databases `becomuna_dev` and `becomuna_integration` are not migration targets. Disposable verification uses names beginning with `becomuna_test_` and requires `BECOMUNA_DISPOSABLE=1`.

The logical model hash is unchanged. The foundation adds security-definer functions and no new business tables.
