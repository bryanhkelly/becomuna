# December 17, 2026 — Main review findings: navigation guard, recents, selectors, cursor errors and records

Owner-directed ("Fix findings first"), after a review of main `d84c9132`. Base: main `9760f32f`. No migration, route or contract change.

## Meaningful changes

- **Unsaved changes, programmatic navigation.** `confirmLeave(leave)` in `apps/web/src/lib/unsaved-changes.ts` and `useGuardedNavigate()` in `unsaved-changes-guard.tsx` route every in-app leave through the same Brentwood confirmation as link clicks. Before, only link clicks were guarded, so the following left without a prompt:
  - navigation search;
  - the shell's navigation, account and sign-out actions;
  - calendar and event row navigation.

  Post-save navigation is unchanged.

- **Unsaved changes, discard.** Choosing "discard" now sets the owner's changes aside only for that navigation. A form that stays mounted after the leave, or a leave that is cancelled, is protected again (`restoreUnsavedChanges`). Before, discard cleared the registration for good.
- **Recent destinations.**
  - Every session ending clears all per-account recent lists on the device (`clearAllRecentDestinations`): explicit sign-out, local end, and a failed session reload (idle, expired or revoked). Before, only explicit sign-out cleared them, and only for the current account.
  - The organization people page enters the list only after its authorized people read succeeds.
- **Scope record selectors** (`apps/web/src/components/record-selectors.tsx`):
  - Each list is read on its own, so a list the person may not read (for example, a 403 on program offerings) no longer empties the others.
  - Only the requested kind is read.
  - Lists read up to 10 pages.
  - Offering names come from the list rather than per-offering detail requests.
  - Class choices read at most 60 offering details, six at a time.
  - Incomplete and failed lists are reported, and the selector says when not every record could be listed.
- **Invalid caller values.** `translateDatabaseError` maps SQLSTATE `22023` (invalid_parameter_value) to 400 `invalid_request`, without the database message. Before, these returned 500. Examples are a well-formed notification cursor that names no notification of the actor, and an unsupported survey option.
- **Unread badge.** The shell notification link rereads the shared unread count when the page becomes visible or focused, and every two minutes while it is visible.
- **Template install denial test.** The test now asserts exactly 404 `not_found` for a manager without the platform permission and for a teacher. The service conceals the operation before the database gate.
- **`npm run ecosystem:check`.**
  - It finds the trust function in the latest forward migration that defines it.
  - An unreachable database or missing ledger is now a recorded failure, not an uncaught crash.
  - It reports skipped checks, and `--strict` fails on them.
- **Records.** Corrected stale migration facts:
  - Classroom Connect product doc: `0103`, applied to primary.
  - The adult-departure log: the coordinator's renumbering to `0103`, and its application to primary.
  - The supervision adoption log.
  - SESSION-ACTIVITY-MANAGEMENT (`0099` applied).
  - COMMUNICATIONS (`0106` applied).
  - PRODUCT-COHESION (`0094` applied).
  - The product-activity route comment (`0104`).

## Verification

- `npm run sdk:prepare` and `npm run typecheck` passed. eslint on the changed files passed, and `npm run format:write` was applied.
- Web tests passed 210/210. The new recent-destinations test covers clearing every account list and nothing else.
- `apps/api` `tests/foundation.test.ts` passed 10/10, including the 22023 mapping.
- `website-template-install`, `communications-journeys` and `reference-workflows` integration tests passed 21/21 (none skipped) against local disposable PostgreSQL 18.7 with `BECOMUNA_DISPOSABLE=1`. They cover the foreign notification cursor (400 `invalid_request`), the survey option rejection (400) and the exact install denials (404).
- `node scripts/check-ecosystem.mjs`:
  - without flags, it exits 0 and reports four skipped checks;
  - with `--strict` and a database without a ledger, it exits 1 with the recorded failure.

## Remaining work

- `docs/development/STATE.json` still names an old baseline and calls `#249` the next candidate. It is coordinator-owned and is left for the coordinator.
- The record-selectors and unsaved-changes behavior has no browser regression of its own. Canonical CI on the pushed revision is the acceptance record.
- The database permission gate for template installation is not exercised directly, because the API refuses first.

## References

- `apps/web/src/lib/unsaved-changes.ts`, `apps/web/src/components/unsaved-changes-guard.tsx`
- `apps/web/src/lib/recent-destinations.ts`, `apps/web/src/lib/session.tsx`
- `apps/web/src/components/record-selectors.tsx`
- `apps/web/src/lib/notifications.ts`
- `apps/api/src/foundation/errors.ts`
- `scripts/check-ecosystem.mjs`
