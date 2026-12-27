# December 27 — Marketplace and Publisher hub

Date: 2026-12-27. Product-owner directed: step 7 of the approved [placement map](../../intake/product-cohesion/PLACEMENT-MAP.md) ("start step 7 once step 6 is on main"). No migration and no API change. The owner asked to skip the full local verification. Merging to main waits for the owner's direction.

## Meaningful changes

- Marketplace has two sections. Browse holds the curriculum offered to the organization, its licenses and its purchases. Publisher hub holds what the organization sells: an Overview of what needs attention, Listings, and Sales and payouts.
- Purchasing and licensing and Online sales are no longer separate pages. `/organizations/:id/purchasing` and `/organizations/:id/online-sales` open the matching Marketplace section for the current organization, and refuse another organization.
- A listing the organization supplies or distributes opens its own record, where it is accepted, declined or withdrawn and its distribution rights are managed.
- Proposing a listing chooses the curriculum from a list instead of typing its version ID.
- Each action appears only to those who can finish it. Proposing a listing sets a price, so it needs both organization management and finance permission; others are told so. Sales and payouts needs finance permission.
- A person whose workspace is one site sees why the Marketplace is not open there. The database already required an organization-wide workspace.
- Organization billing links to Sales and payouts and to purchases.

## Limitations

- The seeded site leader role covers one site, so that person cannot use the Marketplace until they hold an organization-wide role. Changing this needs a database change and an owner decision.
- Distribution rights still ask for a curriculum file reference and a grant reference, and Record a license still asks for a curriculum reference, because no read lists those records. Licenses recorded directly are not listed for the same reason.

## Verification

- Skipped at the owner's request: the full local browser suite and the API integration suite. The two required checks on GitHub still gate main.
- Passed locally (Node 22, not the pinned Node 24): 469 web unit tests, typecheck, lint, Brentwood checks and the web production build.
- The Marketplace browser journeys passed on a disposable PostgreSQL 16 database: the one-site explanation, Home to Browse, accepting a listing from the Overview, proposing a listing, requesting a free curriculum, the sales view, both old addresses and the refusals. Screens were reviewed at 1440 and 390 pixels.
- Not exercised in a browser: paid purchases, revenue shares, distribution rights, refunds and payouts with data.

## Remaining work

- Merge, then confirm the deployed release separately.
- Step 8 of the map.
- A database proposal for the remaining typed references.

## References

- [Marketplace page](../../../../apps/web/src/pages/marketplace-page.tsx)
- [Publisher hub](../../../../apps/web/src/components/publisher-hub.tsx)
- [Managed listing](../../../../apps/web/src/components/managed-listing.tsx)
- [Unit tests](../../../../apps/web/tests/publisher-hub.test.ts)
- [Browser journeys](../../../../scripts/web-browser-regression.mjs)
