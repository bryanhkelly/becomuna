# December 18, 2026 — Classroom Connect: room presence browser regression

WS-CLASSROOM-CONNECT. Base: main `3270d86f`. No migration.

## Meaningful changes

- **Browser regression** (`scripts/web-browser-regression.mjs`) on the production build, in the teacher's facilitator console:
  - The teacher checks in Ada Learner, an adult, who reads "May leave independently". Direct check-out is accepted.
  - The teacher checks in Theo Minor, aged ten, who reads "Release to an authorized adult" and has no check-out action. The teacher releases him to Ruth Guardian through the verified collector list. The server accepts the authorized checkout.
  - The registrar (the Class catalog manager) opens the Class page in a second browser. An 18+ designation is refused (422), because Theo is enrolled. "All ages" without authorized pickup is accepted and read back.
  - Back on the console, Theo now reads "May leave independently" and is checked out directly.
  - Every step asserts the server response and reads back the canonical roster or age designation.
- **Fixture** (`classroom_connect_browser.sql`, disposable only): a synthetic minor in the same Class, with:
  - Ruth Guardian's instruction care authority and pickup authorization;
  - Theo's instruction consent, recorded by Ruth;
  - consented, operation-scoped `write_presence` grants for both learners to the teacher. The room roster lists only learners the actor holds such a grant for.
- **Class page fix** (`class-detail.tsx`): the roster and schedule reads are now optional. Before, a Class manager without learner access (the registrar) got "The resource was not found" for the whole page, so they could not reach the registration or age designation controls. Those panels now say the access does not include the roster or schedule.
- **Roster notice** (`supervision-learner-presence.tsx`): it now says that learners whose Classes are designated without authorized pickup may also leave on their own.

## Verification

- `npm run test:browser` passed locally against a disposable PostgreSQL 18 database built with the canonical migrations through 0123 and the synthetic ecosystem: 10 personas, 51 distinct destinations, 166 persona-route checks (3 new).
- The local Chromium headless shell is an older build than the pinned Playwright expects. It was linked in this container only; nothing in the repository changed for it.
- Web typecheck, eslint on the changed files, web tests (216/216), `npm run architecture:check` and `npm run brentwood:check` passed.

## Remaining work

- The room roster returns only open presence, so a departed learner reads as expected again, and the roster's departed count is always zero. Returning each learner's latest presence needs a function change, and so a migration.
- Staff duty check-in and check-out, room handoff, and custody-hold escalation are not browser-exercised.
- Canonical CI (`verify` and `browser-regression`) on the pushed revision is the acceptance record.

## References

- `scripts/web-browser-regression.mjs`
- `packages/database/schema/fixtures/classroom_connect_browser.sql`
- `apps/web/src/pages/class-detail.tsx`
- `apps/web/src/components/supervision-learner-presence.tsx`
- [WS-CLASSROOM-CONNECT work record](../../work/CLASSROOM-CONNECT.md)
