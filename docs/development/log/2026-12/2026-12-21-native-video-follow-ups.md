# Native video follow-ups: organizer controls, usage caps, appointments and discovery

Date: 2026-12-21. Product owner directed: "do 2-7", the follow-ups to [organization event video](2026-12-21-organization-event-video.md). Item 2 is in [native media enforcement](2026-12-21-native-media-enforcement.md). The owner decided: signed-in people only for now (no guest links); organizers record and everyone is told; a monthly usage cap is tracked and enforced; live captions run through LiveKit.

Branch `verify/native-media-enforcement`. Migrations 0168 to 0171 were allocated on main (`d333639e`) and are registered in the manifest after 0167; none is applied to primary. 0171 keeps its allocated name but does not include recording.

## Meaningful changes

- **Organizer controls (`0169-organization-event-meeting-participation`).**
  - A waiting room an organizer turns on per event. People ask to join and are let in or declined.
  - Organizers make an attendee a speaker (presenter) and remove people. Removal revokes their connections, which 0168 then disconnects at LiveKit, and keeps them out.
  - Organizers mute someone through LiveKit (`GetParticipant`, then `MutePublishedTrack` on unmuted microphone tracks).
  - Organizers see who waited and joined, with connected time computed from provider observations, and mark a registration attended or a no-show.
  - People of the organization join a published members event. Attended registrants still join.
  - The 0164 functions are unchanged; new status, join and eligibility functions apply the new rules.
  - New routes sit under `/api/v1/me/calendar/events/{eventId}/video`: `admission`, `settings`, `participants`, `participants/{personId}/decision`, `participants/{personId}/mute` and `attendance`.
  - The web event video panel has the waiting room switch, asking to join, the waiting notice, and an organizer list of people with their commands. It refreshes every ten seconds while someone waits.
- **Usage and caps (`0170-native-media-usage`).**
  - Usage is participant minutes per organization in UTC months, from provider joins and leaves across Class Session, event and appointment rooms.
  - An organization manager sets or clears a monthly cap against the revision they read. The state is reported as none, within, warning (from 80%) or reached.
  - Every native join checks the cap inside its transaction before a credential is issued. A reached cap answers 409 `usage_limit_reached` and leaves no connection behind; people already connected stay connected.
  - Routes: `GET` and `PUT /api/v1/organizations/{organizationId}/native-media/usage`. The organization's online video settings show usage, the warning, the reached notice and the limit.
- **Appointments and discovery (`0171-native-media-recording-and-appointments`).**
  - An appointment's owner adds or removes hosted video and presents. Invitees who have not declined join from 15 minutes before it starts.
  - The room is hosted and counted on the account of the organization the owner's calendar belongs to.
  - Routes sit under `/api/v1/me/calendar/appointments/{eventId}/video`.
  - Personal calendar items carry `onlineMeeting` (`event`, `appointment` or null) from `my_calendar_online_meetings`. The calendar marks those entries "Online video".
  - Calendar reminders and organization event invitations carry `online: true` when the event has hosted video. The notification says so and its action reads "Join video".
- **Event page (follow-up, product owner: "the video should show on the event detail page, but it should allow for the event admin to properly configure the online bits").**
  - On the organization's event page the overview shows the meeting itself: the video room or its waiting notice, a Join meeting button for a link, or, for an organizer of an event without one, Set up online meeting. The facts say how people join online, and an online-only event's room reads "None, online only".
  - An Online tab, shown to organizers until the event ends, sets one way to join online: no online meeting, Becomuna video (offered only where the organization has it and no connected-service meeting is attached) or a link to another video service (https only). Choosing one removes the other. With Becomuna video it holds the waiting room and the people in the meeting.
  - `useEventOnline` holds the event's link, video, people and commands for both; the personal calendar event page keeps its combined panels.
  - Web tests: 371 pass, including five new ones for the overview and the Online tab.

## Verification

- **Database scenarios.** These ran on a disposable Neon branch of `becomuna_v1`, inside the resource-grant scenario transaction, with forward 0168 to 0171 applied and everything rolled back. Every included scenario passed: native media provisioning, organization event video, enforcement, meeting participation, usage and appointment video.
  - The participation scenario covers member join, outsiders, the waiting room, a speaker, mute targets, removal (rejoin is refused even after admission is turned off), self-removal refused, attendance and audits.
  - The usage scenario covers span arithmetic, clipping and future spans, manager-only reads and writes, a stale revision, invalid caps, the reached refusal, warning, clearing, and four audits.
  - The appointment scenario covers access by owner, invitee and declined invitee, idempotent provisioning, presenter and participant joins, the early window, markers, removal, and an online day-ahead reminder.
- **API.** Typecheck and lint pass. Native media unit tests pass (7). REF-07E gains the waiting room, speaker, mute, removal and attendance; the usage cap refusing and then allowing the organizer; and appointment video with its calendar marker.
  - The REF integration tests run in CI and have not been run locally, because there is no local PostgreSQL.
- **Web.** Typecheck (apart from the unrelated Program Studio errors from an installed Brentwood that is older than the pin), lint and component tests pass: event video 6, usage 2, personal calendar 6. `brentwood:check` passes.
- **SDK.** Notification classification tests pass (15).
- **Contract.** OpenAPI and the SDK were regenerated; `sdk:check` is current.

## Remaining work

- **Recording.** Not built. LiveKit Egress uploads recordings itself, so each request must carry write credentials for the storage it uploads to, and the existing private file storage is keyed per asset and owned by the files module. This needs the owner to decide where recordings are stored and which credentials LiveKit receives.
- **Live captions.** Not built. They need a LiveKit agent deployed to the LiveKit Cloud project with a speech-to-text provider. That deployment is the owner's.
- **Shared Brentwood online meeting component.** Not started. It needs a Brentwood freeze-list change, stories, independent review and a promoted archive.
- **Application.** Applying to primary needs separate owner authorization. Enforcement in production needs the receipt worker configuration (see the enforcement entry).
- Nothing has yet been tried against the real LiveKit project.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Classroom Connect](../../../product/CLASSROOM-CONNECT.md)
