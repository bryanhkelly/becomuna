# Online meeting as a Brentwood pattern (2026-12-22)

Item 7 of the native video follow-ups: the online meeting presentation is one shared Brentwood pattern instead of four Becomuna components composed from Brentwood primitives.

## Meaningful changes

- Brentwood [`f3af95d`](https://github.com/bryanhkelly/brentwood/commit/f3af95d27e479d6e57be42c0a09a81b2e35c5d19) (on Brentwood main, after the Program Studio commits through `c7d23d0`) adds `OnlineMeetingPanel`, `OnlineMeetingSettings`, `OnlineMeetingParticipantList`, `OnlineMeetingRecordingList` and `OnlineMeetingRecordingNotice`, with stories for every state (no meeting, a link to another service, the Becomuna room, each waiting reason with Ask to join, the recording notice, Record and Stop recording, an appointment owner adding and removing video, link validation, a connected service, the recordings and the people in the meeting). The archive is promoted here with `scripts/promote-brentwood.mjs`.
- `event-video-panel.tsx`, `event-online.tsx`, `event-video-participant-list.tsx` and `event-recording.tsx` now only map Becomuna's projections into the pattern: when the room opens and why someone waits (`eventVideoView`, `eventVideoWaitReason`), which commands each person gets, dates through the common date policy, and the SDK commands. No Becomuna component lays out the meeting any more.
- The meeting address follows Brentwood's form rule: Save stays available and an invalid address is explained on the field.
- The recording notice now comes before the room or waiting notice, and also shows to people still waiting. The Record command keeps its own pending state.
- The organization event page (overview and Online tab) and the personal calendar event page (event and appointment video) render the pattern through their existing page slots (`EventProfilePage` `overviewContent` and `additionalTabs`, `PersonalCalendarEventPage` `meetingLink`). Their page exports did not change, so `page-compositions.json` is unchanged.

## Verification

- Brentwood at `f3af95d`: typecheck, lint, format, docs, page contracts, naming, foundations (243), unit (996), component boundaries (0 violations), build, `test:publish`, `test:package` (clean source) and the full Storybook suite (1044, including the ten online meeting stories) pass locally. `test:size` fails as it already did on Brentwood main before this change (whole library 315 kB against 150 kB). No Brentwood CI run is recorded for this archive (`ciRunId` null).
- Rendered review of the stories at 1280 and 375 px: settings with recordings and people, every waiting reason, recording.
- Becomuna: `brentwood:check`, `brentwood:test`, `brentwood:audit` (no violations) and `brentwood:pages` pass; web typecheck and lint clean; web tests 375/375, including the rewritten recording tests and link validation through `useFormValidation` (Save stays available; an invalid address is explained on the field).

## Remaining work

- The live room itself (`NativeMediaRoom`, bound to LiveKit) remains a Becomuna composition passed through the pattern's `room` slot.
- Built on the unmerged `native-meeting-recording` branch; it lands after that branch.
- Brentwood CI has not run green for this archive; Brentwood main's `test:size` budget failure predates it.

## References

- [Native meeting recording](2026-12-22-native-meeting-recording.md)
- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Brentwood online meeting pattern](https://github.com/bryanhkelly/brentwood/blob/main/src/components/workspace/online-meeting.tsx)
