# WS-CALENDAR: Complete calendaring and organization events

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md), the [scheduling and calendar domain](../../product/SCHEDULING-AND-CALENDAR.md) and inspect existing work before implementation.

## Outcome

One owner finishes calendaring across the existing reads and commands. The account calendar (My Calendar) and the workspace calendar stay separate reads that share presentation. Organization events become a complete organizer capability: an authorized organizer creates, publishes, changes and cancels an event through canonical APIs and Brentwood screens.

Organization events extend the existing `calendar_events` occurrence (kind `community_event`) and `interest_events` record. Recruitment events such as information sessions and open houses become one purpose of that record. This is not a separate events engine or a QA-only API.

Event registration, waitlists and attendance are out of scope. Class registration, waitlists and session attendance already exist and belong to WS-REGISTRATION and WS-ATTENDANCE; they are tied to Class enrollment and do not fit events. If people need to answer an event, reuse the invite-and-respond participants that personal appointments already use (0073) rather than adding a registration model. Tickets, fees and payments stay with WS-COMMERCE.

## Current state at main `6bf4ae8`

- My Calendar reads class sessions, community events and personal appointments on the server. The workspace calendar reads learning, teaching, conferences, supervision and facilitation by fanning out SDK reads in the browser.
- Personal appointments can be created, read and answered (migration 0073). There is no create screen and no edit, reschedule or cancel command.
- Conferences are complete through series, slots, bookings, notes and the conferences screen.
- Class sessions schedule, reschedule with expected times, cancel and reserve rooms. Room conflicts are checked inside commands. Slice 1 adds the database exclusion constraint on `resource_reservations` as migration 0100.
- Slice 2 adds migration 0101: organization events with purpose, visibility and draft/published state, and organizer create, revise, reschedule, publish and cancel commands under `/api/v1/organization-events`. Migration 0186 adds signed-in registration for published public and members events, writes the matching interest-event registration, and lists registrants for organizers. Invited events still use invitations.
- The SDK has RFC 5545 export. `exportCalendar` backs the "Add to calendar" downloads, and `exportClassCalendar` backs "Add schedule to calendar" in the learner and staff class workspaces (December 20).
- My Calendar uses Brentwood `MonthCalendar` and `AgendaList`, and the workspace calendar uses `AgendaList`; the local `CalendarAgenda` is removed. The pinned Brentwood artifact already exports `MonthCalendar`, `WeekCalendar`, `AgendaList`, `CalendarSourceFilter`, `TimeZoneField`, `RecurrenceFields` and `EventProfilePage`.
- Brentwood's reference app models an event lifecycle that also includes capacity, waitlist and attendance; only the organizer lifecycle is in scope here. Its SDK reconciliation registers no calendar, event, conference or room family.
- Migration `0095-calendar-event-child` is on main and, as of the December 17 coordination reset, on primary. Calendar migrations 0109, 0114, 0120 and 0127 are also on primary (ledger readback, December 18).

## Slices

1. **Physical resource invariant.** Add a database exclusion constraint so held or confirmed reservations of one space cannot overlap. Keep the command checks for clear errors. Prove concurrent reserve and reschedule rejection under the restricted runtime role.
2. **Organization event records and commands.** In the owning module, generalize event creation beyond Launch. The model needs:
   - Purpose (recruitment, community, organization) and visibility (public, organization members, invited).
   - Publication state (draft, published) separate from the occurrence's scheduled, cancelled or completed state. Drafts stay off every calendar read.
   - Optional site and space, with the reservation covered by slice 1.

   Add commands to update, reschedule with expected current times, publish and cancel. Cancellation releases the reservation.

3. **Withdrawn.** Event registration, waitlist and attendance are out of scope (see Outcome).
4. **Personal appointments.** Add edit, reschedule (expected current times) and cancel commands, and a create and edit screen. Participants read the changed or cancelled state. Migration `0102-personal-calendar-changes`, the `changeMyCalendarEvent` and `cancelMyCalendarEvent` operations and the screens are on main. Invitee selection on the create screen is on main through `searchMyCalendarInvitees` (migration `0109-calendar-lookups`).
5. **Brentwood screens and export.**
   - Replace the local `CalendarAgenda` with Brentwood month, week and agenda views on both calendars.
   - Add an organization events directory, the event editor, `EventProfilePage` and a public event page.
   - Wire an "Add to calendar" ICS download through the existing SDK export.
   - Done on main: My Calendar month view and agenda, the workspace calendar agenda, the Events directory with draft creation, and the event page on `EventProfilePage` with publish, edit, reschedule and cancel. Also done: migration `0105-public-organization-events` with `listPublicWebsiteEvents` and `getPublicWebsiteEvent`, an "Upcoming events" panel and a public event page on published websites, and "Add to calendar" downloads through the SDK `exportCalendar` on public events, organizer event pages, appointments and My Calendar months. Also done: a My Calendar week view (Brentwood `WeekCalendar` time grid, week download) and room choice on the event page through `listOrganizationEventRooms` (migration `0109-calendar-lookups`), which lists the operation's active rooms with availability for the event's times. SDK reconciliation (December 17, Brentwood `reference:sdk --require-production` against Becomuna main): every calendar operation in the Organization, Workspaces and Launch tags has a direct production SDK call. The Brentwood reference application binds none of them; registering reference calendar, event, conference and room families is Brentwood-owned work in that repository.
   - Register calendar, event, conference and room families in Brentwood SDK reconciliation.
6. **Notifications.** Through the existing communications module, send reminders and reschedule or cancellation notices for events, appointments and class sessions. Respect communication preferences. Do not add a separate notification path.
   - Done on main: migration `0114-calendar-notifications`. Reschedules and cancellations of appointments and class sessions notify participants who have not declined, active learners and their guardians with attendance authority, except the actor who made the change, and archive stale notices. The communications worker issues one reminder per recipient and start time in the 24 hours before. Email follows the Schedule preference. The SDK vocabulary registers `calendar_change` and `calendar_reminder`, and the feed links to the appointment or class.
   - Done on main: migration `0120-calendar-invitations-and-schedule-email`, by product-owner decision.
     - Audience: learners are notified. Guardians are notified only for minors and for learners with no recorded birth date. Adult learners (18 or older in the calendar's time zone, the 0103 rule) are notified alone.
     - Calendar email is on by default and sent unless the person opts out. 0120 did this through a `schedule` choice; `0122-notification-channel-policy` then classed calendar changes and reminders as `action_required`, so calendar email now follows the "Needs your attention" (`alerts`) choice under the [notification channel standard](../../engineering/NOTIFICATION-CHANNEL-STANDARD.md).
     - Reminders go 1 day before (feed and email) and 1 hour before (feed only). A reminder whose time had already passed when the event was created or moved is not sent late. `npm run calendar:reminders -w apps/api` runs the pass without an email provider.
     - Organization events have an invitee list. Organizers search people taking part in the operation, then invite and remove them. Invitees are notified when the event is published or, if it is already published, when they are invited. They see the event on My Calendar, answer it, and get its change notices and reminders. Registered people whose prospect record names a person are also notified.

- Done on main: migration `0127-calendar-sources-and-feeds`.
  - My Calendar adds the person's own teaching (class sessions of classes they are assigned to at the session start), conferences (slots with a live booking they organize, booked, or are the learner of) and supervision duties (blocks they are assigned to and not released from). Each opens its workspace screen.
  - A private subscription feed (`calendar_feeds`): the person creates one secret address (shown once, stored only as its SHA-256), creates a new one to replace it, or turns it off. Calendar apps read it anonymously as iCalendar, covering 30 days back to 180 days ahead, with a one-hour refresh hint. It discloses titles, times, state, activity type and organization names only.

- Done on main: migration `0129-calendar-series-and-workspace-range` (product-owner directed December 17; applied to primary December 18).
  - Repeating appointments. A person creates a daily, weekly or monthly series (every 1 to 12 units, 2 to 52 appointments, no later than two years after the first). Each appointment is an ordinary dated appointment with the same invitees, so invitations, answers, changes, reminders, feeds and downloads work unchanged. The local wall-clock time is kept across daylight-saving changes, and a monthly series on the 29th to 31st falls on the month's last day when the month is shorter. Replaying the same request returns the same appointments; a different request under the same series id is refused. The organizer can cancel one appointment or "this and following" (every later scheduled appointment that has not ended). Series facts (`getMyCalendarEventSeries`) are visible to participants. There is no RRULE in the data: each appointment is a row, and the feed and downloads list each one.
  - Workspace calendar range read (`listWorkspaceCalendar`). One server read returns the actor's class sessions (learning before teaching before facilitation, one row per session), conferences and supervision duties in one operation for a range of up to 186 days. The workspace calendar page uses it: "Upcoming" is now to 92 days ahead and "Past and upcoming" adds the previous 92 days. The SDK `loadPersonalCalendar` now makes this one paged read instead of a read per source and per class.
- Done on main: migration `0135-calendar-closures-and-due-dates` (product-owner directed December 18; applied to primary December 18, owner authorized).
  - Academic years, terms and grading periods already existed (SIS, `createAcademicYear`, `createAcademicTerm`, `createGradingPeriod`) without a read or a screen. `listSchoolCalendar` reads them with closures, and the School calendar page shows them and adds years, terms and closures.
  - Closure days (`declareSchoolClosure`, `withdrawSchoolClosure`): catalog managers name a day or up to 31 days with no classes. Each class session in the operation that starts in it and has not begun is cancelled the same way as a single cancellation, so rooms are released and learners and guardians get the cancellation notice. The closure appears all day on the calendars of everyone taking part in the operation. Withdrawing removes it; cancelled sessions stay cancelled.
  - Due dates: published assignments with a due date issued to the person's current class enrollment appear on My Calendar, the workspace calendar and the subscription feed (an instant with no end, shown as free time). The communications worker issues one reminder a day before, classed action required, so email follows the alerts choice.
- Done on main: migration `0136-calendar-family-office-hours-and-links` (product-owner directed December 18; applied to primary December 18, owner authorized).
  - Family view: a guardian's My Calendar shows each child's class sessions (attendance or enrollment authority) and due dates (gradebook authority) as `family` entries titled with the child's name, under the same guardian rule as notices (current authority, guardian role in the operation). Never for a learner who is an adult on that date. Shown as free time in the feed.
  - Office hours (`createConferenceSlotRun`): the organizer of a conference series creates back-to-back slots (5 to 240 minutes, 1 to 12 a week) at the same local time each week for up to 26 weeks, in the calendar's time zone. Each slot is an ordinary conference slot; replays return the same slots.
  - Busy times (`listMyCalendarBusy`): which of up to 25 people taking part in the operation have something scheduled in a window of up to 24 hours, with no details. The new appointment page warns by name and adds the appointment when submitted again.
  - Meeting links (`getMyCalendarMeetingLink`, `setMyCalendarMeetingLink`): one https link per appointment or organization event, set by its organizer, with "Join meeting" for participants. Links stay out of feeds and downloads.
- Done on main: migration `0137-calendar-event-series-edits` (product-owner directed December 18; applied to primary December 18, owner authorized).
  - Repeating organization events (`createOrganizationEventSeries`): daily, weekly or monthly, 2 to 52 events within two years, on the 0129 series tables. Each event is an ordinary draft that is published, invited, changed and cancelled on its own; replays return the same events.
  - This and following: an appointment series (`changeMyCalendarSeriesFrom`) or organization event series (`changeOrganizationEventSeriesFrom`) changes title, time and length (and, for events, description) from one occurrence on. Each later scheduled occurrence keeps its place in the pattern at the new local time. Organization event series also cancel from one on (`cancelOrganizationEventSeriesFrom`) and show series facts (`getOrganizationEventSeries`).
  - The browser regression covers My Calendar filters, the new appointment form and declaring a closure on the School calendar.
- Done on main: migration `0155-person-appointments` (product-owner directed December 20; applied to primary December 20, owner authorized).
  - A personal appointment belongs to the person who makes it and needs no organization or operation. It can be related to an organization, program or class the person takes part in (`listMyCalendarRelations`). The relation is a label for its participants and gives nobody else access.
  - Invitees are people the person shares an active operation with, organization-level staff of an organization they are also staff in, and people whose directory they read. Sharing an organization as a learner or guardian is not enough.
  - Appointments made in an operation before this keep it. The commands still accept `operationId` for clients loaded before the release; it is deprecated.
- Migration `0197-calendar-guests` (product-owner directed December 27; applied to primary that day): people without an account are invited to any event or appointment by email address, answer from the emailed link and appear in the invitee list as External. See [outside guests](../../product/SCHEDULING-AND-CALENDAR.md#outside-guests).

Not in scope: event registration, waitlist and attendance, two-way external calendar sync, tickets and payments, drag-and-drop.

## First-class invitations (P0, product owner dispatch 2027-01-02)

Extend the existing calendar event, participant, guest and communications
owners. Do not add an alternative event engine, external scheduling store,
email worker or website catalog. Scope includes signed-in invitees and
guests, not compulsory enrollment or attendance by accepting an event.

1. **Scheduling protocol.** Preserve the occurrence UID across feeds, files,
   email and website readbacks. Persist a monotonic event scheduling revision
   independently of recipient delivery sequence and retry attempts. Generate
   RFC 5545/5546/6047 REQUEST and CANCEL for invitations; receive REPLY from
   native calendar clients. PUBLISH remains for passive feeds and manual
   downloads. Do not place private response tokens in portable calendar files.
2. **Unified invitation lifecycle.** Map member participants and external
   guests to one invitation intent and recipient identity without merging
   registration, reservations, attendance or email delivery into RSVP.
   Deduplicate known verified addresses without disclosing account existence.
   Resolve and authorize each recipient when queuing and dispatching.
3. **Inbound replies.** Use the existing provider abstraction and a
   reply-capable verified platform organizer mailbox. Authenticate the inbound
   provider event and independently verify the sending attendee before
   accepting a bounded scheduling payload. Match its UID, organizer,
   participant and current revision under a database transaction. Reject
   spoofed, stale, removed, cancelled and cross-tenant replies; replay is a
   no-op; persist and audit changes through the same participant command as
   web responses. Unauthenticated email cannot change an RSVP.
4. **Delivery policy.** Publish, materially revise, cancel and remove with one
   message per affected recipient and event revision. Title, time, location,
   joining instructions and event status are material changes; avoid duplicate
   generic in-app notification email for invitations already dispatched
   natively. Preserve necessary notifications, preferences, suppression,
   rate limits, delivery receipts, coalescing and exact retry content.
   Registered attendees receive confirmations instead of invitations.
5. **Acceptance.** Require raw delivered MIME with matching scheduling
   method; native reply, reschedule and cancellation in Outlook, Gmail and
   Apple Calendar; signed-in and guest web RSVP with readback; repeated,
   concurrent, stale, spoofed and unauthorized deliveries and replies; same
   event identity on published website, personal calendar, email, and feed.
   Include actual authorized test inboxes in the release evidence.

First slice: shared API occurrence UID, token-free portable calendar file,
bounded single-occurrence REQUEST/CANCEL writer and REPLY parser. The
scheduling codec is not registered for dispatch or inbound messages until
the database command, provider identity and verified MIME delivery exist.
Organizer downloads prefer the calendar occurrence ID already present in the
organization event projection. The public website projection still needs its
calendar occurrence ID exposed through the authorized public contract.
No production migration or new API contract in this slice. The existing
guest web response remains the working fallback.

Second slice: neutral, accessible text and HTML email in the existing guest
dispatch path; clear, distinct signup, invitation, update and cancellation
instructions. The native renderer takes an explicit immutable authorized
scheduling snapshot (not the delivery attempt sequence). A provider-independent
reply handler requires an authenticated configured provider account, a verified
sender mailbox and matching envelope recipient, organizer and attendee before
calling an atomic persistence boundary. That boundary remains unregistered:
its canonical database command, revision, deduplication and actual provider
sender authentication must be implemented before activation. Persist a rendering
version in the future delivery snapshot to prevent cross-release retry content
drift. Verify the actual delivered MIME before enabling native buttons.

Third slice: the existing Resend exact-byte webhook authenticator also
identifies a single candidate text/calendar attachment for the configured
mailbox. Provider metadata is not proof of attendee identity or SMTP envelope
routing. REPLY requires a valid UTC DTSTAMP and carries both the client-authored
reply time and authenticated receipt time to the future atomic command;
implausibly future client timestamps are ignored. No inbound endpoint is
registered. The receiving adapter must retrieve and bound the attachment and
verify sender and envelope identity before calling the response boundary.

Institutional identity, sender branding and branded email templates are deferred
to the website-template updates per product-owner direction; neutral functional
email and public occurrence identity remain in scope.

## Dependencies and blocked actions

- WS-00 allocates migration numbers. Slices 1, 2 and 4 each need an allocation; contract, fixture and test work proceeds without one.
- Brentwood `CALENDAR` acceptance governs the calendar views. Slice 5 adopts only approved exports.
- Primary application of 0095 and every new migration needs separate owner authorization.

## Acceptance

For each slice: persisted readback and audit through the generated SDK on a disposable database. Also prove:

- Organizer authorization and denial for other organizations, non-organizers and learners.
- Stale expected times are rejected.
- Exact replay works, and a conflicting replay is refused.
- Cancelled events release rooms.
- Drafts never appear in calendar reads.

Browser regression on the production build signs in synthetic personas to:

- Create, publish, reschedule and cancel an organization event.
- Create, answer, reschedule and cancel a personal appointment.

Run scenarios SC-02-08 and SC-03-07. Both canonical CI jobs must pass on the same proposed revision. Record evidence in uniquely named log entries and update the capability and scenario registers.
