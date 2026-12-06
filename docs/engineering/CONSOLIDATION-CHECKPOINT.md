# Integration consolidation checkpoint

Reviewed December 5, 2026 Pacific. This is a dated evidence record, not a new directive, migration reservation or replacement for existing capability and scenario registers. Refresh references before acting.

## Verified source

- Integration branch: `integration/consolidate-2026-12`, [draft PR #104](https://github.com/bryanhkelly/becomuna/pull/104).
- Reviewed revision: [23adc30](https://github.com/bryanhkelly/becomuna/commit/23adc30f01cea843098a2c6082ea6af96b84d4c0). Main at review: `07360f69fb73fdaac1c5f5b7917218a56fde3651`. Not merged.
- [CI 47618263453](https://github.com/bryanhkelly/becomuna/actions/runs/47618263453) passed both verify and browser-regression, including migration equivalence, authenticated API workflows, clean builds, generated artifacts, architecture and Brentwood checks.
- Browser evidence: 10 personas, 43 destinations, 134 persona-route checks. Installed Brentwood audit: 190 files, 40 canonical JSX components, no violations or raw feedback roles.
- Reviewed source migration head: `0059-academic-transcript-snapshot`. Primary application is not established by source or CI. Query the target ledger separately.

Brentwood uses one retained package, `@becomuna/brentwood@1.0.0-alpha.1`, pinned to source `43da2de`. Brentwood main `2cebc62` has the same Git tree. See [package evidence](../setup/brentwood-dependency.md). PR #105 optimizes application route loading, not a competing design system.

## Branch disposition

An ancestor tip proves history is included, not that all behavior survived conflict resolution. Divergent commits may already have functional equivalents. Counts below are relative to the reviewed revision.

### Included histories

PRs #89 scenario-driven integration, #83 attendance workspace, #82 enrollment workflows, #81 transcripts, #80 Classroom Connect, #79 report cards/credentials, #78 messaging/discussions, and #96 checkout update are ancestors. So are reporting enrollment/learner reach and earlier Brentwood acceptance (including its saved alias). Do not merge these histories again; verify behavior before retiring refs.

### Remaining business and performance work

- [#55](https://github.com/bryanhkelly/becomuna/pull/55): friendly site resolution, 13 unique commits. Reconcile routes, migrations and public path ownership.
- [#56](https://github.com/bryanhkelly/becomuna/pull/56): managed Go Links, 22 unique commits including #55. Reconcile after friendly URLs without duplicating dependency changes.
- [#72](https://github.com/bryanhkelly/becomuna/pull/72): registration consent/recovery, 5 unique commits. Recover command/readback and consent behavior.
- [#105](https://github.com/bryanhkelly/becomuna/pull/105): route isolation, 1 unique commit. Reconcile against current routing and verify public, anonymous and authenticated paths.

The 0059 promotion proposes renumbering held migrations to 0060–0062. Confirm allocation, predecessor checksums and concurrent work with the integration owner; this is not permission to apply.

### Diagnostic and dependency work

- [#86](https://github.com/bryanhkelly/becomuna/pull/86): attendance contract generation, 30 divergent commits. Selectively recover advance, personal, site-session and operational attendance panels and facilitator verification.
- [#84](https://github.com/bryanhkelly/becomuna/pull/84): messaging contract generation, 55 divergent commits. Reconcile contextual messaging, discussions, reporting and UI wiring. Do not merge diagnostic branches wholesale.
- Professional-profile, safeguarding and saved file-platform diagnostic refs require equivalence review before retirement.
- PRs #97, #98, #100–#103 request dependency versions already observed in current manifests/workflows. Verify lockfile equivalence before closure; do not replay old lockfiles.
- PR #99 proposes major TypeScript, ESLint and Node type upgrades. Defer as separate compatibility work.

## Open functional and acceptance findings

1. Facilitated attendance: the page submits only revision ID and state. The database requires an exact facilitated run and independent explanation. Recover existing PR #86 work; wire verification context, history, expected correction head and stable retry identity. Verify persisted receipts through the browser.
2. Explicit versus inferred scope: session infrastructure persists inferred site metadata as a request selection, and instruction resource checks compare resolved sites. Centralize the distinction and test online sessions, site staff, operation-wide work and personal access. Database grants remain authoritative.
3. Workspace expansion: up to 100 operations per eligible organization with sequential extra queries. Verify completeness, restricted authority and network-scale behavior.
4. Test isolation: the supplied agent log reports moving COM scenarios to avoid REF-01 fixture interference. Those COM edits were not visible in the reviewed remote test file. Inspect committed changes when available; fix isolation rather than relying on order.
5. SDK order: root check lints before building SDK declarations. Follow the explicit prebuild documented in [build guidance](../setup/BUILD-RELEASE-DEPLOYMENT.md) until implementation corrects the dependency sequence.
6. Browser acceptance: route checks do not prove command workflows. Exercise recovered attendance, registration and communications mutations, denials, corrections, replay and persisted readback. Representative adaptation captures are not an approved pixel baseline.

## Closure order

Recover existing work, reconcile held business branches and migration allocation, integrate route optimization, then close confirmed functional gaps through shared infrastructure. Run both full CI jobs on the final proposed integration revision with scenario-specific evidence. The integration owner coordinates merge and post-merge verification. Primary migration and deployment require separate authorization and acceptance. Retire superseded refs only after reconciliation and authorized cleanup.

This checkpoint changes no ownership, migration, production state or acceptance decision. Keep capability and scenario disposition in their existing registers.
