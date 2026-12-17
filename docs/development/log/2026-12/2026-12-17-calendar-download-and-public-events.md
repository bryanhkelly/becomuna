# Calendar downloads and public event pages

## Meaningful changes

This is WS-CALENDAR slice 5, part two, committed directly to main by the product owner's direction.

- **Migration `0114-public-organization-events`.** It adds functions only and guards on the `0108-product-activity` ledger row.
  - `public_website_events` lists upcoming events, soonest first, up to 48.
  - `public_website_event` reads one event, including a cancelled one, so shared links explain what happened.
  - Both disclose only events that are published, public, and scheduled or cancelled, and that belong to an operation a published website represents. The binding rule is the same one the public offerings read uses.
  - The reads disclose the title, description, kind, times, time zone and site name. They never disclose the organizer, room, reservation or attendees. Drafts and member or invited events never appear.
- **API.** The Launch module adds the public operations `listPublicWebsiteEvents` (GET `/api/v1/public/websites/{hostname}/events`) and `getPublicWebsiteEvent` (GET `.../events/{eventId}`). OpenAPI and the SDK are regenerated.
- **Web.**
  - Published websites show an "Upcoming events" panel as a Brentwood `AgendaList`.
  - `/public/websites/:hostname/events/:eventId` is a public event page with an "Add to calendar" download.
  - "Add to calendar" also appears on organizer event pages (published and open), on personal appointment pages, and on My Calendar as "Download month (.ics)".
  - Every download goes through the SDK `exportCalendar`, the RFC 5545 export that carries no attendees or private details. The file is built in the browser.

## Verification

- The schema compiles and matches the model. The numbered chain applied 0001 through 0114 on a fresh disposable database.
- `contracts:check`, `sdk:check`, `typecheck`, `lint`, `format` and `brentwood:check` pass.
- The web unit tests pass (185 of 185). They include new download tests and a public route policy entry.
- No HTTP or browser run on a seeded public website, and no canonical CI result has been read yet.

## Remaining work

- Slice 5:
  - a week view;
  - room choice in the event editor;
  - SDK reconciliation families.
- A scenario that proves the public reads omit drafts, member, invited and other-organization events.

## References

- [WS-CALENDAR](../../work/CALENDAR.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
