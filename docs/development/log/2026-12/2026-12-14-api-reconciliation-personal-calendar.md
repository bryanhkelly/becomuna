# API reconciliation: personal calendar operations

## Revision and scope

Implementation revision: `bb69bbbdaa620039c740a861066cb9759898ebee`; this evidence log and the capability/scenario records are added in a separate documentation commit. The implementation is rebased on Becomuna main `89ad139aa6838851008db037e7d91dbaacf631ae`.

Brentwood reviewed main: `5bbe5b01918947560b1eaf2b1855316b5b1a402a`. Its reconciliation tooling reports Becomuna pinned contract `42c74ca162d8` and current implementation `bb69bbbdaa62`. Migration `0073-personal-calendar-operations` was allocated to this independent slice in [WS-00 issue #119 comment 7699365201](https://github.com/bryanhkelly/becomuna/issues/119#issuecomment-7699365201). Allocations 0071 and 0072 remain absent from this baseline and were not replaced with placeholders.

## Meaningful changes

WS-API-RECONCILIATION extends the existing workspaces module and generated SDK with `createMyCalendarEvent`, `getMyCalendarEvent` and `respondMyCalendarInvitation`. `listMyCalendar` now exposes personal events with stable event/calendar and source identities, organizer identity, the viewer participant ID, RSVP state and response timestamp. Tutoring projections retain `study_group_sessions.id` as their source identity and the established study-group/tutoring authorization predicate.

Personal events reuse `calendars`, `calendar_events` and `calendar_participants`. Creation requires active self-context and an explicitly selected eligible operation workspace. Organizer and invitee eligibility uses operation profiles, active operation roles or current Class participation. Participant names fall back to the person's given/family name when no operation profile exists. Client-supplied event IDs provide exact replay, including normalization of padded titles; conflicting reuse returns 409. Organizers start accepted and invitees start invited. Same-state RSVP replay preserves its original response timestamp. Organizers can read all participants, while invitees see only the organizer and themselves.

The nested WS01-10 generated-SDK journey covers two independent events, exact creation replay, conflicting IDs, cross-tenant invitee rejection, participant visibility, profile-less names, accepted and tentative RSVP transitions, fresh-sign-in readback, independent responses, non-invitee denial, stable list projection and independent SQL event/participant/audit assertions. Milo's disposable operation profile remains a documented SQL fixture prerequisite. Existing reference workflows now assert tutoring calendar source identity.

The existing web reporting helpers recognize the generated `personal` source without counting personal entries as an aggregate reporting measure or labeling them as community events. No production UI workflow, cancellation/editing/recurrence command, community-registration command, notification command, competing API, domain model, simulation adapter or Brentwood workflow change was added.

Artifact SHA-256 values at the implementation revision are:

- Logical model: `e6a240c8ec30624e8581924e1ed0238bc0eb685a6f61e1c9620e0395e9d91280`.
- Compiled schema: `bb4e0c74346218ba598266a9c748a1c6c3841cf37e8decd92cbde0a58c39936c`.
- Forward `0073-personal-calendar-operations.sql`: `ea7caea8b6831db3f9fcfcf225bdb05975f57c6ea3b4bc595f33de9899ab53fd`. The manifest's migration `schemaSha256` pins these forward-artifact bytes, as required by the canonical foundation check.
- Corrected migration wrapper at `74ef1ebb1b89f7ff9199fd07825ec4a5dc949a13`: `85d98b79b8de2745a9eeb2fc59471d1e52393a87f8dfdc073ec7a44051eff5d6`. This wrapper includes the forward artifact rather than duplicating it.

## Canonical failure diagnosis and correction

Canonical run [49312619868](https://github.com/bryanhkelly/becomuna/actions/runs/49312619868) targeted coordination head `614003b201de71291559c19d8bcb220251f37ee8`. The `verify` job `151733988820` stopped at `Verify agent documentation and coordination state`, so all subsequent database and WS01-10 steps were skipped. The `browser-regression` job `151733988094` reached migration execution but failed with `0073-personal-calendar-operations ledger does not match the executed artifact`; authenticated browser regression was skipped.

The canonical job log showed that the migration copy executed the forward statements without a transaction or ledger insert. The migration copy had incorrectly duplicated the forward artifact instead of using the established migration wrapper. Correction `74ef1ebb1b89f7ff9199fd07825ec4a5dc949a13` restores the transaction, frozen 0070 predecessor check, replay refusal, forward-artifact inclusion and ledger insertion. A focused static regression test now guards their ordering. The forward artifact, logical model, compiled schema, API contracts and SDK remain unchanged. This diagnosis and correction do not claim successful database execution; canonical rerun evidence is required.

## Verification

At implementation revision `bb69bbbdaa620039c740a861066cb9759898ebee`:

- `npm run sdk:check` passed with generated SDK types current. `npm run build:api`, full `npm run typecheck`, `npm run db:verify`, `npm run contracts:check`, `npm run lint`, `npm run architecture:check` and `npm run foundation:check` passed. Existing architecture debt was reported without invalid drift.
- Focused personal-participation tests passed 3/3. API unit tests passed 199/200; the sole failure is the existing `FFmpeg produces a bounded digest-pinned image derivative` test because FFmpeg is unavailable on this machine. It was not bypassed or misattributed to this slice.
- Web unit tests passed 115/115, including focused reporting-measure tests at 6/6. SDK unit tests passed 30/30.
- Brentwood artifact check, tests and audit passed. Repository formatting and `git diff --check` passed after LF normalization and formatting the scenario register.
- `npm run docs:check` passed across 231 Markdown files with zero errors or warnings; `npm run docs:test` passed 9/9.
- `npm run status:repo` and `npm run docs:inventory` each stopped with `Invalid migration sequence: 0073-personal-calendar-operations` because allocated predecessors 0071 and 0072 are absent. No placeholder migration, checker change or sequence bypass was introduced.
- Brentwood `apps/reference/sdk-reconciliation.ts --current HEAD` passed against the exact implementation commit: 22 simulated commands, 15 mapped, 4 partial and 3 recorded gaps; 15 of 440 Becomuna operations are bound and 425 await binding/disposition. All existing bindings match the pinned and current Becomuna contracts. This is a drift result, not functional or production acceptance.
- `npm ci` restored 361 locked packages without changing package manifests or the lockfile. Node/npm are 24.21.0/11.12.1 versus the repository-required 24.22.1/11.19.1; npm reported two low-severity audit findings. Package pins were not changed and no audit fix was run.
- At correction `74ef1ebb1b89f7ff9199fd07825ec4a5dc949a13`, focused personal tests passed 4/4, including the migration-wrapper regression. Schema compilation/`db:verify`, foundation, API build, full typecheck, lint, OpenAPI/SDK checks, formatting and `git diff --check` passed. Exact-head Brentwood drift remained 22 simulated commands with 15 mapped/4 partial/3 gaps and 15/440 operations bound; all bindings still match.

## Remaining work

- This machine has no local PostgreSQL, Docker or `psql`. Migration application, database integration, WS01-10 scenario execution, smoke acceptance and persisted acceptance were not performed locally and are not claimed.
- Canonical `verify` and `browser-regression` must pass on the same final proposed head. If `verify` stops at `Verify agent documentation and coordination state` for missing predecessors, subsequent database integration and WS01-10 are skipped; a passing browser-regression job alone is not WS01-10 acceptance.
- The branch remains draft pending canonical execution, independent review and separate explicit merge approval. No merge, primary migration, deployment or environment acceptance is authorized or claimed.
- Performance work, package-pin changes, reference workflow changes and production UI integration remain outside this slice. PR #138 and its independent staff-invitation acceptance remain preserved.

## References

- [WS01 capability matrix](../../../api/workstreams/ws-01/capability-matrix.csv) and [scenario register](../../../api/workstreams/ws-01/scenario-register.md).
- [API reconciliation assignment](../../../development/intake/api-reconciliation/README.md) and [execution brief](../../../development/intake/api-reconciliation/EXECUTION-BRIEF.md).
- [WS-00 issue #119](https://github.com/bryanhkelly/becomuna/issues/119) and [migration allocation comment 7699365201](https://github.com/bryanhkelly/becomuna/issues/119#issuecomment-7699365201).
- [Personal-calendar draft PR #143](https://github.com/bryanhkelly/becomuna/pull/143) and [preserved staff-invitation draft PR #138](https://github.com/bryanhkelly/becomuna/pull/138).
