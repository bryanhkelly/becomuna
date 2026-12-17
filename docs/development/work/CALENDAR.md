# WS-CALENDAR: Complete calendaring and organization events

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md), the [scheduling and calendar domain](../../product/SCHEDULING-AND-CALENDAR.md) and inspect existing work before implementation.

## Outcome

One owner finishes calendaring across the existing reads and commands. The account calendar (My Calendar) and the workspace calendar stay separate reads that share presentation. Organization events become a complete capability: any authorized organizer creates, publishes, changes, cancels and runs an event. People register, join a waitlist and are recorded as attending through canonical APIs and Brentwood screens.

Organization events extend the existing `calendar_events` occurrence (kind `community_event`), `interest_events` and `interest_event_registrations` records. Recruitment events such as information sessions and open houses become one purpose of that record. This is not a separate events engine, a parallel registration model or a QA-only API. Tickets, fees and payments stay with WS-COMMERCE.

## Current state at main `6bf4ae8`

- My Calendar reads class sessions, community events and personal appointments on the server. The workspace calendar reads learning, teaching, conferences, supervision and facilitation by fanning out SDK reads in the browser.
- Personal appointments can be created, read and answered (migration 0073). There is no create screen and no edit, reschedule or cancel command.
- Conferences are complete through series, slots, bookings, notes and the conferences screen.
- Class sessions schedule, reschedule with expected times, cancel and reserve rooms. Room conflicts are checked inside commands. Slice 1 adds the database exclusion constraint on `resource_reservations` as candidate migration 0097.
- Slice 2 adds candidate migration 0098: organization events with purpose, visibility, draft/published state, capacity and a registration window, and organizer create, revise, reschedule, publish and cancel commands under `/api/v1/organization-events`. No function writes `interest_event_registrations` yet, so My Events only shows seeded rows; registration, waitlist and attendance are slice 3.
- The SDK has RFC 5545 export (`exportCalendar`, `exportClassCalendar`) with no web consumer.
- Web uses a local `CalendarAgenda` list. The pinned Brentwood artifact already exports `MonthCalendar`, `WeekCalendar`, `AgendaList`, `CalendarSourceFilter`, `TimeZoneField`, `RecurrenceFields` and `EventProfilePage`.
- Brentwood's reference app models the full event lifecycle (draft, published, capacity, waitlist promotion, attendance). Its SDK reconciliation registers no calendar, event, conference or room family.
- Migration `0095-calendar-event-child` is on main. Primary application needs separate owner authorization.

## Slices

1. **Physical resource invariant.** Add a database exclusion constraint so held or confirmed reservations of one space cannot overlap. Keep the command checks for clear errors. Prove concurrent reserve and reschedule rejection under the restricted runtime role.
2. **Organization event records and commands.** In the owning module, generalize event creation beyond Launch. The model needs:
   - Purpose (recruitment, community, organization) and visibility (public, organization members, invited).
   - Publication state (draft, published) separate from the occurrence's scheduled, cancelled or completed state. Drafts stay off every calendar read.
   - Optional site and space, with the reservation covered by slice 1.
   - Capacity and a registration window.

   Add commands to update, reschedule with expected current times, publish and cancel. Cancellation releases the reservation and keeps registrations as history.

3. **Registration, waitlist and attendance.**
   - A registration names a signed-in person directly, or a public registrant through the existing prospect.
   - Registrations are registered, waitlisted, cancelled, attended or no-show. Waitlist order is stable, and promotion happens in the same transaction as the cancellation or capacity change.
   - Replays are exact, and a reused identity with a different payload conflicts.
   - Organizers list registrations and record attendance. Registrants cancel their own registration.
   - The public registration path takes only published public events and is bounded and rate-limited like existing public website submissions.
   - `listMyEvents` reads person registrations as well as prospect registrations.
4. **Personal appointments.** Add edit, reschedule (expected current times) and cancel commands, and a create and edit screen. Participants read the changed or cancelled state.
5. **Brentwood screens and export.**
   - First extend Brentwood with the missing registration patterns: capacity and remaining places, waitlist position, an attendee list with states and a check-in control. Promote the approved artifact.
   - Replace the local `CalendarAgenda` with Brentwood month, week and agenda views on both calendars.
   - Add an organization events directory, the event editor, `EventProfilePage` and a public event page.
   - Wire an "Add to calendar" ICS download through the existing SDK export.
   - Register calendar, event, conference and room families in Brentwood SDK reconciliation.
6. **Notifications.** Through the existing communications module, send registration confirmations, waitlist promotions, reminders, and reschedule or cancellation notices for events, appointments and class sessions. Respect communication preferences. Do not add a separate notification path.

Later and separately assigned: a server-side workspace calendar range read, conferences and supervision on My Calendar, bounded repeating events materialized as occurrences, and a revocable subscription feed. Not in scope: two-way external calendar sync, tickets and payments, drag-and-drop.

## Dependencies and blocked actions

- WS-00 allocates migration numbers. Slices 1–4 each need an allocation; contract, fixture and test work proceeds without one.
- Brentwood `CALENDAR` acceptance governs the calendar views. Slice 5 adopts only approved exports.
- Primary application of 0095 and every new migration needs separate owner authorization.

## Acceptance

For each slice: persisted readback and audit through the generated SDK on a disposable database. Also prove:

- Organizer authorization and denial for other organizations, non-organizers and learners.
- Stale expected times are rejected.
- Exact replay works, and a conflicting replay is refused.
- Capacity is never exceeded under concurrent registration.
- Waitlist promotion order holds.
- Cancelled events release rooms.
- Drafts never appear in calendar reads.

Browser regression on the production build signs in synthetic personas to:

- Create, publish, register for, join the waitlist of, reschedule, cancel and record attendance for an organization event.
- Create, answer, reschedule and cancel a personal appointment.

Run scenarios SC-02-08 and SC-03-07. Both canonical CI jobs must pass on the same proposed revision. Record evidence in uniquely named log entries and update the capability and scenario registers.
