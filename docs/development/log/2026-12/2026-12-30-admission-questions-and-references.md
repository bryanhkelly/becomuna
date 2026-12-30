# Program questions and pastoral references

Date: 2026-12-30. Product-owner directed: "Build the program questions and pastoral references for admissions", for All Saints Bible College in Memphis. Base revision `6447d1e3`. The work is on a branch. Its migration is an unregistered candidate, so nothing here is live.

## Meaningful changes

- **Questions**: enrollment staff write a program's own questions, as a short answer, a long answer or choices, and say which are required. Required answers come before a signature or submission, however the application is saved. The signature covers the answers, so changing one removes it.
- **Kept wording**: a question that changes is retired and asked anew. An answer stays beside the words it answered, and a submitted application is not asked again.
- **References**: staff set how many references a program wants, up to five, and what each person should write about. The applicant, their guardian or staff name each person. Becomuna emails that person a private link, with two reminders at most, three days apart.
- **Public form**: the person asked reads who is applying and where, then writes or declines once. They need no account. The page never shows what was sent.
- **Who reads it**: enrollment staff. The applicant and their guardian see only whether it was answered. Staff who represent the applicant do not read it.
- **Checklist**: a references line, shown only when the program asks for them. It decides nothing.
- **Screens**: a program's page has an Application tab for enrollment staff. The questions sit in the application form, and references have their own panel for the applicant and the reviewer.

Nine operations: `getAdmissionRequirements`, `setAdmissionRequirements`, `getApplicationQuestions`, `listApplicationReferences`, `requestApplicationReference`, `remindApplicationReference`, `withdrawApplicationReference`, `getPublicApplicationReference` and `answerPublicApplicationReference`. `saveApplicationDetails` accepts the answers, and works as before without them.

Reference email uses the existing guest email path: the same queue, sender role, retries, delivery receipts and stop link. A link that stops this email also stops event invitations to that address.

## Registering the migration

The candidate is `packages/database/schema/candidates/admission-questions-and-references.sql`. It has no reserved id. It was rehearsed locally as 0260, after grade point average and academic standing as 0259. It does not depend on that migration.

1. Commit the allocation to main, then register the artifact and its wrapper after the last manifest entry.
2. Apply `admission-questions-and-references-model.json` to the logical model and compile the schema. `nullable`, `unique` and `structured_constraints` change `calendar_guest_deliveries`; a constraint with an existing name replaces it.
3. In `verify_schema.py`, add the four new tables to `PRIVATE_EVIDENCE`, and `application_details_required_answers` and `application_submission_answers` to the triggers.
4. Add `admission-questions-and-references-scenario.sql` to `run_scenarios.py`.
5. Apply it to primary **before** the API release. The API calls functions only the migration creates, and until a program sets something every application works as before.

It redefines `application_checklist`, `calendar_guest_reachable`, `block_calendar_guest_email` and `begin_calendar_guest_delivery` from their current definitions. If a migration registered first changes one, carry that change over.

## Verification

With the candidate registered locally as 0260, on disposable databases:

- The new database scenario and the new API integration test pass. Each new operation has an accepted and a refused request; the public read has an accepted one and an unknown link.
- API unit tests (465), web unit tests (640), type checks, and the architecture, Brentwood and foundation checks pass.
- A browser journey covers the settings, the application, the pastor's form and the registrar's review. It also checks that saved answers stay in the form, after a screenshot showed them blank following a save; that defect is fixed.
- On the final code, the full integration suite (111) and the full browser regression (10 personas, 55 destinations) pass.

The local registration was then removed.

## Limitations

- The API integration and browser suites need the migration, so both fail on this branch until it is registered.
- Staff are not notified when a reference arrives; the application shows it.
- Every applicant to a program gets the same questions. One question cannot depend on another answer.
- References are kept from the applicant on Becomuna. A student who enrolls may have a legal right to read them unless they waived it, and Becomuna does not record a waiver.
- Required document lists, a start term, an interview and an application fee were not part of this work.

## Remaining work

- Integration session: allocate the migration id, register it and apply it to primary, then release the API.
- All Saints Bible College: its questions, how many references it wants and what a pastor should write about.

## References

- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Grade point average and academic standing](2026-12-30-gpa-and-academic-standing.md)
