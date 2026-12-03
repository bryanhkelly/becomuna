# API foundation baseline

The deployed database baseline remains migration `0001-v047`.

- Model SHA-256: `e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8`
- Historical schema SHA-256: `3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192`
- Live database: Neon project `becomuna-v2-db`, branch `main` (`br-quiet-surf-bedh51zp`), database `becomuna_v1`
- Runtime login: `becomuna_api_runtime`
- Application role: `becomuna_app`

`0001-initial.sql` applies the immutable artifact `migrations/0001-v047-schema.sql` and records those historical hashes. It does not apply the current compiled `schema.sql`. Already-recorded checksums are verified before any migration SQL. A mismatch is rejected. A match is skipped.

`0001-v047` and `0002-api-foundation` are frozen. `0002` executes `migrations/0002-api-foundation.artifact.sql`, a byte copy of the deployed foundation functions, and records schema `0a500e5bd29aa9a4a74ecb575627d9852176e06daec7310de48d6057c97cd059` with model `e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8`. `0003-request-context` adds `becomuna_auth.class_scope` and records schema `02a991b816f64ad32a4b61d3846b56da7ab68149dc68c73ba56e85e9c62d3d12` against the same model digest. Later model changes do not rewrite those rows. Fresh installation and upgrade from the historical artifact produce the same `becomuna_auth` catalog.

`0004-identity-organizations` executes `forward/0004-identity-organizations.sql` and records schema `0763d8497f9c1c70cabb5b621d63879491fcb77fd48fe56e57f68287d4913653`. That artifact is deployed and immutable. `0005-identity-binding` executes `forward/0005-identity-binding.sql` and records schema `418b6c3efdc3036f94ad715c13f3adf8c0ce6e4a58d4a241f7a1d292a86445d1`. Neither file changes the logical model or the frozen ledger rows. Isolated Neon branch `ws01-scope-correction` and primary `becomuna_v1` accepted `0004` on top of the historical ledger. Isolated branch `ws01-identity-binding-exact` (`br-dawn-frost-bevle55d`) accepted the corrected `0005`. On December 3, 2026 at 10:24 AM Pacific Time, primary `becomuna_v1` recorded the same `0005` digest. `0004` and `0005` are deployed and immutable.

`0006-programs-enrollment` executes `forward/0006-programs-enrollment.sql` and records schema `ea86c0d69b577726309754988a8a18104de8a5065fc4a8c92d474067673af673`. It does not change the logical model or migrations `0001` through `0005`. On December 3, 2026 at 10:44 AM Pacific Time, primary `becomuna_v1` accepted this file. `db:verify` checks that `schema.sql` matches `compile_schema.py`. The compiled catalog digest is not a migration ledger value.

Historical databases `becomuna_dev` and `becomuna_integration` are not migration targets. Disposable verification uses names beginning with `becomuna_test_` and requires `BECOMUNA_DISPOSABLE=1`.

The logical model hash is unchanged. The foundation adds security-definer functions and no new business tables.
