# Grade point average and academic standing

Date: 2026-12-30. Product-owner directed: "To support all saints Bible college in Memphis : Gpa and academic standing seem like appropriate adds at this time." Base revision `4716c129`. The work is on a branch. Its migration is an unregistered candidate, so nothing here is live.

## Meaningful changes

- **Grade points**: a registrar publishes what each grade is worth, the lowest average for good standing, the credits before a standing is suggested, and which attempt counts when a course is repeated. Publishing again replaces the list.
- **Class credits**: a registrar sets how many credits each class counts for, and an optional course code that links repeated attempts. A failed class now counts, although it never earns a credit award.
- **Average**: by term and cumulative, with how each class counted and why one did not. Classes that still need credits or points are named, and the average says it is incomplete.
- **Standing**: staff record good standing, warning, probation, suspension or dismissal for a term, with a reason. A correction keeps the earlier decision. The average suggests a standing to staff only.
- **Transcripts**: a new transcript keeps its average, shown on screen and in the PDF by term and in total. It is refused while the average is incomplete.
- **Screens**: School year setup has the grade points and class credits. A student's page for the registrar has the average and the standing form. The learner's Graduation and files, and the family's Graduation, show the average and standing.
- **Terms by name**: making a grade official asked staff to type a term's id. It now lists the terms, which term averages depend on.

Six operations: `listGradePoints`, `publishGradePoints`, `listClassCredits`, `setClassCredits`, `getGradeAverage`, `recordAcademicStanding`.

## Registering the migration

The candidate is `packages/database/schema/candidates/gpa-and-academic-standing.sql`. It was rehearsed locally as 0254. Main allocates ids up to 0262. The product owner agreed to reserve 0263 for this work; `verify/claim-0263-grade-average` holds that entry and passed both checks, but is not on main.

1. Commit the allocation and the next manifest id to main, then register the artifact and its wrapper after the last manifest entry.
2. Apply `gpa-and-academic-standing-model.json` to the logical model and compile the schema.
3. Add `academic_gpa_policies`, `class_credit_values` and `academic_standing_decisions` to `PRIVATE_EVIDENCE` in `verify_schema.py`.
4. Add `gpa-and-academic-standing-scenario.sql` to `run_scenarios.py`.
5. Apply it to primary **before** the API release. The API calls functions only the migration creates, and until a list is published `issue_transcript` behaves as before.

It redefines `official_records_in_use` and `issue_transcript` from their current definitions. If a migration registered first changes either one, carry that change over.

## Verification

With the candidate registered locally as 0254, on disposable databases:

- The migration applied after every earlier one, and a fresh install, an upgrade and the compiled schema matched.
- The existing database scenarios passed. The new one passed, and failed when an expected average was changed.
- The API integration suite passed (109). Each new operation had an accepted and a refused request.
- API unit tests (460), web unit tests (616), type checks, and the architecture, Brentwood, foundation and contract checks passed.
- The graduation browser journey now covers grade points, class credits, a standing and what the learner reads. The full browser regression passed (10 personas, 53 destinations), with no blocking accessibility findings at 390 and 1440 px.

The local registration was then removed.

## Limitations

- The API integration and browser suites need the migration, so both fail on this branch until it is registered.
- Recording a standing sends no notification.
- There are no honors or Dean's list, no transfer credit in the average, and no standing on the transcript.
- Each program has its own list and average. A student in two programs has two.
- The registrar's term list reaches back one year. An older term appears only once the student has a grade or standing in it.

## Remaining work

- Integration session: allocate the migration id, register it and apply it to primary, then release the API.
- All Saints Bible College: confirm its grade scale, repeat rule and lowest average from its catalog.

## References

- [Academic records and credentials](../../../product/ACADEMIC-RECORDS-AND-CREDENTIALS.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Program questions and pastoral references](2026-12-30-admission-questions-and-references.md)
- [Graduation and official records](2026-12-28-graduation-and-official-records.md)
