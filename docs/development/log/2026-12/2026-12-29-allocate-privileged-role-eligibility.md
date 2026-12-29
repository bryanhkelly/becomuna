# Allocate privileged-role eligibility migration 0243

Base revision: `31b601cdd14b62f559335f44d29afde230cbd554`.

## Meaningful changes

- Record owner-authorized allocation of 0243 before registering its wrapper, manifest or compiled schema. Keep the next manifest id 0243 until registration, as required by the migration checker.
- Reconcile the source-level verification checkpoint now that the guardian messaging and hosted-page corrections plus unregistered role candidate are on main.

## Verification

Both canonical CI jobs passed on the exact base revision ([run 52559891854](https://github.com/bryanhkelly/becomuna/actions/runs/52559891854)), including disposable PostgreSQL 18 fresh and historical-chain role scenarios. Read-only primary evidence: 242 ledger entries through 0242, and zero active protected-role assignments at the preceding inspection. The prepared forward artifact and guarded predecessor are ready for numbered registration. No primary writes.

## Remaining work

Verify this allocation commit, then register the authored forward artifact and exact wrapper on a separate revision, compile the schema, prove fresh/upgrade equivalence and restricted HTTP grant behavior, release the API first and obtain a separate primary authorization. Existing deployed release and package pins are unchanged by this allocation.

## References

- [Owner authorization and coordination hold](https://github.com/bryanhkelly/becomuna/issues/119#issuecomment-8188621236)
- [Prepared artifact and read-only evidence](https://github.com/bryanhkelly/becomuna/issues/119#issuecomment-8191721870)
- [Integrated correction PR](https://github.com/bryanhkelly/becomuna/pull/291)
