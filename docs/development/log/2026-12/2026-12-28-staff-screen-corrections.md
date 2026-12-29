# Staff screen corrections

The owner directed these fixes on main after they were listed as follow-ups to room supervisors ("Make the fixes in main"). Starting revision `230d225e`.

## Meaningful changes

- A room supervision approval that ends within 30 days reads "Ends soon" on the person's record, and a manager can renew it there without withdrawing it.
- In the browser regression a manager approves the backup supervisor on their record, sees the warning and renews it. The backup then checks in for duty on that approval, so its eligibility is no longer seeded.
- Safety staff messages is now registered as `0241` after the owner placed the message inbox at 0240. People who hold only a safeguarding, health or support role are listed as staff in Messages; anyone with another staff role stays listed under that one.

## Verification

- The complete local browser regression passed with the new journey: 10 personas, 41 destinations, 194 checks. It ran on `230d225e` with these changes.
- `apps/web/tests/room-supervision.test.ts` covers the 30-day boundary, an approval with no end date, and a renewal that something blocks.
- The candidate's scenario fails on the current compiled schema and passes once the candidate is applied. The private message, room supervisor and safety role scenarios also pass with it applied.

## Remaining work

- Release registered `0241` after independent verification, then apply it to primary with the owner's separate authorization. Until then people with only a safety role are not listed in Messages.

## References

- [Classroom Connect](../../../product/CLASSROOM-CONNECT.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
