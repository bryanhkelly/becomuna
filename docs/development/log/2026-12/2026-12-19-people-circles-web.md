# December 19, 2026 — People circles on the web (slice 4)

The product owner asked to apply the data first, then the API, then wire the People page. `0149-people-circles` is on primary and the API routes are on main. This change makes the web People page use them.

## Meaningful changes

- **Data:** the page reads `GET /people-view`. If that read fails outside a tag, list or favorites view, it falls back to `GET /person-directory`. That keeps the page working until the API with the circles routes is deployed.
- **Rail of views:**
  - The everyday views and the roles show counts from `GET /people-facets`. Favorites appears once its count is known.
  - A **Tags** group lists the tags from `GET /tag-catalog`. Managers can add a tag there.
  - A **My lists** group lists the reader's own lists from `GET /person-lists`. Anyone can create a list there.
  - Each group appears only when its read succeeds.
  - The views are kept in the URL as `tag`, `list` and `favorites=1`.
- **Rows** show each person's visible tags when tags are available.
- **Person drawer:**
  - **Add to favorites** and **Remove from favorites**.
  - **Remove from this list** when a list view is open.
  - The person's tags, which managers edit with the tag picker.
  - **Add to a list**.
  - A notice when a command fails.
- **New component:** `apps/web/src/components/people-circles.tsx` holds the circles reads and commands (`usePeopleCircles`), the command notice and the small new-name form.
- **Browser regression:**
  - It waits for the `people-view` read.
  - It creates a list from the rail.
  - It favorites a person from the drawer and checks the Favorites count.

## Remaining work

- **Deploy the API from `acfc0095` or later.** The deploy happens outside this repository. Until then the page shows the directory without the circles groups and counts.
- Slice 5: what learners, guardians and instructors see of their own circles (`GET /me/people`), and contact sharing.

## Verification

All of the following passed on Node 24:

- typecheck, eslint and the web tests (269 of 269);
- `brentwood:pages`, `brentwood:audit` and `architecture:check`;
- the browser regression on a freshly migrated and seeded disposable database: 10 personas, 48 destinations, 142 persona-route checks. It ran with the local Chromium, because the pinned Playwright browser is not installed in this container.

## References

- [People page](../../../../apps/web/src/pages/institutional-people-page.tsx)
- [Circles component](../../../../apps/web/src/components/people-circles.tsx)
- [API log](2026-12-19-people-circles-api.md)
- [Primary application](2026-12-19-primary-0149.md)
