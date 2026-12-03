# Fixture manifest

File: `packages/database/schema/fixtures/api_foundation_seed.sql`

Database: a disposable name beginning with `becomuna_test_`. The integration harness uses `becomuna_test_api`.

Issuer: `https://identity.test.becomuna.local`. Subjects: `learner-a`, `teacher-a`, `guardian-a`, `learner-b`, `teacher-b`, `finance-a`, `staff-a`, `outsider`, `disabled-user`.

The seed is provisioned state. Tests change submissions, grades, and bookings only through HTTP. It is not idempotent; the harness drops and recreates the disposable database before the run.

The runtime role and its password are created by the test harness. They are not in the seed or in product SQL.
