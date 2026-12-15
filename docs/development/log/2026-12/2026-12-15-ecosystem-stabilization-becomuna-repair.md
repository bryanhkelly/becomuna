# December 15, 2026 — Ecosystem stabilization: Becomuna main repair

WS-ECOSYSTEM-STABILIZATION. Baseline main `461599ba`; last green main `d2f7971e` (verify, 18:22 UTC). Fifty-two commits landed after it while main was red; the first failing step (`brentwood:check`) hid every later step.

## Meaningful changes

- Classroom Connect presentation uses approved Brentwood `Typography` roles (`page`, `section`, `subheading`, `body`) from the pinned artifact `43da2de` instead of inline font sizes; only layout inline properties remain. Poll results keep the native `meter`.
- Classroom SDK access goes through infrastructure: authenticated panels and video use the provider client, and public pairing-token reads use a shared `publicApi()` in `apps/web/src/lib/api.ts`. Web architecture debt fell from 26 to 21 entries.
- `readClassroomPresentation` and `createClassroomPresentationMediaDownload` (declared `security: []`) are recorded as public operations under BIZ-01 with their policy and the existing positive and negative HTTP assertions.
- Program repository commands carry row types derived from each `becomuna_auth` function's `RETURNS TABLE`, removing 166 unsafe `any` assignments.
- Unused `principal`, `fetchLimit`, `row` and type bindings left by the session-wrapper refactor were removed. `withAttributedPrincipal` already enforces `requireAttributedWorkspace`, so no authorization check was lost; receipt verification calls are retained.
- The learning requirement `rule` (stored and echoed, never evaluated) is dispositioned `intentional`/`candidate` in the flexible contract inventory.
- Prettier applied to 39 drifted files; two log entries and the work specification restructured to the required sections.

## Verification

Local, Node 24.22.1 and PostgreSQL 18 (Docker), running every `verify` step in order: Brentwood check and test, installed audit, architecture and fixtures, docs check and test, standalone web build with artifact check, bundle report, release tests, lint, format, typecheck, `db:verify`, build, renderer contract, PDF and smoke pass. `foundation:accept` and `contract-alignment` pass after these changes.

Not passing, all caused by the migration ledger defects below: `status:repo`, `db:apply`, `db:scenarios`, Launch redaction rehearsal, reporting scenarios, `db:migrate`, migration equivalence, `npm test` (frozen artifact test), `test:integration`. `npm run init` fails locally only on Python 3.13 versus the pinned 3.11.

## Remaining work

- Migration ledger (blocked, WS-00/owner authorization required): recorded `schemaSha256` for unapplied candidates `0080-admission-application-review`, `0081-learning-requirements-lifecycle` and `0090-offer-learning-grade-integration` never matched their committed forward artifacts (verified at each introducing commit). Forward `0087` and `0090` contain wrapper ledger guards and `BEGIN/COMMIT`, and `0090` repeats its includes, so the compiled schema cannot be applied fresh. Primary is recorded through `0070`; no evidence shows 0080–0090 applied to any shared target. Proposed correction: reduce forward 0087/0090 to their includes, recompute the four checksums and update the successor wrapper guards (0081, 0082, 0088, 0091 if allocated), then prove fresh apply, upgrade and equivalence.
- Independent security review of the two public pairing-token operations (token carried in the body rather than a declared purpose-token scheme).
- Exact-revision `verify` and `browser-regression`, then integration to main.

## References

- [Execution brief](../../intake/ecosystem-stabilization/EXECUTION-BRIEF.md)
- [Work specification](../../work/ECOSYSTEM-STABILIZATION.md)
- Failing main runs: [49636957264](https://github.com/bryanhkelly/becomuna/actions/runs/49636957264), [49631837153](https://github.com/bryanhkelly/becomuna/actions/runs/49631837153)
