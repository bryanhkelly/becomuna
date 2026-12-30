# A complete website can be saved from its file

Date: 2026-12-30 UTC. The product owner asked for the SHCU website to be "fully implemented integrated and working". The studio writes five pages; the SHCU draft has 19, so nothing in the product could bring it in. The API already accepted such a revision.

## Meaningful changes

- **Website file.** Website and brand takes a website file, a brand file and a design. The API's pinned renderer draws the exact files first, and only what was drawn can be saved. Approval, publication and the address are unchanged. Site settings links to it.
- **Studio.** A saved website with pages or menu levels the studio does not write opens as a file instead, so a studio save cannot drop them. Both save through one function.
- **Public page.** A published template website fills the screen. Previews keep their size.
- No migration, contract or permission change.

## Verification

- `website-file.test.ts` covers reading, refusal and which websites the studio may open.
- `website-file-browser-journey.mjs` runs in the browser regression: a wrong file is refused, a four-page website with a menu level is drawn, saved and reopened.
- A rehearsal on a disposable PostgreSQL 18 used the SHCU files: 19 pages saved, approved and published through the page; launch approval requested and granted; the default address opened in a browser and its links opened their pages.

## Remaining work

- `SITE_ADDRESS_DOMAIN` on the API.
- SHCU's organization, operation and site on primary, created by an authorized person, then its content confirmed and its draft notice removed.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
