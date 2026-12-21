# Calendar: open details, create from a day, one Create event, multi-day events, and a calendar that loads

Product owner, 2026-12-20, with a screenshot of the calendar showing "The request could not be validated.": "why doent thet site offer the event rail to create", and "the right panel should have the ability to go to the detail page", and, of the menu of kinds under Create event, "i thought this was removed (to select different event types)". Then, of a test event spanning several days: "the test event covers multiple days but the design doesnt work", with a screenshot of one organization event shown three times on its first day; and, once each day showed its own copy, "its still wrong".

## Meaningful changes

- **The calendar failed to load** for anyone who can manage organization events. It asked `/api/v1/organization-events` for 100 rows; the endpoint allows at most 99, so validation refused the read and the page showed only the error, with no calendar and no panel. Introduced on 2026-12-18 by `ac3bcee3`. Purchases, offering prices, curriculum listing proposals and student support asked for 100 the same way. All now ask for 99 (`9ae401cc`), and `apps/web/tests/page-limits.test.ts` checks every literal page size against its endpoint's maximum in the OpenAPI contract.
- **Open details.** The event panel ends with a labelled "Open details" button, pinned under the reply, for every entry with its own page. It replaces an unlabelled icon.
- **Create from a day.** In the month view, the empty part of a day offers "+ Create event", which opens the new appointment panel at 9:00 that day, as the week and day views already did from an empty hour. "Create event" in the header still opens the same panel.
- **One Create event.** "Create event" opens the create panel as a new appointment instead of a menu of kinds. Someone who may also create organization events or school dates chooses them with the panel's Type field; switching away from an appointment closes `/calendar/new` and opens the other form.
- **Multi-day events.** An appointment or organization event that runs past the day it starts is one bar across the days it covers in the month grid (continued on the next week's row) and across the all-day row of the week and day views, with a time label naming both dates (`Dec 6, 2:09 PM – Dec 16, 2:09 PM`). Before, it showed only on its first day, and then, after the first attempt at this fix, as a separate chip on each day. The "Test" appointment from Dec 6 to Dec 16 belongs to another of the owner's accounts than the one signed in for the screenshot, so that calendar rightly does not show it. `apps/web/src/lib/calendar-span.ts` computes the last day in the event's time zone; an event ending at midnight ends the day before. The organization events read keeps an event that began before the visible range.
- **One copy of each event.** An organization event can come back from the organization's events read and from the workspace feed under different source prefixes. The calendar keeps the organization's copy, and an address naming the workspace copy opens it.
- **Creating an organization event saved it again on each click.** The three "test" events in the owner's screenshot are three records, created 14 and 5 seconds apart. After the first save, the panel asked to open the new event through the guarded navigation; the draft still counted as unsaved at that moment, so the guard held the navigation and the panel stayed open, and the accepted save had moved to a new idempotency key, so each further "Create" made another event. The panel now closes on acceptance and opens the event without the guard, as a new appointment already did, and the next "Create event" starts an empty draft. The registrar's browser regression still chose "Days with no classes" from the removed kind menu and had silently skipped since the single "Create event"; it now chooses it with the panel's Type field.
- **A cancelled organization event leaves the calendar.** The owner cancelled the two extra events and still saw them: the calendar listed cancelled organization events beside scheduled ones. It now leaves them out, from the organization's read and from the person's own calendar; the event page still shows the cancelled event. Cancelled appointments still stay on guests' calendars marked cancelled, as their cancel confirmation says.
- **Brentwood.** Pinned to `6c3c64a3`, built from Brentwood main after `6c110bb2`, `9795981d`, `0a9cd01b` and `4c17df90`. `ScheduleEntry` gains `endDate`.

## Verification

- Before the fix, the deployed API answered the calendar's organization events read with `limit: must be <= 99`, reproduced without signing in because validation runs before authentication.
- Web typecheck, `architecture:check`, `brentwood:check`, `brentwood:audit`, `brentwood:pages`, the web tests (328, with the new page size test, which fails when a limit of 100 is restored) and the production build pass.
- `apps/web/tests/calendar-span.test.ts` checks the span of the owner's appointment, a one-day organization event, midnight ends, and both addresses of an organization event; the existing scoped deep-link test still refuses another kind's address.
- Brentwood: the new `MultiDayEvent` story shows a three-day event on each of its days in the month and the week. 22 Storybook interaction tests for the calendar and appointment stories, including `CreateFromDay`, and `test:package` pass at `0a9cd01b`.

## Remaining work

- The API on Render has not redeployed since before `fdcd894b`: the curriculum and site compliance routes answer 404. The calendar does not depend on them. Redeploy the API from main.

## References

- [Edit ended appointments](2026-12-20-edit-ended-appointments.md)
- [Page size test](../../../../apps/web/tests/page-limits.test.ts)
