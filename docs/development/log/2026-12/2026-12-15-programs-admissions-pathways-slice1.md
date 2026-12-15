# Programs, admissions and pathways — slice 1

## Meaningful changes

Registered WS-PROGRAMS-ADMISSIONS-PATHWAYS in STATE.json with overlap matrix against API reconciliation, curriculum marketplace, SHCU V2 and registration workstreams. Allocated migration `0076-admission-offer-integrity` from the existing enrollment restoration candidate (superseded pending offers cannot claim seats). Activated dormant Programs admission read routes `listAdmissionApplications` and `listRegistrarAdmissionQueue` with regenerated OpenAPI and SDK. Becomuna applicant panel loads persisted application status after submit; enrollment operations page shows scoped registrar admission queue when an operation workspace is selected.

## Verification

- `npm run build:api`, `npm run contracts:generate`, `npm run sdk:generate`
- `npm run db:verify`
- `npm run test:integration` (programs enrollment journey including admission readback and registrar queue assertions)
- `BECOMUNA_DISPOSABLE=1` database scenarios including `current-admission-offer-integrity-scenario.sql`

Record exact commit SHA and CI run URLs in PR description after push.

## Remaining work

PAP-01 program requirements authoring, PAP-03 draft/resume applications, PAP-05 conditional offers, PAP-07–08 program progress and completion, Brentwood reference experiences per companion brief, full Gate F browser acceptance for PAP-01–10 and PAP-15, independent review, primary 0076 authorization separate.

## References

- [WORK-PROGRAMS-ADMISSIONS-PATHWAYS.md](../../work/PROGRAMS-ADMISSIONS-PATHWAYS.md)
- [EXECUTION-BRIEF.md](../../intake/programs-admissions-pathways/EXECUTION-BRIEF.md)
