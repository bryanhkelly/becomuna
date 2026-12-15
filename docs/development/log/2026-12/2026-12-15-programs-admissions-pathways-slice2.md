# Programs, admissions and pathways — slice 2

## Meaningful changes

Candidate and forward `0078-admission-application-lifecycle` SQL: draft save, submit-from-draft, withdraw, registrar under-review, applicant offer accept/decline, and `admission_application_detail` readback. Integrated lifecycle commands and detail readback into `schema.sql`; submit command promotes drafts instead of ignoring them. Programs HTTP: `getAdmissionApplication`, `saveApplicationDraft`, `withdrawApplication`, `markApplicationUnderReview`, `respondAdmissionOffer`; OpenAPI and SDK regenerated. Applicant panel: draft save, withdraw, and pending-offer accept/decline.

## Verification

- `npm run build:api`, `npm run contracts:generate`, `npm run sdk:generate`, `npm run build -w @becomuna/sdk`
- API and web typecheck on branch
- Disposable scenarios and canonical CI deferred to verification agent per owner direction

## Remaining work

Manifest promotion for **0077-admission-offer-integrity** and **0078-admission-application-lifecycle** after **0076** integrates on main. Program requirements framework (PAP-01, PAP-09), conditional offers (PAP-05), program plan and completion (PAP-07–08), Brentwood reference surfaces, integration and Gate F acceptance.

## References

- [WORK-PROGRAMS-ADMISSIONS-PATHWAYS.md](../../work/PROGRAMS-ADMISSIONS-PATHWAYS.md)
- [PR #171](https://github.com/bryanhkelly/becomuna/pull/171)

Revision: `a0158430` on branch `cursor/pap-admission-lifecycle-0209`