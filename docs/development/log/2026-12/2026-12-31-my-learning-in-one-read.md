# My Learning in one read

My Learning now tells an adult learner what to do next, what is overdue, where they stopped, how far they are in each program, and what they finished and earned.

## Meaningful changes

- **One read.** `GET /api/v1/me/learning` (`getMyLearning`) returns the signed-in person's classes, next step, open work, next sessions, valid awards and confirmed learning time at every school. Lists that are cut short come with their totals, and the page says so. It replaces the SDK helper `loadMyLearning`, which made one request and then two for each class. Its tests in `packages/sdk/tests/personal-learning.test.ts` covered only that helper and went with it.
- **Where they stopped.** Nothing recorded this before. `PUT /api/v1/classes/{classId}/learning-position` (`saveMyLearningPosition`) keeps the last lesson activity and assignment a learner opened in a class. Only they can read it, and it is not evidence of study.
- **The page.** The first card opens that activity or assignment in one press and names the next due date. Late work is named above the sections. The overview lists work, sessions, programs, and what was finished and earned. Program progress still comes only from `listMyProgramPathways`.
- **On a phone** a resumed lesson is brought into view; it was below the class header and outline.
- **After leaving.** A learner who withdrew from or transferred out of every program keeps the learner pages and their history.
- Someone acting for another person still sees only the classes that person may open, without a summary.
- The `inLessonOrder` fallback is gone, because 0282 made the API list lessons in order.

Migration 0296 adds one table and three functions, and replaces `personal_work_rows` (same result; its assignment rule is now shared) and `actor_participation` (learners who left are included). It changes no existing row. Apply it before the API release.

## Verification

- `my-learning.test.ts`: three classes at two schools, late, dated and undated work, resuming, finishing, leaving both schools, and refusals (401 and 404). The summary for three classes was one request of about 30 ms on a local database.
- `my_learning.sql`: a class begun twice, voided and replaced hours, another person's session, and someone who left. All registered database scenarios passed.
- `program-pathways`, `learning-journeys`, `account-joining` and `family-tutoring` passed.
- A production build was opened at 390 and 1440 pixels with several classes, one class not started, everything finished, a lesson and an assignment. No page was wider than its window. My Learning made two reads of its own: this summary and the pathways.
- Not run: the full integration suite and the browser suite.

## Remaining work

- Not built: personal goals, suggestions with reasons, one list of all private notes, a downloadable learning record, recording competencies, and mentoring.
- On a phone, Brentwood's `MyLearningPage` puts three stacked count cards above the overview slot, so the work list starts below them.
- Assessments are not remembered as the last thing opened.

## References

- [Learning and instruction](../../../product/LEARNING-AND-INSTRUCTION.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
