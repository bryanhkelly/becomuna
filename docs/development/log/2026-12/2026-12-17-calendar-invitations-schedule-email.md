# Calendar invitations, guardian rule and schedule email

## Meaningful changes

This is WS-CALENDAR follow-up work, committed directly to main by the product owner's direction. The owner decided three questions: learners and guardians are notified, but adult learners alone; Schedule email follows industry practice; reminder timing follows industry practice.

- **Migration `0120-calendar-invitations-and-schedule-email`.** It guards on the `0119-class-age-policy` ledger row. It was written as 0118 and renumbered after main allocated 0118 and 0119.
  - **Audience.** `calendar_person_is_adult` applies the 0103 rule (18 or older in the calendar's time zone; an unknown birth date or time zone is not adult). Class session notices reach active learners, plus guardians with attendance or enrollment authority only when the learner is not an adult.
  - **Schedule email.** Calendar and conference email is transactional, so it is on by default and sent unless the person opted out. The `conference` email preference rows became `schedule`. Other purposes still need an opt-in. The conference booking notice keeps its consent requirement.
  - **Reminders.** 1 day before (feed and email) and 1 hour before (feed only, no email). Each lead has a grace window, and a 1-day reminder is skipped once the event is less than 2 hours away. A reminder whose time had passed when the event was created or moved is not sent late. Published organization events are reminded too.
  - **Organization event invitees.** Organizers list, search, invite (at most 500) and remove invitees among people taking part in the operation, with audit rows. Invitees are notified when the event is published, or right away if it already is. They read it on My Calendar, seeing only their own participant row, answer it, and get change notices and reminders. Removing someone archives their notices and cancels pending reminders. Registered people whose prospect record names a person are also notified.
- **API.** `GET /api/v1/organization-events/invitee-candidates`, `GET /api/v1/organization-events/{eventId}/invitees`, and `PUT`/`DELETE /api/v1/organization-events/{eventId}/invitees/{personId}`. OpenAPI and SDK regenerated.
- **Worker.** `npm run calendar:reminders -w apps/api` runs the reminder pass through the communications worker role without an email provider. [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md) says to run it at least every 15 minutes.
- **SDK.** The notification vocabulary adds the `invited` change, the `organization_event` context and the reminder lead (`P1D`, `PT1H`). `defaultOnEmailPurposes` marks Schedule as on unless opted out.
- **Web.**
  - The event page has an Invitees panel with the person picker, response states and an invited/accepted count.
  - Notices for organization events open the event on My Calendar.
  - The Schedule email preference shows as on by default.

## Verification

- The schema compiles and matches the model. The numbered chain applied 0001 through 0120 on a fresh disposable database. A trial apply in a rolled-back transaction passed, and `calendar_notifications.sql` passed with the default-on and opt-out email, both reminder leads, the late-reminder skip, the adult rule, and the invitee publish, cancel and read rules.
- `launch-workflows.test.ts` (API integration) passed. It covers organizer search, invite, list and remove, refusal for a person outside the operation, and refusal of reads and invites by a learner. That run caught an ambiguous column in the remove command, which is fixed.
- `typecheck`, `lint`, `contracts:check`, `sdk:check` and `foundation:check` pass. Unit tests pass: SDK 68 of 68, web 210 of 210.
- Not done: the full scenario suite, browser runs, canonical CI.

## Remaining work

- Conferences, supervision and teaching on My Calendar, a revocable subscription feed, repeating events, and the server-side workspace calendar range read, all in progress.
- Brentwood reference calendar, event, conference and room families, in the Brentwood repository.
- Primary application of 0114 and 0120 needs separate owner authorization.

## References

- [Work specification](../../work/CALENDAR.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
