# Database selection and consolidation

## Source selection

| Item              | Evidence                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------- |
| Source repository | `bryanhkelly/new-db`                                                                        |
| Branch            | `main`                                                                                      |
| Previous source   | `488667ab9d31ce1b2e03f3ee466b2f12f35c95c0`                                                  |
| Selected source   | `42d994c0d4cab9b2deacb8e3a7b39b8b82a51784`                                                  |
| Source CI         | [run 47064205408](https://github.com/bryanhkelly/new-db/actions/runs/47064205408) — success |
| Target PostgreSQL | 18                                                                                          |

The selected source is the latest verified `new-db/main` head. Its six-file delta was inspected
before consolidation. It requires authenticated study sessions, curriculum-valid activities,
forward-only activity clocks, invoice-void allocation rejection, zero balance for voided lines,
and scoped organizational financial visibility.

## Canonical paths

Becomuna retains the selected model semantically, but removes source-history artifacts:

- `packages/database/model/logical-model.json`
- `packages/database/schema/schema.sql`
- `packages/database/schema/compile_schema.py`
- `packages/database/schema/migrations/0001-initial.sql`
- `packages/database/schema/scenarios`

Historical model versions, version deltas, baseline modeling, generated historical catalogs and
the nested `new-db` workflow are not retained. Current coverage, access classification,
lifecycle definitions and API contracts remain under canonical database paths.

## Integrity

| Artifact                         | SHA-256                                                            |
| -------------------------------- | ------------------------------------------------------------------ |
| Selected source logical model    | `e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8` |
| Selected source generated schema | `3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192` |
| Canonical logical model          | `e8eaed182ba0ae1599445882b3aba0d4a1025cc30fffb5c321c2b7e4b5c1d5dc` |
| Canonical generated schema       | `836c2d4a0fcc87cd99226843bd77cba7efe7321cf3d4f040e3f7b03b627bf829` |

The canonical model digest differs only because versioned source baseline metadata was removed.
The migration stores and `db:migrate` verifies the canonical digests.

## Acceptance boundary

Clean PostgreSQL 18 catalog, migration, scenario, concurrency, seed, contract and solution checks
are verification evidence. They do not by themselves establish production readiness. Live
credentials, deployment roles, complete tenant isolation, external identity behavior and owner
acceptance remain separate gates.
