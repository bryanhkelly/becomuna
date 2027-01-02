# Events are live when created

The product owner invited a guest to a new event and no email came, because the event was still a draft: "why is it in draft? this is not standard behavior for any major platform".

## Meaningful changes

- Creating an organization event, or a repeating series, accepts `publish`. The event is then live in the transaction that creates it, so it shows on calendars and invitations go out when people are added. Repeating the request changes nothing more.
- The event form's button says Create event, and the event is live as soon as it is saved. The page adopts Brentwood `32c430e7`, which also brings the phone month calendar with icons and no titles.
- Without `publish` an event is still a draft, so existing callers keep working.

## Verification

- `platform-video.test.ts` creates a live event and a live weekly series, and repeats the series request.
- Brentwood run 53282348494 passed on `32c430e7`, and the adopted archive has the SHA-256 that run printed. `brentwood:check`, `brentwood:pages`, the web type check and the production build pass. The browser journeys were not run.

## Remaining work

- None.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
