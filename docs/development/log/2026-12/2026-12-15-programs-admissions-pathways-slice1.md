# Programs, admissions and pathways — slice 1

## Meaningful changes

Registered WS-PROGRAMS-ADMISSIONS-PATHWAYS in STATE.json with overlap matrix against API reconciliation, curriculum marketplace, SHCU V2 and registration workstreams. Reserved migration `0077-admission-offer-integrity` after coordinator reconciliation with `0076-website-template-release-install` ([PR #166](https://github.com/bryanhkelly/becomuna/pull/166)); slice 1 omits migration and ships read routes plus consumers only. Candidate SQL unchanged at `candidates/current-admission-offer-integrity.sql`. Activated dormant Programs admission read routes `listAdmissionApplications` and `listRegistrarAdmissionQueue` with regenerated OpenAPI and SDK. Becomuna applicant panel loads persisted application status after submit; enrollment operations page shows scoped registrar admission queue when an operation workspace is selected.

## Verification

- `npm run build:api`, `npm run contracts:generate`, `npm run sdk:generate`
- `npm run db:verify`
- `npm run test:integration` (programs enrollment journey including admission readback and registrar queue assertions)
- `BECOMUNA_DISPOSABLE=1` database scenarios (offer-integrity scenario deferred until 0077 lands)

Record exact commit SHA and CI run URLs in PR description after push.

## Remaining work

PAP-01 program requirements authoring, PAP-03 draft/resume applications, PAP-05 conditional offers, PAP-07–08 program progress and completion, Brentwood reference experiences per companion brief, full Gate F browser acceptance for PAP-01–10 and PAP-15, independent review, primary 0077 authorization separate after 0076 integration.

## References

- [WORK-PROGRAMS-ADMISSIONS-PATHWAYS.md](../../work/PROGRAMS-ADMISSIONS-PATHWAYS.md)
- [EXECUTION-BRIEF.md](../../intake/programs-admissions-pathways/EXECUTION-BRIEF.md)
