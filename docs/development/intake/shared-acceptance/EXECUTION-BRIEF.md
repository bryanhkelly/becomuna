# WS-SHARED-ACCEPTANCE: Shared acceptance contracts and readiness evidence

P0 proposed parallel assignment. Confirm registration and ownership before execution.

## Outcome

Make functional readiness measurable and equivalent across reference and production without introducing a second test framework, capability register or application contract layer. Own evidence mapping and read-only readiness reporting; do not edit reference workflows or production domain modules.

## Execution

1. Reconcile existing Brentwood page catalog, browser journeys, Becomuna scenario/capability registers and Gate E/F definitions at exact revisions. Coordinate with reference, API reconciliation, invariant, security and vertical-slice owners. Use stable existing scenario IDs and identify missing evidence without declaring success.
2. Specify common outcome assertions for blank-slate institution, multiple independent Classes, registration/capacity/transfer, attendance, assessment, completion/credentials, reporting, authorization and reload. Define preconditions, commands, expected state and negative cases; distinguish simulated versus real auth, concurrency and durability. Extend existing harnesses through their owners; no duplicate business rules or broad simulation adapter expansion.
3. Build a small read-only report using existing docs/status/inventory tooling where feasible. Derive page dispositions, legacy route evidence, journey results, state tests, SDK mapped/unmapped operations, blank-slate/multi-record acceptance, production Gate F, security findings and CI status from actual source and test artifacts. Include revision, timestamp, denominator, evidence link and unknown/stale status; do not invent percentages or infer acceptance from route presence. Separate performance deferrals from nonperformance failures. No new runtime dashboard or dependency unless explicitly approved.
4. Coordinate shared contract changes through API reconciliation; reference owner retains reference test edits. Publish evidence in existing authorities and log; do not maintain a parallel backlog.

## Acceptance

Reproducible report from pinned revisions, verified denominators and evidence, missing/stale data explicitly marked, common outcome assertions reviewed by both owners, at least one scenario compared across environments when available (otherwise explicit blocker), independent reviewer checks report accuracy and applicable docs/CI.

## Governance and execution

Read AGENTS.md, docs/development/STATE.json, docs/development/README.md, relevant engineering standards, current main in both repositories, existing PRs and actual tests. Confirm bounded ownership with coordinator before dispatch; queued is not a lock. Main is integration target; follow required same-head CI and coordinator merge rules. Do not edit Brentwood reference workflows, change its approved package pin, introduce alternate APIs/domain models, weaken gates, use primary databases, deploy or incur provider spend. Performance optimization is deferred, not permission to bypass checks. Use synthetic data and approved disposable PostgreSQL 18, existing migration runner and restricted runtime role. Coordinate migration allocation through WS-00; do not modify frozen migrations. Record exact revisions, commands, results, limitations and owners in existing registers and unique development log. Continue independent work through documented blockers. Independent review required; no self-acceptance.
