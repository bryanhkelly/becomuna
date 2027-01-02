# Scheduling and calendar

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Expose authoritative occurrences, reservations, conferences and personal schedules.

## Actors

Learners, teachers, facilitators, registrars, guardians and event operators.

## Capabilities

Native Class events, rooms, calendar readbacks, conferences, personal and institutional calendar projections, meeting association. Field trips appear as calendar kind `field_trip`. The school-year studio lists years, terms and grading periods, creates a grading period through the catalog-authorized school command, and activates a year once every term has a grading period.

## Business rules

Do not double-book physical resources: the database refuses overlapping held or confirmed reservations of one space, and the reserve and reschedule commands report the conflict first. A calendar event has one class session and one interest event. Self-paced work has no fabricated live session. Creating an organization event or a repeating series with `publish` makes it live in the same transaction: it shows on calendars, and the people and guests invited to it are told at once. Without `publish` it is a draft until published; drafts are never registrable or shown on a calendar. A signed-in person registers for a published public event from its public page, and sees a published members event on their calendar so they can register there. Registration records the person as a registrant and writes the event's interest registration, so the event appears on their calendar, they receive its notices, and they can join its online meeting. Cancelling removes them from the calendar and cancels that registration. Invited events still use invitations. Organizers see registrants on the event. Organizers change events against an expected revision or expected current times, and cancelling releases the room. A new appointment or organization event cannot start in the past, and moving a start is refused when the new start is no longer ahead; an appointment whose start has already passed stays readable and can still be corrected or cancelled. The organizer of a personal appointment can add or remove an invitee after the appointment exists, up to 25 invitees. Reschedule with expected current timestamps and valid lifecycle. Personal and institutional calendars share presentation, not authority. Meeting association is not attendance. An organization event can have Becomuna-hosted online video (migration `0164-organization-event-video`, on the organization's activated hosted account, as a Class Session can): people who organize events in its operation add or remove it on a scheduled event that has not ended and join as presenters; invitees who have not declined and registered people of a published event join as participants from 15 minutes before it starts until it ends. On the organization's event page the meeting shows on the overview (the room, its waiting notice or a Join meeting button) and in the event's facts, and organizers set it up on the event's Online tab: one way to join online, Becomuna video or a link to another video service, never both, with the waiting room and the people in the meeting for Becomuna video. The person's own calendar event page shows it beside the meeting link. It takes the calendar event id and needs no workspace. Removing the video or cancelling the event also ends the room at LiveKit (migration `0168-native-media-enforcement`). Organizers also run the meeting (migration `0169-organization-event-meeting-participation`): they can keep a waiting room and let people in or decline them, make an attendee a speaker, mute or remove someone (removal ends their connection and keeps them out), see who waited and joined with their connected time, and mark a registration attended or a no-show. People of the organization join a published members event as participants. A video join is not event attendance; organizers record attendance. Organizers can record the meeting (migration `0174-native-meeting-recording`, registered, not applied to primary): only organizers start and stop it, with Record and Stop recording on the overview and the Online tab, while the room is open; everyone who may join sees that the meeting is being recorded, and joining or staying is consent. LiveKit records the room into the deployment's private recording storage (an R2 bucket's `recordings` folder); only organizers list and download recordings, through short-lived addresses, and files are deleted 90 days after they end. A recording still running is stopped when the video is removed, the event is cancelled or 30 minutes after it ends. Without recording storage configured, nobody can record. An appointment's owner can record its video the same way; invitees who have not declined see that it is being recorded. A recording is of the whole meeting or of the host only: the event's meeting host or the appointment's owner, with their camera, microphone and shared screen, and nobody else; the host must be in the meeting, and people are told that only the host is recorded. An organization event's meeting host is the organizer who created it unless organizers choose another person taking part in the operation (when creating the event through the API, or on its Online tab); the host runs the meeting like an organizer. A person's appointment can have Becomuna-hosted video too (migration `0171-native-media-recording-and-appointments`): its owner adds or removes it and presents, invitees who have not declined join from 15 minutes before it starts, and it is hosted and counted on the account of the organization the owner's calendar belongs to. Calendar lists mark entries with hosted video the person may join as "Online video"; the entry opens the page where they join.

### People of an operation

Invitee search, invitations, meeting hosts and members-only events share one rule for who belongs to an event's operation: someone with a program profile or enrollment there, or a current role on the operation, on a class or delivery within it, on a site linked to it, or on the organization that runs it. A network role does not count. Roles on classes, sites and the organization count once migration `0231-event-people-across-scopes` is on primary.

### Outside guests

The organizer of a personal appointment or an organization event can invite anyone by email address, whatever the event's purpose or visibility (migration `0197-calendar-guests`). Visibility decides only who can find or register for an event without an invitation.

- An address that belongs to someone the organizer may already invite by name invites that person. Any other address becomes a guest of that one event. A guest someone invites is not a person, a prospect or a contact, and has no account. Someone who signs up for a public event on its page without an account is a guest in the same way, and also a prospect of the organization, because they asked to come.
- Guests appear in the event's invitee list with an External tag, their answer and whether the email was delivered. Only organizers see them.
- A guest gets equivalent plain-text and neutral HTML email with the event's time in its own time zone, a calendar file and a response link. A signup confirmation is distinct from an invitation; cancelled or withdrawn invitations do not offer RSVP. The link shows that event only, with its meeting link, and accepts Accept, Maybe or Decline until the event ends. Opening it answers nothing. A calendar's own reply buttons do not reach Becomuna.
- When the address is the verified email of exactly one active account, the event is also on that person's own Becomuna calendar, where they see its details and meeting link and can answer (migration `0320-guest-invitations-on-my-calendar`). Signed in there, they may also join the event's or appointment's Becomuna video as a participant, until they decline or are removed, with the same hours and waiting room as anyone invited (migration `0321-guests-join-becomuna-video`). An address without an account opens no meeting. They see no other guest. The organizer is not told that the address has an account.
- An organization event's guests are emailed when it is published, or at once if it is already published. Later changes to the title or time, cancellation and removal are emailed too.
- Guests cannot join Becomuna-hosted video. A meeting link to another service works.
- Limits: 25 guests on a personal appointment, 100 on an organization event, 200 new guests a day for one organizer. A learner needs a verified adult birth date to invite guests to a personal appointment.
- Any guest can stop invitation email from every organizer. That address then shows as not delivered.
- Guests are invited to one event at a time, not to a whole series.

### Time zones

Every time is stored as a moment. The question is whose clock turns it into a day or a time of day, and there are four:

| What                                                                                                 | Whose clock decides                                                                                                              |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| A person's own calendar, Home, lists, messages and reminders to snooze                               | The reader's: their chosen zone, or their device's                                                                               |
| Another deadline, such as an assignment due date                                                     | A moment. Everyone sees the same moment on their own clock, and the person who sets it types it on theirs                        |
| An institution's day: attendance, the school office, exits, letters, closures, the date on a diploma | The site's when one site is selected; otherwise the program's, from its first current site; otherwise the organization's setting |
| A class session, conference or supervision duty                                                      | The site of its reserved room; without one room at one physical site, its calendar's zone                                        |
| When applications and class registration open and close                                              | The institution's, as for the school office. Everyone reads it with that zone named                                              |
| An organization event                                                                                | The zone its organizer chose                                                                                                     |
| Reporting periods, credential end dates and hosted video months                                      | UTC, for every organization                                                                                                      |

- When an event's clock differs from the reader's at that time, the screen shows the reader's time and then the time there, such as "8:00 PM – 10:00 PM" and "6:00 PM – 8:00 PM Denver time". The day is named when it differs. Two zones showing the same clock that day count as the same.
- A date with no time, such as a birth date or the first day of a term, never shifts.
- A closed day is the day where it was declared, whatever zone the reader is in.
- A time with no place named is on the reader's own clock. A form that takes another place's time says so.
- Repeating appointments and classes on consecutive days keep their clock time when daylight saving begins or ends, so the time between two of them can be 23 or 25 hours.
- A clock time that is skipped in spring is read as if the clocks had not changed yet, one hour later. A clock time that comes twice in autumn is the second one. Screens and the database agree on both.
- A person turns 18 for a program once their birthday has begun at every current site of it. Where no institution is known, such as at sign-up, it counts once the day has begun everywhere (migration `0299-institution-day-checks`).
- A program delivered in several regions has begun a day once any of its current sites has. Attendance for a day that has begun nowhere is refused, and nobody is counted as unmarked where it has not begun.

One helper per layer: `lib/calendar-time.ts` in the web application, and `operation_local_date`, `operation_latest_date`, `event_time_zone` and `workspace_time_zone` in the database (migration `0289-institution-time-zones`, registered, not applied to primary). The session says its workspace's zone as `workspace.timeZone`, and calendar reads say each entry's as `timezone`.

### Clashes when a class session is placed or moved

Staff who may schedule a class (`write_catalog` for it) are warned before a session is saved, whether it is new or moved:

- A teacher, facilitator or assistant of the class who is already teaching or booked at that time. The other class is named only to someone who may schedule it too; any other booking says only that the person is booked.
- A closure of the school that overlaps the session.

They may go ahead with the clashes they were shown, and each is recorded with who accepted it. A clash that appears in between stops the request. A room already reserved, and a session that overlaps another of the same class, are always refused. The check is the one appointments use for invitees (`calendar_person_bookings`, migration `0297-class-schedule-clashes`). The same staff may read the class's schedule; its roster has its own permission.

### The dates of a class

Staff who may schedule a class set up, move and cancel its dates on the Class dates tab of the class (migration `0304-class-dates`). A new class that meets starts without sessions.

- **Set up.** They choose a delivery plan of the course the class uses, or no plan, a first day, and one or more times for each weekday. The list stops when every planned session has a date, after a number of sessions, on a last day, or at the end of a chosen term. Each date gets the next planned session with its title, its lessons and, when no end is given, its planned length. Without a course plan, somebody chooses the number of sessions or the last day.
- **Look first.** Every date is shown before anything is saved: its planned session and lessons, booked teachers, closures, what holds the room, and whatever makes it impossible. Closed days start left out. Leaving a date out passes its planned session to the next one. The chosen dates are created together or not at all, as they were shown, and repeating the request creates nothing more.
- **In person or online.** An on-site class is in person and a live online class is online. In a blended class each time says which. Online sessions take no room. A facilitated class says neither.
- **Move the rest.** Chosen sessions that have not begun move to new days and times in their order, with their lessons, room and length. Everyone gets one notice for all of them.
- **Cancel the rest.** Chosen sessions that have not begun are cancelled together, and their room is free again. The lessons of the plan move along to the sessions that remain only when somebody asks for it, also after a closure. The order is shown first. A planned session that began or passed keeps its place, and one without a date left can be given a new one.
- Cancelling a session, one or several, asks first and says that it cannot be undone.
- **Limits.** 200 sessions and one year for one request. Each date keeps its clock time at the school when clocks change.

`class_session_plans` links a dated session to its delivery plan and planned session by their keys. The lessons of a session are its `session_activities`, as before. Because of them, a class cannot move to a newer course version once a session holds lessons.

Before somebody joins the staff of a class, they are checked against its sessions to come. Staff see which sessions the person is busy during, and may go ahead.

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

A program's registration windows are stored settings: nothing opens, closes or refuses a registration by them. A person who joins the staff of a class is not added to sessions that already have dates. The form that creates a class takes its times on the reader's clock and cannot name another. A course has a plan to choose only when it was imported from a curriculum package. Equipment cannot be booked. The use of rooms is not reported. `availability_windows` has no screen or API, and appointments have no waiting list. A public program page shows its dates on the reader's clock, since the public read does not name the program's zone.

Verify mixed online/physical schedules and bounded completeness; route optimization must preserve calendar sources. My Calendar and the workspace calendar remain separate reads: the account read is class sessions, community events, and personal appointments, which belong to the person and need no organization; the workspace read is learning, teaching, conferences, supervision, and facilitation for the selected workspace. Review [active development state](../development/STATE.json) before assigning work.
