# Test architecture foundation

## Meaningful changes

Owner-directed WS-ECOSYSTEM-STABILIZATION test reassessment. The canonical API and generated SDK are the preferred path for business workflows and synthetic business data; raw SQL is kept for database integrity, database function verification and infrastructure bootstrap. The [test architecture standard](../../../engineering/TEST-ARCHITECTURE-STANDARD.md) defines the layers, where test state comes from and how a scenario moves. The [inventory](../../../engineering/test-inventory.json) classifies every scenario run by `run_scenarios.py` (including `closure/`) and every API integration suite, records each suite's raw-write baseline, and lists the missing operations that block migration: professional services and sponsored funding (commerce), online live class join (instruction), learner-record access grants (programs, from the roster-consent check) and purpose-specific resource grants (resources).

The eleven suites that each copied a database reset and identity provider now have one shared harness, `apps/api/tests/integration/support/disposable-api.ts`, with the strictest guards of the copies. `support/builders.ts` adds role grant and acceptance, curriculum author-approve-publish-adopt and session scheduling with activity-plan sync through the SDK. `programs-enrollment` and `reference-workflows` use the harness; COM-02 uses the three builders.

`npm run architecture:check` runs `scripts/check-test-architecture.mjs`: unclassified scenarios or suites, new SQL business workflows, raw writes above or below a suite's recorded ceiling, a new suite-local harness, an ORM or query builder dependency or import, and product code branching on a test environment fail. Ceilings only decrease. No ORM is introduced; Drizzle is assessed separately.

## Verification

`programs-enrollment` and `reference-workflows` pass against a disposable PostgreSQL 18 database (18 tests, 0 failures). The checker passes on the repository and its ten tests cover each failure rule. Canonical CI and independent review remain outstanding.

## Remaining work

- Move the nine remaining own-harness suites to the shared harness and lower `OWN_HARNESS_DEBT`.
- Move the four SQL business workflow scenarios to SDK workflows, keeping their negatives and labelled prerequisites.
- Implement the recorded missing operations in their owning modules, then remove the corresponding raw writes and lower their ceilings.

## References

- [Ecosystem integration](../../intake/ecosystem-stabilization/EXECUTION-BRIEF.md)
- [Scenario-driven integration standard](../../../engineering/SCENARIO-DRIVEN-INTEGRATION-STANDARD.md)
