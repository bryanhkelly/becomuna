# Release ten: My Learning, one list of work, assessment results and the approved pages

Migration 0316 and its application code, integrated on one revision. The slices have their own entries; this one records the integration.

## Meaningful changes

- My Learning, the work list and assessment results (0316) and the pages the product owner approved in Brentwood are one release. The new pages show the new lists.
- Brentwood is pinned to `fb235a0f`, whose GitHub run passed every check. Its first run refused five changed My Learning screenshots, because the owner's approval of that page was not in the approval list; it is now.
- The list of an organization's invoices and the prices in the marketplace show amounts like every other page. They printed the stored number, "USD 100.000000".

## Verification

- Before the pages were merged: every database scenario, the static checks and the API integration suite in three parts, 227 tests, passed on this code.

## Remaining work

- Apply 0316 to primary after this release is live. Until then the list of assessment results says to try again in a few minutes.
- Ask follows in the next release.

## References

- [My Learning and the work list](2026-12-31-next-things.md)
- [The approved pages in use](2026-12-31-approved-pages-adopted.md)
