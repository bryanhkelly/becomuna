# An emailed invitation is on the invited person's calendar

The product owner invited an address that belongs to another Becomuna account and asked why the event was not on that account's calendar. Migration `0320-guest-invitations-on-my-calendar`.

## Meaningful changes

- **On the calendar.** An event or appointment someone is invited to by email is on their own Becomuna calendar when the address is their verified email, whichever organization sent it. They can open it, use its meeting link and answer there. An answer from the email and one from the calendar are the same answer.
- Drafts and withdrawn invitations are not shown. The person sees no other guest, and the organizer does not learn that the address has an account.
- Joining Becomuna video is unchanged: guests still cannot.

## Verification

- `calendar_guests.sql` covers the calendar entry, its detail, the answer, the link, no hosted video, and an account that was not invited. The other calendar scenarios still pass.

The update was rehearsed on a duplicate of production, where the owner's own test event appeared with the answer given by email, and applied to primary on 2027-01-02 at 09:49:36 UTC. Its functions match the tested ones and the live API stayed ready.

## Remaining work

- Search does not list these events.
- Guests joined by a later change: [guests join Becomuna video](2027-01-02-guests-join-becomuna-video.md).

## References

- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
