# Native meeting recording

Date: 2026-12-22. Product owner directed: "do 2-7" of the native video follow-ups (item 6, recording) with "Organizers record, all notified", storage in the existing Cloudflare R2 account's `aepistle` bucket, `recordings` folder; then "do 9,11,12" (9: recording for appointments and Class Sessions too); then "add record only host as an option. we can get more sophisitcated later. meeting host should be assigned at event create time".

## Meaningful changes

- Migration `0174-native-meeting-recording`, registered after `0173-learner-journey-notifications`; not applied to primary. It only adds:
  - `native_meeting_recordings`: one active recording per room instance; object keys `recordings/{organization}/{recording}.mp4`.
  - One access rule for the three kinds of Becomuna video (`native_recording_access`):
    - organization events: organizers record, attendees are told;
    - appointments: the owner records, invitees who have not declined are told;
    - Class Sessions: assigned teaching staff or delivery managers record in their selected workspace, enrolled learners are told.
  - Commands to begin, confirm, stop, list and authorize a download, and a recording state for everyone who may join.
  - A recording is of the whole meeting or of the host only (`mode`). The host is the event's meeting host, the appointment's owner, or in a Class Session the person recording, who cannot record the whole session. A host recording needs the host connected, as the provider last reported.
  - `organization_event_meeting_hosts`, `organization_event_meeting_host_of` and `set_organization_event_meeting_host`: an event's meeting host, by default the organizer who created it, assigned by organizers to a person taking part in the operation. `organization_event_meeting_access` (0169) is replaced so the host counts as an organizer in the meeting; this is the one existing function 0174 changes.
  - Realtime-worker commands to claim and complete recordings: follow each recording at the provider, stop it when the video is removed, the event is cancelled or 30 minutes after it ends, fail a start the provider never confirmed within 2 minutes, and delete files 90 days after they end.
- API:
  - `foundation/livekit-egress.ts`: LiveKit Egress over Twirp with a `roomRecord` token: room composite or one participant (camera, microphone, screen share) to one MP4; stop; list.
  - Recording starts take `mode`; the state reports the mode, whether the whole meeting may be recorded and the host's name. "The host must be in the meeting" answers 409.
  - `meetingHostId` on organization event and series creation, and `GET`/`PUT /api/v1/organization-events/{eventId}/meeting-host`.
  - `foundation/recording-storage.ts`: R2 settings, the upload LiveKit receives, SigV4 short-lived downloads and deletion, limited to `recordings/` keys.
  - `modules/resources/meeting-recording.ts`: state, start, stop, list and download routes for `/api/v1/me/calendar/events/{eventId}/video`, `/api/v1/me/calendar/appointments/{eventId}/video` and `/api/v1/class-sessions/{occurrenceId}/meeting`, plus a recording worker beside media enforcement.
  - A start calls the provider inside the command transaction, so a refused start records nothing.
  - A room on another hosted account is refused before the provider is called.
  - LiveKit's hidden recorder participant (`EG_…`) is ignored by webhook observation.
- Web:
  - Everyone in a recorded meeting sees "This meeting is being recorded".
  - A host recording tells people that only the host is being recorded.
  - People who may record choose "Record only {host}" (in a Class Session "Record only me") or "Record whole meeting", and get Stop recording, the recordings list and downloads: on the organization event page (overview and Online tab), in appointment video and in the Class Session meeting.
  - Organizers change the meeting host on the event's Online tab.

## Verification

- Disposable Neon branch from primary (with 0173): the media scenarios with `0174` passed, including recording:
  - privileges and organizer-only commands;
  - idempotent start, one active recording, the notice for invitees;
  - worker leases, completion and failure;
  - auto-stop after removal, start timeout, expiry deletion and audit;
  - appointments: owner, accepted invitee, declined invitee, kind mismatch, unknown kind;
  - Class Sessions: learner told but refused, wrong workspace refused, whole-session recording refused, host recording refused until the provider saw the teacher join, then recorded with their provider identity, and listed with the recorded person.
  - Meeting host: default organizer, unknown person refused, assigned person may list recordings but not read the assignment, returning to the organizer removes the row, two audits; the appointment owner's host recording refused before the provider saw them join.
- `migrations:check` agrees on 174 migrations; `db:verify` passes.
- API unit tests (recording 9 including the participant egress request, plus health and enforcement) and web tests (375) pass.
- API and web typecheck and lint are clean; the architecture check passes.
- REF-07E checks the appointment recording routes against the canonical database in CI.

## Remaining work

- Release the API that serves 0174, then apply 0174 to primary (it changes `organization_event_meeting_access`): separate owner authorization.
- The meeting host on the event create form waits for a Brentwood slot on the organization event create form (asked of the Brentwood online meeting session); the API already accepts `meetingHostId`.
- A host recording ends when the host's connection leaves; a reconnect does not resume it.
- Configure `RECORDING_R2_ACCOUNT_ID`, `RECORDING_R2_BUCKET`, `RECORDING_R2_ACCESS_KEY_ID` and `RECORDING_R2_SECRET_ACCESS_KEY` (an R2 token limited to the bucket, since LiveKit receives it to upload), and run the worker with `BECOMUNA_LIVEKIT_RECEIPTS_ENABLED=1` and the worker database.
- Verify against live LiveKit Egress and R2. Recordings over LiveKit Cloud's 3-hour file limit end and are kept.
- Class Sessions that include minors: recording does not yet consult the Class age designation or a consent policy.
- Live captions need a LiveKit agent deployment.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Classroom Connect](../../../product/CLASSROOM-CONNECT.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
