# API foundation baseline

The deployed database baseline remains migration `0001-v047`.

- Model SHA-256: `e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8`
- Historical schema SHA-256: `3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192`
- Live database: Neon project `becomuna-v2-db`, branch `main` (`br-quiet-surf-bedh51zp`), database `becomuna_v1`
- Runtime login: `becomuna_api_runtime`
- Application role: `becomuna_app`

`0001-initial.sql` applies the immutable artifact `migrations/0001-v047-schema.sql` and records those historical hashes. It does not apply the current compiled `schema.sql`. Already-recorded checksums are verified before any migration SQL. A mismatch is rejected. A match is skipped.

Forward migration `0002-api-foundation` executes `api_foundation.sql` and the ledger insert in one transaction. Its recorded schema digest is the sha256 of that executed file, `0a500e5bd29aa9a4a74ecb575627d9852176e06daec7310de48d6057c97cd059`. The model digest stays `e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8`. The compiled catalog SHA-256 is `bb1b15628ced8e4e24bbc20ae4e9acfdbeffdda9afffc52e26da9b312b5e1929`; it is the check target for `db:verify`, not the `0002` ledger value. Fresh installation and upgrade from the historical artifact produce the same `becomuna_auth` catalog.

Historical databases `becomuna_dev` and `becomuna_integration` are not migration targets. Disposable verification uses names beginning with `becomuna_test_` and requires `BECOMUNA_DISPOSABLE=1`.

The logical model hash is unchanged. The foundation adds security-definer functions and no new business tables.
