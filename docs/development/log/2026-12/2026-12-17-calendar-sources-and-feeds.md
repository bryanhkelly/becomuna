# My Calendar sources and subscription feeds

## Meaningful changes

This is WS-CALENDAR follow-up work, committed directly to main by the product owner's direction ("do the deferred as well").

- **Migration `0125-calendar-sources-and-feeds`.** It was written as 0121 and moved to 0125 by owner direction after main allocated 0121 to 0123 and 0124 was allocated to other work. Its wrapper guards the 0124 ledger row once 0124 is on main.
  - `my_calendar_range` adds three sources:
    - `teaching`: class sessions of classes the person is assigned to at the session start. The source id is the class.
    - `conference`: slots with a booked, completed or no-show booking that the person organizes, booked, or is the learner of. The source id is the series. Unbooked slots stay off.
    - `supervision`: blocks the person is assigned to and not released from. The source id is the block.
  - `calendar_feeds` holds at most one active feed per person (partial unique index), storing only the SHA-256 of a 256-bit token.
    - `replace_my_calendar_feed` revokes any earlier feed and creates a new one.
    - `revoke_my_calendar_feed` turns it off.
    - Both write audit rows.
  - `calendar_feed_events(digest)` is the anonymous read. Unknown, replaced and revoked feeds raise not found. It reads the owner's calendar from 30 days back to 180 days ahead, with at most 1000 occurrences, by running `my_calendar_range` with the owner as actor for that call only, and then restores the previous actor.
- **API (Workspaces).** `getMyCalendarFeed`, `createMyCalendarFeed` (returns the secret path once), `revokeMyCalendarFeed`, and the public `readCalendarFeed` (`GET /api/v1/public/calendar-feeds/{token}`), which serves `text/calendar`.
  - The feed document is RFC 5545 with `METHOD:PUBLISH`, a one-hour `REFRESH-INTERVAL` and `X-PUBLISHED-TTL`, one-line escaped and folded text, and categories by activity. It has no attendees, rooms or links.
  - The `listMyCalendar` source enum adds `teaching`, `conference` and `supervision`.
  - BIZ-01 Scheduling registers the public access evidence.
- **Web.**
  - My Calendar labels, filters and links the new sources: teaching opens the class, conferences open Conferences, and supervision opens Teaching.
  - The summary and omission copy say what My Calendar now covers.
  - A "Subscribe in another calendar" panel creates, replaces and turns off the private address, which is shown once with a copy action.

## Verification

- The schema compiles and matches the model (`calendar_feeds` is forward-owned). The numbered chain applied through 0121 (as numbered then) on a disposable database.
- In a rolled-back transaction on the API fixture database, the teacher sees teaching, an organized booked conference and a supervision duty; the learner sees the booked conference; an unrelated person sees neither; the feed read returns the owner's calendar and leaves no actor set.
- `launch-workflows.test.ts` (API integration) passed:
  - feed creation;
  - the anonymous `text/calendar` read;
  - a guessed token returns 404;
  - the replaced and revoked feeds return 404.
- `typecheck`, `lint`, `contracts:check`, `sdk:check` and `foundation:check` pass. Unit tests pass: API 333 of 333 (with the new feed writer test), SDK 68 of 68, web 211 of 211.
- Not done: the full scenario suite, browser runs, a real calendar app subscription, canonical CI.

## Remaining work

- Repeating events and the server-side workspace calendar range read are in progress.
- Brentwood reference calendar families, in the Brentwood repository.
- Primary application of 0114, 0120, 0122 and 0125 needs separate owner authorization.

## References

- [Work specification](../../work/CALENDAR.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
