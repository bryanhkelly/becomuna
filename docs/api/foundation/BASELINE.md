# API foundation baseline

The deployed database baseline remains migration `0001-v047`.

- Model SHA-256: `e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8`
- Historical schema SHA-256: `3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192`
- Live database: Neon project `becomuna-v2-db`, branch `main` (`br-quiet-surf-bedh51zp`), database `becomuna_v1`
- Runtime login: `becomuna_api_runtime`
- Application role: `becomuna_app`

`0001-initial.sql` applies the immutable artifact `migrations/0001-v047-schema.sql` and records those historical hashes. It does not apply the current compiled `schema.sql`. Already-recorded checksums are verified before any migration SQL. A mismatch is rejected. A match is skipped.

`0001-v047` and `0002-api-foundation` are frozen. `0002` executes `migrations/0002-api-foundation.artifact.sql`, a byte copy of the deployed foundation functions, and records schema `0a500e5bd29aa9a4a74ecb575627d9852176e06daec7310de48d6057c97cd059` with model `e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8`. `0003-request-context` adds `becomuna_auth.class_scope` and records schema `02a991b816f64ad32a4b61d3846b56da7ab68149dc68c73ba56e85e9c62d3d12` against the same model digest. Later model changes do not rewrite those rows. Fresh installation and upgrade from the historical artifact produce the same `becomuna_auth` catalog.

`0004-identity-organizations` executes `forward/0004-identity-organizations.sql` and records schema `0763d8497f9c1c70cabb5b621d63879491fcb77fd48fe56e57f68287d4913653`. That artifact is deployed and immutable. `0005-identity-binding` executes `forward/0005-identity-binding.sql` and records schema `2566c0add761c7a984a17f4f81c33b565add0f5849b30af236c00071d5fe9dfd`. Neither file changes the logical model or the frozen ledger rows. The compiled catalog SHA-256 is `0f0379edde7e13ea8480b424709cc33b2e97d5a202a10b01dbb344f2cf63d594`; it is the check target for `db:verify`, not a migration ledger value. Isolated Neon branch `ws01-scope-correction` and primary `becomuna_v1` accepted `0004` on top of the historical ledger. Isolated branch `ws01-identity-binding` (`br-snowy-rice-bezwuoyh`) accepted `0005` on December 3, 2026. Primary `becomuna_v1` remains at `0004`.

Historical databases `becomuna_dev` and `becomuna_integration` are not migration targets. Disposable verification uses names beginning with `becomuna_test_` and requires `BECOMUNA_DISPOSABLE=1`.

The logical model hash is unchanged. The foundation adds security-definer functions and no new business tables.
