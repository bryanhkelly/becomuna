# API foundation baseline

The deployed database baseline remains migration `0001-v047`.

- Model SHA-256: `e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8`
- Historical schema SHA-256: `3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192`
- Live database: Neon project `becomuna-v2-db`, branch `main` (`br-quiet-surf-bedh51zp`), database `becomuna_v1`
- Runtime login: `becomuna_api_runtime`
- Application role: `becomuna_app`

`0001-initial.sql` still records those historical hashes. Fresh disposable databases apply the current compiled `schema.sql`, which now includes the API foundation functions, and then record the historical ledger row unchanged. Already-migrated databases do not replay `0001`.

Forward migration `0002-api-foundation` installs `api_foundation.sql` and records the current model and schema digests. The current schema SHA-256 is `7ce4a721883c7b75cb9c554ed02c05f3f953dc3da9489873db521544ef5b7160`. The model digest is unchanged. `0002` does not rewrite `0001-v047`. It has not been applied to `becomuna_v1`. No Neon credential is present in this environment, so that apply is an external blocker.

Historical databases `becomuna_dev` and `becomuna_integration` are not migration targets. Disposable verification uses names beginning with `becomuna_test_` and requires `BECOMUNA_DISPOSABLE=1`.

The logical model hash is unchanged. The foundation adds security-definer functions and no new business tables.
