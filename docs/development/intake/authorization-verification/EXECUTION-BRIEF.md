# WS-AUTHORIZATION-VERIFICATION: Security and authorization verification

P0 proposed parallel assignment. Confirm registration and ownership before execution.

## Outcome

Prove effective authorization across canonical APIs and persisted records, not UI visibility or RLS presence alone. Own security test matrix and evidence; coordinate identity and service fixes with owning modules.

## Execution

1. Inventory actor, represented subject, workspace, explicit selection, effective grants and account state; trace protected route families to existing authority contracts. Establish synthetic national/regional/local organizations, unrelated tenant, multiple sites, staff, independent educator, adult learner and guardian/minor.
2. Verify invite/accept/revoke, expiry where supported, suspension/disable/re-enable, scoped roles, guardian consent/authority, affiliation and organization membership. Test stale sessions/grants, role escalation attempts, cross-tenant IDs, wrong site/Class, list/search/export and aggregate leakage, file/attachment access, private learner/assessment/financial records and unauthorized commands. Verify authorized counterparts and no persisted side effects on denial.
3. Use common protected transaction with verified actor, becomuna_api_runtime and SET LOCAL ROLE becomuna_app. Verify actual restricted-role behavior, direct-object and collection queries, audit attribution and revocation readback. Do not test against real users or primary. Coordinate invariant overlap: security owns actor/scope denial, invariant owner owns business-state integrity.
4. Record severity, reproduction, affected routes and owning module in existing registers. Fix only explicitly allocated nonoverlapping slices; no competing policy engine or production credential rotation.

## Acceptance

Executed positive/negative matrix across supported role and scope families, restricted-role and API evidence, denied mutations leave state unchanged, sensitive reads scoped, critical findings corrected and retested or explicit release blocker. Independent review and same-head applicable CI.

## Governance and execution

Read AGENTS.md, docs/development/STATE.json, docs/development/README.md, relevant engineering standards, current main in both repositories, existing PRs and actual tests. Confirm bounded ownership with coordinator before dispatch; queued is not a lock. Main is integration target; follow required same-head CI and coordinator merge rules. Do not edit Brentwood reference workflows, change its approved package pin, introduce alternate APIs/domain models, weaken gates, use primary databases, deploy or incur provider spend. Performance optimization is deferred, not permission to bypass checks. Use synthetic data and approved disposable PostgreSQL 18, existing migration runner and restricted runtime role. Coordinate migration allocation through WS-00; do not modify frozen migrations. Record exact revisions, commands, results, limitations and owners in existing registers and unique development log. Continue independent work through documented blockers. Independent review required; no self-acceptance.
