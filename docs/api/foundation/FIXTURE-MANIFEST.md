# Fixture manifest

File: `packages/database/schema/fixtures/api_foundation_seed.sql`

Database: a disposable name beginning with `becomuna_test_`. The reference, WS-01 and WS-02 integration suites use `becomuna_test_api`, `becomuna_test_ws01` and `becomuna_test_ws02`, respectively.

Issuer: `https://identity.test.becomuna.local`. Subjects: `learner-a`, `teacher-a`, `guardian-a`, `learner-b`, `teacher-b`, `finance-a`, `staff-a`, `outsider`, `disabled-user`.

The seed is provisioned state. Tests change submissions, grades, and bookings only through HTTP. It is not idempotent; the harness drops and recreates the disposable database before the run.

For local disposable PostgreSQL only, the harness provisions the test runtime role. For isolated Neon verification supply both `BECOMUNA_ADMIN_URL` and `BECOMUNA_RUNTIME_URL` as approved secrets for the same isolated branch. Each suite targets its own disposable database name on those connections. The remote harness grants database CONNECT only, never creates or resets the runtime role or changes role membership. The role must already have the approved application membership. Never point these suites at primary Neon. Credentials are not in the seed or product SQL.

Run WS-02 alone using `npm exec -w @becomuna/api -- tsx --test --test-force-exit tests/integration/programs-enrollment.test.ts` with `BECOMUNA_DISPOSABLE=1`. Keep fixture setup separate from the permanent synthetic ecosystem in `packages/database/schema/seed_synthetic_ecosystem.sql`. The permanent seed is not an authenticated API journey.
