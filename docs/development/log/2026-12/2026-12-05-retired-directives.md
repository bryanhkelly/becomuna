# December 5, 2026 — retire completed directives

## Meaningful changes

Removed completed setup instructions, accepted Phase 02 and 03 directives/evidence, and superseded parallel execution coordination from the working tree. Git history is the archive; no archive directory is created. Standing architecture and integration rules remain in AGENTS.md, current build guidance and the canonical API standards. Shared ownership remains in WS-00. Retained domain directives still carry unique business requirements and scenario IDs and must not be removed until those requirements are reconciled. Preserve primary ledger and database provenance.

The original setup established the database-first, Brentwood, API/SDK and application sequence, reproducible tooling and restricted database boundaries. Phase 02 was accepted at 909cc11 and Phase 03 at 44751f9 (api-functional-baseline-v1.0). Historical parallel WS-03–08 execution is superseded; one integration owner coordinates shared files, acceptance and migration allocation. These facts are not current production acceptance.

## Verification

Historical phase evidence: [Phase 02 CI](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087) and [Phase 03 CI](https://github.com/bryanhkelly/becomuna/actions/runs/47302828254). The reviewed consolidation baseline and its separate limitations are documented in [the baseline entry](2026-12-05-consolidation-baseline.md). Documentation changes require their own docs check and exact-revision CI; no new product acceptance is claimed here.

## Remaining work

Use [development state](../../STATE.json) for current assignments. Unique phase 04 requirements, reporting source-fact contracts, active workstream acceptance, historical primary migration evidence and unresolved application handoffs remain in place pending targeted reconciliation.

## References

The following originals are preserved at the exact pre-retirement revision:

- [docs/setup/SOLUTION-SETUP.md](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/setup/SOLUTION-SETUP.md)
- [docs/setup/SETUP-READINESS.md](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/setup/SETUP-READINESS.md)
- [docs/setup/engineering-baseline.md](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/setup/engineering-baseline.md)
- [docs/api/phases/02-CONSOLIDATION.md](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/phases/02-CONSOLIDATION.md)
- [docs/api/phases/02-EVIDENCE.md](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/phases/02-EVIDENCE.md)
- [docs/api/phases/03-REPOSITORY-CLEANUP.md](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/phases/03-REPOSITORY-CLEANUP.md)
- [docs/api/phases/03-EVIDENCE.md](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/phases/03-EVIDENCE.md)
- [docs/api/workstreams/00-COPILOT-INTEGRATION.md](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/workstreams/00-COPILOT-INTEGRATION.md)
- [docs/api/workstreams/00-EXECUTION-AND-COORDINATION.md](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/workstreams/00-EXECUTION-AND-COORDINATION.md)
