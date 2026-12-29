# Class discussion and moderation operation acceptance

## Meaningful changes

Extend the existing disposable API messaging journey rather than create a parallel fixture. The teacher publishes, locks, reopens and moderates a real class discussion through the generated SDK. The learner cannot publish, lock or moderate; the guardian cannot read the class discussion list; a locked discussion rejects replies. The learner reads back the persisted lock, reopened state and hidden-message absence. The test also verifies refused changes did not become visible. No business route, schema, package or production configuration changed.

## Verification

- Ran the focused private-messages integration against PostgreSQL 18.7, applying the exact current main migration manifest into a disposable template and using the restricted application login.
- Passed the final scenario with the CI operation recorder: all four operations (`createClassDiscussion`, `listClassDiscussions`, `setClassDiscussionLock`, `hideInternalThreadMessage`) produced both 200 and 404 responses. Removed only those eight recorded evidence-gap entries. The locked-reply refusal is 422 (invalid lifecycle state), not a permission denial.
- Baseline parent: LiveKit isolation revision `ec1278857a1069f029e68e5ed27b4f16076dd83e`.

Both independent jobs in [candidate run 52375441804](https://github.com/bryanhkelly/becomuna/actions/runs/52375441804) passed; the rebased integration revision must pass again.

## Remaining work

Both exact-revision canonical CI jobs are required before merging. Other operation-evidence gaps, authorized production release, package promotion and browser acceptance remain separate. No production writes.

## References

- [Private messaging integration](../../../../apps/api/tests/integration/private-messages.test.ts)
- [Operation evidence register](../../../../scripts/operation-evidence-gaps.json)
