# Release ten: My Learning, one list of work, assessment results and the approved pages

Migration 0316 and its application code, integrated on one revision. The slices have their own entries; this one records the integration.

## Meaningful changes

- My Learning, the work list and assessment results (0316) and the pages the product owner approved in Brentwood are one release. The new pages show the new lists.
- Brentwood is pinned to `fb235a0f`, whose GitHub run passed every check. Its first run refused five changed My Learning screenshots, because the owner's approval of that page was not in the approval list; it is now.
- The list of an organization's invoices and the prices in the marketplace show amounts like every other page. They printed the stored number, "USD 100.000000".
- File scanning can be switched off with `FILE_SCANNER_SKIP=1`; files are then recorded as skipped, never as clean. It is on unless someone sets it.

## Verification

- Before the pages were merged: every database scenario, the static checks and the API integration suite in three parts, 227 tests, passed on this code.
- After the merge: static checks, lint, 1,464 unit tests and the production build passed, before the scanner switch was added. The browser suite stopped twice where its script looked for the old work list; the script was corrected. The product owner then asked to skip further local checks, so no local suite passed on the final revision; GitHub's checks decide.
- 0316 ran on a duplicate of production: only its ledger entry was added and the functions match a fresh build.

## Remaining work

- Ask follows in the next release.

## Release

`verify` and `browser-regression` passed on `d53e33e8`, and the website served it. The API did not: more than half an hour after the checks passed it still reported the release before. The same commit also carried a failed Cloudflare preview build of the working branch, pushed at the same time as main. That preview has no `VITE_API_BASE_URL` and always fails. It failed on release nine too, but only after that release was live. The likely cause is that Render waits for every check on the commit; its own record could not be read from here. This revision changes only documents and is pushed to main alone, so that it has no failed check.

That revision, `94fbb268`, then failed both checks because the new year had begun in UTC: a scenario's held seat and two sign-ins expired on January 1, 2027, the location report opens on the current year, and a reporting period ended with 2026. One API test also used the UTC day where a school west of UTC is still on the day before. Only the tests were wrong and only they changed.

`bc162c78` passed every check and was live on 2027-01-01. 0316 was applied to primary at 01:18:46 UTC: 619 tables before and after, only the ledger changed, and the functions match the rehearsal. The pending question of which checks Render waits for stays open, so the working branch is no longer pushed before a release is live.

## References

- [My Learning and the work list](2026-12-31-next-things.md)
- [The switch for file scanning](2026-12-31-file-scanner-skip.md)
- [The approved pages in use](2026-12-31-approved-pages-adopted.md)
