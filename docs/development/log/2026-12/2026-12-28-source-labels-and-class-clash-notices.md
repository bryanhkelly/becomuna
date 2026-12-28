# Source labels and class clash notices

Date: 2026-12-28. Issues: #149, #288. Migration: `0236-source-labels-and-class-clash-notices`. Base: 0235.

## Meaningful changes

- Removing a Launch Studio source clears its free-text label as well as its text and link. Sources removed earlier get the same fixed label. Digest, actor, time and reason stay, and a removed source refuses a repeated append.
- A conference organizer gets a Schedule notice when a class session they staff is scheduled or moved over a conference they have booked, or when they are given such a class. The class is still scheduled. The notice is archived when the class is cancelled or moved away.
- The correction for #149 was a disposable rehearsal in `schema/closure`. It is now the migration, so the rehearsal and its CI step, which first reproduced the old behaviour, are removed. Its lasting assertions moved to `scenarios/launch_foundation.sql`.

## Verification

On disposable databases, stacked on 0235: `reference-workflows.test.ts` (REF-05c covers the notice, back-to-back times and the archived notice), `db:scenarios` with migration equivalence, the SDK and web unit tests and typecheck passed. The notice for a newly assigned teacher is not covered by a test, and the relabelling of sources removed earlier was covered only by the retired rehearsal.

The product owner directed merging and applying without the full checks. The checks on main cover the rest.

Merged as `9c0a1e43` without waiting for the full checks and applied to primary at 2026-12-28 10:41 UTC, both as the product owner directed. Eleven function bodies, three triggers and the privileges were read back and match.

## Remaining work

- The notice stays open when the conference, rather than the class, is cancelled.

## References

- [Issue #149](https://github.com/bryanhkelly/becomuna/issues/149)
- [Issue #288](https://github.com/bryanhkelly/becomuna/issues/288)
- [Migration](../../../../packages/database/schema/forward/0236-source-labels-and-class-clash-notices.sql)
