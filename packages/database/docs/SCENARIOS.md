# Database scenario contract

Database verification uses one canonical schema and one registered runner. `run_scenarios.py`
recreates a disposable database, applies the generated schema, runs all 16 SQL files in order,
then executes the separate concurrency checks.

## Registered scenarios

1. `core.sql` — organization, operation, program, enrollment, participation and access boundaries.
2. `sessions.sql` — authenticated study, curriculum checks, clock ordering, attendance, invoice
   void behavior and scoped financial reads.
3. `session_completion.sql` — completion, evidence and session closure.
4. `cross_domain.sql` — cross-domain institutional and commercial links.
5. `session_assessment_reporting.sql` — assessment and reporting evidence.
6. `facilitated_integrity.sql` — facilitated delivery invariants.
7. `reservation_lifecycle.sql` — reservation and capacity lifecycle.
8. `authorization.sql` — non-owner authorization and revocation.
9. `authorized_commands.sql` — scoped write-command contracts.
10. `persona_operations.sql` — persona and operational scope boundaries.
11. `grade_release.sql` — grade revision and release.
12. `delivery_lifecycle.sql` — delivery opening, handoff and closure.
13. `assessed_delivery.sql` — fixed-form assessment evidence.
14. `academic_issuance.sql` — transcript and academic credit lineage.
15. `benefit_ledger.sql` — sponsored-benefit balance and predecessor integrity.
16. `commercial_lifecycle.sql` — purchase, allocation, refund and fulfillment evidence.

`concurrency_scenarios.py` separately contends capacity, reservation and financial mutations.

## Security evidence

Scenarios execute positive and negative cases using `becomuna_app`, not only owner inserts.
They verify self access, explicit delegated access, revoked access, authenticated commands,
curriculum activity scope, invoice visibility and organizational `read_finance` scope. The actor
GUC remains a trusted-service assertion and is not an end-user authentication mechanism.

Every scenario uses deterministic synthetic data and committed readback. Execution evidence
must distinguish catalog success, scenario success and production readiness. The current 38-table
forced-RLS set does not establish isolation for the other 362 tables; pooled-context behavior,
live identity integration and deployment role separation still require separate acceptance.
