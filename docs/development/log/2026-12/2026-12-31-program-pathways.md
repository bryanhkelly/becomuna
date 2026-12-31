# Program pathways, from setup to certificate

Date: 2026-12-31. Base revision `646c144a8`, merged with `0ed7f5680`.

The owner asked for one finished task: an author sets up a program with required, elective and earlier classes, an adult sees the pathway with true progress, staff see who is on track, and finishing it earns the certificate through the existing award path. The first program is for South Hayward University adults.

## Meaningful changes

- An author arranges requirements on the program's Requirements tab: required of everyone, sections with a choice of some, and what comes first. A requirement nobody has can be moved or removed. Learners keep the requirements they were given.
- A class waits until its earlier requirement is met or under way, on every way in, including the waiting list. Waiving the earlier requirement lets someone go ahead. Moves between classes are not held back.
- One evaluator, `becomuna_auth.program_pathway_items`, answers My Learning, the family page, the person record, staff progress and the certificate. The web no longer counts requirements itself. A grade in an unfinished class no longer shows as done.
- `GET /api/v1/me/program-pathways` (`listMyProgramPathways`) is the one learner read, for the My Learning work to use.
- The program has a Learner progress tab for enrollment staff: a count and a filter for each status, and pages.
- Learners who enrolled before a requirement was added are given it by staff. Classes they already finished count.
- A program certificate can follow the pathway. It uses the same draft, approval, automatic issue, public check and correction as other program awards.
- Migration `0288-program-pathways` adds four tables and replaces seven functions. It changes no existing row. The coordinator gives it its final id.

## Verification

- At integration with the database fixes: the full API suite (151 tests), the full browser regression (10 personas, 61 destinations, 224 checks), the unit tests (web 769, API 507) and every other CI step passed. The browser regression first failed because this fixture reused the ids of `program_age_exception_browser.sql`; it has its own now. One web unit run failed once and seven later runs passed; which test failed was not recorded. `0287` and `0288` were applied to primary at 2026-12-31 06:46:12 and 06:50:01 UTC, before this release (register).
- `apps/api/tests/integration/program-pathways.test.ts` runs the whole chain through the API: setup, separate approval, three learners, both electives, automatic issue, staff issue, a waived last requirement, the public check, and refusals.
- `packages/database/schema/scenarios/program_pathways.sql` covers the waiting list, moves, cancelled and waived requirements, due dates, readers and grants.
- `scripts/program-pathway-browser-journey.mjs` does the same task on screen at 390 and 1440 pixels. It runs with the browser suite.

## Remaining work

- Prior learning recognition, then effectiveness reporting, transfer between institutions and coming back into a program.
- Brentwood's `CredentialAdministrationPage` offers two kinds of evidence. Until it has a third for finishing the pathway, that award is created on the Requirements tab.
- A requirement names one course version. A class teaching a newer version does not count toward it.
- Staff set a due date only when they assign a requirement by hand.
- Renewal days are stored, and nothing acts on them.

## References

- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Academic records and credentials](../../../product/ACADEMIC-RECORDS-AND-CREDENTIALS.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
