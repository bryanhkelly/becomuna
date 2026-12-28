# Teachers return work and accept it late, and keys score choice questions

Date: 2026-12-28. Product-owner directed: close learning and teaching gaps against CAN OS (`e8a513c`). Capability `CAP-007`.

Status: **implemented and verified on a disposable database. `0227-teaching-and-learning` is on primary since 2026-12-28 05:56 UTC. The product owner directed the merge to main without waiting for CI. Both CI jobs later passed on main (`839d9fa6`), and the live API has carried it since 2026-12-28.**

## Meaningful changes

- **Schema** (`packages/database/schema/forward/0227-teaching-and-learning.sql`): `work_reopenings`, `class_missing_work_rules`, and the functions that use them. Neither table is open to the application role.
  - A teacher who may grade the learner returns their latest submission with a note, or accepts work that was never sent, until a time they set. Each reopening accepts one submission. The learner is notified.
  - A submission that was already accepted is answered again on retry, even after the due time.
  - Choice and number answers are scored from the key by the appointed scorer. Blanks, unreadable numbers and written answers stay for a person. A second run scores nothing twice.
  - A teacher may turn on automatic missing work for a class. It covers only work due after that, with no submission, grade or open reopening, and records nothing once the teacher has left the class.
  - A guardian who may see grades reads what a child was assigned and its status, never what the child wrote.
  - A learner who leaves a started assessment goes on with the same attempt. Before, starting again was refused and the attempt could not be finished.
- **API**: `scoreKeyedResponses`, `reopenAssignedWork`, `getMyAssignmentWork`, `getMissingWorkRule`, `setMissingWorkRule`, `listLearnerClassAssignments`; `scoreRevision` and `points` on scoring responses; `attemptId` on open assessments. The reminder pass records due missing work. The `work_reopened` notice has its own title and email purpose.
- **Web**: **Return for revision** and **Accept late work**; **Record missing work automatically** in the gradebook; a learner's earlier submissions with the teacher's note; assignments in the family's view of a class; assessment questions shown as their real kind, with unsaved answers saved on submit; **Score choice and number answers**, with the prompt, answer and key in words.

## Verification

- `learning-journeys.test.ts` runs all of this as `becomuna_api_runtime`, with refused learners, a guardian without gradebook authority, stale and repeated requests, and the missing-work pass under its worker role.
- A production web build against a local API: return work, accept late work, resubmit, take an assessment, go on with it after leaving, and score it from the key.

## Limitations

- Not built: rubrics in scoring, captions, a teacher guide for lessons, instructional tracks beyond their titles, a learner's request to review a grade, an owner for missing-work follow-up, and transcript and diploma documents.

## Remaining work

- No page has been opened with a signed-in production account. See [the primary application](2026-12-28-primary-0225-0228.md).

## References

- [Schema](../../../../packages/database/schema/forward/0227-teaching-and-learning.sql)
- [Integration test](../../../../apps/api/tests/integration/support/returns-and-keys-journey.ts)
- [Return and accept late](../../../../apps/web/src/components/reopen-work.tsx)
- [Missing work](../../../../apps/web/src/components/missing-work-settings.tsx)
- [Scoring page](../../../../apps/web/src/pages/assessment-scoring-page.tsx)
