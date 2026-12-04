# Phase 03 acceptance evidence

Starting revision (Phase 02 accepted): `909cc114a9991c8662b75592282b2cdc6495ff2e`.
Phase 02 exact-head CI: [verify 47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087) success.
Owner-approved deferral: primary `becomuna_v1` remains at migrations `0001`–`0009`; `0010`–`0017` verified on disposable PostgreSQL and isolated Neon `br-odd-paper-bezg6tnb` only.

## 03A — Branch and PR reconciliation

| Ref                                                   | Disposition                                                                                                                                                                                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 12 ancestor tips listed in `03-REPOSITORY-CLEANUP.md` | Confirmed ancestors of `main` `909cc11`; ordinary remote delete                                                                                                                                                                                  |
| `cursor/ws-02-programs-enrollment-3b39` (`a06e611`)   | Diverged; `0006`–`0009` forward SQL byte-identical; programs routes on main supersede (adds consent routes; no branch-only routes). Tip preserved as annotated tag `recovery/ws-02-programs-enrollment-3b39-a06e611`, then remote branch deleted |
| Open PRs                                              | None at cleanup start                                                                                                                                                                                                                            |
| Merged PRs #1–#6, #9, #12, #14–#16                    | Left closed/merged; branch tips retired as above                                                                                                                                                                                                 |

Remaining remote branches after prune: `origin/main` only.

## 03B — Integration issue disposition

GitHub issue write/close is unavailable to this agent token (403). Dispositions are recorded here and in workstream handoffs; owners may close the GitHub issues to match.

| Issue                                        | Disposition                                                | Evidence                                                                                                                                                                                                                                                                                      |
| -------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #13 formatting blockers                      | **Resolved**                                               | Exact-head green [47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087); historical green [47286872609](https://github.com/bryanhkelly/becomuna/actions/runs/47286872609)                                                                                            |
| #8 conference idempotency/series/outcomes    | **Resolved (internal)**                                    | `0013-ws05-conference-lifecycle` + conferences module routes; primary apply deferred                                                                                                                                                                                                          |
| #10 communications wiring                    | **Partly resolved**; keep open or split a scoped follow-up | `0012-communications`, route registration and the notification feed/booking intent are verified (API-E2E-06). The 19 campaign, CRM and survey operations have no committed HTTP assertion; provider transport and receipts, public unsubscribe and survey disclosure remain external or WS-09 |
| #11 learning authoring/self-paced/completion | **Resolved (internal)**; guides/standards deferred         | `0011-ws04-learning` + `0016` completion policy; WS04-B04 remains deferred                                                                                                                                                                                                                    |

## 03C — Documentation

Reconciled to `main` at `909cc11` (documentation only; no migration SQL, OpenAPI or SDK change):

- `README.md`, `AGENTS.md` and `.github/copilot-instructions.md`: serial single owner, Phase 02 accepted, Phase 03 active, module inventory, primary deferral, next migration id `0018`.
- `WS-00.md` and `00-EXECUTION-AND-COORDINATION.md`: foundation closed, migration table `0001`–`0017`, parallel protocol marked historical.
- `00-COPILOT-INTEGRATION.md` and `ws-03` to `ws-08` `DIRECTIVE.md`: historical banner pointing to `docs/api/phases/README.md`; requirements and scenario IDs preserved.
- Handoffs, matrices and registers WS-03 to WS-08: actual ids `0014-instruction-delivery`, `0011-ws04-learning`, `0013-ws05-conference-lifecycle`, `0015-ws06-launch`, `0012-communications`, `0010-commerce` with `0016` funding/marketplace/subscription/license evidence. Branch-era ids and results retained as history.
- Statuses were not promoted by endpoint existence. WS-07 campaign, CRM and survey operations stay `implemented, not HTTP-executed`; WS-06 launch-through-first-session and formal-school journeys are recorded as open gaps.
- `docs/capabilities/registry.csv`, `component-registry.json` and `COMPONENT-CATALOG.md`: operation ids corrected to OpenAPI, CAP-011 held at `implemented`, deferred and external scope retained.

## 03D — Redundant execution material removed

Removed from the active tree. The four command candidates are contained verbatim in `packages/database/schema/forward/0012-communications.sql`, whose `-- Source:` comments retain the historical paths:

- `docs/api/workstreams/ws-07/notification-command-candidate.sql`
- `docs/api/workstreams/ws-07/campaign-command-candidate.sql`
- `docs/api/workstreams/ws-07/crm-command-candidate.sql`
- `docs/api/workstreams/ws-07/survey-command-candidate.sql`

The two integration scripts are not duplicates of `0012`; they target the superseded `ws07_*` session-argument signatures and are removed as obsolete:

- `docs/api/workstreams/ws-07/campaign-lifecycle.integration.sql`
- `docs/api/workstreams/ws-07/conference-notifications.integration.sql`

All six remain in git history at `909cc11`. No migration, SDK, or build script depended on the live paths.

## 03E — Functional baseline

| Check                              | Result                                                                                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Product contracts vs Phase 02      | Unchanged OpenAPI (265 ops); `0016`/`0017` hashes `656d351b…` / `6a582266…`                                                                  |
| `npm run check`                    | pass                                                                                                                                         |
| `npm run db:apply`                 | pass (400 tables)                                                                                                                            |
| `npm run db:scenarios`             | pass (16 files + 4 races)                                                                                                                    |
| `npm run db:migration-equivalence` | pass through `0017`                                                                                                                          |
| `npm run test:integration`         | pass (24) including `phase02-closure`                                                                                                        |
| `npm run architecture:check`       | pass                                                                                                                                         |
| `npm run foundation:accept`        | pass                                                                                                                                         |
| Exact-head CI                      | [verify 47302828254](https://github.com/bryanhkelly/becomuna/actions/runs/47302828254) success on `44751f93e50e20479acbedc71a027cb8b525838d` |
| Tag `api-functional-baseline-v1.0` | Annotated tag on `44751f93e50e20479acbedc71a027cb8b525838d` (accepted cleanup revision)                                                      |
| Tag `api-consolidated-v1.0`        | Remains at `32b8ba0` (source baseline); not moved                                                                                            |

Environment limits: primary `becomuna_v1` through `0009` only; `0010`–`0017` on disposable PostgreSQL and isolated Neon `br-odd-paper-bezg6tnb`. OpenAPI remains 265 operations; migration hashes unchanged from Phase 02 (`0016` `656d351b…`, `0017` `6a582266…`).

## Exit

Phase 03 complete. Functional baseline tag `api-functional-baseline-v1.0` points at accepted cleanup `44751f9`. Stop before Phase 04.
