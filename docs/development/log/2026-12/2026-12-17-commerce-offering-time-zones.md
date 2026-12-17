# December 17, 2026 — Commerce: offering time zones and review fixes

WS-COMMERCE, owner-directed ("make the recommended updates").

## Meaningful changes

- **Migration `0117-public-website-time-zone`:** `public_website_time_zone(hostname)` returns the website owner organization's `settings_timezone`, or UTC. It covers active websites on active domains only, executable by `becomuna_app`.
- **API:**
  - `listPublicWebsiteOfferings` returns `timeZone` (OpenAPI and SDK regenerated).
  - `resolvePublicWebsite` passes it to the renderer (`offerings.timeZone`), so composition sites show offering dates in the organization's zone instead of UTC.
  - An unusable zone falls back to UTC.
- **Web:** the public website page formats offering start and registration-close dates in the website's time zone.
- **Review fix:** every personal notification route (`/api/v1/me/notifications*`, including read, unread, dismiss and read-all) now answers `Cache-Control: private, no-store`.
- **Review item already resolved on main:** `record-selectors.tsx` already reads offering details a few at a time and keeps the successful ones, marking the list incomplete instead of failing.

## Verification

- `npm run db:apply` and `npm run db:migration-equivalence` passed locally.
- `launch-workflows.test.ts` passed. It covers the UTC default and the `America/Chicago` owner zone.
- `reference-workflows.test.ts` passed 17/17 and asserts the `no-store` header on the notification feed.
- API and web typecheck passed; contracts and SDK are current.

## Remaining work

- Not applied to primary; needs owner authorization.
- Organization time zones are limited to the three values the 0094 constraint allows.

## References

- [Commerce work record](../../work/COMMERCE.md)
- `packages/database/schema/forward/0117-public-website-time-zone.sql`
