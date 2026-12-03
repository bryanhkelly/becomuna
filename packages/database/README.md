# Becomuna — new database

Greenfield database only. Legacy schema is a capability reference, not a migration target. No legacy records, compatibility layers, Sections, Class Versions or separate noncredit enrollment models.

Order: database → design system → API → screens.

## Current state — V0.4.7

- [Current logical model](model-v0.4.7/logical-model.json): 400 tables, 3004 columns in the accepted baseline. PostgreSQL 18 is the supported acceptance target.
- [Executable schema](schema/v0.4.7.sql), compiled from that model by [schema/compile_schema.py](schema/compile_schema.py). Verified catalog baseline: 400 tables, 3004 columns, 47 triggers and 38 forced-RLS policies.
- `participation_decision(person, class, at)` is the `may_participate` read. `registration_availability`, `invoice_line_balance`, and `session_status` are the same kind of read for registration, an invoice line, and an auth session. A denial returns the failing gate. Capacity and participation share `held_seats(class, at)`.
- Forced row-level security covers 18 tables: learner records, auth sessions and contexts, study activity, attendance, and the invoice, line, allocation, and obligation rows those scenarios write. The actor reads their own rows. An affiliated organization or a guardian authority does not. Everyone else needs an unexpired `individual_access_grant`, and revoking that grant removes the rows. The other 379 tables are not isolated. This database is not production-ready.
- [Core scenarios](schema/scenarios/core.sql) persist a church learning center, a four-week program, a noncredit enrollment and completion, a capacity rejection, an over-allocation rejection, and the access boundary above. [Session scenarios](schema/scenarios/sessions.sql) persist an auth session and its study activity, a facilitated class session with attendance, a consumed same-person repeat, a partial payment, an invoice void and reissue, and one consent grant that is then revoked. School day, semester, conference, funding, launch, and impact-report scenarios are not replayed.
- [Reviewable delta](model-v0.4.7/delta.json), [design decisions](model-v0.4.7/README.md), [static validation](model-v0.4.7/VALIDATION.md), [verification additions](model-v0.4.7/VERIFICATION-ADDITIONS.md).
- Prior candidate [V0.4.6](model-v0.4.6/) retained.
- [Legacy catalog](coverage/legacy-catalog.json) and [708-table coverage matrix](coverage/LEGACY-COVERAGE-MATRIX.csv).
- [Coverage status](coverage/CAPABILITY-COVERAGE.md), [open gaps](coverage/COVERAGE-GAPS.md), [business verbs](coverage/BUSINESS-VERB-COVERAGE.md), [deliberate exclusions](coverage/RETIREMENT-REGISTER.md).
- Prior logical candidates [V0.4.5](model-v0.4.5/), [V0.4.4](model-v0.4.4/) and [V0.4.3 baseline](baseline/v0.4.3/) retained. Older dictionaries and SQL fragments are not the current model. Verification plans are cumulative.

## Gate

All 708 legacy tables have candidate dispositions, not proven functional parity. The logical model and `schema/v0.4.7.sql` are the canonical executable candidate. Acceptance is standardized on PostgreSQL 18. The existing 15 suites plus the canonical commercial replay pass against the registered local/CI environment. Live Neon replay and catalog convergence remain environment-dependent until authorized credentials are available.

Database API contracts are in [reconciliation/API-HANDOFF.md](reconciliation/API-HANDOFF.md), access classification is in [reconciliation/ACCESS-CLASSIFICATION.md](reconciliation/ACCESS-CLASSIFICATION.md), and the accepted schema baseline is [schema/migrations/0001-v047-baseline.sql](schema/migrations/0001-v047-baseline.sql).
