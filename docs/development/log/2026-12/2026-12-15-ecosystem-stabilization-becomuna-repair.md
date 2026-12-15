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

- Migration ledger, corrected under owner authorization for unapplied candidates only (primary is recorded through `0070`): forward `0087` and `0090` reduced to their unique includes; recorded `schemaSha256` recomputed from the committed forward artifacts for `0080`, `0081`, `0083`, `0084`, `0085`, `0087`, `0089` and `0090`; successor wrapper guards updated. Wrappers `0082` and `0083` now include their own forward artifacts, guard their immediate predecessor and record their allocated versions. An audit confirms all 90 wrappers include their manifest artifact, guard their predecessor and record their own version.
- Forward `0089` quotes the `position` column, which PostgreSQL rejected as a syntax error in the activity plan readback.
- Catalog verification compares `NOT IN` partial-index predicates with PostgreSQL's stored `<> ALL (ARRAY[...])` form, and declares the forward-owned admission listing indexes from `0080` and `0083`.
- The delivery lifecycle scenario seeds an explicit session activity plan, which `0089` requires before a session opens.
- Integration repairs. The session-wrapper refactor (`55b4d6cc`, `2ff6e330`, `dcd09a83`, `fa189d70`, `2a0c3402`) moved 155 commands that required only self-attribution at `d2f7971e` onto `withAttributedPrincipal`, which also demands a selected workspace. Multi-organization users then received `403 context_required` when creating an organization or acting on a path-named one. The design record says attribution-only operations keep their narrower requirements, so those sites now use `withCommandAttributionBoundary`. It takes the same `readOnly` and isolation arguments, and the database functions still authorize every command. Sites that checked workspace selection at green keep `withAttributedPrincipal`. The personal notification feed and organization invoice listing return to session-only reads, which preserves the tested concealment (an empty page for non-finance staff).
- Organization listings trim each page to the requested limit; the pagination consolidation passed the fetch limit, so `limit: 99` returned 100 rows.
- Migration `0089` (unapplied candidate) plans a session from curriculum in effect at delivery: the start, or the current time once the window has opened. Anchoring to the start excluded curriculum adopted after a session's window opened. The recorded checksum and the `0090` guard were resealed.
- Classroom tests: the WS-03 journey injects the controlled storage and scanner fixtures that other suites use. It asserts the plan-required rejection after supervision check-in, where it is reachable, and selects a video before playing it, as the facilitator UI does. The playback assertion now checks the played video instead of `null`. The reference chat session seeds its plan from a synthetic published course version, because that suite adopts no curriculum.

## Verification

Local, Node 24.22.1 and fresh PostgreSQL 18 databases (Docker), every `verify` step in order: Brentwood check and test, installed audit, architecture and fixtures, docs check and test, standalone web build with artifact check, bundle report, release tests, lint, format, typecheck, `status:repo`, `db:verify`, `db:apply`, `db:scenarios`, Launch redaction rehearsal, reporting scenarios, `db:migrate`, migration equivalence, build (no generated drift), `npm test`, `test:integration`, renderer contract, PDF and smoke. `foundation:accept` and `contract-alignment` pass. `npm run init` fails locally only on Python 3.13 versus the pinned 3.11.

## Remaining work

- Independent security review of the two public pairing-token operations (token carried in the body rather than a declared purpose-token scheme).
- Independent review of the ledger correction before any shared database applies `0080`–`0090`; primary migration remains subject to separate owner authorization.
- Exact-revision `verify` and `browser-regression` in CI, then integration to main.

## References

- [Execution brief](../../intake/ecosystem-stabilization/EXECUTION-BRIEF.md)
- [Work specification](../../work/ECOSYSTEM-STABILIZATION.md)
- Failing main runs: [49636957264](https://github.com/bryanhkelly/becomuna/actions/runs/49636957264), [49631837153](https://github.com/bryanhkelly/becomuna/actions/runs/49631837153)
