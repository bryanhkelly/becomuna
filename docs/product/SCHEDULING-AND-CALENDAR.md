# Scheduling and calendar

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Expose authoritative occurrences, reservations, conferences and personal schedules.

## Actors

Learners, teachers, facilitators, registrars, guardians and event operators.

## Capabilities

Native Class events, rooms, calendar readbacks, conferences, personal and institutional calendar projections, meeting association. Field trips appear as calendar kind `field_trip`. The school-year studio lists years, terms and grading periods, creates a grading period through the catalog-authorized school command, and activates a year once every term has a grading period.

## Business rules

Do not double-book physical resources: the database refuses overlapping held or confirmed reservations of one space, and the reserve and reschedule commands report the conflict first. A calendar event has one class session and one interest event. Self-paced work has no fabricated live session. An organization event is a draft until published; drafts are never registrable or shown on a calendar. A signed-in person registers for a published public event from its public page, and sees a published members event on their calendar so they can register there. Registration records the person as a registrant and writes the event's interest registration, so the event appears on their calendar, they receive its notices, and they can join its online meeting. Cancelling removes them from the calendar and cancels that registration. Invited events still use invitations. Organizers see registrants on the event. Organizers change events against an expected revision or expected current times, and cancelling releases the room. A new appointment or organization event cannot start in the past, and moving a start is refused when the new start is no longer ahead; an appointment whose start has already passed stays readable and can still be corrected or cancelled. The organizer of a personal appointment can add or remove an invitee after the appointment exists, up to 25 invitees. Reschedule with expected current timestamps and valid lifecycle. Personal and institutional calendars share presentation, not authority. Meeting association is not attendance. An organization event can have Becomuna-hosted online video (migration `0164-organization-event-video`, on the organization's activated hosted account, as a Class Session can): people who organize events in its operation add or remove it on a scheduled event that has not ended and join as presenters; invitees who have not declined and registered people of a published event join as participants from 15 minutes before it starts until it ends. On the organization's event page the meeting shows on the overview (the room, its waiting notice or a Join meeting button) and in the event's facts, and organizers set it up on the event's Online tab: one way to join online, Becomuna video or a link to another video service, never both, with the waiting room and the people in the meeting for Becomuna video. The person's own calendar event page shows it beside the meeting link. It takes the calendar event id and needs no workspace. Removing the video or cancelling the event also ends the room at LiveKit (migration `0168-native-media-enforcement`). Organizers also run the meeting (migration `0169-organization-event-meeting-participation`): they can keep a waiting room and let people in or decline them, make an attendee a speaker, mute or remove someone (removal ends their connection and keeps them out), see who waited and joined with their connected time, and mark a registration attended or a no-show. People of the organization join a published members event as participants. A video join is not event attendance; organizers record attendance. Organizers can record the meeting (migration `0174-native-meeting-recording`, registered, not applied to primary): only organizers start and stop it, with Record and Stop recording on the overview and the Online tab, while the room is open; everyone who may join sees that the meeting is being recorded, and joining or staying is consent. LiveKit records the room into the deployment's private recording storage (an R2 bucket's `recordings` folder); only organizers list and download recordings, through short-lived addresses, and files are deleted 90 days after they end. A recording still running is stopped when the video is removed, the event is cancelled or 30 minutes after it ends. Without recording storage configured, nobody can record. An appointment's owner can record its video the same way; invitees who have not declined see that it is being recorded. A recording is of the whole meeting or of the host only: the event's meeting host or the appointment's owner, with their camera, microphone and shared screen, and nobody else; the host must be in the meeting, and people are told that only the host is recorded. An organization event's meeting host is the organizer who created it unless organizers choose another person taking part in the operation (when creating the event through the API, or on its Online tab); the host runs the meeting like an organizer. A person's appointment can have Becomuna-hosted video too (migration `0171-native-media-recording-and-appointments`): its owner adds or removes it and presents, invitees who have not declined join from 15 minutes before it starts, and it is hosted and counted on the account of the organization the owner's calendar belongs to. Calendar lists mark entries with hosted video the person may join as "Online video"; the entry opens the page where they join.

### People of an operation

Invitee search, invitations, meeting hosts and members-only events share one rule for who belongs to an event's operation: someone with a program profile or enrollment there, or a current role on the operation, on a class or delivery within it, on a site linked to it, or on the organization that runs it. A network role does not count. Roles on classes, sites and the organization count once candidate migration `0231-event-people-across-scopes` is on primary.

### Outside guests

The organizer of a personal appointment or an organization event can invite anyone by email address, whatever the event's purpose or visibility (migration `0197-calendar-guests`). Visibility decides only who can find or register for an event without an invitation.

- An address that belongs to someone the organizer may already invite by name invites that person. Any other address becomes a guest of that one event. A guest is not a person, a prospect or a contact, and has no account.
- Guests appear in the event's invitee list with an External tag, their answer and whether the email was delivered. Only organizers see them.
- A guest gets an email with the event's time in its own time zone, a calendar file and a link. The link shows that event only, with its meeting link, and accepts Accept, Maybe or Decline until the event ends. Opening it answers nothing. A calendar's own reply buttons do not reach Becomuna.
- An organization event's guests are emailed when it is published, or at once if it is already published. Later changes to the title or time, cancellation and removal are emailed too.
- Guests cannot join Becomuna-hosted video. A meeting link to another service works.
- Limits: 25 guests on a personal appointment, 100 on an organization event, 200 new guests a day for one organizer. A learner needs a verified adult birth date to invite guests to a personal appointment.
- Any guest can stop invitation email from every organizer. That address then shows as not delivered.
- Guests are invited to one event at a time, not to a whole series.

## Lifecycle

Schedule, reserve, reschedule or cancel; create/run conference or meeting association; independently read back.

## Authorization

Scoped calendar/resource grants and personal or named-dependent access. Event video: `organization_event_authorized` for the event's operation manages and presents; anyone else outside the event's invitees and registrants gets not found. Outside guests: the event's organizer manages them; the emailed token reads and answers one invitation.

## Dependencies

Instruction, SIS, launch and shared resource services.

## Implementation

- [instruction module](../../apps/api/src/modules/instruction)
- [conferences module](../../apps/api/src/modules/conferences)
- [resources module](../../apps/api/src/modules/resources)
- [workspaces module](../../apps/api/src/modules/workspaces)
- [organization module](../../apps/api/src/modules/organization) for organization events
- [resources module: organization event video](../../apps/api/src/modules/resources/organization-event-video.ts)
- [WS-03 detailed consumer contract](../api/workstreams/ws-03/consumer-contract.md)
- [WS-05 detailed consumer contract](../api/workstreams/ws-05/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [instruction-delivery integration scenarios](../../apps/api/tests/integration/instruction-delivery.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Verify mixed online/physical schedules and bounded completeness; route optimization must preserve calendar sources. My Calendar and the workspace calendar remain separate reads: the account read is class sessions, community events, and personal appointments, which belong to the person and need no organization; the workspace read is learning, teaching, conferences, supervision, and facilitation for the selected workspace. Review [active development state](../development/STATE.json) before assigning work.
