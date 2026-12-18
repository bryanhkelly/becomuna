# Family calendar, office hours, busy times and meeting links

## Meaningful changes

WS-CALENDAR follow-up, committed directly to main by the product owner's direction ("make all of the recommended changes"). It follows `0135-calendar-closures-and-due-dates`.

- **Migration `0136-calendar-family-office-hours-and-links`.** Its wrapper guards the `0135-calendar-closures-and-due-dates` ledger row.
  - `my_calendar_range` adds the `family` source. `my_family_calendar` returns, for each learner the actor holds current guardian authority over and is a guardian for in the operation (`notification_guardians`), the learner's class sessions (attendance or enrollment scope) and due dates (gradebook scope). Titles start with the learner's name. `calendar_person_is_adult` excludes adult learners, as for notices.
  - `create_conference_slot_run`: weekly back-to-back slots at the same local time in the calendar's time zone, created through `create_conference_slot`, so the organizer, series state, calendar and capacity checks are unchanged. Slot and event ids are derived from the run, so replays are exact.
  - `personal_calendar_busy`: for up to 25 people and a window of up to 24 hours, the ids of those who own, accepted or tentatively accepted an entry, teach or study in a session, or have a booked conference in the window. The actor and each person must take part in the operation.
  - `calendar_event_links` (forward-owned, closed to `becomuna_app`): one https link of at most 500 characters per appointment or organization event. `set_my_calendar_event_link` allows only the organizer (the appointment's owner or the event's organizer); an empty link removes it. Audited. `my_calendar_event_link` reads it for the organizer and for participants who have not declined or registered attendees.
- **API.** Workspaces: `listMyCalendarBusy` (person ids comma-separated), `getMyCalendarMeetingLink`, `setMyCalendarMeetingLink`; the `listMyCalendar` source enum adds `family`. The feed lists family entries as free time. Conferences: `createConferenceSlotRun`.
- **Web.** My Calendar shows Family entries (filter option, link to Family). The new appointment page checks invitees' busy times and warns by name before adding. The appointment and organization event pages show a Meeting link panel with "Join meeting" and, for the organizer, a form to set or remove the link. The conferences page adds an Office hours form.
- **Test fix.** The 0135 closure check chose the first session's local day, which had already ended when the suite ran between 07:00 and 08:00 UTC. It now chooses the first future session.

## Verification

- The schema compiles and matches the model. The numbered chain applied through 0136 on a fresh disposable database (PostgreSQL 16).
- `organization-journeys.test.ts` passed. New checks: the organizer is busy at their appointment and an invitee who has not answered is not; a person outside the operation is never reported. An http link is refused (400); the organizer sets an https link and can edit; the invitee reads it, cannot edit and cannot remove it. A guardian with gradebook authority sees the learner's due date as a `family` entry, and does not once the learner is an adult.
- `reference-workflows.test.ts` passed with a new office-hours check: three 15-minute slots a week for two weeks give six slots, 15 minutes apart and a week apart; a replay returns the same slots and 27 weeks is refused.
- Unit tests: web 236, API 335 and SDK 71 pass. `typecheck`, `lint`, `contracts:check`, `sdk:check` and `foundation:check` pass.

## Remaining work

- 0136 was applied to primary on 2026-12-18 at 09:24 UTC (product-owner authorized; ledger checksums match the manifest). Release the API and web for the family source.
- The family view has no screen of its own beyond My Calendar entries.
- Busy times do not cover supervision duties or study groups.
- No browser regression was run for these screens.

## References

- [Work specification](../../work/CALENDAR.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
