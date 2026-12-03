# Foundation acceptance

Recommendation: the foundation is ready for continued development against the disposable PostgreSQL 18 checks below. It is not accepted for production, and `0002-api-foundation` is not applied to live `becomuna_v1`.

## Evidence recorded in this workspace

- `npm run check` passed: lint, format, typecheck, architecture imports, registry structure, schema compile, build, unit tests, and SDK smoke. Smoke expects readiness 503 when the database and issuer are unset.
- Disposable schema verification passed on `becomuna_test_core`: 400 tables, 3,004 columns, 47 triggers, 38 forced-RLS tables. The runner reports `production_ready=false`.
- All 16 scenario files passed, plus the four concurrency races: conference capacity, funding cap, held class seat, and benefit cap.
- Fresh `becomuna_test_migration` recorded `0001-v047` with the historical hashes and `0002-api-foundation` with schema `7ce4a721883c7b75cb9c554ed02c05f3f953dc3da9489873db521544ef5b7160`.
- `apps/api/tests/integration/reference-workflows.test.ts` passed REF-01 through REF-06 through the generated SDK and an independent SQL session. The direct application-role insert was rejected. A read-only transaction rejected a session write.

## External blockers

- Live identity-provider approval and credentials are absent. AUTH-01 is verified only as `test-issuer` through the same `jwtVerify` path.
- Live Neon was not contacted. Do not treat the disposable ledger as a production migration.

## Not started

Broad business APIs and application screens remain out of scope. Deferred components have no routes.
