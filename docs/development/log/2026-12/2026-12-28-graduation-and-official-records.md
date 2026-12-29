# Graduation requirements, official records and record files

Date: 2026-12-28. Product-owner directed: "Continue and finish all of the work. Do it in main", after transcript and diploma files and graduation requirements were listed as awaiting that direction. Capability `CAP-005`.

Status: **implemented and checked on disposable databases. `0239-graduation-and-official-records` was applied to primary at 2026-12-28 22:49 UTC, after API release `ec127885`, as the product owner directed ("yes, apply 0239 once 0238 is in").**

## Meaningful changes

- **Schema** (`packages/database/schema/forward/0239-graduation-and-official-records.sql`): `official_record_reviews` and `graduation_confirmations`, with the functions that use them. Neither table is open to the application role.
  - An organization manager turns official records on for a program with a recorded review. Registrars then hold `read_academic_record` and `issue_academic_record`. It cannot be turned off once records exist.
  - A registrar publishes graduation requirements. Publishing retires the list before it. A confirmation carries over while the requirement keeps its title.
  - A staff confirmation with a note meets a requirement that credits do not show. It can be taken back.
  - `graduation_eligibility` and `record_graduation_decision` now need a published list that is not empty. Before, an empty list made every student eligible. An approval records the credits it rested on.
  - New diplomas keep the student's name, the school's name and the approval date. Launch checks no longer list graduation requirements.
- **API**: `/organizations/{id}/official-records`, `/operations/{id}/graduation-requirements`, a student's `/graduation` with its confirmations, `/operations/{id}/my-official-records`, `/academic-records/{id}/file` and `/credential-releases/{id}/file`. OpenAPI and SDK regenerated; only additions. Files are made one at a time by the existing Chromium renderer.
- **Web**: **Official records** in organization settings; **Graduation requirements** on the school-year page; **Graduation progress** on a student for registrars; **Graduation** in a child's records and **Graduation and files** in the learner's records; downloads for transcripts, diplomas and released copies.

## Limitations

- The deployed API server had no confirmed Chromium until release `6cefb106` ([December 29](2026-12-29-graduation-browser-and-document-files.md)). Without it a download answers 503 with a message to try again; everything else works.
- A program has one published list at a time, for all of its students.
- One subject counts toward one requirement. Course credit values, grade averages and transfer credit remain deferred; a registrar can confirm work done elsewhere with a note.

## Verification

- `reference-workflows.test.ts` runs the API as `becomuna_api_runtime`: a repeated subject refused, publishing twice, progress, approval refused and then accepted, a confirmation taken back, a learner and an outsider refused, and real PDF files for a transcript, a released copy and a diploma until it is revoked. `safety-roles.test.ts` covers turning official records on and off. They passed.
- The API and web unit suites, the database scenarios, the reporting acceptance and the fresh, upgraded and compiled catalog comparison passed.
- The full browser regression passed on the production build: 10 personas and 193 persona-route checks. A manager turns official records on, and a registrar publishes requirements.
- A student's progress and confirmations, the learner's view and the downloads were run in a browser on [December 29](2026-12-29-graduation-browser-and-document-files.md).

## Remaining work


## References

- [Migration](../../../../packages/database/schema/forward/0239-graduation-and-official-records.sql)
- [Record routes](../../../../apps/api/src/modules/sis/official-record-routes.ts)
- [Files](../../../../apps/api/src/modules/files/issued-record-document.ts)
- [Integration test](../../../../apps/api/tests/integration/reference-workflows.test.ts)
- [Screens](../../../../apps/web/src/components/graduation.tsx)
