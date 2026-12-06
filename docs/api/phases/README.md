# Becomuna — serial API completion directives

**Historical phase index.** Use the [documentation index](../../README.md) for standing rules and the [consolidation checkpoint](../../engineering/CONSOLIDATION-CHECKPOINT.md) for the separately authorized integration assignment. The historical phase acceptance decisions below are preserved.

Version 1.0 | Effective after consolidation of WS-03 through WS-08

These directives record the original serial API completion scope and acceptance order on the canonical repository, `bryanhkelly/becomuna`. Current separately authorized capability and reporting work follows the standing rules in [AGENTS.md](../../../AGENTS.md). One designated integration owner serializes accepted merges and migration allocation. Each phase has a separate acceptance gate and recorded revision.

## Execution order

1. [Phase 02 — Functional consolidation and database alignment](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/phases/02-CONSOLIDATION.md). **Accepted** at `909cc11` ([02-EVIDENCE](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/phases/02-EVIDENCE.md), [verify 47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087)). Primary application status must be checked against the actual target ledger.
2. [Phase 03 — Repository cleanup and functional baseline](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/phases/03-REPOSITORY-CLEANUP.md). **Accepted** at `44751f9` with tag `api-functional-baseline-v1.0` ([03-EVIDENCE](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/phases/03-EVIDENCE.md), [verify 47302828254](https://github.com/bryanhkelly/becomuna/actions/runs/47302828254)). `api-consolidated-v1.0` remains at `32b8ba0`.
3. [Phase 04 — Architecture cleanup and component alignment](04-COMPONENT-ALIGNMENT.md). **In progress; not accepted.** See [04-EVIDENCE](04-EVIDENCE.md) for committed and verified alignment slices, remaining internal work, and the acceptance gate.
4. Phase 05 — Reporting, analytics and intelligence (WS-09). Reporting work is separately assigned and source exists; this is not evidence of phase acceptance.
5. Application consumption and Brentwood wiring are separately assigned product work. Product screens exist; their acceptance remains revision-specific.

## Controlling instructions

These serial directives supersede the branch and agent-coordination instructions in the former parallel workstream directives. The retained business requirements, scenario definitions, architecture standards, migration immutability, authorization and security requirements in those documents remain authoritative. Continue to use the existing workstream capability matrices, consumer contracts, legacy dispositions, scenario registers and handoffs; do not create competing tracking systems.

The designated serial integration owner is the sole merge coordinator. Re-read current main and the last accepted baseline before each phase. Preserve user changes and do not force push. No old branch merges wholesale, speculative rewrites, alternative API/SDK, new QA platform, primary database resets, or shared credential rotation.

Do not proceed into the next phase merely because source is present or CI is green. A genuine external dependency may be explicitly deferred by the owner with evidence, bounded scope and a documented acceptance decision. Missing internal functionality, authorization failures or corrupt data are not external dependencies. Distinguish local/CI, isolated Neon, primary runtime, provider sandbox and production acceptance. If a phase gate cannot be met, continue independent work within that phase and record the remaining decision; do not silently advance.

The reviewed source baseline is [32b8ba0](https://github.com/bryanhkelly/becomuna/commit/32b8ba0f35638d15873e6452c528149a813ea953), with passing [verify 47286872609](https://github.com/bryanhkelly/becomuna/actions/runs/47286872609), observed December 3, 2026 Pacific. It is a consolidated source baseline, not a claim of complete functionality. Reconfirm exact current state rather than assuming this historical snapshot remains current.

## Agent completion report

For each phase record the starting and ending revision, changed files and business contracts, actual commands/test results and run IDs, persisted evidence, migrations and runtime environment, disposition of remaining gaps, and next-phase gate. Commit the actual work and its evidence; do not substitute another plan or a documentation-only completion report. Do not claim a phase is accepted without its evidence. Record separately owner-authorized overlapping work and its remaining acceptance gates.
