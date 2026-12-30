# Published website pictures and lasting inquiry forms

Date: 2026-12-30. Base revision `ace39769`. Two gaps in the public website host, from the product owner's review.

## Meaningful changes

- **Pictures on published pages.** The production host had no signer, no placement and no picture route. It now signs with the API's file storage, places each picture where its `purpose` says, and serves it at `/public/websites/{address}/media/{asset}/{sha256}`. The web Worker, Netlify and `vite preview` forward that address.
- **Only the current publication.** Every picture request reads the published version again, then checks the bytes against its size and digest. Drafts, previews, replaced pictures and other websites' pictures are not found.
- **Storage trouble never closes a page.** Without storage, or when it fails or takes over three seconds, the page opens without the picture.
- **Limits.** Each minute: 3,000 pictures for one website and 12,000 for all, apart from the page limits. An API process reads at most six pictures at once.
- **`WEBSITE_INQUIRY_SECRET`.** When it is missing, the API logs one warning and readiness reports `website_inquiry_secret` as `not_configured`. Neither fails, because it is not known whether production has it.
- No migration, OpenAPI or SDK change.

## Verification

- `website-host-media.test.ts` runs the app as production composes it, with synthetic database answers and storage: rendering, drafts, replacement, separation between organizations, missing storage, and inquiry forms across a restart.
- `raster-size.test.ts` reads PNG, JPEG, GIF, WebP and AVIF sizes. `renderer-browser.test.mjs` shows a picture in the visitor page's frame.
- `website-template-install.test.ts` has a new PostgreSQL test for the same picture rules. It has not been run.

## Remaining work

- The studio has no way to add a picture.
- No description or focal point is stored with a picture, so each is marked decorative and centered. Storing them needs a migration.
- A picture with a side over 8,192 pixels is left out, because the renderer refuses it.
- Set `WEBSITE_INQUIRY_SECRET` in production.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
