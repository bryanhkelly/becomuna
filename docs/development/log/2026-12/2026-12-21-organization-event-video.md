# Organization event video (0164)

Date: 2026-12-21. WS-REALTIME, product owner directed: "Start event video", after we found that Becomuna-hosted LiveKit video worked only for Class Sessions and that an organization event could only carry an external meeting link. Migration id `0164` was allocated on main by `verify/allocate-0164` before this branch registered it.

## Meaningful changes

- **Database (`0164-organization-event-video`).** Functions only; no table is added and no existing function changes. It reuses the `0132` room instances, connection intents, provider observations and the organization's single hosted account, and keeps one current meeting per calendar event.
  - `provision_organization_event_native_meeting` and `detach_organization_event_native_meeting`: people who organize events in the event's operation (`organization_event_authorized`) add or remove video on a scheduled event that has not ended, draft or published. Adding is idempotent, refused while another meeting is attached and refused before the organization activates its account. Removing closes the room and revokes every connection; adding again opens a new room on the same meeting resource.
  - `authorize_native_organization_event_media_join`: organizers join as presenters; invitees who have not declined and registered people join a published event as participants. Joining opens 15 minutes before the event starts and closes when it ends or is cancelled. Replays recheck eligibility, as for Class Sessions.
  - `organization_event_meeting_status`: what the actor may do now. To anyone outside the event (or for a Class Session or appointment) the event does not exist.
- **API.** `GET`/`POST /api/v1/me/calendar/events/{eventId}/video`, `POST .../video/removal` and `POST .../video/join` (`getEventVideo`, `addEventVideo`, `removeEventVideo`, `joinEventVideo`) in the resources module beside the Class Session routes. They take the calendar event id and need the person's own context but no workspace, like the event's meeting link. The join returns the same short-lived, no-store LiveKit credential through `prepareNativeMeetingJoin`. OpenAPI and the SDK are regenerated.
- **Web.** `EventVideo` (data) and `EventVideoPanel` (view, from Brentwood `Panel`, `Notice`, `Button` and the existing `NativeMediaRoom`) sit beside the meeting link in the organizer's event page overview slot and in the `meetingLink` slot of the person's calendar event page. No Brentwood change was needed.

## Verification

- Local (no PostgreSQL on this machine): schema compile check (model unchanged, `d27db3a2ae01`), `migrations:check` (164 agree), `docs:check`, API and web typecheck and lint, contracts and SDK current, `brentwood:check`, `brentwood:audit`, `brentwood:pages`, `architecture:check`, `foundation:check`, and the new web unit tests (`event-video.test.tsx`, 3 pass).
- In CI only: the database scenario `organization_event_video.sql` (inside `resource_grants_meeting_launch.sql`, after `native_meeting_join.sql`) covers concealment, organizer provisioning and replay, presenter join and replay, a wrong session digest, the early window, an invitee on a draft and after publication, a declined invitee, an outside person before and after registration, removal and re-adding, audit evidence and a cancelled event. The integration test REF-07E covers the same lifecycle over HTTP with a synthetic binding, including that the credential never reaches audit.

## Remaining work

- 0164 was applied to primary on 2026-12-21 at 21:51 UTC ([log](2026-12-21-primary-0164.md)). Confirm the deployed API that serves the new routes.
- Not yet tested against a real LiveKit project or in the browser regression; both need the hosting secrets.
- Cancelling an event stops new joins; open connections end when their credentials expire rather than at once.
- Appointments (personal calendar events) still have only the meeting link.

## References

- [Scheduling and calendar domain](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
