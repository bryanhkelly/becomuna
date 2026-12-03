# Executable schema

`schema.sql` is the PostgreSQL implementation of [the canonical logical model](../model/logical-model.json). `compile_schema.py` is the only writer. It appends `decisions.sql`, `integrity.sql`, and `security.sql` after the tables.

`verify_schema.py` recompiles, refuses drift, and compares the catalog, including check expressions, exclusion expressions, partial-index predicates, ordinary indexes, the intended triggers, and the 38 `learner_record` policies. It drops a database only when `BECOMUNA_DISPOSABLE=1` and the name is `becomuna_canonical` or `becomuna_test_*`.

`run_scenarios.py` applies that schema to `becomuna_test_core` and runs all registered SQL scenario files, followed by the concurrent-transaction checks in `concurrency_scenarios.py`.

The supported acceptance target is PostgreSQL 18. GitHub Actions uses `postgres:18`. The verifier expects 400 tables, 47 triggers and 38 forced-RLS tables. RLS coverage is deliberately classified by sensitivity rather than used as a table-count target.

```bash
npm run db:verify
BECOMUNA_DISPOSABLE=1 npm run db:apply
BECOMUNA_DISPOSABLE=1 npm run db:scenarios
```

`participation_decision(person, class, at)`, `registration_availability(person, class, at)`, and `session_status(session, at)` return `allowed`, `code`, and `detail`. `invoice_line_balance(line)` returns `line_amount`, `allocated`, and `outstanding`. A denial names the failing gate. The actor GUC is `becomuna.actor_person_id`. `becomuna_app` is the non-owner role used to read the protected rows.

An auth session is usable only while the account and self grant are effective, the session is unrevoked, and the time is from `authenticated_at` through `expires_at`. A registered device also has to satisfy its site policy, including the idle limit. Activity events require an authenticated study session and an activity in the curriculum adopted for that class. Recording an event advances both clocks only forward. Voiding an invoice is rejected while a line still has a net allocation. A void with no allocation voids the lines in the same statement, and the voided line's outstanding balance is zero. A payer reads their own invoices. An organization invoice is visible to a `read_finance` role scoped to the issuer or payer. `token_digest` is not granted to the application role.

The seat claim function is a database-owner/trusted-service operation (no public execute grant). It locks the Class and offer, converts the unexpired class-specific hold atomically, pins the resulting enrollment, and supports retry with the same enrollment identifier. It is not an application authorization boundary. Deployment-wide offers, entitlement checks at claim, and role-based access remain separate work. Managed-device status now checks effective device policy and idle expiry. Ending a running delivery closes its device connections automatically.

### Authorization candidate
The application reader is explicitly read-only for protected tables. Per-resource read policies check exact Class/deployment/operation scope, active permission-bearing role, explicit grant and its legal basis. The GUC remains a trusted-service assertion, not authentication. The first command interfaces (learner submission and attendance correction) also validate active self session and matching verified token digest, then authorize the business operation before mutation. No raw end-user SQL is supported. Other writes still require scoped commands or a separately authorized service. The full policy inventory and registered scenarios are verified by CI; do not interpret schema coverage as production readiness.

Guardian conference booking, replacement and cancellation, registrar same-deployment Class transfer, and room presence check-in/out are additional scoped commands. Conference booking requires explicit conference authority and a current operation enrollment; failed replacement retains the old booking. Class transfer preserves the original enrollment and rejects capacity violations atomically. Presence requires active assigned primary staff and a recorded duty check-in. Full credential eligibility, custody exceptions, cross-deployment transfers, notification delivery and remaining write commands are not yet covered.

Assignment-backed grading now has scoped revision and release commands. Corrections require a reason and expected prior revision; finalized evidence is immutable apart from its initial release timestamp. Students see released revisions only. Assessment-backed grading retains a separate review/evidence path.

Facilitated delivery commands now authorize opening a scheduled occurrence, accepting a checked-in backup handoff, and closing the delivery after all learners depart. Closure releases room reservations, closes open activities and disconnects devices even if their registration was suspended mid-delivery. Session control and presence evidence are append-only. Applicability of all credential requirements and notification delivery remain outstanding.

The assessed-delivery scenario runs ordinary fixed-form assessment start, response revisions and submission under the authenticated learner role, then verifies the exact score pins, accepted review and Gradebook linkage. Fixed-form full-score evidence is checked at commit. Adaptive or partial/unanswered scoring, accommodations, proctored delivery and authenticated reviewer/scorer commands are not established by this scenario.

Academic issuance now includes a scoped registrar transcript command using server-derived snapshots and exact grade pins, with historical correction lineage. Credit-bearing grade adoption and duplicate credit checks are enforced. The scenario preserves the original credit when an adopted grade is corrected. GPA calculation, recognition-based credit policy and full adoption authorization remain separate work.

Launch Studio's full lifecycle is deferred by product direction, not removed. The sponsored-benefit ledger now serializes balance changes, distinguishes reservation consumption from direct consumption, bounds releases and reversals by their predecessor, and rejects concurrent overspend. This pass does not establish full subscription billing, award claim adjudication or cross-benefit monetary caps.
