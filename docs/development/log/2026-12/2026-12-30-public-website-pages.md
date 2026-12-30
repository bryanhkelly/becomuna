# Published websites open as real pages

Date: 2026-12-30. The product owner directed: "Do 1 and 2", where 2 is the public website host.

## Meaningful changes

- **Each page of a published website has its own address**, `/public/websites/{address}/pages/{page}`, on Becomuna or on the school's own address. The visitor page shows these pages. A page can be linked to and found by a search engine.
- **Form, search and calendar pages work.** An inquiry form sends to the same records as before. Until now a website with such a page could not be saved. Previews say that the page works on the published website.
- **Renderer 1.25.0** replaces 1.23.0. Migration `0254-website-renderer-1-25` trusts it and `0255-website-design-catalog-1-25` lists its 11 designs.
- **The web app forwards these two addresses to the API** through a small Cloudflare Worker (`apps/web/worker`). It sends no cookie or credential. Every other path stays a file.
- **Limits.** Each minute: 1,200 page visits and 30 inquiries for one website, 6,000 for all.

## Decisions

- The forwarded pages are counted by website, not by visitor, because the API sees one sender. One busy visitor can therefore use up a website's inquiries for a minute.
- Without `WEBSITE_INQUIRY_SECRET`, each API start makes its own key. A visitor with an open form is then asked to reload it.

## Verification

- `website-host.test.ts` opens, searches and submits through the pinned renderer. `website-template-install.test.ts` does it for published records on PostgreSQL 18.
- `renderer-browser.test.mjs` opens the pages in the visitor page's frame and sends a form.
- The upstream evidence for 1.25.0 (418 renders) was regenerated from its source and is reproduced from the vendored files. Website Templates' own Actions run has not passed, because its jobs do not start.
- A local rehearsal ran the API, the Worker in `wrangler dev` and Chromium together.

## Primary

The product owner authorized 0254 and 0255. With release `e60128e2` live, 0254 was applied at 2026-12-30 07:46:27 UTC and 0255 at 07:52:34 UTC. Read back: 255 rows, matching checksums, 11 published 1.25.0 designs, every earlier v2 version retired.

## Remaining work

- No real website has been published on primary, so the live pages are checked only with an unknown address, which gets the "This page is unavailable" page from both the API and the web address.
- Pictures on these pages. The studio has no way to place one.
- Previews still use the one-document view.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
