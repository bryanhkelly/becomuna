# A guest invited by email joins the Becomuna video

The product owner wants to test LiveKit from two accounts at once, the organizer's and an invited one from outside the organization. Migration `0321-guests-join-becomuna-video`.

## Meaningful changes

- Someone invited at the verified email of their Becomuna account may join that event's or appointment's Becomuna video while signed in. They join as a participant, from 15 minutes before the start, after the waiting room when there is one. Declining, being removed from the guest list, or being refused by the organizer ends it.
- An address without an account still opens no meeting.

## Verification

- `calendar_guests.sql` covers the guest, someone not invited, a guest who declined and the private lookup. The event, appointment, recording and participation scenarios and `platform-video.test.ts` still pass.

Rehearsed on a duplicate of production and applied to primary on 2027-01-02 at 09:57:54 UTC; the functions match the tested ones, and the owner's invited account may join the owner's test event.

## Remaining work

- No real meeting with two accounts has been observed yet.
- Joining by name without an account waits for the product owner.

## References

- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
