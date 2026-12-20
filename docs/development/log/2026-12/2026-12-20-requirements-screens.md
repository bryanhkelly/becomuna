# Program learning requirement screens

## Meaningful changes

Web consumers for the program learning requirement and enrollment lifecycle operations that already existed in the canonical contract (no API or database change). Every capability is reached from a page people already use:

- **Program record** (`/deployments/:deploymentId`): new **Requirements** tab (also opened by `?view=requirements`) lists the offering version's requirements (`listLearningRequirements`) and, for actors with `write_catalog` in an operation workspace, adds one (`defineLearningRequirement`). A requirement is named and described in its `rule` (`{ title, description }`); it is met by a course version completion or a competency version, with an optional renewal period. Requirements are immutable; the panel says a new offering version carries changes.
- **Person record → Learning → Programs**: each program enrollment links to **Requirements and history**, which opens in place on the person record's Learning tab (`/organizations/:organizationId/people/:personId?section=learning&enrollment=<id>`, record kind `program-enrollment` in `lib/record-routes.ts`; `components/person-record/person-program-enrollment.tsx`), with **All programs and classes** back to the tab's list. It reads the same person record as the tab and shows enrollment facts, links back to the learner, the program requirements tab, each class and the registrar; requirement progress (`listLearnerRequirementAssignments`) with a met/total progress bar; for `write_enrollment` staff, provisioning (`provisionEnrollmentLearningRequirements`), assigning one remaining requirement with a due date (`assignLearnerRequirement`) and per-requirement **Record as met** / **Waive** / **Cancel** (`transitionLearnerRequirementAssignment`); for `write_enrollment` or `write_gradebook` staff, **Apply outcome to requirements** (`reconcileLearnerRequirementsForOutcome`). Outcomes are chosen by class and completion date from the learner's credential-eligible outcomes, or typed when none is readable. History shows the program enrollment's lifecycle (`listProgramEnrollmentLifecycleEvents`) and, on demand, each class placement's (`listClassEnrollmentLifecycleEvents`) with the shared `StatusTimeline`.
- **My Learning** (a **Program progress** section tab beside Overview and Classes, `/learning?section=programs`) and **Family** (an expandable **Program progress** section at the top of the Family hub, `/family?section=programs`): the learner's or guardian's program enrollments, reached through their class placements (`GET /api/v1/enrollments`), each with the same read-only requirement panel, class links and history (`components/program-requirements/program-progress.tsx`). Each reads only while its section is open. Enrollment-change notifications already land on `/learning` and `/family`, which hold this section.

No route is added: every capability is a section of an existing hub page that renders its canonical Brentwood page export (`PersonProfilePage`, `MyLearningPage`, `FamilyPage`), so `npm run brentwood:pages` accepts it. The section choice is kept in the address with the shared `lib/url-state.ts` helpers. `FamilyPage` has no section slot, so the Family section passes through its `reportingLinks` slot, directly under the page header where the former "Program progress" button stood; a Brentwood `sections` slot on `FamilyPage` would be the proper home. `/learning` is a `workspace` activity route recorded as page `learning`; the section is not part of the recorded identity. Pure helpers are in `lib/learning-requirements.ts` and `lib/enrollment-lifecycle.ts`; reads in `lib/learning-requirement-queries.ts`; components in `components/program-requirements/`.

Wording follows CAN OS: requirements are "met" or "not yet met", a summary counts what is not yet met rather than inferring completion, and the advisory progress never claims program completion (CAN OS graduation audit). Brentwood composition follows the reference academic records and learner record pages: `PageSection`, `Panel`, `RecordFacts`, `RecordList`/`RecordRow` with `StatusBadge`, `ProgressBar`, `StatusTimeline`, `DisclosureSection`.

## Verification

- `cd apps/web && npx tsc -p tsconfig.json --noEmit`
- `npx eslint apps/web --max-warnings 0`
- `npx prettier --check apps/web docs`
- `cd apps/web && npx tsx --test tests/learning-requirements.test.ts tests/activity-registry.test.ts` and the route tests
- `npm run architecture:check` (19 debt entries, unchanged), `npm run brentwood:check`, `npm run docs:check`

Browser regression was not run (shared ports and database). `scripts/web-browser-regression.mjs` opens the **Program progress** tab of My Learning (learner-harbor) and the **Program progress** section of Family (guardian) and waits for `?section=programs` and its content. Scenario to add once a seeded persona has a program enrollment: a registrar opens a learner's person record, Learning, "Requirements and history", provisions requirements, waives one and sees progress and history update; the learner opens My Learning, "Program progress" and sees the same state read-only.

## Remaining work

API gaps (no change made):

- Learners and guardians reach program enrollments only through class placements, so a program enrollment without a class placement is not visible to them, and the guardian placement read does not name the dependent.
- Requirement definitions need `read_catalog`, and deployment names need deployment read access; learners and guardians without them see "Program requirement" and "Program enrollment" instead of names.
- No learner-readable class outcome reference, so learners and guardians cannot record a requirement as met themselves although the transition allows it.
- No course or competency version picker read; staff enter the version reference. `courseVersionId` on a definition is not offered because the outcome matching never satisfies a course requirement restricted to a different course version.
- No single program enrollment read; the staff view reads it from the person record.
- No requirement events in notifications.

## References

- [PROGRAMS-ADMISSIONS-PATHWAYS.md](../../work/PROGRAMS-ADMISSIONS-PATHWAYS.md) (PAP-01, PAP-07, PAP-08, PAP-09)
- Brentwood reference: `apps/reference/academic-records.tsx`, `apps/reference/learner-record.tsx`, `apps/reference/program-plan-state.ts`, `apps/reference/program-class-setup.tsx`, `apps/reference/program-create-setup.tsx`, `apps/reference/enrollment-change-state.ts`; `src/components/workspace/operational-records.tsx` (`ReadinessRequirements`)
- CAN OS (`e8a513c`): `src/domain/graduation-credit-audit.ts`, `src/components/launch-studio/ProgramRequirementsReadinessV61.tsx`, `src/modules/journeys/complete-requirement.ts`, `src/db/schema/enums.ts` (`journey_requirement_status`)
