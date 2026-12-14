# API reconciliation: personal calendar operations

## Revision and scope

Initial implementation revision: `bb69bbbdaa620039c740a861066cb9759898ebee`; the migration wrapper was corrected at `74ef1ebb1b89f7ff9199fd07825ec4a5dc949a13`, and local database execution defects were corrected at `0ec09c84f498e5bdf4525bbb140dba7ba9b1234c`. Integration revision `78b4d336a4dd258bba09ef05854d5e0f5631c2b6` merges main `dcd2a8b8a37b0a2e4ef6adad25007dcc061d877e`, including merged PRs #139 and #138. Evidence and capability/scenario records are committed separately.

Brentwood reviewed main: `5bbe5b01918947560b1eaf2b1855316b5b1a402a`. Its reconciliation tooling reports Becomuna pinned contract `42c74ca162d8` and current implementation `bb69bbbdaa62`. Migration `0073-personal-calendar-operations` was allocated to this independent slice in [WS-00 issue #119 comment 7699365201](https://github.com/bryanhkelly/becomuna/issues/119#issuecomment-7699365201). The manifest now orders frozen 0071 and 0072 before 0073. The 0073 wrapper requires the exact 0072 model/artifact ledger, and migration-equivalence assertions include all three versions. No allocation was renumbered, omitted or replaced with a placeholder.

## Meaningful changes

WS-API-RECONCILIATION extends the existing workspaces module and generated SDK with `createMyCalendarEvent`, `getMyCalendarEvent` and `respondMyCalendarInvitation`. `listMyCalendar` now exposes personal events with stable event/calendar and source identities, organizer identity, the viewer participant ID, RSVP state and response timestamp. Tutoring projections retain `study_group_sessions.id` as their source identity and the established study-group/tutoring authorization predicate.

Personal events reuse `calendars`, `calendar_events` and `calendar_participants`. Creation requires active self-context and an explicitly selected eligible operation workspace. Organizer and invitee eligibility uses operation profiles, active operation roles or current Class participation. Participant names fall back to the person's given/family name when no operation profile exists. Client-supplied event IDs provide exact replay, including normalization of padded titles; conflicting reuse returns 409. Organizers start accepted and invitees start invited. Same-state RSVP replay preserves its original response timestamp. Organizers can read all participants, while invitees see only the organizer and themselves.

The nested WS01-10 generated-SDK journey covers two independent events, exact creation replay, conflicting IDs, cross-tenant invitee rejection, participant visibility, profile-less names, accepted and tentative RSVP transitions, fresh-sign-in readback, independent responses, non-invitee denial, stable list projection and independent SQL event/participant/audit assertions. Milo's disposable operation profile remains a documented SQL fixture prerequisite. Existing reference workflows now assert tutoring calendar source identity.

The existing web reporting helpers recognize the generated `personal` source without counting personal entries as an aggregate reporting measure or labeling them as community events. No production UI workflow, cancellation/editing/recurrence command, community-registration command, notification command, competing API, domain model, simulation adapter or Brentwood workflow change was added.

Artifact SHA-256 values at the initial implementation revision were:

- Logical model: `e6a240c8ec30624e8581924e1ed0238bc0eb685a6f61e1c9620e0395e9d91280`.
- Compiled schema: `bb4e0c74346218ba598266a9c748a1c6c3841cf37e8decd92cbde0a58c39936c`.
- Forward `0073-personal-calendar-operations.sql`: `ea7caea8b6831db3f9fcfcf225bdb05975f57c6ea3b4bc595f33de9899ab53fd`. The manifest's migration `schemaSha256` pins the forward-artifact bytes, as required by the canonical foundation check.
- Corrected migration wrapper at `74ef1ebb1b89f7ff9199fd07825ec4a5dc949a13`: `85d98b79b8de2745a9eeb2fc59471d1e52393a87f8dfdc073ec7a44051eff5d6`. This wrapper includes the forward artifact rather than duplicating it.

At SQL execution correction `0ec09c84f498e5bdf4525bbb140dba7ba9b1234c`, the logical model and migration wrapper remain unchanged. The forward artifact is `0eb13e4dd198a992fdd805c27ff572fad45ce5a11d5ce4346dc948c69fa177ee`, the manifest pins that value, and the compiled schema is `23807764c1a3b2bb37152151b0dfcc0c7d38e5149a0941e1c5e7064b708737e0`.

At integration revision `78b4d336a4dd258bba09ef05854d5e0f5631c2b6`, the combined logical model is `bd6ee99c6558f3ee4b0dbc0506efb3a596355353205a753ceb77a8d67c35eb4d`; the unchanged forward 0073 artifact remains `0eb13e4dd198a992fdd805c27ff572fad45ce5a11d5ce4346dc948c69fa177ee`; the corrected 0073 wrapper is `448405069e36db8455d1b6564991fc0a7b05c78c11830bca1a69e63205744762`; and the regenerated compiled schema is `1382c9635ebe57fe758c91e19ea3d655a30783833ea37ce6f1eac7a0dd623b95`. OpenAPI and SDK outputs were regenerated through their canonical generators. The tested target-free `ON CONFLICT DO NOTHING` remains intact.

## Canonical failure diagnosis and correction

Canonical run [49312619868](https://github.com/bryanhkelly/becomuna/actions/runs/49312619868) targeted coordination head `614003b201de71291559c19d8bcb220251f37ee8`. The `verify` job `151733988820` stopped at `Verify agent documentation and coordination state`, so all subsequent database and WS01-10 steps were skipped. The `browser-regression` job `151733988094` reached migration execution but failed with `0073-personal-calendar-operations ledger does not match the executed artifact`; authenticated browser regression was skipped.

The canonical job log showed that the migration copy executed the forward statements without a transaction or ledger insert. The migration copy had incorrectly duplicated the forward artifact instead of using the established migration wrapper. Correction `74ef1ebb1b89f7ff9199fd07825ec4a5dc949a13` restores the transaction, frozen 0070 predecessor check, replay refusal, forward-artifact inclusion and ledger insertion. A focused static regression test now guards their ordering. The forward artifact, logical model, compiled schema, API contracts and SDK remain unchanged. This diagnosis and correction do not claim successful database execution; canonical rerun evidence is required.

## Corrected-head canonical result

Canonical run [49315954926](https://github.com/bryanhkelly/becomuna/actions/runs/49315954926) targeted `814c3e6173f46df30eb1277426587578b6792cff`. Browser job `151745923396` passed: it applied 0073, recorded its artifact checksum, and completed 10 personas, 45 destinations and 148 route checks. Verify job `151745924018` stopped at coordination with `Invalid migration sequence: 0073-personal-calendar-operations`; all subsequent database, scenario, API and smoke steps were skipped. WS01-10 therefore did not execute canonically on that run.

## Local PostgreSQL execution and SQL correction

Using official EDB PostgreSQL 18.7 binaries and the disposable `becomuna_test_ws01` database, the existing migration runner applied 0001–0070 and 0073 successfully and recorded the 0073 artifact checksum. The runtime login initially lacked membership in `becomuna_app`; granting that existing disposable role corrected the local setup. No primary database or shared credential was touched.

The first real WS01-10 execution then exposed a PL/pgSQL ambiguity between `create_my_calendar_event`'s `operation_id` output variable and its targeted `ON CONFLICT` clause. Correction `0ec09c84f498e5bdf4525bbb140dba7ba9b1234c` uses target-free `ON CONFLICT DO NOTHING`; the subsequent operation-and-owner lookup and explicit unresolved-conflict error remain intact. A fifth focused static regression guards the corrected statement. The new journey's range request was also corrected from `limit=100` to the established repository-wide API maximum of 99 rather than widening the contract.

At that code revision, the complete generated-SDK integration file passed 13/13 with zero failures, including the parent journey and nested WS01-10. Independent post-run SQL readback found both personal events on the same owner calendar, five participant rows with the expected organizer/invitee states and timestamps, two `personal_calendar.event_created` audit rows and three `personal_calendar.invitation_responded` audit rows. This is local PostgreSQL execution evidence only, not canonical same-head acceptance.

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
- At SQL correction `0ec09c84f498e5bdf4525bbb140dba7ba9b1234c`, focused personal tests passed 5/5. Schema compilation/`db:verify`, API build, full typecheck, lint, architecture/foundation, OpenAPI/SDK checks, formatting and `git diff --check` passed. Full API tests passed 201/202; the sole failure remains the known FFmpeg-unavailable media test and was not bypassed.

At integrated revision `78b4d336a4dd258bba09ef05854d5e0f5631c2b6`:

- Repository status/inventory pass with 73 migrations, latest 0073, next candidate 0074 and 461 OpenAPI operations. Schema compilation, OpenAPI and SDK checks, API/SDK builds and typechecks, full ESLint/Prettier, architecture and foundation checks pass. Existing architecture debt remains documented.
- Documentation passes 233 Markdown files with zero errors or warnings and 9/9 tests. Focused personal-participation tests pass 5/5, including the exact 0072 predecessor/digest assertions and target-free conflict upsert. Operation-access tests pass 3/3, foundation acceptance registry validation passes, and SDK tests pass 30/30.
- Canonical `db:apply` passes on disposable PostgreSQL 18.7 with 438 tables, 3,501 columns, 88 partial unique indexes, 133 triggers and 38 RLS-enabled tables. Migration equivalence passes for fresh, historical-upgrade and compiled catalogs, including 0071 → 0072 → 0073 and second-run skipping.
- The complete combined organization integration file passes 14/14, including WS01-09 and WS01-10. Independent SQL readback confirms two events on one owner calendar, five participants, two creation audits and three response audits; the rejected cross-tenant event remains absent and RSVP timestamps/states persist independently.

## Remaining work

- Integrated disposable migration application, combined database integration, WS01-10 execution and persisted SQL readback pass as recorded above. Local smoke acceptance was not separately run. These results do not replace canonical execution or environment acceptance.
- Canonical `verify` and `browser-regression` must pass on the same final proposed head. A passing browser-regression job alone is not WS01-10 acceptance.
- The branch remains draft pending canonical execution, review disclosure and separate explicit merge approval. No primary migration, deployment or environment acceptance is authorized or claimed.
- Performance work, package-pin changes and production UI integration remain outside this slice. PR #138 and its independent staff-invitation acceptance are merged and preserved.

## References

- [WS01 capability matrix](../../../api/workstreams/ws-01/capability-matrix.csv) and [scenario register](../../../api/workstreams/ws-01/scenario-register.md).
- [API reconciliation assignment](../../../development/intake/api-reconciliation/README.md) and [execution brief](../../../development/intake/api-reconciliation/EXECUTION-BRIEF.md).
- [WS-00 issue #119](https://github.com/bryanhkelly/becomuna/issues/119) and [migration allocation comment 7699365201](https://github.com/bryanhkelly/becomuna/issues/119#issuecomment-7699365201).
- [Personal-calendar draft PR #143](https://github.com/bryanhkelly/becomuna/pull/143) and [merged staff-invitation PR #138](https://github.com/bryanhkelly/becomuna/pull/138).
