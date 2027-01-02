# Events are live when created

The product owner invited a guest to a new event and no email came, because the event was still a draft: "why is it in draft? this is not standard behavior for any major platform".

## Meaningful changes

- Creating an organization event, or a repeating series, accepts `publish`. The event is then live in the transaction that creates it, so it shows on calendars and invitations go out when people are added. Repeating the request changes nothing more.
- Without `publish` an event is still a draft, so existing callers keep working.

## Verification

- `platform-video.test.ts` creates a live event and a live weekly series, and repeats the series request.

## Remaining work

- The create form asks for this once its button no longer says "Create draft"; that wording is in Brentwood.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
