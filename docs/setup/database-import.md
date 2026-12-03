# Database import and acceptance status

## Source selection

The current `new-db/main` head was rechecked before import:

| Item                      | Evidence                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| Source repository         | `bryanhkelly/new-db`                                                                        |
| Branch                    | `main`                                                                                      |
| Source SHA                | `488667ab9d31ce1b2e03f3ee466b2f12f35c95c0`                                                  |
| Source CI                 | [run 47058397592](https://github.com/bryanhkelly/new-db/actions/runs/47058397592) — success |
| Schema version            | V0.4.7                                                                                      |
| Target PostgreSQL         | 18                                                                                          |
| Destination import commit | `b666a764861486c6527642ae0fbddcd518394e3d`                                                  |

All 94 files in `packages/database` were compared byte-for-byte with the selected source tree. The import excluded `.git` only. No source script was adapted in the import commit.

## Integrity

- Logical model SHA-256: `e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8`
- Generated schema SHA-256: `1dcef954e385ac0535504b29f20afcd3d552a68d2426bf8bbc1d8bdb521944c0`
- Source reports 400 tables, 3,004 columns, 47 triggers, and 38 forced-RLS tables.
- `python packages/database/schema/compile_schema.py --check` passes locally.
- The model remains authoritative; generated SQL is not independently edited.

The baseline migration is [0001-v047-baseline.sql](../../packages/database/schema/migrations/0001-v047-baseline.sql). Later migrations must be append-only and retain the schema compiler/model authority.

## Verification completed

1. Current source main and matching successful source CI were inspected.
2. The exact source revision was cloned and copied without file modifications.
3. Every imported file hash was compared with the source copy.
4. Local deterministic model-to-SQL verification passed.
5. Becomuna CI run [47064436804](https://github.com/bryanhkelly/becomuna/actions/runs/47064436804) applied the schema to clean PostgreSQL 18.7, compared its catalog, and replayed all 16 registered SQL scenario files plus concurrency rejection checks.

## Not accepted

This is a provisional source import, not an accepted production database handoff. The source documentation explicitly states:

- The database is not production-ready.
- The remaining 362 non-protected tables require disposition and specific runtime contracts rather than a table-count shortcut.
- School-day, formal-semester, conference, funding, launch, and impact-report scenarios remain un-replayed in the source gate summary.
- Live Neon replay remains blocked on authorized libpq configuration.
- The selected role and every sensitive table still require negative cross-tenant, revoked-access, and pooled-session-context acceptance.

The clean CI database verifies the imported source checks, but it is not a live Neon or owner-acceptance result. No authorized database URL was available, so migration application, full policy review, pooled-runtime isolation, and live Neon verification remain unexecuted. The source still identifies scenarios and commercial/authorization decisions outside the registered replay.

## Ownership and cutover

`new-db` remains the source authority until owner/source handoff. No bidirectional synchronization exists. After explicit acceptance, future model/schema changes belong exclusively to Becomuna, the old repository can remain read-only, and the cutover must record the accepted source and destination SHAs.
