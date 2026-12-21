# Calendar: open details, create from a day, one Create event, and a calendar that loads

Product owner, 2026-12-20, with a screenshot of the calendar showing "The request could not be validated.": "why doent thet site offer the event rail to create", and "the right panel should have the ability to go to the detail page", and, of the menu of kinds under Create event, "i thought this was removed (to select different event types)".

## Meaningful changes

- **The calendar failed to load** for anyone who can manage organization events. It asked `/api/v1/organization-events` for 100 rows; the endpoint allows at most 99, so validation refused the read and the page showed only the error, with no calendar and no panel. Introduced on 2026-12-18 by `ac3bcee3`. Purchases, offering prices, curriculum listing proposals and student support asked for 100 the same way. All now ask for 99 (`9ae401cc`), and `apps/web/tests/page-limits.test.ts` checks every literal page size against its endpoint's maximum in the OpenAPI contract.
- **Open details.** The event panel ends with a labelled "Open details" button, pinned under the reply, for every entry with its own page. It replaces an unlabelled icon.
- **Create from a day.** In the month view, the empty part of a day offers "+ Create event", which opens the new appointment panel at 9:00 that day, as the week and day views already did from an empty hour. "Create event" in the header still opens the same panel.
- **One Create event.** "Create event" opens the create panel as a new appointment instead of a menu of kinds. Someone who may also create organization events or school dates chooses them with the panel's Type field; switching away from an appointment closes `/calendar/new` and opens the other form.
- **Brentwood.** Pinned to `9795981d`, built from Brentwood main after `0a9cd01b` and `4c17df90`.

## Verification

- Before the fix, the deployed API answered the calendar's organization events read with `limit: must be <= 99`, reproduced without signing in because validation runs before authentication.
- Web typecheck, `architecture:check`, `brentwood:check`, `brentwood:audit`, `brentwood:pages`, the web tests (328, with the new page size test, which fails when a limit of 100 is restored) and the production build pass.
- Brentwood: 22 Storybook interaction tests for the calendar and appointment stories, including `CreateFromDay`, and `test:package` pass at `0a9cd01b`.

## Remaining work

- The API on Render has not redeployed since before `fdcd894b`: the curriculum and site compliance routes answer 404. The calendar does not depend on them. Redeploy the API from main.

## References

- [Edit ended appointments](2026-12-20-edit-ended-appointments.md)
- [Page size test](../../../../apps/web/tests/page-limits.test.ts)
