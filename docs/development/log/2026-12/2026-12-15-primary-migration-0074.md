# December 15, 2026 — Primary migration 0074

## Meaningful changes

Owner-directed primary migration alignment on Neon branch
`br-quiet-surf-bedh51zp`, database `becomuna_v1`, PostgreSQL 18.7.
Source main `5479986ba722258c380a9cc8c13fae8becaa4255`, accepted PR #159. Applied the exact registered
`0074-ai-job-execution-durability` artifact in one atomic transaction.
The standard Node/psql transport was unavailable; used the previously
documented Neon transaction transport, preserving the original predecessor
and duplicate guards, server-side SHA-256 validation, advisory transaction
lock 847300 and atomic ledger insertion. No frozen artifact changed.

## Verification

Before apply: 73/73 ledger entries matched, no partially installed generation
run/attempt tables or run column, zero existing generation executions and zero
incompatible providers. New snapshot rejected by quota; six hours of
point-in-time history retention confirmed. No existing backup was deleted.

After commit, a separate ledger query confirmed all 74 manifest entries
match exactly, with no missing or extra entries and zero checksum mismatches.
All four new generation tables have row-level security enabled; neither
`becomuna_app` nor `becomuna_generation_worker` has direct write grants.
No synthetic business commands, provider activation, spend or deployment.

## Remaining work

Restore backup capacity, retain separate live HTTP, worker and provider
acceptance. Unallocated indexed learning lookup candidates are not installed
on primary. Coordinate allocation before registering the next migration.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Accepted route and command integration](https://github.com/bryanhkelly/becomuna/pull/159)
- [Successful SDK integration](https://github.com/bryanhkelly/becomuna/pull/160)
