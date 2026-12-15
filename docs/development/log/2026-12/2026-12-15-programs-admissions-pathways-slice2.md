# Programs, admissions and pathways — slice 2

## Meaningful changes

Candidate and ledger `0078-admission-application-lifecycle` SQL: draft save, submit-from-draft, withdraw, registrar under-review, applicant offer accept/decline, and `admission_application_detail` readback. Integrated lifecycle commands into `schema.sql`; submit promotes drafts. Programs HTTP and SDK: `getAdmissionApplication`, `saveApplicationDraft`, `withdrawApplication`, `markApplicationUnderReview`, `respondAdmissionOffer`. Applicant panel consumes draft, withdraw, and offer response operations. Main ledger extended through `0076-website-template-release-install`, `0077-admission-offer-integrity`, and `0078-admission-application-lifecycle` on integration follow-up to [#171](https://github.com/bryanhkelly/becomuna/pull/171).

## Verification

- `npm run build:api`, `npm run contracts:generate`, `npm run sdk:generate`
- `npm run docs:check`, `npm run brentwood:check`
- Canonical `verify` and `browser-regression` on main after ledger follow-up commit

## Remaining work

Program requirements framework (PAP-01, PAP-09), conditional offers (PAP-05), program plan and completion (PAP-07–08), Brentwood reference surfaces, disposable scenarios for lifecycle commands, Gate F acceptance.

## References

- [WORK-PROGRAMS-ADMISSIONS-PATHWAYS.md](../../work/PROGRAMS-ADMISSIONS-PATHWAYS.md)
- [PR #171](https://github.com/bryanhkelly/becomuna/pull/171)
