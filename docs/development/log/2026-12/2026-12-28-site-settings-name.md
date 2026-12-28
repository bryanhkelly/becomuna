# December 28 — "Operations" is now "Site settings"

Status: **implemented; the product owner approved merging it to main ("Merge the rename").** Directed by the product owner, who found the word unclear beside the program operations an organization runs.

## Meaningful changes

- The menu item and the page it opens (`/site/settings`) are named Site settings, the name each site's own settings already had. The address, the contents and who may open it are unchanged.
- The launch conversation keeps its "Operations" topic, which is about running a site day to day.

## Verification

- The full browser regression passes locally on a fresh production build, before main was merged in again: 10 personas, 41 destinations, 193 checks. An earlier run failed only because it served a build made before the rename.
- Web unit tests and typecheck pass after that merge.

## Remaining work

- None.

## References

- [Page](../../../../apps/web/src/pages/operations-page.tsx)
- [Navigation](../../../../apps/web/src/navigation-model.ts)
- [Simple mode](2026-12-28-simple-mode-and-event-people.md)
