# API reconciliation: canonical site lifecycle acceptance

## Revision and scope

Canonical acceptance revision: `79dd2e5de3525e86bf9bda0a9c79170f4bb4d0cd`.

This revision integrates merged main `6f6bae3b92cdd72cb1101e258bf9bdfb46f9310c` with the WS-API-RECONCILIATION site readback and lifecycle slice. Frozen migrations `0068-launch-foundation` and `0069-site-operational-lifecycle` are sequenced without renumbering or artifact changes.

## Meaningful changes

Canonical CI executed the existing Organization journey through the generated SDK and restricted runtime role on disposable PostgreSQL 18. WS01-08 and `ws-01-CAP-022` can therefore move from source-present/pending to passed/verified. The accepted slice covers two independent sites, direct scoped readback after a fresh session, close/reopen, exact replay, changed-command conflict, expected revisions, invalid transitions, cross-tenant and site-scoped denial, occupied-site closure denial, unchanged denied state and independent site/lifecycle/domain-event SQL readback.

The earlier canonical failure was limited to four execution briefs inherited from main. Commit `79dd2e5de3525e86bf9bda0a9c79170f4bb4d0cd` adds only Prettier-required blank lines after headings; it changes no assignment requirements or runtime behavior.

## Verification

Canonical workflow run `49198844446` passed both required jobs on exactly `79dd2e5de3525e86bf9bda0a9c79170f4bb4d0cd`:

- `verify` passed. Its successful steps included repository-wide formatting, typecheck, canonical schema verification, repository inventory, database application, all database scenarios, reporting fresh/upgrade acceptance, migration application, fresh/upgraded catalog equivalence, generated artifacts, all unit tests with FFmpeg installed, real PDF rendering/extraction/OCR, authenticated API foundation workflows, architecture, foundation acceptance, smoke and release artifact integrity.
- The authenticated API foundation workflows step ran from 02:36:17 to 02:40:22 UTC and passed. This is the CI path that executes `organization-journeys.test.ts`, including WS01-08.
- `browser-regression` passed on the same revision. It applied canonical migrations and the synthetic ecosystem before completing authenticated Brentwood browser regression.

Local verification on the published implementation also passed production build, smoke, release artifact integrity, generated contract/SDK checks, lint, typecheck, architecture, foundation, schema, documentation and Brentwood gates. Local unit results were API 197/198, web 115/115 and SDK 30/30; the only local failure was the existing FFmpeg derivative test because the executable is absent. Canonical CI installed FFmpeg and passed the complete unit suite.

A clean LF checkout of `79dd2e5de3525e86bf9bda0a9c79170f4bb4d0cd` passed full `prettier --check .`. Documentation checks passed with zero errors and warnings and all 9 documentation tests passed.

## Remaining work

- Recording this acceptance changes the proposed head. Both canonical jobs must pass again on that final documentation-updated revision before PR #122 is merge-ready.
- PR #122 still requires independent review and explicit merge confirmation before integration into main. No such merge is claimed here.
- No primary database migration, production deployment, package-pin change or performance work is included.
- Evidence-derived operational reporting remains a separate gap and is not claimed by this site lifecycle acceptance.

## References

- [WS-01 scenario register](../../../api/workstreams/ws-01/scenario-register.md) and [capability matrix](../../../api/workstreams/ws-01/capability-matrix.csv).
- [Main integration evidence](2026-12-13-api-reconciliation-main-integration.md) and [earlier site lifecycle evidence](2026-12-13-api-reconciliation-site-operational-lifecycle.md).
- [PR #122](https://github.com/bryanhkelly/becomuna/pull/122) and [canonical acceptance run](https://github.com/bryanhkelly/becomuna/actions/runs/49198844446).
