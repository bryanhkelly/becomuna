# API reconciliation: main integration of 0068 and 0069

## Revision and scope

PR #132 was owner-approved and merged to main as `6f6bae3b92cdd72cb1101e258bf9bdfb46f9310c`. Its verified head was `839811f9c295568781a78f7e5feb063e22877610`; canonical run `48714599904` passed both `verify` and `browser-regression` before merger.

The published WS-API-RECONCILIATION branch was then updated by non-destructive merge commit `e8567741`, preserving its earlier SDK and reconciliation history. No rebase, force-push, primary migration or deployment occurred.

## Meaningful changes

The combined branch contains frozen migrations `0068-launch-foundation` and `0069-site-operational-lifecycle` in sequence. The `0069` ledger requires the frozen `0068` row. Canonical model SHA-256 is `c6bad3166e9169be46c7e2162a2ef6e6ad3afab6114614a6492d4c50d5205e56`; compiled schema SHA-256 is `e0b0f75d90bccbf4394ff0fdbf3885403adc9624e296066b81a842b60071aee4`. The `0069` forward artifact SHA-256 remains `526f1472a82ad0333efd4783c061771382d86a952c308effcd4517baa1b5dcfa`.

The existing Organization module retains scoped `getSite` and `transitionSite`, canonical restricted SQL, generated OpenAPI/SDK contracts and WS01-08 source coverage. Earlier principal-bound SDK discovery work on the published branch is preserved. The superseded institutional crosswalk is removed and its historical evidence reference now points to the active assignment package. No competing API, domain model, SDK, simulation adapter, reference workflow or production UI was added.

## Verification

The integrated rehearsal at `e22763cb91f0459184712d6e106d3f3d516e674e` passed repository status, documentation inventory/check/tests, API build, current OpenAPI/SDK checks, SDK build, API/SDK/web typecheck, lint, architecture, foundation registry, canonical schema verification, Brentwood checks/test/audit, production web build, smoke, release artifact integrity, foundation acceptance, release/architecture regression tests and bundle budget. Its full unit run passed web 115/115 and SDK 14/14; API passed 197/198 with only the existing FFmpeg-dependent failure on a machine without FFmpeg. Exact rehearsal evidence is retained in the Git history of `local/ws-api-on-0068`.

During the non-destructive published-branch merge at `e8567741`:

- The three expected manifest, compiled-schema and migration-equivalence conflicts were resolved from the verified rehearsal. OpenAPI and SDK artifacts were regenerated only after rebuilding the combined API.
- `npm run sdk:prepare` passed the combined API build, current OpenAPI/SDK checks and SDK build.
- `npm run lint`, `npm run typecheck`, `npm run architecture:check` and `npm run foundation:check` passed. Architecture reported only the 22 existing documented web debt entries.
- `npm run db:verify` passed against canonical model `c6bad3166e91`.
- `npm run status:repo` passed: 69 migrations, last migration `0069-site-operational-lifecycle`, next candidate `0070`, 437 OpenAPI operations and 31 database scenario files.
- `npm run docs:check` passed for 210 Markdown files with zero errors and warnings; `npm run docs:test` passed 9/9 tests.
- `npm run brentwood:check`, `npm run brentwood:test` and `npm run brentwood:audit` passed with zero violations.
- `git diff --check` and staged diff checking passed before the merge commit.

## Remaining work

- The merged published-branch head still requires canonical `verify` and `browser-regression` on the same proposed revision. WS01-08 and `ws-01-CAP-022` remain `pending verification` until `verify` actually executes the disposable PostgreSQL 18 API journey.
- Independent review and explicit merge confirmation for PR #122 remain required before main integration. Passing checks alone do not authorize that merge.
- Local full-repository formatting remains affected by the Windows checkout's pre-existing CRLF/LF mismatch. Changed files use targeted Prettier checks; no repository-wide line-ending rewrite is included.
- Evidence-derived operational reporting remains a separate gap. No primary database migration, deployment, package-pin change or performance work is included.

## References

- [API reconciliation assignment](../../../development/intake/api-reconciliation/README.md) and [execution brief](../../../development/intake/api-reconciliation/EXECUTION-BRIEF.md).
- [WS-01 scenario register](../../../api/workstreams/ws-01/scenario-register.md) and [capability matrix](../../../api/workstreams/ws-01/capability-matrix.csv).
- [Earlier site lifecycle evidence](2026-12-13-api-reconciliation-site-operational-lifecycle.md).
- [PR #122](https://github.com/bryanhkelly/becomuna/pull/122), [merged PR #132](https://github.com/bryanhkelly/becomuna/pull/132) and [PR #132 canonical run](https://github.com/bryanhkelly/becomuna/actions/runs/48714599904).
