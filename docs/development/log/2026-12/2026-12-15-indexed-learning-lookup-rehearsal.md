# December 15, 2026 — Indexed learning lookup rehearsal

## Meaningful changes

Prepared the unallocated lookup projections from issue #158 as a disposable
closure candidate. Added a guarded rollback-only rehearsal using the existing
cross-domain, authorized-command and grade-release fixtures. It compares both
complete row projections against the previous ordered restricted-role
pagination, including assignment recipient identity, submission revision
and evaluation head. It checks unknown identifiers and denies learner access
to teacher-only rows and an unrelated actor access to both projections.
Added 101 synthetic recipients before the target, a future publication
fixture, and revoked class staff visibility checks. All changes roll back.

The standalone Python runner uses an explicitly loopback PostgreSQL 18
connection, an opt-in disposable flag and a unique test database. It reuses
the registered scenario order through grade release, checks that candidate
functions roll back, and drops only its own test database. Added explicit
application execution and PUBLIC denial checks to the rehearsal.

## Verification

Source baseline: `5479986ba722258c380a9cc8c13fae8becaa4255`.
Integration baseline: `522a87833838748b7f95a29d72c79660d346eb7d` (accepted PR #160). Neither the candidate nor its rehearsal has
been executed. Run the standalone runner with an approved local PostgreSQL
18 instance:

```bash
BECOMUNA_DISPOSABLE=1 PGHOST=127.0.0.1 \
  python packages/database/schema/closure/rehearse_indexed_learning_lookups.py
```

The files do not change the canonical schema, migration ledger or API
behavior. The proposed verification candidate invokes the rollback-only
rehearsal immediately after the existing grade-release scenario; no existing
scenario is skipped or reordered.

## Remaining work

WS-00 must allocate the forward migration and verify the effective catalog.
Run the rehearsal against disposable PostgreSQL 18, then expand the fixture
coverage for historical duplicates, tenant scope and class cardinality above
100. Confirm the new recipient volume, future publication and revocation
fixtures against installed constraints. Collect index plan evidence. Integrate the
repository/service changes only with the accepted database projection.
No primary database changes.

## References

- [Migration coordination and SQL candidate](https://github.com/bryanhkelly/becomuna/issues/158)
- [Initial consolidation](2026-12-15-architecture-consolidation-slice.md)
