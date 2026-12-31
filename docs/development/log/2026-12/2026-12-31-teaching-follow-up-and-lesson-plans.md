# Following up with learners and lesson plans

What an instructor needs to prepare, teach and follow up inside one class. Migration `0301-teaching-follow-up`, not applied to primary.

## Meaningful changes

- **What needs you.** The class overview says how much is to be marked and which learners may need the teacher. It replaces a notice in internal wording.
- **Follow up.** A tab lists every learner, those who fall behind first, with the reasons. It opens a way to catch up built from late work, missed sessions and the next lesson, a private message that starts from it, notes on what was agreed with a day to look again, and more time for one assignment.
- **Extra days and other adjustments.** Extra days become a later date for each open and future assignment of the class. My Learning and late work follow the later date. Other adjustments come from a fixed list; there is no field for a reason.
- **Lesson plans.** A tab with the sessions of the class, their plan and how they went, and a library of own and shared plans. A plan starts empty, as a copy or from a lesson of the class curriculum, and has room for learners who need more help and those ready for more.
- **Use again.** An assignment or the criteria of a rubric come over from another class the teacher teaches.
- **Smaller fixes.** The Lesson guides tab led back to the overview. A later date given before the due time read "Open again" in My Learning; it is a due date now. The table check did not list `learner_class_positions` from an earlier migration, so `db:apply` failed.

## Order of release

`0301` adds tables, functions and two triggers, and replaces `learner_assignment_work` with the same signature. It changes no existing row and does nothing until a teacher uses it. It goes to primary before the API release, which needs it.

## Verification

- `teaching-follow-up.test.ts` runs through the API as the restricted role: extra days on open, new and moved work, handing in under them, follow-up notes, own and shared plans, sessions that keep a removed plan. Every new operation has an accepted request, and a refused one for a learner, a teacher of another class and nobody signed in.
- `teaching_follow_up.sql` covers fewer and more days, drafts, late and undated work, and that the restricted role cannot read the new tables.
- Web tests cover the reasons, the way to catch up, sending a message, writing and choosing a plan, and using an assignment again. Copying rubric criteria from another class has no test of its own.
- Passed: formatting on changed files, whole lint, typecheck, `db:verify`, `db:apply`, `migrations:check`, `architecture:check`, `features:check`, `brentwood:check`, `brentwood:pages`, 822 web, 66 SDK and 507 API unit tests, the web build, and six existing integration files that touch assignments, one at a time.
- `docs:check` reports one error: STATE.json still names `0301` as the next migration. The coordinator changes that file.
- Not run: the whole integration suite, the whole scenario runner and the browser suite.

## Remaining work

- The browser suite has no journey for the new tabs, and nobody has looked at them in a browser.
- Assignments have no second marking. Assessments have an independent review of results.
- A quiz cannot be given more time for one learner.
- A learner cannot book office hours outside a conference series.
- Teaching portfolios have no place of their own beyond the professional profile.
- Published questions are used again by choosing them in an assessment; there is no page to browse them.
- Days to look again are shown in the class and not in the work queue, and nobody is reminded.
- How well teaching works is seen from grades, reports and session notes; nothing compares sessions or classes.
- Whoever teaches a class reads its notes as long as they teach it. How long notes are kept is not decided.

## References

- [Learning and instruction](../../../product/LEARNING-AND-INSTRUCTION.md)
- [Assessment and gradebook](../../../product/ASSESSMENT-AND-GRADEBOOK.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
