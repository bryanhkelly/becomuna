# The first program from start to finish

Date: 2026-12-31. The SHCU emergency preparedness class was walked through the screens as its owner, a second administrator, a registrar, a teacher, three learners and a stranger, on desktop and at phone width, with the clock of a disposable database set to the days of the class: January 18 to February 22, 2027. All people were synthetic. This records what was wrong and is now right.

## Meaningful changes

- A course imported as a package can be reviewed and published from its own page. Before, that review did not count and publishing was refused.
- An administrator can give a teacher access to grade a learner who registered themselves. Before, the panel was hidden for anyone without a role, so nobody could grade their work.
- Staff invitations are emailed, as the page already said, with a readable end date.
- Migration `0307-first-program-reads` (provisional number): the teacher of a class can open its lesson guides, and an unanswered question stays unanswered in the list when its author enrolls. Two functions replaced, no row changed.
- Program Studio no longer says that registration is open and closed at once.
- Refusals and empty places say what to do: a teacher who is not placed as staff, a grade without access or above the maximum, study and class messages outside the dates of the class, an empty roster, a class without a course.
- A cancelled session's notice names its date. An enrollment notice says "You are enrolled". The program page shows 6:00 PM, not 18:00. A unit and lesson with one name are said once.

## Verification

- In the browser, before the changes and again after them on a production build: reviewing and publishing from the course page, grading access, lesson guides, the unanswered question, and an emailed invitation. The other wording changes were tested, not seen again.
- `first-program.test.tsx`, `class-roster-panel.test.tsx` and `notification-presentation.test.ts`; `program-interest.test.ts` and `curriculum-planned-work.test.ts` against PostgreSQL 16.
- Web unit tests (846), API unit tests, type checks and lint passed. `release:bundle` refuses `class-assessments-tab` (152,835 bytes before this work, 153,465 after, limit 150,000), and `brentwood:audit` refuses three status messages in `class-dates.tsx`, which this work did not touch.
- Email went to a local outbox, files to a local folder, and the malware scanner was a stand-in.
- Holding a session and taking attendance worked only after two functions from branches that are not merged were put into the disposable database.
- Not seen: the certificate as a PDF (the browser that prints it was missing here), online sessions, payment, production. The browser regression suite was not run.

## Remaining work

- The teacher of a class finds no session to open and cannot take attendance until the attendance work merges.
- An award given in the evening shows the next day's date, because the date is taken in UTC.
- The score of a practice quiz reaches no learner screen.
- There is no repeatable script: the walk needs a database and a browser whose clock moves through five weeks, which the existing scripts do not have.
- Grading access is given one learner at a time, with a document. That follows the product-owner decision of December 28.
- `docs/development/STATE.json` still names 0306 as the next migration id; the integration coordinator updates it.

## References

- [SHCU community class packages](2026-12-31-shcu-community-class-packages.md)
- [Assessment and gradebook](../../../product/ASSESSMENT-AND-GRADEBOOK.md)
- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
