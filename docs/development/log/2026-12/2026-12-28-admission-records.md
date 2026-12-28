# Applications carry their details and documents, and an enrollment can end

Date: 2026-12-28. Product-owner directed: close the admissions and enrollment gaps against CAN OS (`e8a513c`). Capability `CAP-005`.

Status: **implemented and verified on a disposable database. `0226-admission-records` is on primary since 2026-12-28 05:49 UTC. The product owner directed the merge to main without waiting for CI. Both CI jobs later passed on main (`839d9fa6`), and the live API has carried it since 2026-12-28.**

## Meaningful changes

- **Schema** (`packages/database/schema/forward/0226-admission-records.sql`): `application_details`, `application_documents`, `enrollment_exits`, and the functions that use them. None of the tables is open to the application role.
  - An application holds its answers and a typed signature. They change only while it is a draft. Any change removes the signature, so a signature always covers the answers beside it. Only the applicant or their guardian signs.
  - Documents are private files, checked before they are kept. Enrollment staff accept each one or say what is wrong. The family cannot remove an accepted document.
  - Staff enter an applicant who has no account, as a draft. The same name and birth date on record at that school is refused, so staff do not make a second record.
  - Staff end an enrollment as withdrawn or transferred, once. It ends the learner's class places, cohorts and academic placements, cancels their waitlist entries, and offers each freed seat to the next person waiting. The reason is for enrollment staff.
  - Whoever applied, or their guardian, can read that program's page after registration closes. This grants no right to buy or register.
- **API**: `getApplicationDetails`, `saveApplicationDetails`, `listApplicationDocuments`, `reserveApplicationDocument`, `finishApplicationDocument`, `downloadApplicationDocument`, `removeApplicationDocument`, `reviewApplicationDocument`, `enterApplicant`, `endProgramEnrollment`, `getProgramEnrollmentExit`. OpenAPI and SDK regenerated; only additions. The private-document code used by site compliance is shared.
- **Web**: details, signature and documents in the family's application and in the school's application review; **Enter an applicant** and **Submit for the applicant** in Enrollment; **End this enrollment** on the learner's record. A family now starts an application as a draft instead of submitting an empty one.

## Limitations

- An application can still be submitted without details or a signature, as before. The school sees that it is not signed.
- The program page shows admission only for credit programs. That rule is in the Brentwood page, so an application to a noncredit program is not shown to the family there.
- Ending an enrollment does not send a transcript to the new school or change bills.
- Not built: a household readiness checklist, family requests to correct a record, bulk family invitations, inquiry inbox actions, and seat limits by grade.

## Verification

- `admission-records.test.ts` runs the API as `becomuna_api_runtime`: answers saved while a draft and fixed once submitted; a change removes the signature; staff enter answers from paper but cannot sign; a document counts only once its file is verified and clean, and a family cannot review its own; staff enter an applicant who has no account, and the same person twice is refused; leaving the program ends every class place and offers the seat to the next person.
- The full integration suite, unit tests, scenario checks, reporting upgrade, and fresh-against-upgraded catalog comparison pass on a disposable database with `0225` to `0228` registered temporarily. The two CI jobs have not run on this branch.

## Remaining work

- No page has been opened with a signed-in production account. See [the primary application](2026-12-28-primary-0225-0228.md).

## References

- [Schema](../../../../packages/database/schema/forward/0226-admission-records.sql)
- [Routes](../../../../apps/api/src/modules/programs/admission-record-routes.ts)
- [Integration test](../../../../apps/api/tests/integration/admission-records.test.ts)
- [Application details](../../../../apps/web/src/components/application-details.tsx)
- [Application documents](../../../../apps/web/src/components/application-documents.tsx)
