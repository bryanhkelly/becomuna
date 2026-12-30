# Gradebook: putting published work right

Date: 2026-12-30. On the gradebook branch after `2f05e405`, asked for by the product owner. The migration was registered as 0262 during the December 30 integration.

## Meaningful changes

- **Joining late.** An assignment published without chosen learners is for everyone. A trigger on class enrollments, which every way of joining passes through, gives a new learner the ones that are undated or still open. Work already past due is not given, so it is never missing. A teacher can give any published assignment to one learner; past due, it needs a date, kept as a reopening.
- **Corrections.** A correction is a new revision. Recipients move to it, so submissions, files, results and reopenings stay. A new due date must be ahead, points cannot go below a recorded score or away from a rubric's total, and work marked missing for the old date is open again. Offline work is corrected in place, and a stale change is refused.
- **Removing work.** Assignments and offline work can be removed and put back. Removed work leaves learner lists, current and period grades, rubrics, submission review and missing work, and cannot be graded. Nothing recorded is deleted.
- **Comments.** Teachers comment on words of an answer or on a file or its page, and can take back their own. Learners and guardians see them once the grade is released or the work is returned. A teacher keeps up to 100 comments to insert in feedback; nobody else can read them.
- API: `correctPublishedAssignment`, `listLearnersWithoutAssignment`, `giveAssignmentToLearner`, `correctGradebookItem`, `setGradedWorkRemoved`, `listRemovedWork`, submission comments for staff and learners, and saved comments. Staff assignments gain `itemId`, `maxPoints` and `forEveryone`.

## Verification

- The new scenario passed as the restricted application role, including refusals for learners and staff of other classes, with the gradebook basics, categories and rubrics scenarios unchanged. Then the ordered database scenarios passed.
- API integration passed (29, in the gradebook, published work, learning journeys and family self-service files), as did API unit (459) and web unit tests, type checks and lint.
- The gradebook browser journey passed in Chromium on PostgreSQL 16 and Node 22, with the candidates registered in a scratch copy: it corrects offline work and a past-due assignment, removes work and puts it back, reuses a saved comment, and shows a learner a comment after release. Comments on files and giving work to one learner were checked in the database scenario and API only. The rest of the browser regression was not run.

## Limitations

- Comments on a file name the page. Drawing on a PDF or image needs a new Brentwood component.
- Learners are not notified when work is corrected, removed or given to them on joining. Giving past-due work does notify them.
- The files of a published assignment cannot be changed.
- Assignments published before this release are for the learners they were given to until a teacher ticks For the whole class.
- A final grade already recorded keeps its result until it is corrected.
- Assessments cannot be removed this way.

## Remaining work

- Reserve an id, register the migration with the logical model changes, and pass `verify` and `browser-regression` on the integration revision.

## References

- [Work record](../../work/GRADEBOOK.md)
- [Migration](../../../../packages/database/schema/forward/0262-gradebook-published-work.sql)
- [Rubrics candidate](2026-12-30-gradebook-rubrics-candidate.md)
