# December 27 — Class completion

Date: 2026-12-27. Product-owner directed: the remaining part of step 4 of the approved [placement map](../../intake/product-cohesion/PLACEMENT-MAP.md). The owner approved who records completion, the undo and the stricter check. Migration `0201-class-completion` is not applied to primary; the owner reviews this work first.

## Meaningful changes

- A teacher records completion from the class roster, for classes they teach. The roster shows who is ready and what each other learner lacks: activities, verified time or a final grade.
- A registrar or administrator does the same from a new Completion tab on the class record. They also choose the class's completion policy from a list.
- Only a registrar or administrator can undo a completion, with a reason. The learner becomes active again, met requirements reopen, and the original record is kept. A certificate or badge that relies on it must be revoked first.
- A policy that requires course completion now needs every activity of the adopted course. Before, one was enough.
- New permissions: `record_completion` (teachers) and `manage_completion` (organization administrators). Registrars keep using `write_enrollment`.
- New API operations: `getClassCompletion`, `listClassCompletionLearners` and `reverseClassCompletion`.

## Limitations

- Activities have no optional marker, so every activity in the adopted course counts as required.
- Policies are still published at `/completion`, which has an owner ID and a JSON field. Requiring a final grade means entering `{"requiresFinalGrade": true}` there.
- A teacher sees only learners whose records they may read. A registrar or administrator sees every learner in the class, with completion evidence.
- A completion that a funding claim or repeat authorization uses cannot be undone here.
- Between the API release and the migration, the completion panel shows an error; other parts of both pages are unaffected.

## Verification

All on disposable PostgreSQL 16 databases, with Node 22 rather than the pinned Node 24.

- Every database scenario, the schema catalog check, and the migration-equivalence check passed. The new scenario covers who may read, record, choose and undo; missing activities and final grade; a live and a revoked certificate; and recording again after an undo.
- 0201 also applied over a seeded database that ended at 0200.
- API integration: every file passed. They first ran in three parallel groups, where 8 files failed because the database server ran out of lock memory; those 8 passed when run one at a time.
- 461 web tests, API unit tests, typecheck, lint, architecture, Brentwood, contract, SDK and documentation checks passed.
- The full browser suite passed, including a registrar choosing a policy, a teacher recording completion and the registrar undoing it.

## Remaining work

- Owner review, merge, API release, then migration 0201 on primary, in that order.
- Move policy publishing to the program record.

## References

- [Migration](../../../../packages/database/schema/forward/0201-class-completion.sql)
- [Database scenario](../../../../packages/database/schema/scenarios/class_completion.sql)
- [Completion panel](../../../../apps/web/src/components/class-completion-panel.tsx)
- [API acceptance](../../../../apps/api/tests/integration/phase02-closure.test.ts)
