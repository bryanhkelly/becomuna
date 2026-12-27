# December 27 — Programs, Enrollment and Student records

Date: 2026-12-27. Product-owner directed: step 6 of the approved [placement map](../../intake/product-cohesion/PLACEMENT-MAP.md). No migration. The owner directed the merge to main ("merge step 6 to main once it's done") and asked to skip the full local verification ("Skip the full verification and tests").

## Meaningful changes

- A program holds its own work. Its Offerings tab adds an offering, offers one ("Offer this program"), opens its prices and links to each place it runs. A Completion tab publishes completion policies with plain choices instead of an owner ID and JSON. `/catalog`, `/deployments`, `/completion` and `/programs/overview` open Programs.
- `POST /api/v1/offerings/publications` takes an optional `programId`. Before, every publication created another program. The existing database function already refused another organization's program and a different title, and still does.
- Enrollment has one set of queues: Inquiries, Applications, Class changes and Health updates. Each appears only to those who may work it, and the old addresses open the right one.
- Student records shows one student's diploma, releases and records transfer together. Without a student chosen it lists graduates awaiting a diploma. Transfer items in the Work queue open the student.
- The official attendance page has a Today filter, which replaces `/site-day`. The support caseload is a view of Student services.
- Review, publishing, use in a class, withdrawal and supplements are on the curriculum's own versions and classes. Create curriculum keeps the files, rights and draft.
- Operations opens Enrollment, Student records, School year, Field trips and Student services, each only for those who may use it.
- Student records chooses students and school years from lists, and grading periods choose a term. Creating years and terms is only on School year. Withdrawing and moving a learner are only on the person's Learning tab.

## Limitations

- "Offer this program" still asks for an operating approval reference. The approval exists after a site's launch is approved, but no read returns it. Removing the field needs a database change.
- These forms still ask for a typed reference because no read lists the records: claiming and releasing a held seat, repeat permission, joining a cohort and connecting it to a class, placing an academic student (the enrollment), adopting a grade, awarding credit and checking or deciding graduation (the requirement).
- Published completion policies are listed through one of the program's classes. A program without a class shows none, so publishing a name already in use there is refused.
- The web release needs the API release that accepts `programId`; until then adding an offering is refused, and nothing is created.
- Student records keeps its links to Field trips, seasonal programs and School year.

## Verification

- Skipped at the owner's request: the full local browser suite and full API integration suite. The two required checks on GitHub still gate main.
- Passed locally (Node 22, not the pinned Node 24): web unit tests, typecheck, lint, architecture, contract, SDK, migration and Brentwood checks, and the programs and enrollment API integration file, which now adds a second offering to a program and refuses another organization's.
- The school operations browser journeys passed on a disposable PostgreSQL 16 database: a class change and a health update decided in Enrollment from their old addresses, a transfer opened from the Work queue on the student, an offering added to a program, and completion policies published there and used in a class.
- Not exercised in a browser: Offer this program, the curriculum version steps, the attendance Today button and the Operations entries.

## Remaining work

- Confirm the deployed release separately from the merge.
- Steps 7 and 8 of the map.
- A plan for private messaging, guardian access and Safety alerts.

## References

- [Program record](../../../../apps/web/src/pages/program-record-page.tsx)
- [Enrollment queues](../../../../apps/web/src/components/enrollment-queues.tsx)
- [Student record requests](../../../../apps/web/src/components/student-record-requests.tsx)
- [Curriculum version steps](../../../../apps/web/src/components/curriculum-version-actions.tsx)
- [Unit tests](../../../../apps/web/tests/program-operations.test.ts)
- [Browser journeys](../../../../scripts/web-browser-regression.mjs)
