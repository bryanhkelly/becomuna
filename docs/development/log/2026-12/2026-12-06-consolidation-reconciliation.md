# December 6, 2026 — consolidation reconciliation

## Meaningful changes

All work is on `integration/consolidate-2026-12`. Evidence revision: `46ece5d6`.

- **Workspace scope.** Explicit versus inferred workspace selection is now centralized (`63d23011`):
  - Migration 0060 adds `site_scoped` to `becomuna_auth.actor_workspaces()`.
  - The principal carries resolved `siteId` metadata, `siteScoped` and the explicit `selectedSiteId`.
  - Services use one `siteInWorkspace` / `requireResourceInWorkspace` guard instead of per-service corrections.
  - Operation listing pages beyond 100 operations.
  - The web client no longer sends an inferred site header.
- **Fixture isolation.** COM-02 runs on its own class and learner fixture instead of relying on suite order.
- **Build order.** `sdk:prepare` builds the API, checks the generated contract and SDK, then builds the SDK before any consumer lint, typecheck or build (`cfceb5bf`).
- **Browser startup.** The startup failure was a web bundle built without `VITE_API_BASE_URL`. Production builds now reject a missing or relative API URL, and CI sets it. Brentwood remains the sole visual authority: the audit reports zero violations.
- **Branch recovery.** Existing implementations were recovered rather than rebuilt:
  - #72: registration readback and consent as migration 0061 (`fd593c06`).
  - #55 and #56: friendly site identity and managed Go Links as 0062 and 0063 (`a804ee20`).
    - #56 had never passed `db:apply`. Its columns, uniques and checks are now in the logical model, and constraint additions are guarded.
    - The Go Link routes #56 left unregistered are registered from the launch module.
    - The public destination resolver is registered under BIZ-08 with REF-10 evidence.
  - #86: attendance correction (`ad0339d9`). The facilitator page now sends the current revision as `expectedHead` and keeps one revision ID per unchanged decision through `useSdkMutation`. It requires an explicit decision and offers `partial`.
  - #84: the study group discussion now uses the canonical internal thread (`46ece5d6`), removing a second posts-based discussion that had no read state or replies.
  - #105 was already contained as `cb77cd11`.
- **Defect found by browser acceptance.** `instruction_resource_scope` resolved participants through `session_delivery_runs`.
  - Effect: attendance for live or onsite sessions, which have no run, returned HTTP 404, and multi-run sessions returned duplicate scopes.
  - Fix: migration 0064 resolves the participant scope from the session.
  - Coverage: the `instruction_participant_scope` scenario reproduces both defects without the fix.
- **Coordination records.** WS-00 records allocation of 0060–0064; the next unused id is 0065. WS-SCOPE, WS-MESSAGING and WS-PERFORMANCE are removed from active state.

## Verification

Local runs, on disposable PostgreSQL 16 with `BECOMUNA_DISPOSABLE=1`:

- `npm run check` (docs, lint, format, typecheck, architecture, Brentwood check and tests, foundation, `db:verify`, build, unit tests, smoke).
- `db:apply`, `db:scenarios` and `db:migration-equivalence`: fresh, upgrade and compiled catalogs match through 0064.
- `test:integration`: 37 of 37, in the existing order.
- `foundation:accept` and reporting fresh/upgrade acceptance.
- `brentwood:audit`: no violations.

Persisted outcomes checked:

- **REF-09:** slug claim and replay; rename conflict (409); narrowed selection (403); outsider and learner concealment (404); audit row.
- **REF-10:** create and replay; public resolution; pause, resume and revoke; invalid resume (422); exact 404 for a foreign organization; revoked row and audit row.
- **SG-01:** a group post appears in the canonical thread, and moderation sets `hidden_at`.

Authenticated browser regression (production build, migrated database, 10 synthetic personas): 45 destinations and 147 persona-route checks. It now verifies two mutations through persisted rows:

- Session attendance recorded as `late` and corrected to `present` (`late:false:none,present:true:late`).
- Study group read state and a threaded reply (`1|1|2|0`).

Bundle measurement with `npm run release:bundle`: 129,667 bytes of initial JS (gzip) against a 250,000-byte budget, plus 101 deferred route chunks.

CI: `verify` and `browser-regression` both passed on `fd593c06`, `a804ee20` and `ad0339d9`. [Run 47646820393](https://github.com/bryanhkelly/becomuna/actions/runs/47646820393) covers the evidence revision.

This is isolated source acceptance. It is not a primary `becomuna_v1` migration, a deployment, or post-merge main acceptance.

## Remaining work

- **Attendance:** browser acceptance of a facilitated run (verification receipt) and of advance-notice, site and personal workflows.
- **URLs:**
  - Reserved-path denial and public/preview separation.
  - A web consumer for the managed Site and Class destination resolver. The Go Link page uses only the website resolver, and Site and Class redirect targets are not yet defined.
  - An administration screen.
- **Registration:** guardian registration acceptance and browser mutation acceptance.
- **Integration:**
  - Merge #104 after both CI jobs pass on its final head, then confirm main separately.
  - Close the reconciled PRs (#55, #56, #72, #78–#84, #86, #89, #96–#98, #100–#103, #105).
  - The owner must delete the retired branches; the session proxy blocks deletion.
  - #99 stays deferred.
- **Ref dispositions:**
  - `save-ws-platform/*` are superseded file-platform snapshots (now 0020 and `modules/files`).
  - The `diagnostic/*` and `save-*` contract refs hold CI diagnostics whose route registrations are already present.
  - `acceptance/brentwood` and `reporting/enrollment-learner-reach` are fully contained.
- **Deployment:** Cloudflare Workers and other web deployments must supply `VITE_API_BASE_URL` at build time.
- **Primary database:** applying 0060–0064 to `becomuna_v1` requires separate owner authorization.

## References

- [Evidence revision](https://github.com/bryanhkelly/becomuna/commit/46ece5d6)
- [PR #104](https://github.com/bryanhkelly/becomuna/pull/104)
- [Active development state](../../STATE.json)
