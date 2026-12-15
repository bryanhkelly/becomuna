# December 15, 2026 — Architecture consolidation first slice

## Meaningful changes

- Reuse the existing attributed command boundary for grading and use the known
  authorized class for submission readback instead of scanning all classes again.
- Share restricted keyset traversal between learning lookups; reject repeated
  cursors instead of looping indefinitely.
- Extend architecture enforcement to literal dynamic imports, require and
  import-equals; protect split route files and the SDK UI boundary.
- Reject fallback to non-durable AI dispatch when durable authority or admission
  exists but the durable store is absent. Existing non-durable callers remain
  unchanged pending owner-approved cutover.
- Separate lazy page loaders from application composition and share pure
  client scope and refresh lifecycle primitives through the existing SDK.
- Preserve API operations, database migrations, UI behavior and Brentwood.

## Verification

Source baseline: `ed80464f3e5b43a383cee53f824d207b43e3b40a`.
Added keyset, workspace traversal, durable fallback and architecture rule regression coverage. Existing web query and
scope tests exercise the extracted SDK functions through compatibility exports.
Canonical CI passed on `18a5a6d07e8b1fd7ae49690623055f75fb2054fc`:
[run 49525792188](https://github.com/bryanhkelly/becomuna/actions/runs/49525792188),
both jobs successful. Owner-authorized PR #157 merged into main at
`0127b345f34bfb5a125f1ea2852e47567537a0a0`.
No production database or provider was accessed.

## Follow-up slice

The expanded architecture gate exposed a Launch route importing a persistence
type. Move the type to the owning domain contract and retain the old type export
for compatibility. The rule remains enforced. Reuse one SDK workspace-experience
predicate for route presentation, navigation and dashboard selection. These
client predicates are not authorization; server-side checks remain authoritative.
The initial CI run failed at the architecture gate; the corrected revision
requires a fresh canonical run.

The SDK now also owns platform-neutral command retry identity. The web hook
continues to own scope cancellation, locking, accepted/readback feedback and
browser key generation. Regression coverage distinguishes retries, changed
payloads, accepted commands and explicit resets. The class readback test now
asserts exactly one restricted query for its small fixture.

## Remaining work

Direct indexed lookup projections require a coordinated forward migration and
restricted-role acceptance. Complete durable lifecycle and worker cutover
through the existing AI execution assignment. Route ownership, navigation and
permission metadata must be reconciled before establishing a canonical route
registry. Continue domain reuse through existing business invariants and
admissions assignments; do not create a generic workflow engine or duplicate
domain authority.

## References

- [Web composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [AI execution](../../../engineering/AI-EXECUTION.md)
