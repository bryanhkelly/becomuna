# One Calendar, and every page rendered by its canonical Brentwood page

Date: 2026-12-18. Product-owner directed: there is one Calendar, and the old calendar and event URLs are deleted outright, with no redirects. The remaining pending pages adopt their Brentwood page exports. Work record: `WS-PRODUCT-COHESION`.

## Meaningful changes

### One Calendar

- **`/calendar` is the only calendar.** It renders Brentwood `CalendarPage` and merges every source the person may read, each with a toggle:
  - their own appointments and invitations;
  - classes, teaching and due dates from the workspace calendar;
  - conferences and community events;
  - organization events, for staff;
  - the school calendar, when an operation is chosen.
- **Create event:**
  - a personal appointment, at `/calendar/new` with `?start=`; selecting an hour-grid slot also opens it;
  - an organization event, for staff;
  - days with no classes, academic years and terms, for school-calendar managers.
- **The entry drawer:**
  - answers invitations;
  - withdraws closures, with a confirmation;
  - joins an online class session through `useMeetingLaunch`.
- **Records:**
  - `/calendar/appointments/:id` is a personal appointment.
  - `/calendar/events/:id` is an organization event.
  - `/calendar/:source/:eventId` opens the calendar with that entry's drawer.
- **Deleted:**
  - The routes `/me/calendar*`, `/me/events`, `/events*` and `/school-calendar`, with their pages, navigation entries and the dead `CalendarFeedPanel`. The five navigation items are now one "Calendar" item.
  - Registered events had no register, waitlist or withdraw command. They show as the "Community events" source, and their history is on My activity.
- **Migration `0145-retire-calendar-activity-identifiers`** removes the retired activity identifiers from `product_activity_identifiers`:
  - the pages `me.events`, `me.calendar`, `events` and `school-calendar`;
  - the six `me.calendar.*` actions.

  Stored observations keep their identifiers. The OpenAPI contract and SDK are regenerated without them. Apply the migration after the release that stops sending them.

### Canonical pages

All six groups of pending pages now render their Brentwood page exports. [`apps/web/page-compositions.json`](../../../../apps/web/page-compositions.json) lists every authenticated page as canonical, and `migrationCeiling` falls from 49 to 0.

- **Brentwood pin.** The pinned Brentwood is `bf7a69d`, Brentwood main. It includes `e2ecb4c`, which adds the contracts for these pages and the one `CalendarPage`, and `DocumentPage` for the public documents.
- **Slots.** Becomuna's SDK-owning components fill named slots. Examples:
  - scope and person pickers;
  - the meeting launch;
  - the report card, transcript, launch-studio and versioned website authoring components;
  - classroom media, polls and conversation;
  - the marketplace and purchases panels.
- **New helpers:**
  - `lib/command-form.ts`
  - `lib/collection-view.ts`
  - `lib/command-receipt.ts`
  - `lib/window-state.ts`
  - `lib/calendar-feed.ts`
  - `components/form-pickers.tsx`
- **Shared hooks extracted** from existing components:
  - `useOrganizationAccountSignOutState`
  - `useReportLinks`
  - `useCredentialAdministrationProps`
  - `useMeetingLaunch`
- **Visible differences** follow from the Brentwood contracts:
  - Header eyebrows are gone.
  - Record pages are tabbed.
  - Some actions moved into row menus, for example "Correct attendance", "Assign role" and "Sign out everywhere".
  - Required fields are flagged beside each field.
  - "Finalize attempt …" names its attempt.
- **Completion policies** now reuse one idempotency key per draft, like the catalog.

### Merged with record addresses and the navigation model

- **Record addresses.** `recordPath` now gives calendar records their new addresses: `event` is `/calendar/events/:id` and `personal-event` is `/calendar/appointments/:id`.
- **Adapters.** The rewritten page adapters build their record links through `recordPath`, as the hand-built links did in the merged change.
- **Navigation.** In `navigation-model.ts`, the five calendar destinations are one "Calendar" destination. It is visible in the person's own context, with calendar sources, or with an operation.

## Verification

All of these passed locally:

- **Brentwood and pages:** `brentwood:check`, `brentwood:test` and `brentwood:pages`.
- **Code checks:** `lint`, `typecheck` and Prettier on every changed file.
- **Database:** `db:verify` and `migrations:check` (145 migrations).
- **Other checks:** `architecture:check` and `status:repo`.
- **Unit tests:** `npm test`, with web 265 and API 356 passing.
- **Build:** the web build, after the contract and SDK were regenerated.
- **Browser regression:** run against a freshly migrated and seeded local database: 10 personas, 47 destinations and 137 persona-route checks.
- **Migration 0145:** applied on scratch databases, keeping stored observations and refusing new ones that name a retired identifier. The session-security integration test also passed.

## Remaining work

- **Brentwood follow-ups:**
  - catalog paths for `/family`, `/catalog`, `/completion` and `/curriculum`;
  - a configurable `LearnerWorkPage` title, so the family class grades route can adopt it;
  - structured paging and caller-supplied links on `PeopleDirectoryPage`, which removes the click-capture wrapper;
  - a public record-window type;
  - `frameId` on the launch variants, which removes the `mainContentFrame` cast in `launch-page.tsx`.
- **Hour grid in Brentwood:** an axe `label-content-name-mismatch` on narrow overlapping entries.
- **Unimported components, kept by the product owner's rule against deleting unused files:**
  - `go-link-create-form.tsx`
  - `classroom-activity-release.tsx`
  - `classroom-run-controls.tsx`
  - `classroom-participants-panel.tsx`
- **Migration 0145 is not applied to primary.**

## References

- Brentwood `docs/development/log/2026-12/2026-12-18-one-calendar-and-pending-page-contracts.md`
- [`2026-12-18-extracted-page-adapters.md`](2026-12-18-extracted-page-adapters.md)
