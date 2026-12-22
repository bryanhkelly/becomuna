# Native meeting recording (2026-12-22)

Item 6 of the native video follow-ups: organizers record an organization event's Becomuna video. Product-owner decisions: "Organizers record, all notified" (only organizers start and stop; everyone sees a notice and joining is consent; recordings private to organizers and kept 90 days), stored in the existing Cloudflare R2 account's `aepistle` bucket, `recordings` folder.

## Changes

- Migration `0174-native-meeting-recording` (allocated on main; authored, not registered, because its wrapper guards 0173, which is allocated but not yet registered): `native_meeting_recordings` (one active recording per room instance, object keys `recordings/{organization}/{recording}.mp4`), organizer commands to begin, confirm, stop, list and authorize a download, a recording state for everyone who may join, and realtime-worker commands to claim and complete recordings (follow at the provider, stop when the video is removed, the event is cancelled or 30 minutes after it ends, fail a start the provider never confirmed within 2 minutes, delete files 90 days after they end). Scenario `native_meeting_recording.sql`, included in the resource-grant scenario.
- API: `foundation/livekit-egress.ts` (LiveKit Egress over Twirp with a `roomRecord` token: room composite to one MP4, stop, list), `foundation/recording-storage.ts` (R2 settings, the upload LiveKit receives, SigV4 short-lived downloads and deletion, limited to `recordings/` keys), routes under `/api/v1/me/calendar/events/{eventId}/video/recording(s)` (state, start, stop, list, download), and a recording worker beside media enforcement. Starting calls the provider inside the command transaction, so a refused start records nothing. LiveKit's hidden recorder participant (`EG_…`) is ignored by webhook observation.
- Web: on the organization event page everyone in the meeting sees "This meeting is being recorded"; organizers get Record and Stop recording on the overview and the Online tab, where they also list recordings and download them.

## Configuration

Recording needs the LiveKit binding plus `RECORDING_R2_ACCOUNT_ID`, `RECORDING_R2_BUCKET`, `RECORDING_R2_ACCESS_KEY_ID` and `RECORDING_R2_SECRET_ACCESS_KEY` (an R2 token limited to that bucket: LiveKit receives it to upload). The worker runs only with `BECOMUNA_LIVEKIT_RECEIPTS_ENABLED=1` and the worker database. Without the storage settings, nobody can record (503).

## Evidence

- The recording scenario passed with the media scenarios (0168-0171 and 0174 forward artifacts) on the disposable Neon branch `media-dev-check`: privileges, organizer-only commands, idempotent start, one active recording, the notice for invitees, worker leases, completion, failure, auto-stop after removal, start timeout, expiry deletion and audit.
- API unit tests (`native-meeting-recording.test.ts`, 8) and web tests (`event-recording.test.tsx`, 4) pass; API and web typecheck and lint clean apart from the known Program Studio errors from the outdated installed Brentwood; architecture check passes.

## Limitations

- Not registered or applied; registration waits for 0173. No API integration test until it is registered.
- Not verified against live LiveKit Egress or R2. The Egress request and response shapes come from LiveKit's published API; recordings over LiveKit Cloud's 3-hour file limit end and are kept.
- Appointment video and Class Sessions are not recorded. Live captions need a LiveKit agent deployment and are not built.
