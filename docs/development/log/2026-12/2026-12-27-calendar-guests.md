# Inviting people outside Becomuna to events

Date: 2026-12-27 UTC. Product owner directed: "Build simpler version".

## Meaningful changes

- Organizers invite anyone to a personal appointment or an organization event by typing an email address in the invitee box. There is no visibility rule. The operations are `listCalendarEventGuests`, `inviteCalendarEventGuest` and `removeCalendarEventGuest`.
- Guests answer from an emailed link without an account (`getPublicEventInvitation`, `answerPublicEventInvitation`) and can stop all invitation email (`stopEventInvitationEmail`).
- Migration `0197-calendar-guests` adds the guests, their email queue and the addresses that stopped email. It only adds, so it may be applied before the API release; the new operations fail without it.
- The communications worker sends guest email after notifications and summaries, with a calendar file attached.

## Decisions

- Guests are kept in their own table. They are not added to People or to prospects, because prospect lists hold people who gave consent to be contacted.
- The calendar file is published, not a scheduling request: a calendar's own reply button would write to a mailbox nobody reads.

## Verification

- Database: all scenarios, including the new `calendar_guests.sql`, passed on disposable PostgreSQL 16 (CI uses 18). A fresh install, a historical upgrade and the compiled schema match.
- API: the unit tests and every integration test file passed. New assertions cover inviting, the email and its calendar file, answering, refusal of other people, withdrawal and one-click stop, with a controlled email provider.
- Web: the unit tests passed. In a browser against a disposable database: inviting an address on an organization event, creating an appointment with a guest, the appointment page, and a guest answering and stopping email at phone width.
- Not done: the canonical `browser-regression`, and a real email through a provider.

## Remaining work

- `0197` was [applied to primary](2026-12-27-primary-0195-0197.md) later that day, ahead of the API and web release.
- Schedule the communications worker with an email provider and a notification sender. Until then guests are listed but receive no email.
- Becomuna-hosted video for guests, and inviting a guest to a whole series.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
