# December 19, 2026 — People views rail and person drawer (slice 2)

The product owner approved the Brentwood People circles visuals and asked to continue. This is slice 2 of the People redesign: staff adoption with no new data. It uses Brentwood `7e37328`, pinned in `1ae3d5a5`.

## Meaningful changes

- **Rail of views:** `People and access` now has a rail of views beside the directory. The everyday views are All people, Active, and Invited, not yet accepted. A "By role" group lists each role.
  - A view sets the existing `state` or `roleCode` query and keeps the search and site.
  - On narrow screens the rail folds behind a "Views" button.
  - The Role and Status filters are gone, because the rail replaces them. Site stays a filter.
- **One view at a time:** a role view and a state view no longer combine, for example "invited teachers". The tiered facets in slice 3 can bring that back.
- **Person drawer:** a person's name opens a "Person summary" drawer instead of the record. The open person is kept in `?person=<id>`, so Back closes the drawer and the address can be shared.
  - The drawer reads the existing person record and shows the account status, Email (when there is an address), the roles and where they apply, and "Open full profile".
  - "Open full profile" still carries the directory search, so the record leads back to the same filtered directory.
- **Browser regression:** the "Pending Registrar" journey now opens the drawer, checks the role, and continues to the record through "Open full profile".

## Remaining work

- Counts on the views. These need the facet read from 0149.
- Tags, favorites, lists and a contact column.
- Moving the administration panels into the drawer and the full profile.

## Verification

`npm run check` passed on Node 24 with `VITE_API_BASE_URL` set, along with the installed `brentwood:audit` and `brentwood:pages`. The authenticated browser regression passed in CI on `e1bb122b`; this session has no local PostgreSQL server to run it.

## References

- [People page](../../../../apps/web/src/pages/institutional-people-page.tsx)
- [Browser regression](../../../../scripts/web-browser-regression.mjs)
- [Brentwood pin](../../../../apps/web/vendor/approved-baseline.json)
