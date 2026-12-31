# Earlier learning and completion plans

Learning done elsewhere can count toward a program, and a learner plans what is left. Migration `0312-prior-learning`, not applied to primary.

## Meaningful changes

- **Earlier learning.** A learner, whoever enrolls for them, or enrollment staff ask that a requirement counts, with files as evidence. Enrollment staff decide with a reason, from a new Earlier learning queue in Enrollment and the learner's program record. It shows as Recognized, with where it was learned.
- **Finished in another program.** A class completed, or learning recognized, in another program or version of the organization can be brought over in the same way. It stops counting when that completion is taken back.
- **Plans.** One day for each requirement still to do, kept by the learner, their family or staff. Progress never counts it.
- **Pausing and coming back.** A paused learner reads what they keep and that they choose classes again. A recognition and a waiver stay when someone leaves and enrolls again.
- **Learner progress for staff.** Two more answers: paused, with the day they are expected back, and behind their plan. "Requirements completed" now reads "requirements met", because a recognized one was not completed here.
- **One source of progress.** The evaluator of migration 0288 gives every answer. Recognition writes no class outcome, grade, credit or academic record. A certificate still needs a class completed in the program, and what it rests on is not undone under it.

## Order of release

`0312` adds three tables, replaces functions with the same signatures and changes no existing row. It follows migrations that wait for their API release, so it is release first too: until it is applied, requests about earlier learning and plans are refused.

## Verification

- `prior-learning.test.ts` runs through the API: a request with a file, the decision, a class finished in another program and its reversal, a plan, a pause, ending a recognition, and a parent acting for a teenager. Each operation has an accepted request and a refused one.
- `prior_learning.sql` covers certificates with recognized learning, everything recognized, another version of a course, staff of another operation, plans, pauses and return.
- Passed: `program-pathways.test.ts`, the whole scenario runner, all web, API and SDK unit tests, lint, formatting, typecheck, `sdk:prepare`, `db:verify`, `db:apply`, `migrations:check`, `architecture:check`, `features:check`, `brentwood:check`, `brentwood:pages` and the web build.
- `docs:check` reports one error: `STATE.json` still names 0306 as the next id, which the integration owner updates.
- `release:bundle` fails on `class-assessments-tab`, 152,892 bytes against a limit of 150,000. It was 152,884 before this work.
- `brentwood:audit` lists findings in files this work did not touch, and none in its own.
- Not run: the whole integration suite and the browser suite. Nobody has looked at the new screens in a browser.

## Remaining work

- Evidence files are not listed on the learner's Documents page; they open from the program.
- When a class behind a recognition is taken back, nobody is told that the recognition stopped counting.
- A class finished at another organization on the platform is not offered as a choice; the learner sends the certificate as a file.
- The school has not decided whether there is a limit to how much of a program can be recognized, or whether a certificate says that some was.
- The browser suite has no journey for earlier learning or plans.

## References

- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Academic records and credentials](../../../product/ACADEMIC-RECORDS-AND-CREDENTIALS.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
