# Classroom Connect: Brentwood classroom components

Date: December 17, 2026 (Pacific). Branch `claude/hopeful-cori-it898c` from main `6bf4ae81`. Work: WS-CLASSROOM-CONNECT, owner-directed.

## Meaningful changes

The pinned Brentwood artifact (`1.0.0-alpha.1`) already ships classroom patterns that Becomuna's Classroom Connect screens did not use. The screens drew their own equivalents with inline sizing and raw elements. This slice adopts the matching Brentwood components without changing any API call, command or business rule:

- Facilitator console join code: `PairingCodePanel` with a locally encoded PNG in `QRCodeState` replaces the `.pairing-receipt` markup. Its "Generate new code" action opens the pairing window. The copy actions moved to a "Share Classroom Connect" panel. The unused `.pairing-receipt` CSS was removed.
- In-console presentation and the standalone room display: `PresentationDisplay` (ready, waiting, unavailable, ended, with recheck) inside `Surface`, plus `PageHeader`, `Stack` and `QRCodePanel`. The `clamp()`/`vh` inline styling is gone.
- Classroom playback and rehearsal preview: `InstructionalMedia` replaces raw `<video>` elements. Classroom playback keeps facilitator-driven sync with native controls off.
- Learner connection: one `ClassroomConnectionStatus` replaces separate notices and paragraphs.
- Supervision room roster: `DirectoryTable` with inline check-in and check-out row actions replaces the hand-built list.
- Poll aggregates: a compact horizontal `ReportChart` comparison replaces native `<meter>` bars.
- The browser regression follows the Brentwood pairing labels: the "Generate new code" button and the code after the "Pairing code" caption.

## Verification

Web typecheck, ESLint and Prettier on the changed files, `brentwood:check`, `brentwood:audit` (no violations) and `architecture:check` pass locally. Testing was de-emphasized at the owner's request. The browser regression and the canonical CI jobs have not run on this branch.

## Remaining work

Some Brentwood components were intentionally not adopted because they would drop required data or business detail. Each needs a Brentwood change first, released as an approved artifact:

- `ClassroomPromptComposer` has no prompt title; the canonical release API requires a title and body.
- `DevicePairingPanel` has no device type, location, device category or registered device inputs.
- `ClassroomDisplayPage` omits the QR code, activity title and poll aggregates, hard-codes English and has no projector type scale.
- Supervision handoff, authorized pickup, site device administration and a countdown timer exist only as Brentwood reference-app journeys (`apps/reference/live-room.tsx`), not published components.

The pinned archive was built from Brentwood commit `b9a2d5c`, which is not on GitHub and has no CI run. It should be pushed and rebuilt in CI before the next promotion.

## References

- `apps/web/src/pages/facilitator-session-page.tsx`
- `apps/web/src/pages/classroom-display-page.tsx`
- `apps/web/src/pages/classroom-connect-page.tsx`
- `apps/web/src/components/classroom-join-qr.tsx`
- `apps/web/src/components/supervision-learner-presence.tsx`
- [WS-CLASSROOM-CONNECT work record](../../work/CLASSROOM-CONNECT.md)
