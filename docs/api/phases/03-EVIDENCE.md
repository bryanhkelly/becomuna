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

| Issue                                        | Disposition                                          | Evidence                                                                                                                                                                                           |
| -------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #13 formatting blockers                      | **Resolved**                                         | Exact-head green [47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087); historical green [47286872609](https://github.com/bryanhkelly/becomuna/actions/runs/47286872609) |
| #8 conference idempotency/series/outcomes    | **Resolved (internal)**                              | `0013-ws05-conference-lifecycle` + conferences module routes; primary apply deferred                                                                                                               |
| #10 communications wiring                    | **Resolved (internal)**; provider transport deferred | `0012-communications` + `registerCommunicationsRoutes`; live provider receipts not claimed                                                                                                         |
| #11 learning authoring/self-paced/completion | **Resolved (internal)**; guides/standards deferred   | `0011-ws04-learning` + `0016` completion policy; WS04-B04 remains deferred                                                                                                                         |

## 03C — Documentation

README, AGENTS, copilot-instructions, WS-00/coordination/directives, workstream handoffs/matrices, capability registry, PROVENANCE/API-HANDOFF, and this evidence file updated to serial Phase 03 reality. Parallel branch instructions marked historical. Migration numbers corrected to actual forward artifacts (`0010`–`0017`).

## 03D — Redundant execution material removed

Removed from the active tree (byte-identical to `packages/database/schema/forward/0012-communications.sql` function bodies; Source path comments retained in `0012`):

- `docs/api/workstreams/ws-07/notification-command-candidate.sql`
- `docs/api/workstreams/ws-07/campaign-command-candidate.sql`
- `docs/api/workstreams/ws-07/crm-command-candidate.sql`
- `docs/api/workstreams/ws-07/survey-command-candidate.sql`
- `docs/api/workstreams/ws-07/campaign-lifecycle.integration.sql`
- `docs/api/workstreams/ws-07/conference-notifications.integration.sql`

Historical commits retain the files. No migration, SDK, or build script depended on the live paths.

## 03E — Functional baseline

| Check                              | Result                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------- |
| Product contracts vs Phase 02      | Unchanged OpenAPI (265 ops); `0016`/`0017` hashes `656d351b…` / `6a582266…` |
| `npm run check`                    | pass                                                                        |
| `npm run db:apply`                 | pass (400 tables)                                                           |
| `npm run db:scenarios`             | pass (16 files + 4 races)                                                   |
| `npm run db:migration-equivalence` | pass through `0017`                                                         |
| `npm run test:integration`         | pass (24) including `phase02-closure`                                       |
| `npm run architecture:check`       | pass                                                                        |
| `npm run foundation:accept`        | pass                                                                        |
| Exact-head CI                      | _filled when green on the tagged commit_                                    |
| Tag `api-functional-baseline-v1.0` | _filled at gate_                                                            |
| Tag `api-consolidated-v1.0`        | Remains at `32b8ba0` (source baseline); not moved                           |

## Exit

Phase 04 must not start until this file records green exact-head CI and the functional baseline tag on the accepted cleanup commit.
