# Completion policy ownership and release replay

Date: 2026-12-27 UTC. Closes the open parts of [#49](https://github.com/bryanhkelly/becomuna/issues/49) and [#59](https://github.com/bryanhkelly/becomuna/issues/59). Product owner directed, December 27: "yes, close those issues and start the fixes".

## Meaningful changes

`0221-replay-and-policy-owner` replaces two functions; the API contract does not change.

- `adopt_class_completion_policy` accepts only a policy owned by the organization that operates the class, which are the ones its screen offers. Before, any organization's published policy could be adopted by its id.
- Repeating an adoption without a start date returns the first adoption. Before, the API sent a new date each time, so a retry was refused as a conflict. The database now sets the omitted date, one minute before the adoption was recorded.
- `instruction_release_activity` refuses a repeat whose event or request id differs from the original. Before, the change was ignored. Releases recorded earlier are matched by the time they share with their event.

It is release-first, because existing commands behave differently. Between the API release and the migration, adopting a completion policy without a start date is refused. The class screen never sends a date, so staff could not set a policy there in that time. The previous API works with the migrated functions, so applying the migration first, with the product owner's direction, avoids that gap.

## Verification

On a disposable PostgreSQL 16 database, `integrity-closure.test.ts`, `instruction-delivery.test.ts` and `phase02-closure.test.ts` pass. New cases: a repeated adoption, the same key with a start date, another organization's policy, and a repeated release with a changed event or request. `verify` and `browser-regression` passed on `f8cbb15c` (run 52190409972), which is on main.

The product owner approved applying the migration before the merge ("Yes"). It was applied to primary `becomuna_v1` at 2026-12-28 00:13 UTC in one transaction that checked the `0220` ledger row and the artifact checksum. Read back: 221 rows, both function bodies equal to the artifact, execute rights unchanged. Primary held no policy adoptions or activity releases when it was read before the change.

## Remaining work

- Confirm that the API release is live, then close #49 and #59.
- An adoption made without a start date before this release still conflicts if it is repeated.
- `verify/cycle5-search` also uses number 0221, which its session released. It needs a new number when that work resumes.

## References

- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
