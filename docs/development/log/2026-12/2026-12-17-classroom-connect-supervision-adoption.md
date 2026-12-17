# Classroom Connect supervision component adoption

WS-CLASSROOM-CONNECT, integrated on main by owner direction.

## Meaningful changes

- Pinned Brentwood main `7e7b82f`, a local Node 24.22.3 build. It includes the room supervision components and their fit to Becomuna's canonical commands: optional roster departure, direct handoff take-over with a reason, and a retry state for prompt release.
- The learner room roster (`supervision-learner-presence.tsx`) renders `RoomSupervisionRoster`, using check-in and check-out against the existing room presence routes. Departure eligibility is left unset because the roster read does not resolve it. The roster therefore offers a plain check-out and makes no claim about who may leave.
- Backup take-over (`classroom-supervision-panel.tsx`) uses `RoomHandoffPanel` in take-over mode. It keeps the required reason and the same retry-stable identifiers for `/supervision-blocks/{blockId}/handoff`.
- Activity release (`classroom-activity-release.tsx`) renders `ClassroomPromptComposer`. It keeps the parent's command, retry receipt and poll validity. The labels are now Activity title, Question, Release question and Retry release.
- The room display (`classroom-display-page.tsx`) renders `ClassroomDisplayPage` at projector scale. Video goes in the media slot; the released activity becomes the title and question. The aggregate poll chart replaces the choice list once results exist. The join code, expiry and QR are shown while pairing is valid. The unused `ClassroomJoinQr` wrapper was removed.
- The browser regression and the activity release unit test follow the new labels.

## Verification

Local checks passed:

- `brentwood:check`
- web typecheck
- ESLint
- web unit tests (183 passed)
- `brentwood:audit` (no violations)
- `architecture:check`
- production web build with `VITE_API_BASE_URL` set

The browser regression was not run.

## Remaining work

- A roster read contract that resolves departure (the adult rule from `0103`) and verified pickup (authorized collectors plus `instruction_checkout_presence`). Room check-out currently records departure for any learner.
- The device registry read for `InstructionDeviceTable`.
- A CI-built Brentwood candidate. Brentwood's size and visual gates block one.

## References

- [Work record](../../work/CLASSROOM-CONNECT.md)
- [Brentwood components log](2026-12-17-classroom-connect-brentwood-components.md)
- [Adult departure log](2026-12-17-classroom-connect-adult-departure.md)
